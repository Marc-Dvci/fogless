"""Write the cross-language fixture: Python forecasts computed from the shipped pack.

The browser computes the same features from the same pack. `tests/unit/parity.test.ts` checks
that both languages give the same probabilities for every decision of the showcase series.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
from scipy.special import logsumexp

from pipeline.forecast import BAN_FEATURES, PICK_FEATURES, MemoryLike, features

ROOT = Path(__file__).resolve().parents[1]


class _Lookup:
    def __init__(self, read: Any) -> None:
        self.read = read

    def get(self, key: Any, _today: int) -> float:
        return float(self.read(key) or 0.0)


class PackMemory(MemoryLike):
    """The pack's decayed counts behind the same `get` interface the training memory uses."""

    def __init__(self, pack: dict[str, Any]) -> None:
        memory = pack["memory"]
        self.roster = memory["rosters"]
        self.region_of = memory["regionOf"]

        def league(key: tuple[Any, ...]) -> float:
            if key == ("games",):
                return memory["leagueGames"]
            return memory["league"].get(key[0], {}).get(key[1], 0.0)

        def region(key: tuple[Any, ...]) -> float:
            block = memory["region"].get(key[0])
            if block is None:
                return 0.0
            return block["games"] if key[1] == "games" else block[key[1]].get(key[2], 0.0)

        def team(key: tuple[Any, ...]) -> float:
            block = memory["teams"].get(key[0])
            if block is None:
                return 0.0
            return block["games"] if key[1] == "games" else block[key[1]].get(key[2], 0.0)

        def player(key: tuple[Any, ...]) -> float:
            block = memory["players"].get(key[0])
            if block is None:
                return 0.0
            return block["games"] if key[1] == "games" else block["pool"].get(key[1], 0.0)

        def pairs(key: tuple[Any, ...]) -> float:
            if key[0] == "one":
                return memory["pairs"]["one"].get(key[1], 0.0)
            return memory["pairs"][key[0]].get(f"{key[1]}|{key[2]}", 0.0)

        self._league = _Lookup(league)
        self._region = _Lookup(region)
        self._team = _Lookup(team)
        self._player = _Lookup(player)
        self._pairs = _Lookup(pairs)

    @property
    def league(self) -> _Lookup:
        return self._league

    @property
    def region(self) -> _Lookup:
        return self._region

    @property
    def team(self) -> _Lookup:
        return self._team

    @property
    def player(self) -> _Lookup:
        return self._player

    @property
    def pairs(self) -> _Lookup:
        return self._pairs


def showcase_decisions(pack: dict[str, Any]) -> list[dict[str, Any]]:
    """Every decision of the showcase series as a plain state, in draft order."""
    show = pack["showcase"]
    out = []
    burned: list[str] = []
    series_bans: dict[str, dict[str, int]] = {}
    for game in show["games"]:
        taken = set(burned)
        picks: dict[str, list[str]] = {t: [] for t in show["teams"]}
        for index, (team, kind, champion) in enumerate(game["draft"]):
            enemy = next(t for t in show["teams"] if t != team)
            out.append(
                {
                    "kind": kind,
                    "index": index,
                    "team": team,
                    "enemy": enemy,
                    "number": game["number"],
                    "unavailable": sorted(taken),
                    "ownPicks": list(picks[team]),
                    "enemyPicks": list(picks[enemy]),
                    "seriesBans": dict(series_bans.get(team, {})),
                    "actual": champion,
                }
            )
            taken.add(champion)
            if kind == "pick":
                picks[team].append(champion)
        for team, kind, champion in game["draft"]:
            if kind == "ban":
                series_bans.setdefault(team, {})
                series_bans[team][champion] = series_bans[team].get(champion, 0) + 1
            else:
                burned.append(champion)
    return out


def probabilities(pack: dict[str, Any], memory: PackMemory, state: dict[str, Any]) -> list[tuple[str, float]]:
    names = PICK_FEATURES if state["kind"] == "pick" else BAN_FEATURES
    weights = np.array([pack["weights"][state["kind"]][name] for name in names])
    candidates = [c for c in pack["champions"] if c not in set(state["unavailable"])]
    x = features(
        state["kind"],
        state["index"],
        state["team"],
        state["enemy"],
        0,
        state["number"],
        candidates,
        state["ownPicks"],
        state["enemyPicks"],
        state["seriesBans"],
        memory,
        pack["priors"],
    )
    scores = x @ weights
    probs = np.exp(scores - logsumexp(scores))
    order = np.argsort(-probs, kind="stable")
    return [(candidates[i], float(probs[i])) for i in order]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, default=ROOT / "public" / "data" / "pack.json")
    parser.add_argument("--out", type=Path, default=ROOT / "tests" / "fixtures" / "parity.json")
    args = parser.parse_args()
    pack = json.loads(args.pack.read_text(encoding="utf-8"))
    memory = PackMemory(pack)
    cases = []
    for state in showcase_decisions(pack):
        ranked = probabilities(pack, memory, state)
        actual = next(p for c, p in ranked if c == state["actual"]) if any(c == state["actual"] for c, _ in ranked) else None
        cases.append(
            {
                **state,
                "top": [[c, round(p, 12)] for c, p in ranked[:10]],
                "actualP": None if actual is None else round(actual, 12),
                "actualRank": next((i for i, (c, _) in enumerate(ranked) if c == state["actual"]), None),
            }
        )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"asOf": pack["asOf"], "cases": cases}, indent=0) + "\n", encoding="utf-8")
    hits = sum(1 for c in cases if c["actualRank"] is not None and c["actualRank"] < 5)
    print(
        f"{len(cases)} decisions, actual in top 5: {hits}, mean log loss "
        f"{-sum(math.log(c['actualP']) for c in cases if c['actualP']) / len(cases):.3f}"
    )


if __name__ == "__main__":
    main()
