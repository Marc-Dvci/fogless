"""Compare observed prefix outcome models with a strength and draft-order baseline."""
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss

from make_pack import BANS, FIRST_ACTORS, write

PREFIXES = (6, 9, 12, 16, 20)
BIN_EDGES = (0, 0.34, 0.66, 1)


def build_rows(games, champions):
    indices = {champion: index for index, champion in enumerate(champions)}
    by_series = defaultdict(list)
    for game in games:
        by_series[game["series"]].append(game)
    ratings = defaultdict(lambda: 1500.0)
    pending = defaultdict(list)
    rows = []
    ordered = sorted(by_series.values(), key=lambda series: min(game["date"] for game in series))
    for series in ordered:
        day = min(game["date"] for game in series)
        finish = max(game["date"] for game in series)
        for date in sorted(date for date in pending if date < day):
            batch = defaultdict(float)
            for blue, red, blue_won in pending.pop(date):
                expected = 1 / (1 + 10 ** ((ratings[red] - ratings[blue]) / 400))
                change = 22 * (blue_won - expected)
                batch[blue] += change
                batch[red] -= change
            for team, points in batch.items():
                ratings[team] += points
        for game in series:
            blue, red = game["blue"], game["red"]
            blue_won = int(game["winner"] == "blue")
            base = [(ratings[blue] - ratings[red]) / 400, float(game["first"] == "blue")]
            draft = np.zeros(2 * len(champions), dtype=float)
            current = {}
            for slot, champion in enumerate(game["actions"]):
                if champion is not None:
                    first = game["first"] == "blue"
                    blue_acted = first == (FIRST_ACTORS[slot] == 0)
                    draft[indices[champion] + len(champions) * (slot in BANS)] = 1 if blue_acted else -1
                if slot + 1 in PREFIXES:
                    current[slot + 1] = draft.copy()
            rows.append((day, game["series"], base, current, blue_won))
            pending[finish].append((blue, red, blue_won))
    return rows


def predict(fit, calibration, rows, prefix):
    def x(items):
        return np.array([base if prefix is None else [*base, *draft[prefix]] for _, _, base, draft, _ in items])

    def y(items):
        return [row[-1] for row in items]

    model = LogisticRegression(C=0.25, max_iter=500).fit(x(fit), y(fit))
    calibrator = LogisticRegression(C=0.5).fit(model.decision_function(x(calibration)).reshape(-1, 1), y(calibration))
    return calibrator.predict_proba(model.decision_function(x(rows)).reshape(-1, 1))[:, 1]


def measure(rows, values):
    y = np.array([row[-1] for row in rows])
    bins = []
    for lower, upper in zip(BIN_EDGES, BIN_EDGES[1:]):
        mask = (values >= lower) & (values < upper)
        bins.append({
            "lower": lower, "upper": upper, "n": int(mask.sum()),
            "meanForecast": float(values[mask].mean()) if mask.any() else None,
            "observed": float(y[mask].mean()) if mask.any() else None,
        })
    return {"logLoss": float(log_loss(y, values, labels=[0, 1])), "brier": float(brier_score_loss(y, values)), "bins": bins}


def paired(rows, baseline, candidate):
    groups = defaultdict(list)
    for (_, series, _, _, y), base, forecast in zip(rows, baseline, candidate):
        delta = np.log((base if y else 1 - base) / (forecast if y else 1 - forecast))
        groups[series].append(delta)
    totals = np.array([sum(values) for values in groups.values()])
    sizes = np.array([len(values) for values in groups.values()])
    bootstrap = np.random.default_rng(26).integers(len(totals), size=(2000, len(totals)))
    return np.quantile(totals[bootstrap].sum(axis=1) / sizes[bootstrap].sum(axis=1), [0.025, 0.975]).tolist()


def main():
    pack = json.loads(Path("src/data/scout.json").read_text(encoding="utf-8"))
    champions = json.loads(Path("src/data/catalog.json").read_text(encoding="utf-8"))
    rows = build_rows(pack["games"], champions)
    days = sorted({row[0] for row in rows})
    cal_day, val_day, test_day = (days[int(len(days) * ratio)] for ratio in (0.50, 0.65, 0.82))
    train = [row for row in rows if row[0] < cal_day]
    calibration = [row for row in rows if cal_day <= row[0] < val_day]
    validation = [row for row in rows if val_day <= row[0] < test_day]
    test = [row for row in rows if row[0] >= test_day]
    report = {"splits": {"calibrationStarts": cal_day, "validationStarts": val_day, "testStarts": test_day},
              "counts": {name: {"games": len(data), "series": len({row[1] for row in data})}
                         for name, data in zip(("train", "calibration", "validation", "test"), (train, calibration, validation, test))},
              "prefixes": {}}
    for prefix in PREFIXES:
        results = {}
        for name, split in (("validation", validation), ("test", test)):
            base, candidate = [predict(train, calibration, split, features) for features in (None, prefix)]
            reference = measure(split, base)
            forecast = measure(split, candidate)
            delta_ci = paired(split, base, candidate)
            populated = [item for item in forecast["bins"] if item["n"]]
            supported = len(populated) >= 2 and all(item["n"] >= 10 for item in populated)
            results[name] = {
                "baseline": reference, "draft": forecast, "deltaCI": delta_ci,
                "passes": delta_ci[1] < 0 and forecast["brier"] <= reference["brier"] and supported,
            }
        results["promoted"] = results["validation"]["passes"] and results["test"]["passes"]
        report["prefixes"][str(prefix)] = results
    write(Path("docs/edge-audit.json"), report)
    print("Promoted outcome prefixes:", [prefix for prefix, result in report["prefixes"].items() if result["promoted"]])


if __name__ == "__main__":
    main()
