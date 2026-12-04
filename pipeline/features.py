"""Scouting features computed from one cached game record.

Every function here is a pure function of a game record, so each rule can be tested on a small
hand-built game. Roles come from where each player stands in the first eight minutes, and the
early-game facts are the ones an analyst notes while scrubbing the first fifteen minutes of a VOD.
"""

from __future__ import annotations

from collections import Counter
from typing import Any, cast

from pipeline.rift import half, lane_of, nearest_camp, own_half, zone

ROLES = ("top", "jungle", "mid", "bot", "support")
Game = dict[str, Any]


def snapshot_at(game: Game, t: int) -> dict[str, list[int | None]]:
    """Positions and net worth of every player at the last snapshot at or before t seconds."""
    best: dict[str, list[int | None]] = {}
    for snap in game["snapshots"]:
        if snap["t"] > t:
            break
        best = snap["p"]
    return best


def team_players(game: Game) -> dict[str, list[str]]:
    """Player ids by team id, from the roster."""
    teams: dict[str, list[str]] = {}
    for row in game["roster"]:
        teams.setdefault(row["team"], []).append(row["player"])
    return teams


def infer_roles(game: Game, start: int = 120, end: int = 480) -> dict[str, str]:
    """Assign one role per player from lane presence between `start` and `end` seconds.

    The jungler spends the most samples in jungle or river zones. Top and mid take the player
    with most samples in their lane. Of the two players left, the one with less net worth at
    10:00 is the support.
    """
    samples: dict[str, Counter[str]] = {}
    for snap in game["snapshots"]:
        if start <= snap["t"] <= end:
            for pid, (x, y, _nw) in snap["p"].items():
                if x is not None:
                    samples.setdefault(pid, Counter())[lane_of(zone(x, y))] += 1
    worth = {pid: cast(int, values[2]) for pid, values in snapshot_at(game, 600).items()}
    roles: dict[str, str] = {}
    for players in team_players(game).values():
        left = [pid for pid in players if pid in samples]
        if len(left) != 5:
            continue

        def share(who: str, area: str) -> float:
            total = sum(samples[who].values()) or 1
            return samples[who][area] / total

        jungler = max(left, key=lambda who: share(who, "jungle") + share(who, "river"))
        left.remove(jungler)
        top = max(left, key=lambda who: share(who, "top"))
        left.remove(top)
        mid = max(left, key=lambda who: share(who, "mid"))
        left.remove(mid)
        bot, support = sorted(left, key=lambda who: -worth.get(who, 0))
        roles.update({jungler: "jungle", top: "top", mid: "mid", bot: "bot", support: "support"})
    return roles


def jungle_opening(game: Game, jungler: str, side: str) -> dict[str, Any] | None:
    """Where a jungler started and where the first clear ended.

    The first level-up of a jungler lands on the first camp cleared, and the half of the map
    that camp sits in (top or bot side) is the start side. The position at 3:15 shows where the first clear ended:
    a lane (a gank or a cover), the river (scuttle), or still in the jungle.
    """
    levels = [row for row in game["levels"] if row["player"] == jungler and row["x"] is not None]
    if not levels:
        return None
    first = levels[0]
    if first["t"] > 150:
        return None
    camp, distance = nearest_camp(first["x"], first["y"])
    snap = snapshot_at(game, 195).get(jungler)
    snap_x = snap[0] if snap else None
    end_zone = zone(snap_x, cast(int, snap[1])) if snap and snap_x is not None else None
    early = [row for row in levels[:3]]
    return {
        "start_side": half(first["x"], first["y"]),
        "start_camp": camp.split(":", 1)[1] if distance < 1_400 else None,
        "invade": not own_half(side, first["x"], first["y"]),
        "end_zone": end_zone,
        "end_side": half(snap_x, cast(int, snap[1])) if snap and snap_x is not None else None,
        "path": [[row["t"], row["x"], row["y"]] for row in early],
    }


def first_scuttle(game: Game, team: str) -> str | None:
    """Which scuttle crab (top or bot) the team took first, if it took one before 4:30."""
    for row in game["objectives"]:
        if row["t"] > 270:
            break
        if row["team"] == team and row["type"].startswith("slayRiftScuttler"):
            return "top" if row["type"].endswith("Top") else "bot"
    return None


def early_kills(game: Game, team: str, roles: dict[str, str], until: int = 600) -> list[dict[str, Any]]:
    """Kills the team scored before `until`, with the lane they happened in."""
    rows = []
    for kill in game["kills"]:
        if kill["t"] > until or kill["kteam"] != team or kill["x"] is None:
            continue
        rows.append(
            {
                "t": kill["t"],
                "lane": lane_of(zone(kill["x"], kill["y"])),
                "half": half(kill["x"], kill["y"]),
                "by": roles.get(kill["killer"]),
                "victim": roles.get(kill["victim"]),
            }
        )
    return rows


def first_objective(game: Game) -> dict[str, Any] | None:
    """The first epic monster of the game (drake, grubs, herald, Atakhan) and who took it."""
    for row in game["objectives"]:
        if row["type"] in ("slayDragon", "slayVoidGrub", "slayRiftHerald", "slayAtakhan"):
            kind = {"slayDragon": "dragon", "slayVoidGrub": "grubs", "slayRiftHerald": "herald"}.get(row["type"], "atakhan")
            return {"type": kind, "team": row["team"], "t": row["t"]}
    return None


def gold_lead(game: Game, team: str, t: int) -> int | None:
    """Team net worth minus the opponent's at t seconds."""
    snap = snapshot_at(game, t)
    if not snap or game.get("duration", 0) and game["duration"] < t:
        return None
    teams = team_players(game)
    ours = sum(cast(int, snap[pid][2]) for pid in teams.get(team, []) if pid in snap)
    theirs = sum(cast(int, snap[pid][2]) for other, pids in teams.items() if other != team for pid in pids if pid in snap)
    return ours - theirs


def first_blood(game: Game) -> dict[str, Any] | None:
    """The first kill of the game: time, lane and the team that scored it."""
    for kill in game["kills"]:
        if kill["x"] is not None:
            return {"t": kill["t"], "team": kill["kteam"], "lane": lane_of(zone(kill["x"], kill["y"]))}
    return None
