"""Rebuild the public rehearsal and scouting snapshots from the pinned archive."""
import argparse
import csv
import hashlib
import io
import json
import zipfile
from collections import defaultdict
from pathlib import Path

REVISION = "447d68cd5b5e770aba90979be9efe6b0c398a724"
DEMO = "410270001492237495"
CUTOFF = "2026-05-23"
FIRST_ACTORS = (0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1)
BANS = {*range(6), *range(12, 16)}
PASS_TOKENS = {"", "None", "No Ban", "Unknown", "0"}


def parse_games(archive, roster):
    root = f"LoL-Draft-{REVISION}/2026/"
    with archive.open(root + "games.csv") as handle:
        rows = list(csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8-sig")))
    lcs = [row for row in rows if row["tournament"].startswith("LCS/2026_Season/")]
    matches = {row["match_id"] for row in lcs}
    actions = defaultdict(list)
    aliases = set()
    with archive.open(root + "all_patches/all_patches.inter") as handle:
        for row in csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8"), delimiter="\t"):
            match = row["match_id:token"]
            if match not in matches:
                continue
            name = row["hero_name:token"]
            champion = roster.get(row["item_id:token"])
            if champion and champion != name:
                aliases.add((name, champion))
            if not champion and name not in PASS_TOKENS:
                champion = name
            index = int(float(row["timestamp:float"]))
            actions[match].append(
                (index, row["user_id:token"].rsplit("_", 1)[-1], row["action_type:token"], champion)
            )
    return rows, lcs, actions, sorted(aliases)


def replay_fixture(metadata):
    games = []
    for row in metadata:
        blue, first, winner, ordered = row
        teams = {blue: "home", "red" if blue == "blue" else "blue": "away"}
        games.append({
            "selection": {
                "holder": ("away" if games[-1]["winner"] == "home" else "home") if games else None,
                "dimension": None,
                "blue": teams["blue"],
                "first": teams[first],
            },
            "actions": [
                {"team": teams[side], "kind": kind, "champion": champion}
                for side, kind, champion in ordered
            ],
            "winner": teams[winner],
        })
    return games


def validated_rows(rows, actions, legal):
    groups = defaultdict(list)
    for row in rows:
        groups[row["series_id"]].append(row)
    skipped = defaultdict(int)
    result = []
    for series, games in sorted(groups.items(), key=lambda item: min(g["start_time_utc"] for g in item[1])):
        locked = set()
        for expected, row in enumerate(sorted(games, key=lambda g: int(g["game_number"])), 1):
            raw = sorted(actions[row["match_id"]])
            if int(row["game_number"]) != expected:
                skipped["missing prefix"] += 1
                break
            if len(raw) != 20 or [entry[0] for entry in raw] != list(range(20)):
                skipped["incomplete slots"] += 1
                break
            blue, red = row["blue_team"], row["red_team"]
            sides = ["blue", "red"] if row["first_side"] == "blue" else ["red", "blue"]
            seen = set(locked)
            ordered = []
            for idx, source_side, kind, champion in raw:
                side = "blue" if source_side == "0" else "red"
                if (source_side not in ("0", "1") or side != sides[FIRST_ACTORS[idx]]
                        or kind != ("ban" if idx in BANS else "pick")):
                    break
                if (champion is None and kind != "ban") or (champion and (champion in seen or champion not in legal)):
                    break
                if champion:
                    seen.add(champion)
                ordered.append((side, kind, champion))
            if len(ordered) != 20:
                skipped["invalid replay or champion outside patch catalog"] += 1
                break
            result.append({
                "id": row["match_id"], "series": series, "game": expected,
                "date": row["start_time_utc"][:10], "patch": row["patch_label"],
                "blue": blue, "red": red, "first": row["first_side"], "winner": row["winner_side"],
                "lockouts": sorted(locked), "actions": [entry[2] for entry in ordered],
            })
            locked.update(champion for _, kind, champion in ordered if kind == "pick")
    return result, dict(skipped)


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--champions", required=True, type=Path)
    args = parser.parse_args()
    champions = json.loads(args.champions.read_text(encoding="utf-8"))["data"]
    roster = {champion["key"]: champion["name"] for champion in champions.values()}
    legal = set(roster.values())
    with zipfile.ZipFile(args.archive) as archive:
        all_rows, lcs, actions, aliases = parse_games(archive, roster)
    pre = [row for row in lcs if row["start_time_utc"][:10] < CUTOFF]
    scouting, sampling_exclusions = validated_rows(pre, actions, legal)
    demo, demo_exclusions = validated_rows([row for row in lcs if row["series_id"] == DEMO], actions, legal)
    if len(demo) != 5 or demo_exclusions:
        raise ValueError(f"Expected a five-game showcase: {demo_exclusions}")
    full_demo = []
    for row in demo:
        home_side = "blue" if row["blue"] == "Cloud9" else "red"
        sides = ["blue", "red"] if row["first"] == "blue" else ["red", "blue"]
        draft = [(sides[FIRST_ACTORS[i]], "ban" if i in BANS else "pick", c) for i, c in enumerate(row["actions"])]
        full_demo.append((home_side, row["first"], row["winner"], draft))
    fixture = replay_fixture(full_demo)
    write(Path("src/data/catalog.json"), sorted(legal))
    write(Path("src/data/history.json"), {"seriesId": DEMO, "games": fixture})
    write(Path("src/data/demo.json"), {"seriesId": DEMO, "games": fixture[:3] + [
        {**fixture[3], "actions": fixture[3]["actions"][:5], "winner": None}
    ]})
    write(Path("src/data/scout.json"), {"cutoff": CUTOFF, "revision": REVISION, "games": scouting})
    report = {
        "snapshotGames": len(all_rows), "primaryGames": sum(row["tier"] == "primary" for row in all_rows),
        "lcsGamesBeforeCutoff": len(pre), "scoutingGames": len(scouting), "prefixStops": sampling_exclusions,
        "sourceAliases": aliases, "archiveSha256": hashlib.sha256(args.archive.read_bytes()).hexdigest(),
        "catalogSha256": hashlib.sha256(args.champions.read_bytes()).hexdigest(),
    }
    write(Path("docs/data-audit.json"), report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
