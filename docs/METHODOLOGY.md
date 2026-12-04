# Methodology

Fogless answers three questions a coaching staff asks before and during a Fearless series:

1. What does this opponent repeat in the draft?
2. How does their draft change in Games 3 to 5, when the champions played earlier are gone for both teams?
3. Given everything burned so far, what should we ban this game, and what should we take before they can?

Every number comes from code over GRID's official match feeds. There is no language model in the product.

## 1. From feeds to games

`pipeline/grid.py` reads each GRID series feed once and keeps the ordered draft, positions and net
worth of all ten players every 5 seconds up to 15:00, kills, level-ups and objectives
([data page](DATA.md)). `pipeline/features.py` assigns roles from where each player stands in the
first eight minutes and computes the early-game facts an analyst notes from a VOD: the jungler's
first camp and start side, the first scuttle, the first epic monster, first blood and gold at 10:00
and 15:00. Every function is pure and tested on hand-built games (`tests/python/test_features.py`).

## 2. The forecast: one draft action at a time

`pipeline/forecast.py` scores every champion that is still legal at a slot (not banned or picked
this game, not burned by an earlier game of the series) and normalises the scores with a softmax: a
conditional logit. Each score is a weighted sum of a few named features:

| Feature | Picks | Bans |
|---|---|---|
| League meta: recency-weighted rate for this action, and for this phase of the draft | ✓ | ✓ |
| Regional meta (LCS, LEC, LCK, LTA) against the league | ✓ | ✓ |
| The team's own habit against its region | ✓ | ✓ |
| Player pool: the rostered player's recent games on the champion, in a role still open | own team | the opponent's player |
| Role fit: how well the champion fills a role still open | own team | the opponent |
| Pairs: lift of the champion next to the team's picks | synergy | partner of the opponent's picks |
| Answers: lift of the champion picked into the other side's picks | answer | answer to the team's own picks |
| Flex: the champion plays more than one role | ✓ | |
| Bans the team made earlier in this series (bans reset every game) | | ✓ |
| Player pool in Games 3 to 5 | ✓ | ✓ |

Counts decay with half-lives of 28 days (meta), 75 days (team habits, pairs) and 120 days (player
pools). The memory learns a series only after all its decisions are emitted, so no decision sees
its own series. Weights are fitted by maximum likelihood with L-BFGS and a small L2 penalty.

### Held-out evaluation

`pipeline/evaluate.py` fits on the 673 series that started before 20 April 2026 and scores every
decision of the 58 series that started on or after 1 May 2026 ([evaluation.json](evaluation.json)).

| 1,700 decisions each | Model top 5 | League meta top 5 | Model top 1 | Log loss (model / meta) |
|---|---:|---:|---:|---:|
| Picks | 46.2% | 24.8% | 17.2% | 3.27 / 3.94 |
| Bans | 54.5% | 42.1% | 20.2% | 3.14 / 3.59 |
| Picks in Games 3 to 5 (560) | 46.3% | 26.1% | 16.8% | 3.36 / 3.89 |

The per-decision probabilities are calibrated: on the held-out picks, the temperature that
minimises log loss is 1.0, and the mean top-1 probability (15.4%) sits close to the top-1 hit rate (17.2%).

The showcase series (Cloud9 Kia vs FlyQuest, 23 May 2026) is never in the forecast's training. With the pack the
app ships, the real action was in the top five for 55 of its 100 draft actions
(`tests/fixtures/parity.json`).

## 3. The series simulation

`src/core/simulate.ts` plays the rest of the series 400 times from the current slot. The forecast,
with each team's own habits and each player's pool, drafts for both teams. Each game's winner is drawn from team strength and side: Elo ratings over
every GRID game before the pack date, and a logistic model of blue-side wins on the rating gap
fitted on the pre-game ratings (`team_strength` in `pipeline/pack.py`). The next game's side and
draft order are drawn from what losers chose in 247 game changes of 2026 (red side 78%, first pick 58%).

From the finishes it reads, for each team and champion, the share in which the team picks it later
in this game and the share in which it picks it in this game or a later one. Each share is combined
with league meta and calibrated (below).

**What they want** lists the opponent's champions with both calibrated chances and one option:

- **Ban it** when a ban is our next action. The list is sorted by the chance in this game, because a ban lasts one game.
- **Ban now or take at slot n** when a ban is our next action and one of our players can take the
  champion at our next pick, slot n: a ban removes it for this game, a pick removes it for the series.
- **Take it** when our next action is a pick and one of our players has played the champion at least
  twice this season in a role we still need. The list is sorted by the chance before the series
  ends, because a pick is burned for both teams. The row also shows what taking it costs: the
  calibrated chance that we would have picked it ourselves in a later game (its own calibration,
  checked below).
- **Ban it at slot n** when the next ban of ours comes after a pick, and **Expect it** when we have no ban left in this game.

### Calibration on held-out series

`tests/eval/simulation.eval.ts` runs the browser code on 55 series from 1 May 2026, each with the
latest monthly pack built before it started. At slots 1, 7, 13 and 17 of every game it simulates the
rest of the series 400 times, the number the app uses, and records for every team and legal champion
the simulated share, two priors and what the team then picked
([simulation-check.json](simulation-check.json)).

The priors are what a scouting sheet written before the game would say. Each spreads the picks the
team has left (in this game, or in this game and every game the series can still reach) over the
champions still legal:

- **league meta**: in proportion to the recency-weighted league pick rate;
- **team habit**: in proportion to the team's own recency-weighted picks.

Four logistic models are fitted on the 40 series that started before 1 July 2026 and scored on the
15 series that started after (44 games). The 40 include the showcase series: its forecast and simulation
never saw it, and the three calibration coefficients per horizon were fitted on a window that contains it.

| Model | Inputs |
|---|---|
| League meta | the league meta prior |
| Scouting sheet | league meta and team habit |
| Simulation | the simulated share |
| Fogless | the simulated share and league meta. This is what the app shows (`src/core/calibration.ts`, coefficients in `src/data/calibration.json`) |

| Check set, 15 series | Pairs | Log loss: league meta | Scouting sheet | Simulation | Fogless |
|---|---:|---:|---:|---:|---:|
| Their picks later in this game | 48,240 | 0.0989 | 0.1018 | 0.1029 | 0.0980 |
| Their picks before the series ends | 48,240 | 0.1814 | 0.1877 | 0.1881 | 0.1816 |
| A team's picks in a later game: what taking a champion costs us | 40,080 | 0.1424 | 0.1467 | 0.1430 | 0.1413 |

| Top five of a slot: share of the team's real picks they hold | League meta | Scouting sheet | Simulation | Fogless | Fogless minus meta, 95% interval |
|---|---:|---:|---:|---:|---:|
| Picks later in this game | 16.6% | 16.3% | 16.4% | 18.9% | +0.3 to +4.4 points |
| Picks before the series ends | 13.8% | 13.5% | 12.0% | 13.2% | −1.9 to +0.6 points |
| Picks in a later game | 11.7% | 11.4% | 11.9% | 11.7% | −2.4 to +2.4 points |

The intervals resample the 15 check series with replacement 2,000 times, because picks inside one series
are not independent. For the rest of the current game, the chances Fogless shows have the lowest log loss of
the four, and their top five holds 18.9% of the team's real picks against
16.6% for league meta, a gap of +0.3 to +4.4 points. Before the series ends, and in later
games, they match league meta. A sheet that adds each team's own habit, as fitted on May and June, scores
worse than league meta alone on the series from July on, which is why the app leaves the team habit to the
forecast that drafts inside the simulation. The chance that we would play a champion in a later game has
its own calibration (`laterGames` in `src/data/calibration.json`).

The chances Fogless shows, against what happened on the check set:

| Chance shown | Range | Pairs | Predicted | Observed |
|---|---|---:|---:|---:|
| this game | 0.0% to 2.0% | 32,238 | 0.5% | 0.5% |
| this game | 2.0% to 5.0% | 6,895 | 3.2% | 3.8% |
| this game | 5.0% to 10.0% | 6,018 | 7.3% | 7.2% |
| this game | 10.0% to 20.0% | 3,047 | 12.6% | 12.0% |
| before the series ends | 0.0% to 2.0% | 23,522 | 0.6% | 0.6% |
| before the series ends | 2.0% to 5.0% | 6,947 | 3.2% | 4.1% |
| before the series ends | 5.0% to 10.0% | 4,930 | 7.4% | 5.7% |
| before the series ends | 10.0% to 20.0% | 8,875 | 14.6% | 13.1% |
| before the series ends | 20.0% to 35.0% | 3,715 | 24.9% | 24.1% |
| before the series ends | 35.0% to 50.0% | 251 | 37.8% | 35.5% |
| in a later game | 0.0% to 2.0% | 20,668 | 0.6% | 0.5% |
| in a later game | 2.0% to 5.0% | 6,295 | 3.4% | 3.2% |
| in a later game | 5.0% to 10.0% | 6,219 | 7.3% | 5.6% |
| in a later game | 10.0% to 20.0% | 5,779 | 13.8% | 12.5% |
| in a later game | 20.0% to 35.0% | 1,115 | 23.9% | 22.3% |

The same file scores every single draft action of all 55 series with the browser code and the monthly packs:

| 1,620 decisions each | Fogless top 1 | Top 3 | Top 5 (95% interval) | League meta top 5 | Gap in points, 95% interval |
|---|---:|---:|---:|---:|---:|
| Picks | 14.4% | 31.1% | 43.3% (40.8% to 45.5%) | 21.6% | +19.1 to +24.1 |
| Bans | 18.5% | 39.6% | 51.5% (48.7% to 54.2%) | 39.9% | +9.2 to +13.9 |
| Picks, Games 3 to 5 (520) | 13.5% | 31.5% | 44.6% (40.2% to 48.8%) | 24.2% | +17.0 to +23.8 |
| Bans, Games 3 to 5 (520) | 20.0% | 40.0% | 51.5% (47.4% to 56.3%) | 37.5% | +10.8 to +17.6 |

Intervals resample the 55 series (38 for Games 3 to 5) 2,000 times.

## 4. The scouting report

The Scout view reads season aggregates from the pack:

- **What repeats**: each ban and pick as "n of N games", with first bans, first picks and record.
- **Games 3 to 5**: the share of picks taken from the player's five most-played champions, by game
  number, against every 2025-26 GRID series, and the champions whose share moves most between Game 1
  and Games 3 to 5. Series that last longer are not a random sample, so the reference fact compares
  the same players in the same series: in the 26 series that went to Game 5 before 23 May 2026, the
  share falls from 54% in Game 1 to 27% in Game 5.
- **First fifteen minutes**: per side, jungle start side and camp, first scuttle, first epic monster,
  first blood, gold at 15:00 and the jungler's position at 3:15 or the team's kills before 10:00 on a
  12 by 12 map grid. These are descriptive with counts. On held-out 2026 games, team-specific jungle
  positions at 3:15 predicted no better than the league norm, so the map reports what happened.

## 5. One model in two languages

The browser recomputes the forecast from the pack with the same features. `pipeline/parity.py`
writes Python's probabilities for all 100 showcase decisions, and `tests/unit/parity.test.ts`
requires the browser to give the same ranking and probabilities to nine decimal places.
