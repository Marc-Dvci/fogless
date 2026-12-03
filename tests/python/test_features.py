from conftest import BLUE, RED, make_game, player_id

from pipeline.features import (
    early_kills,
    first_blood,
    first_objective,
    first_scuttle,
    gold_lead,
    infer_roles,
    jungle_opening,
    snapshot_at,
    team_players,
)


def test_roles_come_from_lane_presence_and_net_worth(game) -> None:
    roles = infer_roles(game)
    for team in (BLUE, RED):
        for role in ("top", "jungle", "mid", "bot", "support"):
            assert roles[player_id(team, role)] == role


def test_a_team_without_five_tracked_players_gets_no_roles() -> None:
    game = make_game()
    for snap in game["snapshots"]:
        snap["p"].pop(player_id(RED, "mid"))
    roles = infer_roles(game)
    assert all(not pid.startswith(RED) for pid in roles)
    assert len(roles) == 5


def test_snapshot_at_returns_the_last_snapshot_not_after_t(game) -> None:
    assert snapshot_at(game, 7)[player_id(BLUE, "bot")][2] == 500 + 5 * 8
    assert snapshot_at(game, -1) == {}


def test_jungle_opening_reads_the_first_level_up() -> None:
    jungler = player_id(BLUE, "jungle")
    game = make_game(
        levels=[
            {"t": 76, "player": jungler, "level": None, "x": 2_300, "y": 8_450},
            {"t": 110, "player": jungler, "level": None, "x": 3_800, "y": 6_500},
        ]
    )
    opening = jungle_opening(game, jungler, "blue")
    assert opening["start_side"] == "top"
    assert opening["start_camp"] == "gromp"
    assert opening["invade"] is False
    assert len(opening["path"]) == 2


def test_a_first_level_up_in_enemy_jungle_is_an_invade() -> None:
    jungler = player_id(BLUE, "jungle")
    game = make_game(levels=[{"t": 80, "player": jungler, "level": None, "x": 7_100, "y": 10_900}])
    assert jungle_opening(game, jungler, "blue")["invade"] is True


def test_no_level_up_before_2_30_means_no_opening() -> None:
    jungler = player_id(BLUE, "jungle")
    game = make_game(levels=[{"t": 200, "player": jungler, "level": None, "x": 2_300, "y": 8_450}])
    assert jungle_opening(game, jungler, "blue") is None
    assert jungle_opening(make_game(), jungler, "blue") is None


def test_first_scuttle_names_the_river_side_and_ignores_late_ones() -> None:
    game = make_game(
        objectives=[
            {"t": 200, "type": "slayRiftScuttlerBot", "player": "x", "team": BLUE, "x": 0, "y": 0},
            {"t": 300, "type": "slayRiftScuttlerTop", "player": "x", "team": RED, "x": 0, "y": 0},
        ]
    )
    assert first_scuttle(game, BLUE) == "bot"
    assert first_scuttle(game, RED) is None


def test_first_objective_is_the_first_epic_monster() -> None:
    game = make_game(
        objectives=[
            {"t": 190, "type": "slayRiftScuttlerTop", "player": "x", "team": BLUE, "x": 0, "y": 0},
            {"t": 420, "type": "slayVoidGrub", "player": "x", "team": RED, "x": 0, "y": 0},
            {"t": 430, "type": "slayDragon", "player": "x", "team": BLUE, "x": 0, "y": 0},
        ]
    )
    assert first_objective(game) == {"type": "grubs", "team": RED, "t": 420}
    assert first_objective(make_game()) is None


def test_gold_lead_compares_team_net_worth() -> None:
    game = make_game()
    assert gold_lead(game, BLUE, 600) == 0
    for snap in game["snapshots"]:
        snap["p"][player_id(BLUE, "mid")][2] += 300
    assert gold_lead(game, BLUE, 600) == 300
    assert gold_lead(game, RED, 600) == -300


def test_gold_lead_is_missing_after_the_game_ended() -> None:
    assert gold_lead(make_game(duration=500), BLUE, 600) is None


def test_first_blood_and_early_kills_carry_the_lane() -> None:
    kills = [
        {
            "t": 250,
            "killer": player_id(RED, "jungle"),
            "kteam": RED,
            "victim": player_id(BLUE, "top"),
            "vteam": BLUE,
            "x": 1_000,
            "y": 9_000,
        },
        {
            "t": 700,
            "killer": player_id(BLUE, "mid"),
            "kteam": BLUE,
            "victim": player_id(RED, "mid"),
            "vteam": RED,
            "x": 7_000,
            "y": 7_100,
        },
    ]
    game = make_game(kills=kills)
    assert first_blood(game) == {"t": 250, "team": RED, "lane": "top"}
    roles = infer_roles(game)
    assert early_kills(game, RED, roles) == [{"t": 250, "lane": "top", "half": "top", "by": "jungle", "victim": "top"}]
    assert early_kills(game, BLUE, roles) == []


def test_team_players_groups_the_roster(game) -> None:
    teams = team_players(game)
    assert sorted(teams) == [BLUE, RED]
    assert len(teams[BLUE]) == 5
