"""The reader against a small feed written in GRID's envelope format during the test."""

import json
from pathlib import Path

import zstandard

from pipeline.grid import SNAPSHOT_STEP, read_series

BLUE, RED = "10", "20"


def team_state(team: str, side: str, players: dict[str, tuple[int, int, int]]) -> dict:
    return {
        "id": team,
        "side": side,
        "players": [
            {"id": pid, "name": f"p{pid}", "position": {"x": x, "y": y}, "netWorth": nw} for pid, (x, y, nw) in players.items()
        ],
    }


def envelope(game: str, clock: int, event: dict, teams: list[dict] | None = None) -> dict:
    state = {"id": game, "sequenceNumber": 1, "clock": {"currentSeconds": clock}, "teams": teams or []}
    return {"occurredAt": "2026-01-01T00:00:00Z", "events": [{**event, "seriesState": {"games": [state]}}]}


def draft_event(kind: str, team: str, side: str, champion: str) -> dict:
    return {
        "type": f"team-{kind}-character",
        "actor": {"id": team, "state": {"name": f"Team {team}", "side": side}},
        "target": {"id": champion.lower(), "state": {"name": champion}},
    }


def player_event(kind: str, pid: str, team: str, x: int, y: int, target: dict | None = None) -> dict:
    return {
        "type": kind,
        "actor": {"id": pid, "state": {"teamId": team, "game": {"position": {"x": x, "y": y}}}},
        "target": target or {},
    }


def write_feed(path: Path, lines: list[dict]) -> Path:
    with zstandard.open(path, "wt", encoding="utf-8") as handle:
        for line in lines:
            handle.write(json.dumps(line) + "\n")
    return path


def test_reader_keeps_order_reversals_positions_and_events(tmp_path: Path) -> None:
    positions = {"1": (2_300, 8_400, 500), "2": (11_000, 7_000, 520)}
    lines = [
        envelope("g", 0, draft_event("banned", RED, "red", "Azir")),
        envelope("g", 0, draft_event("banned", BLUE, "blue", "Orianna")),
        envelope("g", 0, draft_event("picked", RED, "red", "Ezreal")),
        envelope("g", 0, {"type": "team-!picked-character", "actor": {"id": RED}, "target": {}}),
        envelope("g", 0, draft_event("picked", RED, "red", "Jhin")),
        envelope(
            "g",
            76,
            player_event("player-completed-increaseLevel", "1", BLUE, 2_300, 8_400),
            [team_state(BLUE, "blue", {"1": positions["1"]}), team_state(RED, "red", {"2": positions["2"]})],
        ),
        envelope("g", 195, player_event("player-completed-slayRiftScuttlerBot", "2", RED, 10_400, 4_300)),
        envelope(
            "g",
            250,
            player_event(
                "player-killed-player",
                "2",
                RED,
                1_000,
                9_000,
                {"id": "1", "state": {"teamId": BLUE, "game": {"position": {"x": 1_100, "y": 9_100}}}},
            ),
        ),
        envelope("g", 1_800, {"type": "team-won-game", "actor": {"id": BLUE}, "target": {}}),
    ]
    games = read_series(write_feed(tmp_path / "events.jsonl.zst", lines), "s")
    assert len(games) == 1
    game = games[0]
    assert [(a["type"], a["team"], a["champion"]) for a in game.draft] == [
        ("ban", RED, "Azir"),
        ("ban", BLUE, "Orianna"),
        ("pick", RED, "Jhin"),
    ]
    assert [a["seq"] for a in game.draft] == [1, 2, 3]
    assert game.sides == {RED: "red", BLUE: "blue"}
    assert game.levels == [{"t": 76, "player": "1", "level": None, "x": 2_300, "y": 8_400}]
    assert game.objectives[0]["type"] == "slayRiftScuttlerBot" and game.objectives[0]["team"] == RED
    assert game.kills == [{"t": 250, "killer": "2", "kteam": RED, "victim": "1", "vteam": BLUE, "x": 1_100, "y": 9_100}]
    assert game.winner == BLUE and game.duration == 1_800
    times = [s["t"] for s in game.snapshots]
    assert times == list(range(0, 901, SNAPSHOT_STEP))
    at_80 = next(s for s in game.snapshots if s["t"] == 80)
    assert at_80["p"]["1"] == [2_300, 8_400, 500]


def test_a_game_with_no_draft_is_dropped(tmp_path: Path) -> None:
    lines = [envelope("g", 10, {"type": "game-started-gameClock", "actor": {}, "target": {}})]
    assert read_series(write_feed(tmp_path / "empty.jsonl.zst", lines), "s") == []
