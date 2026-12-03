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

The showcase series (Cloud9 Kia vs FlyQuest, 23 May 2026) is never in training. With the pack the
app ships, the real action was in the top five for 55 of its 100 draft actions
(`tests/fixtures/parity.json`).

## 3. The series simulation

`src/core/simulate.ts` plays the rest of the series 400 times from the current slot, with the
forecast drafting for both teams, a coin flip for each game's winner, and the next game's side and
draft order drawn from what losers chose in 247 game changes of 2026 (red side 78%, first pick 58%).

From the finishes it reads, for each team and champion:

- the share of finishes in which the team picks it later in this game, which is what a ban removes;
- the share in which the team picks it in this game or a later one, which is what taking it first removes.

**Ban what they want this game** ranks the opponent's champions by the first share. **Take it before
they can** ranks by the second share the champions that one of our players has played at least
twice this season in a role we still need.

### Calibration on held-out series

`tests/eval/simulation.eval.ts` runs the browser code on 55 series from 1 May 2026, each
with the latest monthly pack built before it started. At four slots of every game it simulates the
rest of the series and compares the share of finishes in which a team picks a champion with what
the team picked ([simulation-check.json](simulation-check.json)).

Calibration (Platt scaling in logit space) is fitted on the 40 series that started
before 1 July 2026 and checked on the 15 series that started after
(44 games), at slots 1, 7, 13 and 17 of every game.

| Check set (15 series) | Team-champion pairs | Brier, raw | Brier, calibrated | Brier, league meta |
|---|---:|---:|---:|---:|
| Picks later in this game | 48,240 | 0.0240 | 0.0238 | 0.0236 |
| Picks before the series ends | 48,240 | 0.0509 | 0.0507 | 0.0594 |
| Picks in the whole series, from the start of Game 1 | 4,680 | 0.0760 | 0.0758 | 0.0940 |

| Calibrated share | Range | Pairs | Predicted | Observed |
|---|---|---:|---:|---:|
| this game | 0.0% to 2.0% | 33,079 | 0.7% | 0.7% |
| this game | 2.0% to 5.0% | 6,085 | 3.4% | 3.4% |
| this game | 5.0% to 10.0% | 6,446 | 7.3% | 7.2% |
| this game | 10.0% to 20.0% | 2,614 | 12.6% | 11.9% |
| before the series ends | 0.0% to 2.0% | 19,646 | 0.8% | 1.1% |
| before the series ends | 2.0% to 5.0% | 9,773 | 3.1% | 1.8% |
| before the series ends | 5.0% to 10.0% | 6,199 | 7.1% | 5.7% |
| before the series ends | 10.0% to 20.0% | 8,764 | 14.5% | 13.7% |
| before the series ends | 20.0% to 35.0% | 3,797 | 24.5% | 23.8% |

The "before the series ends" shares behind **Take it before they can** score a Brier of
0.0507 against 0.0594 for league meta, and 0.0758 against 0.0940 from the start of
Game 1. Ranked by simulated share, the five champions at the top of a slot hold 18.8% of the
team's real remaining picks in that game, against 16.0% for the five most-picked champions in the league.

The same file scores every single draft action of all 55 series with the browser code and the monthly packs:

| 1,620 decisions each | Fogless top 1 | Top 3 | Top 5 | League meta top 5 |
|---|---:|---:|---:|---:|
| Picks | 14.4% | 31.1% | 43.4% | 21.7% |
| Bans | 18.5% | 39.6% | 51.5% | 40.2% |
| Picks, Games 3 to 5 (520) | 13.5% | 31.5% | 45.0% | 24.4% |
| Bans, Games 3 to 5 (520) | 20.0% | 40.0% | 51.5% | 37.7% |

## 4. The scouting report

The Scout view reads season aggregates from the pack:

- **What repeats**: each ban and pick as "n of N games", with first bans, first picks and record.
- **Games 3 to 5**: the share of picks taken from the player's five most-played champions, by game
  number, against every 2025-26 GRID series (54% in Game 1, 27% in Game 5), and the champions whose
  share moves most between Game 1 and Games 3 to 5.
- **First fifteen minutes**: per side, jungle start side and camp, first scuttle, first epic monster,
  first blood, gold at 15:00 and the jungler's position at 3:15 or the team's kills before 10:00 on a
  12 by 12 map grid. These are descriptive with counts. On held-out 2026 games, team-specific jungle
  positions at 3:15 predicted no better than the league norm, so the map reports what happened.

## 5. One model in two languages

The browser recomputes the forecast from the pack with the same features. `pipeline/parity.py`
writes Python's probabilities for all 100 showcase decisions, and `tests/unit/parity.test.ts`
requires the browser to give the same ranking and probabilities to nine decimal places.
