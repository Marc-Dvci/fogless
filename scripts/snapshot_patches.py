"""Refresh the offline eligibility profiles from Riot Data Dragon."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen


def normalize(name):
    return "".join(char for char in name.casefold() if char.isalnum())


def fetch_profile(patch, catalog):
    year, release = patch.split(".")
    version = f"{int(year) - 10}.{release}.1"
    url = f"https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/champion.json"
    with urlopen(url, timeout=15) as result:
        names = {normalize(row["name"]) for row in json.load(result)["data"].values()}
    return {"version": version, "unreleased": [name for name in catalog if normalize(name) not in names]}


def main():
    catalog = json.loads(Path("src/data/catalog.json").read_text(encoding="utf-8"))
    patches = [f"{year}.{number}" for year, last in ((25, 24), (26, 10)) for number in range(1, last + 1)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        profiles = dict(zip(patches, pool.map(lambda patch: fetch_profile(patch, catalog), patches)))
    if profiles["26.10"]["unreleased"]:
        raise ValueError("The fixed champion catalog disagrees with Riot Data Dragon version 16.10.1.")
    Path("src/data/patches.json").write_text(json.dumps(profiles, indent=2) + "\n", encoding="utf-8")
    print(f"Snapshot contains {len(profiles)} offline patch profiles.")


if __name__ == "__main__":
    main()
