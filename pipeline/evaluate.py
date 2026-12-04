"""Fit the forecast on early series and score it on later, unseen series.

Writes `docs/evaluation.json`. Splits are by whole series and by date: every decision of a series
sits in one split, and the model never sees a series it is scored on.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import cast

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from pipeline.forecast import BAN_FEATURES, PICK_FEATURES, attach_series_bans, decisions, fit, score, team_frequency
from pipeline.games import load, role_priors

ROOT = Path(__file__).resolve().parents[1]


def split_rows(rows, kind, series):
    return [r for r in rows if r.kind == kind and r.series_id in series]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train-before", default="2026-04-20")
    parser.add_argument("--test-from", default="2026-05-01")
    parser.add_argument("--out", type=Path, default=ROOT / "docs" / "evaluation.json")
    args = parser.parse_args()
    games = load()
    attach_series_bans(games)
    starts: dict[str, str] = {}
    for g in games:
        starts.setdefault(g["series_id"], g["date"])
    train = {s for s, d in starts.items() if d < args.train_before}
    test = {s for s, d in starts.items() if d >= args.test_from}
    catalog = sorted({cast(str, a["champion"]) for g in games for a in g["draft"]})
    priors = role_priors(g for g in games if g["series_id"] in train)
    rows, _ = decisions(games, catalog, priors)
    report: dict = {
        "train_before": args.train_before,
        "test_from": args.test_from,
        "series": {"train": len(train), "test": len(test)},
    }
    for kind, names in (("pick", PICK_FEATURES), ("ban", BAN_FEATURES)):
        tr = split_rows(rows, kind, train)
        te = split_rows(rows, kind, test)
        weights = fit(tr, len(names))
        late = [r for r in te if r.number >= 3]
        report[kind] = {
            "weights": dict(zip(names, np.round(weights, 4).tolist(), strict=True)),
            "train": score(tr, weights),
            "test": {"model": score(te, weights), "league": score(te, None), "team": score(team_frequency(te), np.array([1.0]))},
            "test_g3plus": {
                "model": score(late, weights),
                "league": score(late, None),
                "team": score(team_frequency(late), np.array([1.0])),
            },
        }
        print(kind, json.dumps(report[kind], indent=1))
    args.out.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
