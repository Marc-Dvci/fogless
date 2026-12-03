"""Parse every GRID LoL series into the local game cache (`.cache/grid/games.jsonl.gz`).

The cache holds derived records of licensed hackathon data, so it stays in the gitignored
`.cache/` folder. Only aggregates built from it by `pipeline/pack.py` are committed.
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline.grid import data_dir, iter_series, load_meta, read_series

CACHE = Path(__file__).resolve().parents[1] / ".cache" / "grid" / "games.jsonl.gz"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=None, help="GRID starter clone (default: STL_DATA_DIR)")
    parser.add_argument("--out", type=Path, default=CACHE)
    args = parser.parse_args()
    root = args.data or data_dir()
    games_meta, rosters, series_index = load_meta(root)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    started = time.time()
    written = skipped = 0
    with gzip.open(args.out, "wt", encoding="utf-8") as sink:
        for series_id, path in iter_series(root):
            if not path.exists():
                skipped += 1
                continue
            index = series_index[series_id]
            for record in read_series(path, series_id):
                meta = games_meta.get(record.game_id)
                if meta is None or meta.get("finished") != "True":
                    skipped += 1
                    continue
                row = record.as_dict()
                row.update(
                    {
                        "event": index["event"],
                        "stage": index["stage"],
                        "date": meta["started_at"][:10],
                        "patch": meta["patch"],
                        "number": int(meta["game_number"]),
                        "winner_meta": meta["winner_team_id"],
                        "roster": [
                            {
                                "player": r["player_id"],
                                "name": r["player_name"],
                                "team": r["team_id"],
                                "side": r["side"],
                                "champion": r["character_name"],
                            }
                            for r in rosters.get(record.game_id, [])
                            if r["participation_status"] == "active"
                        ],
                    }
                )
                sink.write(json.dumps(row, separators=(",", ":")) + "\n")
                written += 1
    print(f"{written} games written, {skipped} skipped, {time.time() - started:.0f} s -> {args.out}")


if __name__ == "__main__":
    main()
