"""Export held-out series for the browser-side simulation check (local cache only, never committed)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline.games import load

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", default="2026-05-01")
    parser.add_argument("--out", type=Path, default=ROOT / ".cache" / "eval" / "heldout.json")
    args = parser.parse_args()
    games = load()
    series: dict[str, list[dict]] = {}
    for g in games:
        series.setdefault(g["series_id"], []).append(g)
    out = []
    for sid, gs in series.items():
        gs.sort(key=lambda game: game["number"])
        if gs[0]["date"] < args.start or not all(game["standard"] for game in gs) or len(gs[0]["teams"]) != 2:
            continue
        out.append(
            {
                "seriesId": sid,
                "date": gs[0]["date"],
                "bestOf": gs[0]["best_of"],
                "teams": gs[0]["teams"],
                "games": [
                    {
                        "blue": next(t for t, s in g["sides"].items() if s == "blue"),
                        "first": g["first"],
                        "winner": g["winner"],
                        "draft": [[a["team"], a["type"], a["champion"]] for a in g["draft"]],
                    }
                    for g in gs
                ],
            }
        )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out), encoding="utf-8")
    print(f"{len(out)} series, {sum(len(s['games']) for s in out)} games -> {args.out}")


if __name__ == "__main__":
    main()
