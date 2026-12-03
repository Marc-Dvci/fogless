from conftest import BLUE, RED, make_game

from pipeline.games import ORDER, attach_series, draft_is_standard, enrich, role_priors, slot_label


def tournament_draft(first: str, second: str) -> list[dict]:
    return [
        {"seq": i + 1, "type": kind, "team": first if who == "F" else second, "champion": f"C{i}"}
        for i, (kind, who) in enumerate(ORDER)
    ]


def test_the_tournament_order_is_standard_for_either_first_drafter() -> None:
    assert draft_is_standard(tournament_draft(BLUE, RED))
    assert draft_is_standard(tournament_draft(RED, BLUE))


def test_a_missing_or_swapped_action_is_not_standard() -> None:
    draft = tournament_draft(BLUE, RED)
    assert not draft_is_standard(draft[:19])
    swapped = [dict(a) for a in draft]
    swapped[6]["team"] = RED
    assert not draft_is_standard(swapped)


def test_slot_labels_follow_the_drafter_and_rotation() -> None:
    assert [slot_label(i) for i in (0, 1, 6, 7, 8, 12, 19)] == ["FB1", "SB1", "FP1", "SP1", "SP2", "SB4", "SP5"]


def test_lockouts_hold_every_pick_of_earlier_games_in_the_series() -> None:
    games = []
    for number in (1, 2, 3):
        draft = tournament_draft(BLUE, RED)
        for action in draft:
            action["champion"] = f"G{number}-{action['champion']}"
        games.append(make_game(game_id=f"g{number}", number=number, draft=draft))
    attach_series(games)
    assert games[0]["lockouts"] == []
    assert len(games[1]["lockouts"]) == 10
    assert len(games[2]["lockouts"]) == 20
    assert all(champion.startswith(("G1", "G2")) for champion in games[2]["lockouts"])
    assert games[0]["best_of"] == 3


def test_enrich_names_first_drafter_and_opponents() -> None:
    game = make_game(draft=tournament_draft(RED, BLUE))
    enrich(game)
    assert game["standard"] and game["first"] == RED
    assert game["opponent"] == {BLUE: RED, RED: BLUE}


def test_role_priors_share_each_champion_between_roles() -> None:
    games = [make_game(), make_game()]
    for game in games:
        enrich(game)
    priors = role_priors(games)
    assert priors[f"Champ{BLUE}jungle"] == {"jungle": 1.0}
