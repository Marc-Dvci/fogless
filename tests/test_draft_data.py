import csv
import io
import json
import sys
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from make_pack import BANS, FIRST_ACTORS, REVISION, parse_games, validated_rows


class DraftDataTest(unittest.TestCase):
    def replay(self, timestamp, duplicate=False):
        project = Path(__file__).resolve().parents[1]
        history = json.loads((project / "src/data/history.json").read_text(encoding="utf-8"))["games"][0]
        draft = [action["champion"] for action in history["actions"]]
        source = {
            "match_id": "4", "series_id": "19", "game_number": "1", "tournament": "LCS/2026_Season/Fixture",
            "start_time_utc": "2026-04-04T18:00:00Z", "blue_team": "One", "red_team": "Two",
            "first_side": "blue", "winner_side": "blue", "patch_label": "26.10",
        }
        index = io.StringIO()
        writer = csv.DictWriter(index, list(source))
        writer.writeheader()
        writer.writerow(source)
        records = io.StringIO()
        actions = csv.writer(records, delimiter="\t")
        actions.writerow(["match_id:token", "hero_name:token", "item_id:token", "timestamp:float", "user_id:token", "action_type:token"])
        for i, champion in enumerate(draft):
            actions.writerow(["4", champion, str(i), timestamp if i == 5 else f"{i}.0",
                              f"fixture_{FIRST_ACTORS[i]}", "ban" if i in BANS else "pick"])
        if duplicate:
            actions.writerow(["4", "No Ban", "pass", "5.0", "fixture_1", "ban"])
        archive = io.BytesIO()
        root = f"LoL-Draft-{REVISION}/2026/"
        with zipfile.ZipFile(archive, "w") as zipped:
            zipped.writestr(root + "games.csv", index.getvalue())
            zipped.writestr(root + "all_patches/all_patches.inter", records.getvalue())
        with zipfile.ZipFile(archive) as zipped:
            _, lcs, parsed, _ = parse_games(zipped, {str(i): champion for i, champion in enumerate(draft)})
        return validated_rows(lcs, parsed, set(draft))

    def test_exact_decimal_slot_replays(self):
        games, stops = self.replay("5.0")
        self.assertEqual(len(games), 1)
        self.assertEqual(stops, {})

    def test_fractional_slot_cannot_be_rounded_into_a_legal_replay(self):
        for slot in ("5.5", "5.000000000000000001", "NaN"):
            with self.subTest(slot=slot):
                games, stops = self.replay(slot)
                self.assertEqual(games, [])
                self.assertEqual(stops, {"incomplete slots": 1})

    def test_duplicate_slot_with_pass_and_named_ban_is_rejected(self):
        games, stops = self.replay("5.0", duplicate=True)
        self.assertEqual(games, [])
        self.assertEqual(stops, {"incomplete slots": 1})


if __name__ == "__main__":
    unittest.main()
