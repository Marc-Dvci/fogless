# Data

Fogless reads the official GRID match data published for the Sky's The Limit 2026 hackathon in
[cloud9esports/stl-hackathon-2026-grid-starter](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter).

## What is read

| | Count |
|---|---|
| League of Legends series feeds | 746 (743 with at least one finished game) |
| Finished games parsed | 1,736, from 15 Jan 2025 to 13 Oct 2026 |
| Games with all 20 draft actions in tournament order | 1,697 |
| Games by league | LCK 554 · LEC 547 · LCS 212 · LTA South 194 · LTA North 189 · LTA Cross-Conference 40 |
| 2026 games | 452: LEC 240 and LCS 212 (the feeds hold LCK and LTA for 2025) |
| Rostered player-games given a role | 17,350 of 17,365 (a few rosters list a substitute) |

The draft model learns from every league in the feeds. The Scout report and New series cover the 20 teams
with at least six 2026 games before the pack date, all of them LCS and LEC teams.

`pipeline/grid.py` streams each `.jsonl.zst` feed once. For every game it keeps:

- the 20 draft actions in order, with GRID's reversal events (`team-!picked-character`) undone;
- positions and net worth of all ten players every 5 seconds from 0:00 to 15:00, taken from the
  `seriesState` carried by each event;
- kills with the victim's position, level-ups with the player's position, and objectives
  (drakes, void grubs, Rift Herald, Baron, scuttle crabs, towers) with time, team and position;
- the winner and game length, checked against `meta/games.csv` (1,736 of 1,736 agree).

Roles are not in the feed. `pipeline/features.py` assigns them from where each player stands
between 2:00 and 8:00: the player with most samples in jungle or river is the jungler, top and mid
take the player with most samples in their lane, and of the two left the one with less net worth at
10:00 is the support. The assignment is consistent: 93.4% of player-games get the role that the same player is assigned most often across all of that player's games.

## Season boundary

Jungle timings changed between seasons: the median first jungler level-up came at 1:48 in 2025 and
at 1:16 in 2026. Every early-game figure in the Scout report uses 2026 games only. Draft history
uses both seasons, weighted by recency (half-lives of 28 days for league meta, 75 days for team
habits and 120 days for player pools).

## What the repository holds

The licence forbids redistributing the data. The repository and the live app hold only:

- `public/data/pack.json`: counts, rates and fitted weights as of 23 May 2026, plus the draft of
  the one showcase series the demo replays (Cloud9 Kia vs FlyQuest, LCS Split 2 2026 playoffs,
  series 2953533), which the licence allows as a small excerpt needed to demonstrate the project;
- `tests/fixtures/parity.json`: forecasts for the 100 actions of that same showcase series;
- `docs/*.json`: evaluation summaries.

Parsed games stay in `.cache/` on the build machine, which `.gitignore` excludes along with every
`.zst`, `.jsonl`, `.parquet` and database file. To rebuild from the starter clone:

```sh
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../stl-hackathon-2026-grid-starter
git -C ../stl-hackathon-2026-grid-starter sparse-checkout set lol meta
pip install -r requirements.txt
npm run data
```

`pipeline/grid.py` finds the clone through `STL_DATA_DIR` or as a sibling folder.

## Champion images

Portraits load from Riot Games' Data Dragon CDN (version in `src/data/ddragon.json`) and are
cached by the service worker after the first view. Fogless isn't endorsed by Riot Games and
doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or
managing Riot Games properties. Riot Games, and all associated properties are trademarks or
registered trademarks of Riot Games, Inc.
