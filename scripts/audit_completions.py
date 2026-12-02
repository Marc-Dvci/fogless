"""Verify paired legal draft completions with fixed pre-showcase policies."""
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from fit_policy import context_keys, load_role_masks, prior_terms, role_fit
from make_pack import BANS, FIRST_ACTORS, write


def original_side(first, slot):
    return ("red" if first == "blue" else "blue") if FIRST_ACTORS[slot] else first


def counts_at_cutoff(games, champions):
    indices = {champion: index for index, champion in enumerate(champions)}
    counts = defaultdict(lambda: np.zeros((2, len(champions)), dtype=int))
    for game in games:
        legal = np.ones(len(champions), dtype=bool)
        legal[[indices[champion] for champion in game["lockouts"]]] = False
        for slot, champion in enumerate(game["actions"]):
            for key in context_keys(game, slot, original_side(game["first"], slot)):
                counts[key][0] += legal
                if champion is not None:
                    counts[key][1, indices[champion]] += 1
            if champion is not None:
                legal[indices[champion]] = False
    return counts


def sampler(champions, counts, policy, fixture):
    indices = {champion: index for index, champion in enumerate(champions)}
    role_masks = load_role_masks()
    candidate_masks = np.asarray([role_masks.get(champion, 0) for champion in champions])
    masks = []
    for slot in range(20):
        side = original_side(fixture["first"], slot)
        weights = policy["ban" if slot in BANS else "pick"]
        logits = np.asarray(prior_terms(counts, context_keys(fixture, slot, side))).T @ np.asarray(weights[:5])
        masks.append((side, logits, weights[5]))

    def complete(prefix, uniform):
        actions = list(prefix)
        available = np.ones(len(champions), dtype=bool)
        available[[indices[champion] for champion in fixture["lockouts"]]] = False
        picks = {"red": [], "blue": []}
        for slot, (side, logits, role_weight) in enumerate(masks):
            if slot < len(prefix):
                champion = actions[slot]
                if champion is None:
                    if slot not in BANS:
                        raise ValueError(f"A pick cannot be passed at slot {slot + 1}")
                    continue
                if not available[indices[champion]]:
                    raise ValueError(f"Illegal prefix champion at slot {slot + 1}: {champion}")
            else:
                other_side = "red" if side == "blue" else "blue"
                context = picks[other_side if slot in BANS else side]
                adjusted = logits + role_weight * role_fit(context, role_masks, candidate_masks)
                legal = np.flatnonzero(available)
                if not legal.size:
                    raise ValueError("The legal catalog is exhausted")
                weights = np.exp(adjusted[legal] - adjusted[legal].max())
                cdf = np.cumsum(weights)
                # Address the same uniform draw by absolute slot in both branches.
                index = np.searchsorted(cdf, uniform[slot] * cdf[-1], side="right")
                champion = champions[legal[index]]
                actions.append(champion)
            available[indices[champion]] = False
            if slot not in BANS:
                picks[side].append(champion)
        return actions, picks

    return complete


def main():
    pack = json.loads(Path("src/data/scout.json").read_text(encoding="utf-8"))
    champions = json.loads(Path("src/data/catalog.json").read_text(encoding="utf-8"))
    policy = json.loads(Path("src/data/policy.json").read_text(encoding="utf-8"))
    edge = json.loads(Path("docs/edge-audit.json").read_text(encoding="utf-8"))
    history = json.loads(Path("src/data/history.json").read_text(encoding="utf-8"))["games"]
    locked = [action["champion"] for game in history[:3] for action in game["actions"] if action["kind"] == "pick"]
    prefix = [action["champion"] for action in history[3]["actions"][:5]] + ["Karma"]
    branches = [prefix + ["Braum"], prefix + ["Renata Glasc"]]
    fixture = {"red": "Cloud9", "blue": "FlyQuest", "first": "red", "game": 4, "patch": "26.10", "lockouts": locked}
    complete = sampler(champions, counts_at_cutoff(pack["games"], champions), policy, fixture)
    draws = np.random.default_rng(20260523).random((256, 20))
    distinct = 0
    for uniform in draws:
        samples = [complete(branch, uniform) for branch in branches]
        if complete(branches[0], uniform) != samples[0]:
            raise RuntimeError("The same prefix and draw produced a different continuation")
        for branch, (actions, picks) in zip(branches, samples):
            if actions[:len(branch)] != branch or len(actions) != 20 or set(actions) & set(locked) or len(set(actions)) != 20:
                raise RuntimeError("A completion violated the fixed prefix or Hard Fearless legality")
            if any(len(side_picks) != 5 for side_picks in picks.values()):
                raise RuntimeError("A completion failed to allocate five picks to each team")
        distinct += int(samples[0] != samples[1])
    write(Path("docs/completion-audit.json"), {
        "sourceRevision": pack["revision"], "cutoff": pack["cutoff"], "draws": len(draws),
        "legalPairedCompletions": len(draws), "samePrefixControlMatches": len(draws),
        "distinctBranchPairs": distinct, "seed": 20260523,
        "outcomeDisplayStages": [slot for slot, result in edge["prefixes"].items() if result["promoted"]],
    })
    print(f"{len(draws)} legal common-random-number pairs and exact same-prefix controls")


if __name__ == "__main__":
    main()
