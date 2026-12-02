"""Fit and gate a masked next-action model with daily, whole-series forward splits."""
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp

from make_pack import BANS, FIRST_ACTORS, write

LEAGUE = np.array([1.0, 0.0, 0.0, 0.0, 0.0, 0.0])
TEAM = np.array([1.0, 1.0, 0.0, 0.0, 0.0, 0.0])
PATCH_PHASE = np.array([1.0, 0.0, 1.0, 1.0, 0.0, 0.0])
ROLE_LIST = ("Top", "Jungle", "Mid", "Bot", "Support")


def role_fit(picks, role_masks, candidate_masks):
    occupied = {0}
    for champion in picks:
        options = role_masks.get(champion, 31)
        occupied = {mask | bit for mask in occupied for bit in (1, 2, 4, 8, 16) if options & bit and not mask & bit}
    if not occupied:
        return np.zeros(len(candidate_masks))
    free = np.asarray(list(occupied)) ^ 31
    ratio = (free[:, None] & candidate_masks != 0).mean(axis=0)
    return np.where(candidate_masks != 0, np.log(0.1 + 0.9 * ratio), 0.0)


def load_role_masks():
    role_sheet = json.loads(Path("src/data/role-priors.json").read_text(encoding="utf-8"))["roles"]
    return {champion: sum(1 << ROLE_LIST.index(role) for role in options) for champion, options in role_sheet.items()}


def context_keys(game, slot, side):
    return [(slot,), (slot, game[side]), (slot, game["patch"]), (slot, game["game"] >= 3), (slot, side)]


def prior_terms(counts, keys):
    eligible, chosen = counts[keys[0]]
    base = (chosen + 0.5) / (eligible + 12)
    features = [np.log(base)]
    for key in keys[1:]:
        eligible, chosen = counts[key]
        features.append(np.log((chosen + 8 * base) / (eligible + 8) / base))
    return features


def forward_samples(games, catalog):
    indices = {champion: index for index, champion in enumerate(catalog)}
    by_series = defaultdict(list)
    for game in games:
        by_series[game["series"]].append(game)
    days = defaultdict(list)
    for series in by_series.values():
        start = min(game["date"] for game in series)
        finish = max(game["date"] for game in series)
        days[start].append((finish, sorted(series, key=lambda record: record["game"])))
    counts = defaultdict(lambda: np.zeros((2, len(catalog)), dtype=np.int32))
    role_masks = load_role_masks()
    candidate_masks = np.asarray([role_masks.get(champion, 0) for champion in catalog])
    samples = []
    pending = defaultdict(list)
    for day, groups in sorted(days.items()):
        for finished in sorted(key for key in pending if key < day):
            for keys, mask, index in pending.pop(finished):
                for key in keys:
                    counts[key][0] += mask
                    if index is not None:
                        counts[key][1, index] += 1
        rows = [(finish, game) for finish, series in groups for game in series]
        updates = []
        for finish, game in rows:
            mask = np.ones(len(catalog), dtype=bool)
            mask[[indices[champion] for champion in game["lockouts"]]] = False
            picks = {"blue": [], "red": []}
            for slot, champion in enumerate(game["actions"]):
                side = game["first"]
                if FIRST_ACTORS[slot]:
                    side = "blue" if side == "red" else "red"
                other_side = "blue" if side == "red" else "red"
                keys = context_keys(game, slot, side)
                features = prior_terms(counts, keys)
                features.append(role_fit(picks[other_side if slot in BANS else side], role_masks, candidate_masks))
                index = indices[champion] if champion else None
                if index is not None:
                    samples.append((day, game["series"], game["game"], slot in BANS, np.array(features).T, mask.copy(), index))
                updates.append((finish, keys, mask.copy(), index))
                if index is not None:
                    mask[index] = False
                    if slot not in BANS:
                        picks[side].append(champion)
        for finish, keys, mask, index in updates:
            pending[finish].append((keys, mask, index))
    return samples


def matrix(rows):
    return np.stack([row[4] for row in rows]), np.stack([row[5] for row in rows]), np.array([row[6] for row in rows])


def probabilities(matrix_, weights):
    features, mask, y = matrix_
    logits = np.where(mask, np.einsum("ijk,k->ij", features, weights), -np.inf)
    logp = logits - logsumexp(logits, axis=1, keepdims=True)
    return logp, y


def fit(rows, use_roles=True):
    encoded = matrix(rows)
    features = encoded[0]

    def objective(weights):
        logp, y = probabilities(encoded, weights)
        i = np.arange(len(y))
        delta = weights - LEAGUE
        loss = -logp[i, y].mean() + 0.012 * (delta @ delta)
        gradient = np.einsum("ij,ijk->k", np.exp(logp), features) / len(y) - features[i, y].mean(axis=0) + 0.024 * delta
        return loss, gradient

    result = minimize(objective, LEAGUE, jac=True, method="L-BFGS-B",
                      bounds=[(0.1, 3.0)] + [(-3.0, 3.0)] * 4 + [(-3.0, 3.0) if use_roles else (0.0, 0.0)])
    if not result.success:
        raise RuntimeError(result.message)
    return result.x


def scores(rows, weights):
    if not rows:
        return {"decisions": 0}
    logp, y = probabilities(matrix(rows), weights)
    order = np.argsort(-logp, axis=1, kind="stable")
    return {
        "decisions": len(y),
        "series": len({row[1] for row in rows}),
        "logLoss": float(-logp[np.arange(len(y)), y].mean()),
        "top3": float((order[:, :3] == y[:, None]).any(axis=1).mean()),
        "top5": float((order[:, :5] == y[:, None]).any(axis=1).mean()),
    }


def interval(rows, candidate, baseline):
    logp, y = probabilities(matrix(rows), candidate)
    reference, _ = probabilities(matrix(rows), baseline)
    deltas = reference[np.arange(len(y)), y] - logp[np.arange(len(y)), y]
    grouped = defaultdict(list)
    for row, delta in zip(rows, deltas):
        grouped[row[1]].append(delta)
    totals = np.array([sum(values) for values in grouped.values()])
    sizes = np.array([len(values) for values in grouped.values()])
    samples = np.random.default_rng(20260523).integers(len(totals), size=(2000, len(totals)))
    boot = totals[samples].sum(axis=1) / sizes[samples].sum(axis=1)
    return np.quantile(boot, [0.025, 0.975]).tolist()


def export_parity_cases(pack, catalog, policy):
    history = json.loads(Path("src/data/history.json").read_text(encoding="utf-8"))["games"]
    opening = [action["champion"] for action in history[3]["actions"][:5]]
    lockouts = [action["champion"] for game in history[:3] for action in game["actions"] if action["kind"] == "pick"]
    cases = [
        ("opening ban", [], "Ziggs"),
        ("first reply to Braum", ["Karma", "Braum"], "Ezreal"),
        ("second reply after Ezreal", ["Karma", "Braum", "Ezreal"], "Nocturne"),
        ("first reply to Renata", ["Karma", "Renata Glasc"], "Ezreal"),
    ]
    rows = [
        {
            "series": label, "game": 4, "date": pack["cutoff"], "patch": "26.10",
            "first": "red", "red": "Cloud9", "blue": "FlyQuest",
            "lockouts": lockouts, "actions": [*opening, *entered, witness],
        }
        for label, entered, witness in cases
    ]
    samples = forward_samples([*pack["games"], *rows], catalog)
    parity = []
    for label, entered, _ in cases:
        sample = [item for item in samples if item[1] == label][-1]
        kind = "ban" if sample[3] else "pick"
        logp, _ = probabilities(matrix([sample]), np.asarray(policy[kind]))
        distribution = {champion: float(np.exp(value)) for champion, value in zip(catalog, logp[0]) if np.isfinite(value)}
        parity.append({"label": label, "entered": entered, "distribution": distribution})
    write(Path("tests/fixtures/policy-parity.json"), parity)


def main():
    pack = json.loads(Path("src/data/scout.json").read_text(encoding="utf-8"))
    catalog = json.loads(Path("src/data/catalog.json").read_text(encoding="utf-8"))
    samples = forward_samples(pack["games"], catalog)
    later_pack = json.loads(Path("tests/fixtures/lcs-forward.json").read_text(encoding="utf-8"))
    later_series = {row["series"] for row in later_pack["games"]}
    forward = [sample for sample in forward_samples([*pack["games"], *later_pack["games"]], catalog)
               if sample[1] in later_series]
    days = sorted({row[0] for row in samples})
    val_day, test_day = days[int(len(days) * 0.60)], days[int(len(days) * 0.80)]
    report = {"split": {"trainBefore": val_day, "validationBefore": test_day, "testBefore": pack["cutoff"]}}
    policy = {}
    for kind in ("ban", "pick"):
        rows = [row for row in samples if row[3] == (kind == "ban")]
        train = [row for row in rows if row[0] < val_day]
        validation = [row for row in rows if val_day <= row[0] < test_day]
        test = [row for row in rows if row[0] >= test_day]
        candidate = fit(train)
        baselines = {"league": LEAGUE, "legalPatchPhase": PATCH_PHASE, "shrunkTeam": TEAM}
        best = min(baselines, key=lambda name: scores(validation, baselines[name])["logLoss"])
        baseline = baselines[best]
        validation_ci = interval(validation, candidate, baseline)
        chosen = validation_ci[1] < 0
        confirmation = fit([*train, *validation])
        test_ci = interval(test, confirmation, baseline)
        promote = chosen and test_ci[1] < 0
        fitted = fit(rows)
        without_roles = fit(rows, False)
        later = [row for row in forward if row[3] == (kind == "ban")]
        role_ci = interval(later, fitted, without_roles) if later else None
        # A prospective later-season result can approve the fixed role feature, but never fits the showcase weights.
        use_roles = promote and role_ci is not None and role_ci[1] < 0
        policy[kind] = ((fitted if use_roles else without_roles) if promote else baseline).tolist()
        report[kind] = {
            "train": {"decisions": len(train), "series": len({row[1] for row in train})},
            "validation": {name: scores(validation, weights) for name, weights in {**baselines, "candidate": candidate}.items()},
            "test": {name: {
                "all": scores(test, weights),
                "G1": scores([row for row in test if row[2] == 1], weights),
                "G3+": scores([row for row in test if row[2] >= 3], weights),
            } for name, weights in {**baselines, "candidate": confirmation}.items()},
            "validationDeltaCI": validation_ci, "testDeltaCI": test_ci,
            "laterSeasonRoleAblation": {
                "candidate": scores(later, fitted), "withoutRoles": scores(later, without_roles),
                "deltaCI": role_ci, "promoted": use_roles,
            },
            "promoted": promote, "deployed": ("conditional-choice-with-role-fit" if use_roles else "conditional-choice") if promote else best,
        }
    write(Path("src/data/policy.json"), policy)
    write(Path("docs/policy-audit.json"), report)
    export_parity_cases(pack, catalog, policy)
    for kind in ("ban", "pick"):
        print(kind, report[kind]["deployed"], "validation interval", report[kind]["validationDeltaCI"],
              "test interval", report[kind]["testDeltaCI"])


if __name__ == "__main__":
    main()
