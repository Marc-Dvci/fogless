# Fogless

[![CI](https://github.com/Marc-Dvci/fogless/actions/workflows/ci.yml/badge.svg)](https://github.com/Marc-Dvci/fogless/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-192%20passing-2ea043)
![Forecast](https://img.shields.io/badge/next%20pick%20in%20top%205-43%25%20vs%2022%25%20meta-4cc3ff)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

![Fogless at Cloud9 Kia's first ban of Game 4 against FlyQuest: the forecast, the bans and picks to take, and what each player has left](docs/series.png)

**Fogless is a Fearless draft tool for League of Legends coaching staffs: it shows what an opponent repeats, what each player has left after the champions already burned in the series, and what to ban or take from them, from GRID's official match data.**

I peaked Grandmaster in solo queue and Challenger in flex. In a Fearless series the prep sheet stops being true after Game 1: every pick is gone for both teams until the series ends. Fogless keeps the scouting in step with the series.

| | |
|---|---|
| Live demo | {{LIVE_URL}} (opens on Game 4 of Cloud9 Kia vs FlyQuest, LCS Split 2 playoffs, 23 May 2026) |
| Category | Cloud9 x JetBrains Sky's The Limit 2026, Category 2: Macro Scouting & Draft Management |
| Data | GRID official match data: 746 series, 1,736 games, LCK, LEC, LCS and LTA, January 2025 to October 2026 |
| Built with | PyCharm, Python, React, TypeScript, Vite, Web Workers |
| Headline | On 55 series it never saw, the opponent's real pick was in Fogless's top five 43% of the time, against 22% for league meta |

[Run it](#run-it) · [How it works](#how-it-works) · [Evidence](#evidence) · [Methodology](docs/METHODOLOGY.md) · [Data](docs/DATA.md)

## For judges

| Criterion | Where to look |
|---|---|
| Technological implementation | [GRID feed reader](pipeline/grid.py), [forecast model](pipeline/forecast.py) and its [browser twin](src/core/forecast.ts) held to nine decimals by the [parity test](tests/unit/parity.test.ts), [series simulation](src/core/simulate.ts) in a [Web Worker](src/core/outlook.worker.ts), [JetBrains tools](#jetbrains-tools) |
| Design | Three views on one series state: Series board, Scout report, printable Brief ([browser tests](tests/browser/fogless.spec.ts) with axe) |
| Potential impact | The brief's two questions answered on screen, [what repeats](src/components/ScoutView.tsx) and [what changes in Games 3 to 5](src/core/scout.ts), plus ban and take advice from [400 simulated finishes](src/core/advice.ts) |
| Quality of the idea | Fearless turns each pick into a series-long ban. Fogless prices it: what the opponent will want before the series ends, and which of those your players can take first |
| Presentation | Open the live demo and press **Play the real ban** twenty times: each real action shows where it sat in the forecast |

## The problem

Fearless Draft removes every champion played earlier in a series, for both teams. Across every
2025-26 GRID series, 54% of Game 1 picks come from the player's five most-played champions, and
27% of Game 5 picks do. The opponent's Game 4 is not their Game 1, and a static scouting sheet
cannot say what they still have.

The questions between games are specific: what will they want this game, what are they saving,
and what can we take from them now so they never get it?

## What Fogless does

**Series.** The 20 actions of the current game in tournament order, with the 2026 First Selection
rule (side and pick order are separate choices). At every slot:

- **Forecast**: the six most likely picks or bans for whoever acts, each with its reasons in a coach's words ("in 34% of recent drafts · Quad's pool · pairs with Jhin").
- **Ban what they want this game**: the opponent's most likely picks in this game, from 400 simulated finishes of the series.
- **Take it before they can**: champions the opponent is likely to play before the series ends that one of your players also plays. A pick is a ban that lasts the series.
- **Fearless ledger**: every player's season pool on both teams, with what earlier games burned and how many proven champions are left.
- **On the map**: what the opponent did in the first fifteen minutes on this side, and with the jungler they just locked.

Each real action shows where it sat in the forecast when it was made. In Game 4 of the showcase, 12 of the 20 real actions were in the top five when they were made.

**Scout.** For any of 20 teams with 2026 games: the bans and picks they repeat as "n of N games",
how their picks change between Game 1 and Games 3 to 5 against the league, and the first fifteen
minutes on each side from GRID positions: jungle start, first scuttle, first epic monster, first
blood, gold at 15:00, where the jungler stands at 3:15 and where they score kills before 10:00.
Select your own team to see what opponents see.

**Brief.** One printed page for the next game: burned champions, ban targets, take targets,
repeated bans and who runs thin.

**New series.** Any two of the 20 teams, best of 3 or 5, either side and draft order.

## How it works

![Architecture: GRID feeds are read once by the Python pipeline into a local cache; the forecast and the scouting aggregates are written to a pack of counts and weights; the browser recomputes the forecast from the pack and simulates the series in a Web Worker](docs/architecture.png)

1. `pipeline/grid.py` streams each GRID series feed once: the ordered draft, all ten players'
   positions and net worth every 5 seconds to 15:00, kills, level-ups and objectives.
2. `pipeline/features.py` assigns roles from where players stand (93.4% match each player's usual
   role) and computes the early-game facts an analyst notes from a VOD.
3. `pipeline/forecast.py` fits a conditional logit over the legal champions at each slot: league,
   regional and team habits, player pools in open roles, role fit, pairs, answers and repeated bans.
4. `pipeline/pack.py` writes counts, rates and weights as of a date. No raw event leaves the build machine.
5. The browser recomputes the same features (`src/core/forecast.ts`), plays out the rest of the
   series 400 times in a Web Worker (`src/core/simulate.ts`), calibrates the shares and turns them
   into advice. Everything runs client-side, and after the first load the app works offline.

Details: [Methodology](docs/METHODOLOGY.md) · [Data and licence handling](docs/DATA.md)

## JetBrains tools

| Tool | What it did |
|---|---|
| PyCharm 2026.3 | Shared run configurations in [`.run/`](.run) for every pipeline stage (extract the GRID feeds, build the pack, evaluate on held-out series, write the parity fixture, pytest) and for the npm scripts (unit tests, browser tests, simulation check, dev server). PyCharm's command-line inspector ran the committed [`Fogless` inspection profile](.idea/inspectionProfiles/Fogless.xml) over `pipeline/`. It found names shadowed inside the role inference, an unused parameter in the parity adapter and a memory interface shared by two classes without a declared type. All were fixed; the shared interface is now the `MemoryLike` protocol in [`pipeline/forecast.py`](pipeline/forecast.py). |

## Evidence

| Claim | Result | Reproduce |
|---|---|---|
| The forecast beats league meta on series it never saw | Picks: real pick in the top 5 for 43.4% of 1,620 decisions, against 21.7% for league meta. Bans: 51.5% against 40.2%. Browser code, 55 series from May to October 2026, each with a pack built before it started | `npm run check:simulation` |
| It holds in Games 3 to 5 | Picks: 45.0% against 24.4% (520 decisions). Bans: 51.5% against 37.7% | same |
| Its probabilities are calibrated | Python fit on 673 series, scored on 58 later ones: the temperature that minimises held-out log loss is 1.0; picks top 5 46.2% against 24.8% | `python pipeline/evaluate.py` |
| "Take it before they can" means what it says | On 15 series it was not calibrated on, the chance a team plays a champion before the series ends scores a Brier of 0.0507 against 0.0594 for league meta; shares of 20-35% came true 23.8% of the time | `npm run check:simulation` |
| Python and the browser are one model | Same ranking and probabilities to 9 decimal places on all 100 showcase decisions | `npm test` |
| The showcase was never in training | Pack built from series before 23 May 2026; the real action was in the top 5 for 55 of the series' 100 decisions | `python pipeline/parity.py` |
| Roles from positions are consistent | 93.4% of 17,350 player-games match the player's usual role | [Data](docs/DATA.md) |

Tests: 49 pipeline (pytest), 135 unit (vitest, including 101 parity cases), 8 browser (Playwright with axe on every view, and an offline reload). Decision-core coverage: 98.7% of lines and 82.5% of branches in `src/core`, 90% of the Python pipeline.

The draft data, positions and results are GRID's official records of real LCK, LEC, LCS and LTA games.

## Run it

Node.js 24:

```sh
npm ci
npm run dev        # http://127.0.0.1:5173/?game=4
```

Or `docker compose up --build` and open `http://127.0.0.1:4173/`. The app ships its data pack, so
nothing else is needed. Tests:

```sh
npm test                       # unit tests, including Python parity
npx playwright install chromium && npm run build && npm run test:browser
pip install -r requirements-dev.txt && pytest
```

Rebuilding the pack needs the GRID starter clone next to this folder ([data page](docs/DATA.md)):
`npm run data`.

## Layout

| Path | What |
|---|---|
| `pipeline/` | Python: GRID reader, roles and early-game features, forecast fit, pack builder, evaluation |
| `src/core/` | TypeScript decision core: series rules, forecast, simulation, calibration, advice, scouting |
| `src/components/` | React views |
| `tests/python`, `tests/unit`, `tests/browser`, `tests/eval` | pytest, vitest, Playwright with axe, held-out evaluation |
| `docs/` | Methodology, data, evaluation results, architecture |

MIT licence. GRID data is used under the hackathon's data licence and is not in this repository.
Fogless isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or
anyone officially involved in producing or managing Riot Games properties. Riot Games, and all
associated properties are trademarks or registered trademarks of Riot Games, Inc.
