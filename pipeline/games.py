"""Load cached game records and enrich them with roles, draft slots and series context."""

from __future__ import annotations

import gzip
import json
from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from pipeline.features import infer_roles

CACHE = Path(__file__).resolve().parents[1] / ".cache" / "grid" / "games.jsonl.gz"

# Hard Fearless 2026 draft order, written for the first and second drafter (F, S).
ORDER: tuple[tuple[str, str], ...] = (
    ("ban", "F"),
    ("ban", "S"),
    ("ban", "F"),
    ("ban", "S"),
    ("ban", "F"),
    ("ban", "S"),
    ("pick", "F"),
    ("pick", "S"),
    ("pick", "S"),
    ("pick", "F"),
    ("pick", "F"),
    ("pick", "S"),
    ("ban", "S"),
    ("ban", "F"),
    ("ban", "S"),
    ("ban", "F"),
    ("pick", "S"),
    ("pick", "F"),
    ("pick", "F"),
    ("pick", "S"),
)


def slot_label(index: int) -> str:
    """Name a draft slot the way coaches do: first or second drafter, action and rotation."""
    kind, who = ORDER[index]
    same = [i for i, (k, w) in enumerate(ORDER) if k == kind and w == who]
    return f"{who}{'B' if kind == 'ban' else 'P'}{same.index(index) + 1}"


def draft_is_standard(draft: list[dict[str, Any]]) -> bool:
    """Whether 20 recorded actions follow the tournament order for two teams."""
    if len(draft) != 20:
        return False
    first = draft[0]["team"]
    for action, (kind, who) in zip(draft, ORDER, strict=True):
        if action["type"] != kind or (action["team"] == first) != (who == "F"):
            return False
    return True


def load(path: Path = CACHE) -> list[dict[str, Any]]:
    """Read the cache, add roles and series context, and sort by date then game number."""
    with gzip.open(path, "rt", encoding="utf-8") as handle:
        games = [json.loads(line) for line in handle]
    for game in games:
        enrich(game)
    games.sort(key=lambda g: (g["date"], g["series_id"], g["number"]))
    attach_series(games)
    return games


def enrich(game: dict[str, Any]) -> None:
    roles = infer_roles(game)
    game["roles"] = roles
    game["champion_of"] = {row["player"]: row["champion"] for row in game["roster"]}
    game["team_of"] = {row["player"]: row["team"] for row in game["roster"]}
    game["standard"] = draft_is_standard(game["draft"])
    game["first"] = game["draft"][0]["team"] if game["draft"] else None
    teams = sorted({row["team"] for row in game["roster"]})
    game["teams"] = teams
    game["opponent"] = {t: next((o for o in teams if o != t), None) for t in teams}


def attach_series(games: list[dict[str, Any]]) -> None:
    """Give each game the champions picked earlier in its series (the Fearless lockouts)."""
    by_series: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for game in games:
        by_series[game["series_id"]].append(game)
    for series in by_series.values():
        series.sort(key=lambda g: g["number"])
        burned: list[str] = []
        for game in series:
            game["lockouts"] = list(burned)
            burned.extend(a["champion"] for a in game["draft"] if a["type"] == "pick")
        best_of = 5 if len(series) >= 4 else 3
        for game in series:
            game["best_of"] = best_of


def role_priors(games: Iterable[dict[str, Any]]) -> dict[str, dict[str, float]]:
    """Share of each champion's games played in each role."""
    counts: dict[str, Counter[str]] = defaultdict(Counter)
    for game in games:
        for player, role in game["roles"].items():
            champion = game["champion_of"].get(player)
            if champion:
                counts[champion][role] += 1
    return {champion: {role: round(n / sum(c.values()), 4) for role, n in c.items()} for champion, c in counts.items()}
