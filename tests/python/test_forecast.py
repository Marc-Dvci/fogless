import math

import numpy as np
import pytest
from conftest import BLUE, RED, make_game

from pipeline.forecast import (
    BAN_FEATURES,
    PICK_FEATURES,
    Decay,
    Decision,
    Memory,
    attach_series_bans,
    day,
    decisions,
    features,
    fit,
    open_roles,
    pair_lift,
    region_of,
    score,
)
from pipeline.games import ORDER, enrich

PRIORS = {"Jungler": {"jungle": 1.0}, "Flex": {"top": 0.5, "mid": 0.5}, "Carry": {"bot": 1.0}}


def test_decay_halves_every_half_life() -> None:
    decay = Decay(10.0)
    decay.add("k", 0, 8.0)
    assert decay.get("k", 10) == pytest.approx(4.0)
    assert decay.get("k", 20) == pytest.approx(2.0)
    assert decay.get("missing", 5) == 0.0


def test_open_roles_closes_the_role_a_pure_champion_takes() -> None:
    open_after = dict(zip(("top", "jungle", "mid", "bot", "support"), open_roles(["Jungler"], PRIORS), strict=True))
    assert open_after["jungle"] == 0.0
    assert open_after["top"] == 1.0


def test_open_roles_splits_a_flex_pick_between_its_roles() -> None:
    open_after = dict(zip(("top", "jungle", "mid", "bot", "support"), open_roles(["Flex"], PRIORS), strict=True))
    assert open_after["top"] == pytest.approx(0.5)
    assert open_after["mid"] == pytest.approx(0.5)
    assert open_after["support"] == 1.0


def test_region_comes_from_the_event_name() -> None:
    assert region_of({"event": "LTA North - Split 2 2025"}) == "LTA North"


def test_pair_lift_rewards_champions_drafted_together() -> None:
    memory = Memory()
    for today in range(10):
        memory.pairs.add(("one", "A"), today)
        memory.pairs.add(("one", "B"), today)
        memory.pairs.add(("one", "C"), today)
        memory.pairs.add(("with", "A", "B"), today)
        memory.league.add(("games",), today)
    together = pair_lift(memory, "with", "A", ["B"], 10)
    apart = pair_lift(memory, "with", "A", ["C"], 10)
    assert together > 0.3
    assert apart == 0.0
    assert pair_lift(memory, "with", "A", [], 10) == 0.0


def test_feature_rows_have_one_column_per_named_feature() -> None:
    memory = Memory()
    for kind, names in (("pick", PICK_FEATURES), ("ban", BAN_FEATURES)):
        x = features(kind, 0, BLUE, RED, 0, 1, ["Jungler", "Flex"], [], [], {}, memory, PRIORS)
        assert x.shape == (2, len(names))
        assert np.isfinite(x).all()


def test_a_repeated_ban_is_a_feature_of_later_games() -> None:
    memory = Memory()
    x = features("ban", 0, BLUE, RED, 0, 2, ["Jungler", "Flex"], [], [], {"Flex": 2}, memory, PRIORS)
    assert x[1][BAN_FEATURES.index("reban")] == 2.0
    assert x[0][BAN_FEATURES.index("reban")] == 0.0


def series_games(champions: list[list[str]]) -> list[dict]:
    games = []
    for number, picks in enumerate(champions, start=1):
        draft, used = [], iter(picks)
        for i, (kind, who) in enumerate(ORDER):
            draft.append(
                {
                    "seq": i + 1,
                    "type": kind,
                    "team": BLUE if who == "F" else RED,
                    "champion": next(used) if kind == "pick" else f"Ban{number}-{i}",
                }
            )
        game = make_game(game_id=f"g{number}", number=number, draft=draft, lockouts=[])
        enrich(game)
        games.append(game)
    return games


def test_decisions_never_learn_their_own_series_first() -> None:
    games = series_games([[f"P{i}" for i in range(10)]])
    attach_series_bans(games)
    catalog = sorted({a["champion"] for g in games for a in g["draft"]})
    rows, memory = decisions(games, catalog, {})
    assert len(rows) == 20
    team = PICK_FEATURES.index("team")
    for row in rows:
        if row.kind == "pick":
            assert np.allclose(row.x[:, team], row.x[0, team]), "no team history may exist before the series"
    assert memory.league.get(("games",), day("2026-03-01")) == pytest.approx(1.0)


def test_fit_recovers_a_strong_preference_and_scores_it() -> None:
    rng = np.random.default_rng(3)
    rows = []
    for _ in range(300):
        x = rng.normal(size=(6, 2))
        p = np.exp(x @ np.array([2.0, 0.0]))
        rows.append(Decision("pick", "g", "s", 1, 0, BLUE, x, int(rng.choice(6, p=p / p.sum())), list("abcdef")))
    weights = fit(rows, 2)
    assert weights[0] == pytest.approx(2.0, abs=0.4)
    assert abs(weights[1]) < 0.4
    report = score(rows, weights)
    assert report["top5"] >= report["top3"] >= report["top1"]
    assert report["log_loss"] < math.log(6)
