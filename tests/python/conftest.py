"""Small hand-built games in the shape of the cached records, for the pipeline's pure functions."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

BLUE, RED = "100", "200"
# Lane anchors in GRID map units for each role, per side.
SPOTS = {
    BLUE: {
        "top": (1_000, 9_000),
        "jungle": (3_800, 7_900),
        "mid": (6_500, 6_600),
        "bot": (9_000, 1_000),
        "support": (9_200, 1_200),
    },
    RED: {
        "top": (6_000, 14_000),
        "jungle": (11_000, 7_000),
        "mid": (8_400, 8_300),
        "bot": (14_000, 6_000),
        "support": (13_800, 6_200),
    },
}
ROLE_IDS = {"top": "1", "jungle": "2", "mid": "3", "bot": "4", "support": "5"}


def player_id(team: str, role: str) -> str:
    return f"{team}{ROLE_IDS[role]}"


def make_game(**overrides: Any) -> dict[str, Any]:
    """A game where every player stands in their lane from 0:00 to 15:00, bot out-earns support."""
    snapshots = []
    for t in range(0, 905, 5):
        positions = {}
        for team, spots in SPOTS.items():
            for role, (x, y) in spots.items():
                worth = 500 + t * (8 if role == "bot" else 4)
                positions[player_id(team, role)] = [x, y, worth]
        snapshots.append({"t": t, "p": positions})
    roster = [
        {
            "player": player_id(team, role),
            "name": f"{team}-{role}",
            "team": team,
            "side": "blue" if team == BLUE else "red",
            "champion": f"Champ{team}{role}",
        }
        for team in (BLUE, RED)
        for role in SPOTS[team]
    ]
    game: dict[str, Any] = {
        "game_id": "g1",
        "series_id": "s1",
        "sequence": 1,
        "number": 1,
        "date": "2026-03-01",
        "event": "LCS - Split 1 2026",
        "draft": [],
        "sides": {BLUE: "blue", RED: "red"},
        "names": {BLUE: "Blue Team", RED: "Red Team"},
        "players": {},
        "snapshots": snapshots,
        "kills": [],
        "levels": [],
        "objectives": [],
        "winner": BLUE,
        "duration": 1800,
        "roster": roster,
    }
    game.update(overrides)
    return game


@pytest.fixture
def game() -> dict[str, Any]:
    return make_game()
