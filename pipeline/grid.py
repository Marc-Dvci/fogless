"""Stream GRID League of Legends series feeds into compact per-game records.

One pass over a series file keeps, for every game: the ordered draft, the players and their
champions, positions and net worth of all ten players every five seconds up to 15:00, kills,
level-ups, objectives and the winner. The records are cached locally and never committed.
"""

from __future__ import annotations

import csv
import io
import os
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import zstandard

try:
    import orjson

    def loads(line: str | bytes) -> Any:
        return orjson.loads(line)
except ImportError:  # pragma: no cover - the standard parser is a slower equivalent
    import json

    def loads(line: str | bytes) -> Any:
        return json.loads(line)


SNAPSHOT_STEP = 5
SNAPSHOT_END = 900
OBJECTIVE_TYPES = (
    "slayDragon",
    "slayVoidGrub",
    "slayRiftHerald",
    "slayBaron",
    "slayAtakhan",
    "slayRiftScuttlerTop",
    "slayRiftScuttlerBot",
    "destroyTower",
)


def data_dir() -> Path:
    """Locate the hackathon data clone: STL_DATA_DIR or a sibling folder."""
    configured = os.environ.get("STL_DATA_DIR")
    if configured:
        return Path(configured)
    here = Path(__file__).resolve().parents[1]
    for name in ("stl-hackathon-2026-grid-starter", "stl-grid-starter"):
        candidate = here.parent / name
        if candidate.exists():
            return candidate
    raise FileNotFoundError("Set STL_DATA_DIR to the GRID starter clone.")


@dataclass
class GameRecord:
    game_id: str
    series_id: str
    sequence: int
    draft: list[dict[str, Any]] = field(default_factory=list)
    sides: dict[str, str] = field(default_factory=dict)
    names: dict[str, str] = field(default_factory=dict)
    players: dict[str, dict[str, Any]] = field(default_factory=dict)
    snapshots: list[dict[str, Any]] = field(default_factory=list)
    kills: list[dict[str, Any]] = field(default_factory=list)
    levels: list[dict[str, Any]] = field(default_factory=list)
    objectives: list[dict[str, Any]] = field(default_factory=list)
    winner: str | None = None
    duration: int = 0

    def as_dict(self) -> dict[str, Any]:
        return {
            "game_id": self.game_id,
            "series_id": self.series_id,
            "sequence": self.sequence,
            "draft": self.draft,
            "sides": self.sides,
            "names": self.names,
            "players": self.players,
            "snapshots": self.snapshots,
            "kills": self.kills,
            "levels": self.levels,
            "objectives": self.objectives,
            "winner": self.winner,
            "duration": self.duration,
        }


class _GameBuilder:
    def __init__(self, game_id: str, series_id: str, sequence: int) -> None:
        self.record = GameRecord(game_id, series_id, sequence)
        self.state: dict[str, dict[str, Any]] = {}
        self.clock = 0
        self.next_snapshot = 0

    def merge(self, game: dict[str, Any]) -> None:
        clock = (game.get("clock") or {}).get("currentSeconds")
        if isinstance(clock, (int, float)):
            self._advance(int(clock))
        for team in game.get("teams") or []:
            team_id = str(team.get("id"))
            if team.get("side") in ("blue", "red"):
                self.record.sides[team_id] = team["side"]
            for player in team.get("players") or []:
                pid = str(player.get("id"))
                entry = self.state.setdefault(pid, {"team": team_id})
                if player.get("name"):
                    entry["name"] = player["name"]
                position = player.get("position")
                if position and "x" in position:
                    entry["x"], entry["y"] = round(position["x"]), round(position["y"])
                if "netWorth" in player:
                    entry["nw"] = player["netWorth"]
                if "level" in player:
                    entry["lvl"] = player["level"]

    def _advance(self, clock: int) -> None:
        if clock < self.clock:
            return
        self.clock = clock
        while self.next_snapshot <= min(clock, SNAPSHOT_END):
            self.record.snapshots.append(
                {
                    "t": self.next_snapshot,
                    "p": {pid: [s.get("x"), s.get("y"), s.get("nw", 0)] for pid, s in self.state.items() if "x" in s},
                }
            )
            self.next_snapshot += SNAPSHOT_STEP


def _actor_position(actor: dict[str, Any]) -> tuple[int | None, int | None]:
    state = actor.get("state") or {}
    position = (state.get("game") or {}).get("position") or {}
    if "x" in position:
        return round(position["x"]), round(position["y"])
    return None, None


def read_series(path: Path, series_id: str) -> list[GameRecord]:
    """Parse one series feed into game records, in play order."""
    builders: dict[str, _GameBuilder] = {}
    order: list[str] = []
    with zstandard.open(path, "rb") as raw, io.TextIOWrapper(raw, encoding="utf-8") as stream:
        for line in stream:
            envelope = loads(line)
            for event in envelope.get("events") or []:
                series_state = event.get("seriesState") or {}
                games = series_state.get("games") or []
                if not games:
                    continue
                current = games[-1]
                game_id = str(current.get("id"))
                if game_id not in builders:
                    builders[game_id] = _GameBuilder(game_id, series_id, int(current.get("sequenceNumber") or len(order) + 1))
                    order.append(game_id)
                builder = builders[game_id]
                builder.merge(current)
                _apply_event(builder, event)
    return [builders[game_id].record for game_id in order if builders[game_id].record.draft]


def _apply_event(builder: _GameBuilder, event: dict[str, Any]) -> None:
    kind: str = event.get("type", "")
    actor = event.get("actor") or {}
    target = event.get("target") or {}
    record = builder.record
    clock = builder.clock
    if kind in ("team-picked-character", "team-banned-character"):
        record.draft.append(
            {
                "seq": len(record.draft) + 1,
                "type": "pick" if "picked" in kind else "ban",
                "team": str(actor.get("id")),
                "champion": ((target.get("state") or {}).get("name") or target.get("id")),
            }
        )
        state = actor.get("state") or {}
        if state.get("name"):
            record.names[str(actor.get("id"))] = state["name"]
        if state.get("side") in ("blue", "red"):
            record.sides[str(actor.get("id"))] = state["side"]
    elif kind in ("team-!picked-character", "team-!banned-character"):
        wanted = "pick" if "picked" in kind else "ban"
        for index in range(len(record.draft) - 1, -1, -1):
            if record.draft[index]["type"] == wanted and record.draft[index]["team"] == str(actor.get("id")):
                del record.draft[index]
                break
        for index, action in enumerate(record.draft):
            action["seq"] = index + 1
    elif kind == "player-killed-player":
        x, y = _actor_position(actor)
        killer = actor.get("state") or {}
        victim = target.get("state") or {}
        victim_position = (victim.get("game") or {}).get("position") or {}
        record.kills.append(
            {
                "t": clock,
                "killer": str(actor.get("id")),
                "kteam": str(killer.get("teamId")),
                "victim": str(target.get("id")),
                "vteam": str(victim.get("teamId")),
                "x": x if victim_position.get("x") is None else round(victim_position["x"]),
                "y": y if victim_position.get("y") is None else round(victim_position["y"]),
            }
        )
    elif kind == "player-completed-increaseLevel":
        x, y = _actor_position(actor)
        state = actor.get("state") or {}
        level = (state.get("game") or {}).get("level")
        record.levels.append({"t": clock, "player": str(actor.get("id")), "level": level, "x": x, "y": y})
    elif kind.startswith("player-completed-") and kind.removeprefix("player-completed-") in OBJECTIVE_TYPES:
        x, y = _actor_position(actor)
        state = actor.get("state") or {}
        record.objectives.append(
            {
                "t": clock,
                "type": kind.removeprefix("player-completed-"),
                "player": str(actor.get("id")),
                "team": str(state.get("teamId")),
                "x": x,
                "y": y,
            }
        )
    elif kind == "team-won-game":
        record.winner = str(actor.get("id"))
        record.duration = clock


def load_meta(root: Path) -> tuple[dict[str, dict[str, str]], dict[str, list[dict[str, str]]], dict[str, dict[str, str]]]:
    """Games, rosters by game and series index rows from the starter's CSV tables."""
    with open(root / "meta" / "games.csv", encoding="utf-8", newline="") as handle:
        games = {row["game_id"]: row for row in csv.DictReader(handle) if row["title"] == "lol"}
    rosters: dict[str, list[dict[str, str]]] = {}
    with open(root / "meta" / "rosters.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["title"] == "lol":
                rosters.setdefault(row["game_id"], []).append(row)
    with open(root / "lol" / "series.csv", encoding="utf-8", newline="") as handle:
        series = {row["series_id"]: row for row in csv.DictReader(handle)}
    return games, rosters, series


def iter_series(root: Path, only: Iterable[str] | None = None) -> Iterator[tuple[str, Path]]:
    """Yield (series_id, feed path) for every LoL series in the index."""
    wanted = set(only) if only else None
    with open(root / "lol" / "series.csv", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            if wanted is None or row["series_id"] in wanted:
                yield row["series_id"], root / row["file"]
