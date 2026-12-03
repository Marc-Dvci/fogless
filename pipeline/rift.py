"""Summoner's Rift geometry: map zones, sides and jungle camps in GRID map units.

GRID reports positions in Summoner's Rift units, roughly 0 to 15,000 on each axis, with the blue
base in the bottom-left corner and the red base in the top-right corner. The mid lane follows the
diagonal y = x and the river follows the anti-diagonal x + y = 15,000.
"""

from __future__ import annotations

from typing import Literal

MAP_SIZE = 15_000.0
RIVER = 15_000.0

Zone = Literal[
    "top-lane",
    "mid-lane",
    "bot-lane",
    "river-top",
    "river-bot",
    "blue-base",
    "red-base",
    "blue-jungle-top",
    "blue-jungle-bot",
    "red-jungle-top",
    "red-jungle-bot",
]

# Jungle camps, approximate centres in GRID units, named from the camp owner's point of view.
CAMPS: dict[str, tuple[float, float]] = {
    "blue:blue-buff": (3_821, 8_101),
    "blue:gromp": (2_288, 8_448),
    "blue:wolves": (3_783, 6_495),
    "blue:raptors": (6_990, 5_461),
    "blue:red-buff": (7_772, 4_028),
    "blue:krugs": (8_394, 2_641),
    "red:red-buff": (7_101, 10_900),
    "red:krugs": (6_476, 12_142),
    "red:raptors": (7_852, 9_479),
    "red:wolves": (11_008, 8_387),
    "red:blue-buff": (11_032, 6_990),
    "red:gromp": (12_703, 6_444),
}


def half(x: float, y: float) -> Literal["top", "bot"]:
    """The half of the map split by the mid lane: top side holds the top lane."""
    return "top" if y > x else "bot"


def territory(x: float, y: float) -> Literal["blue", "red"]:
    """The half of the map split by the river."""
    return "blue" if x + y < RIVER else "red"


def zone(x: float, y: float) -> Zone:
    """Classify a position into a coarse scouting zone."""
    total = x + y
    if total < 4_600:
        return "blue-base"
    if total > 25_400:
        return "red-base"
    if (x < 2_300 and y > 3_800) or (y > 12_700 and x < 11_200):
        return "top-lane"
    if (y < 2_300 and x > 3_800) or (x > 12_700 and y < 11_200):
        return "bot-lane"
    if abs(x - y) < 1_250:
        return "mid-lane"
    if abs(total - RIVER) < 1_150:
        return "river-top" if y > x else "river-bot"
    return f"{territory(x, y)}-jungle-{half(x, y)}"  # type: ignore[return-value]


def lane_of(z: str) -> str:
    """Collapse a zone into the lane or area a coach would name."""
    if z in ("top-lane", "mid-lane", "bot-lane"):
        return z.removesuffix("-lane")
    if z.startswith("river"):
        return "river"
    if "jungle" in z:
        return "jungle"
    return "base"


def nearest_camp(x: float, y: float) -> tuple[str, float]:
    """The closest jungle camp and its distance."""
    best = min(CAMPS.items(), key=lambda item: (item[1][0] - x) ** 2 + (item[1][1] - y) ** 2)
    distance = ((best[1][0] - x) ** 2 + (best[1][1] - y) ** 2) ** 0.5
    return best[0], distance


def own_half(side: str, x: float, y: float) -> bool:
    """Whether a position lies on the given team's side of the river."""
    return territory(x, y) == side
