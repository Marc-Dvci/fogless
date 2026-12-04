"""Forecast a team's next pick or ban from the champions still legal in a Fearless series.

The model is a conditional logit: every legal champion gets a score from a few interpretable
features and the scores are normalized over the legal set. Features are built only from games
played before the series (recency-weighted counts), plus what has already happened in the series:
earlier bans by the same team, the roles still open, and Fearless lockouts.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Protocol, cast

import numpy as np
from numpy.typing import NDArray
from scipy.optimize import minimize
from scipy.special import logsumexp

from pipeline.games import ORDER

ROLES = ("top", "jungle", "mid", "bot", "support")
HALF_LIFE = {"league": 28.0, "team": 75.0, "player": 120.0}
PICK_FEATURES = ("meta", "phase", "region", "team", "own_pool", "role_fit", "flex", "late_pool", "synergy", "answer")
BAN_FEATURES = (
    "meta",
    "phase",
    "region",
    "team",
    "enemy_pool",
    "enemy_role_fit",
    "reban",
    "late_pool",
    "enemy_synergy",
    "threat",
)


def day(text: str) -> int:
    return date.fromisoformat(text[:10]).toordinal()


class Decay:
    """Counts that halve every `half_life` days, read at any later day."""

    def __init__(self, half_life: float) -> None:
        self.rate = math.log(2) / half_life
        self.values: dict[Any, float] = defaultdict(float)
        self.stamp: dict[Any, int] = {}

    def add(self, key: Any, today: int, amount: float = 1.0) -> None:
        self.values[key] = self.get(key, today) + amount
        self.stamp[key] = today

    def get(self, key: Any, today: int) -> float:
        if key not in self.stamp:
            return 0.0
        return self.values[key] * math.exp(-self.rate * max(0, today - self.stamp[key]))


@dataclass
class Memory:
    """Everything the model knows before a series starts."""

    league: Decay = field(default_factory=lambda: Decay(HALF_LIFE["league"]))
    team: Decay = field(default_factory=lambda: Decay(HALF_LIFE["team"]))
    player: Decay = field(default_factory=lambda: Decay(HALF_LIFE["player"]))
    region: Decay = field(default_factory=lambda: Decay(HALF_LIFE["league"]))
    pairs: Decay = field(default_factory=lambda: Decay(HALF_LIFE["team"]))
    roster: dict[str, dict[str, str]] = field(default_factory=dict)
    region_of: dict[str, str] = field(default_factory=dict)

    def learn(self, game: dict[str, Any]) -> None:
        today = day(game["date"])
        region = region_of(game)
        self.league.add(("games",), today)
        self.region.add((region, "games"), today)
        for team in game["teams"]:
            self.team.add((team, "games"), today)
            self.region_of[team] = region
        for index, action in enumerate(game["draft"]):
            kind = action["type"]
            phase = "1" if index < 12 else "2"
            self.region.add((region, kind, action["champion"]), today)
            self.league.add((kind, action["champion"]), today)
            self.league.add((kind + phase, action["champion"]), today)
            self.team.add((action["team"], kind, action["champion"]), today)
        picks = {
            team: [a["champion"] for a in game["draft"] if a["type"] == "pick" and a["team"] == team] for team in game["teams"]
        }
        for team, mine in picks.items():
            theirs = picks.get(game["opponent"].get(team) or "", [])
            for champion in mine:
                self.pairs.add(("one", champion), today)
                for other in mine:
                    if other != champion:
                        self.pairs.add(("with", champion, other), today)
                for other in theirs:
                    self.pairs.add(("into", champion, other), today)
        for player, role in game["roles"].items():
            team = game["team_of"][player]
            champion = game["champion_of"][player]
            self.player.add((player, champion), today)
            self.player.add((player, "games"), today)
            self.roster.setdefault(team, {})[role] = player


class Lookup(Protocol):
    def get(self, key: Any, today: int, /) -> float: ...


class MemoryLike(Protocol):
    """What the features read: the training memory and the shipped pack both provide it."""

    @property
    def league(self) -> Lookup: ...
    @property
    def team(self) -> Lookup: ...
    @property
    def player(self) -> Lookup: ...
    @property
    def region(self) -> Lookup: ...
    @property
    def pairs(self) -> Lookup: ...

    roster: dict[str, dict[str, str]]
    region_of: dict[str, str]


def region_of(game: dict[str, Any]) -> str:
    """League name from the event, such as LCS, LEC, LCK or LTA North."""
    return str(game.get("event", "")).split(" - ")[0]


def open_roles(picks: Sequence[str], priors: dict[str, dict[str, float]]) -> list[float]:
    """Probability that each role is still open after `picks`, over role assignments."""
    assignments: list[tuple[frozenset[str], float]] = [(frozenset(), 1.0)]
    for champion in picks:
        options = priors.get(champion) or {role: 0.2 for role in ROLES}
        grown: dict[frozenset[str], float] = defaultdict(float)
        for taken, weight in assignments:
            for role, share in options.items():
                if role not in taken and share > 0.02:
                    grown[taken | {role}] += weight * share
        assignments = list(grown.items()) or assignments
    total = sum(w for _, w in assignments) or 1.0
    return [sum(w for taken, w in assignments if role not in taken) / total for role in ROLES]


def features(
    kind: str,
    index: int,
    team: str,
    enemy: str,
    today: int,
    number: int,
    candidates: Sequence[str],
    own_picks: Sequence[str],
    enemy_picks: Sequence[str],
    series_bans: dict[str, int],
    memory: MemoryLike,
    priors: dict[str, dict[str, float]],
) -> NDArray[Any]:
    """Feature matrix (candidates x features) for one draft decision."""
    phase = "1" if index < 12 else "2"
    league_games = max(memory.league.get(("games",), today), 1.0)
    team_games = max(memory.team.get((team, "games"), today), 1.0)
    region = memory.region_of.get(team, "")
    region_games = memory.region.get((region, "games"), today)
    late = 1.0 if number >= 3 else 0.0
    own_open = open_roles(own_picks, priors)
    enemy_open = open_roles(enemy_picks, priors)
    own_roster = memory.roster.get(team, {})
    enemy_roster = memory.roster.get(enemy, {})
    rows = []
    for champion in candidates:
        share = priors.get(champion, {})
        meta_rate = (memory.league.get((kind, champion), today) + 0.2) / league_games
        phase_rate = (memory.league.get((kind + phase, champion), today) + 0.1) / league_games
        region_rate = (memory.region.get((region, kind, champion), today) + 8.0 * meta_rate) / (region_games + 8.0)
        team_rate = (memory.team.get((team, kind, champion), today) + 4.0 * region_rate) / (team_games + 4.0)
        own_fit = sum(share.get(role, 0.0) * own_open[i] for i, role in enumerate(ROLES))
        enemy_fit = sum(share.get(role, 0.0) * enemy_open[i] for i, role in enumerate(ROLES))
        own_pool = max(
            (
                memory.player.get((own_roster[r], champion), today) * share.get(r, 0.0) * own_open[i]
                for i, r in enumerate(ROLES)
                if r in own_roster
            ),
            default=0.0,
        )
        enemy_pool = max(
            (
                memory.player.get((enemy_roster[r], champion), today) * share.get(r, 0.0) * enemy_open[i]
                for i, r in enumerate(ROLES)
                if r in enemy_roster
            ),
            default=0.0,
        )
        flex = sum(1 for value in share.values() if value >= 0.15)
        if kind == "pick":
            rows.append(
                [
                    math.log(meta_rate),
                    math.log(phase_rate / meta_rate),
                    math.log(region_rate / meta_rate),
                    math.log(team_rate / region_rate),
                    math.log1p(own_pool),
                    math.log(0.05 + own_fit),
                    float(flex > 1),
                    late * math.log1p(own_pool),
                    pair_lift(memory, "with", champion, own_picks, today),
                    pair_lift(memory, "into", champion, enemy_picks, today),
                ]
            )
        else:
            rows.append(
                [
                    math.log(meta_rate),
                    math.log(phase_rate / meta_rate),
                    math.log(region_rate / meta_rate),
                    math.log(team_rate / region_rate),
                    math.log1p(enemy_pool),
                    math.log(0.05 + enemy_fit),
                    float(series_bans.get(champion, 0)),
                    late * math.log1p(enemy_pool),
                    pair_lift(memory, "with", champion, enemy_picks, today),
                    pair_lift(memory, "into", champion, own_picks, today),
                ]
            )
    return np.asarray(rows, dtype=float)


def pair_lift(memory: MemoryLike, relation: str, champion: str, others: Sequence[str], today: int) -> float:
    """Strongest log lift of picking `champion` alongside (`with`) or against (`into`) `others`."""
    one = memory.pairs.get(("one", champion), today)
    best = 0.0
    for other in others:
        joint = memory.pairs.get((relation, champion, other), today)
        base = memory.pairs.get(("one", other), today)
        expected = (one + 0.5) * (base + 0.5) / max(memory.league.get(("games",), today) * 2.0, 1.0)
        best = max(best, math.log((joint + 0.5) / (expected + 0.5)))
    return best


@dataclass
class Decision:
    kind: str
    game_id: str
    series_id: str
    number: int
    index: int
    team: str
    x: NDArray[Any]
    chosen: int
    candidates: list[str]


def decisions(
    games: Sequence[dict[str, Any]],
    catalog: Sequence[str],
    priors: dict[str, dict[str, float]],
    keep: Iterable[str] | None = None,
) -> tuple[list[Decision], Memory]:
    """Walk games in date order and emit one decision per draft action of standard drafts.

    Memory learns from a series only once the whole series has been emitted, so no decision
    sees its own series' later games. `keep` limits emission to some series ids; every game
    is still learned.
    """
    wanted = set(keep) if keep is not None else None
    memory = Memory()
    out: list[Decision] = []
    by_series: dict[str, list[dict[str, Any]]] = defaultdict(list)
    order: list[str] = []
    for game in games:
        if game["series_id"] not in by_series:
            order.append(game["series_id"])
        by_series[game["series_id"]].append(game)
    for series_id in order:
        series = sorted(by_series[series_id], key=lambda g: g["number"])
        if wanted is None or series_id in wanted:
            for game in series:
                out.extend(game_decisions(game, catalog, priors, memory))
        for game in series:
            memory.learn(game)
    return out, memory


def game_decisions(
    game: dict[str, Any], catalog: Sequence[str], priors: dict[str, dict[str, float]], memory: Memory
) -> list[Decision]:
    if not game["standard"] or len(game["teams"]) != 2:
        return []
    today = day(game["date"])
    taken = set(game["lockouts"])
    picks: dict[str, list[str]] = {team: [] for team in game["teams"]}
    series_bans = game.get("series_bans", {})
    rows = []
    for index, action in enumerate(game["draft"]):
        team = action["team"]
        enemy = game["opponent"][team]
        candidates = [c for c in catalog if c not in taken]
        if action["champion"] in candidates:
            x = features(
                action["type"],
                index,
                team,
                enemy,
                today,
                game["number"],
                candidates,
                picks[team],
                picks[enemy],
                series_bans.get(team, {}),
                memory,
                priors,
            )
            rows.append(
                Decision(
                    action["type"],
                    game["game_id"],
                    game["series_id"],
                    game["number"],
                    index,
                    team,
                    x,
                    candidates.index(action["champion"]),
                    candidates,
                )
            )
        taken.add(action["champion"])
        if action["type"] == "pick":
            picks[team].append(action["champion"])
    return rows


def attach_series_bans(games: Sequence[dict[str, Any]]) -> None:
    """Record, for each game, the bans each team made earlier in the same series."""
    by_series: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for game in games:
        by_series[game["series_id"]].append(game)
    for series in by_series.values():
        seen: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        for game in sorted(series, key=lambda g: g["number"]):
            game["series_bans"] = {team: dict(bans) for team, bans in seen.items()}
            for action in game["draft"]:
                if action["type"] == "ban":
                    seen[action["team"]][action["champion"]] += 1


def negative_log_likelihood(weights: NDArray[Any], rows: Sequence[Decision], l2: float) -> tuple[float, NDArray[Any]]:
    total = 0.0
    grad = np.zeros_like(weights)
    for row in rows:
        scores = row.x @ weights
        norm = cast(np.float64, cast(Any, logsumexp(scores)))
        probs = np.exp(scores - norm)
        total += norm - scores[row.chosen]
        grad += probs @ row.x - row.x[row.chosen]
    n = max(len(rows), 1)
    return total / n + l2 * float(weights @ weights), grad / n + 2 * l2 * weights


def fit(rows: Sequence[Decision], width: int, l2: float = 1e-3) -> NDArray[Any]:
    start = np.zeros(width)
    start[0] = 1.0
    result = minimize(negative_log_likelihood, start, args=(rows, l2), jac=True, method="L-BFGS-B")
    return np.asarray(result.x)


def score(rows: Sequence[Decision], weights: NDArray[Any] | None) -> dict[str, float]:
    """Log loss and top-k hit rates; `None` weights mean league presence only."""
    if not rows:
        return {"decisions": 0}
    loss = 0.0
    hits = {1: 0, 3: 0, 5: 0}
    for row in rows:
        scores = row.x[:, 0] if weights is None else row.x @ weights
        probs = np.exp(scores - logsumexp(scores))
        loss -= math.log(max(probs[row.chosen], 1e-12))
        rank = int((probs > probs[row.chosen]).sum())
        for k in hits:
            hits[k] += rank < k
    n = len(rows)
    return {"decisions": n, "log_loss": round(loss / n, 4), **{f"top{k}": round(v / n, 4) for k, v in hits.items()}}


def team_frequency(rows: Sequence[Decision]) -> list[Decision]:
    """The baseline that ranks by the team's own recency-weighted frequency, shrunk to the league."""
    return [
        Decision(
            r.kind,
            r.game_id,
            r.series_id,
            r.number,
            r.index,
            r.team,
            (r.x[:, :1] + r.x[:, 2:3] + r.x[:, 3:4]),
            r.chosen,
            r.candidates,
        )
        for r in rows
    ]


def slot_order() -> list[dict[str, str]]:
    return [{"kind": kind, "who": who} for kind, who in ORDER]
