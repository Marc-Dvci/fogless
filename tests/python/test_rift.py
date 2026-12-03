import pytest

from pipeline.rift import half, lane_of, nearest_camp, own_half, territory, zone


@pytest.mark.parametrize(
    ("x", "y", "expected"),
    [
        (1_000, 1_000, "blue-base"),
        (14_000, 14_000, "red-base"),
        (1_000, 9_000, "top-lane"),
        (6_000, 14_000, "top-lane"),
        (9_000, 1_000, "bot-lane"),
        (14_000, 6_000, "bot-lane"),
        (7_000, 7_200, "mid-lane"),
        (4_300, 10_400, "river-top"),
        (10_400, 4_300, "river-bot"),
        (3_800, 8_100, "blue-jungle-top"),
        (7_800, 4_000, "blue-jungle-bot"),
        (7_100, 10_900, "red-jungle-top"),
        (11_000, 7_000, "red-jungle-bot"),
    ],
)
def test_zone_names_the_area_a_coach_would(x: int, y: int, expected: str) -> None:
    assert zone(x, y) == expected


def test_half_is_split_by_the_mid_lane_and_territory_by_the_river() -> None:
    assert half(2_000, 9_000) == "top"
    assert half(9_000, 2_000) == "bot"
    assert territory(3_000, 3_000) == "blue"
    assert territory(12_000, 12_000) == "red"


@pytest.mark.parametrize(
    ("zone_name", "lane"), [("top-lane", "top"), ("river-bot", "river"), ("red-jungle-top", "jungle"), ("blue-base", "base")]
)
def test_lane_of_collapses_zones(zone_name: str, lane: str) -> None:
    assert lane_of(zone_name) == lane


def test_nearest_camp_finds_the_blue_side_gromp() -> None:
    camp, distance = nearest_camp(2_300, 8_400)
    assert camp == "blue:gromp"
    assert distance < 100


def test_own_half_respects_the_team_side() -> None:
    assert own_half("blue", 3_800, 8_100)
    assert not own_half("red", 3_800, 8_100)
