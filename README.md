# Flight Plan | Fearless draft rehearsal

![Browser engine checked against 64 proven CP-SAT branch decisions](https://img.shields.io/badge/CP--SAT-64%20proven%20comparisons-513bb7)
![Game 4 rehearsal showing the two repairs after the Karma veto](docs/rehearsal.webp)

**A rehearsal workspace for competitive League of Legends coaches who need to recover a filed draft after a veto.**

| | |
|---|---|
| Track | Cloud9 x JetBrains Category 2 |
| Showcase | Cloud9 vs FlyQuest, 23 May 2026 · Game 4 · Patch 26.10 |
| Key decision | Open Braum and preserve Renata Glasc with one changed assignment, or open Renata Glasc and file Alistar for Game 5 with two |
| Built with | PyCharm, React, TypeScript, Vite, Web Workers, SciPy and OR-Tools |

## For judges

| Criterion | Evidence |
|---|---|
| Technological implementation | [PyCharm inspections and run configurations](docs/JETBRAINS.md), [rule engine](src/core/rules.ts), [repair solver](src/core/repair.ts) |
| Design | [Keyboard rehearsal and print flow](tests/browser/rehearsal.spec.ts) |
| Potential impact | [Veto task, handoff and measurement protocol](docs/METHODOLOGY.md) |
| Quality of idea | [Exact conditional repair and reply coverage](docs/METHODOLOGY.md) |
| Presentation | Open Game 4, enter the Karma veto, preview both lines, enter a different FlyQuest reply, and open Brief |

## Rehearse Game 4

1. Open the app with `?game=4`. Cloud9 leads 2–1 and drafts first from red. The draft begins after five opening bans.
2. Compare G1, G2 and G3+ in Opponent evidence. FlyQuest opened with an Orianna ban in 3/12, 3/8 and 2/5 eligible opportunities, respectively.
3. Search for Karma and commit FlyQuest's ban. Preview Braum, then Renata Glasc. Each line shows the five assignments, change count and conditional Game 5 reserve.
4. Commit Braum and enter Renata Glasc as a FlyQuest reply. The protected reserve now conflicts. In Prepare, relax the protected slot to recover Alistar, or undo to return to the earlier decision.
5. Pin a line, open Brief, and print or export it. The draft updates locally and can be reopened offline after the first production load.

The draft actions and scouting observations are from published LCS records. The plan, comfort tiers and counterfactual veto are coach inputs for the walkthrough.

In Prepare, compare taking first pick or blue side against both opponent replies. Name a starter or file a substitute with a separate game-specific pool. Moving the plan to a reserved game carries the filed reserve into its role.

## How it works

The rule engine replays the draft and locks both teams' earlier picks. The exact search assigns roles and future reserves in one optimization. A worker ranks a limited set of legal opponent replies from pre-showcase public data. A state revision ties the analysis, printable brief and local scenario export together. [Methodology](docs/METHODOLOGY.md) · [Data and attribution](docs/DATA.md)

![Flight Plan architecture](docs/architecture.png)

| Claim | Implementation | Check |
|---|---|---|
| Side and first pick are independent | [Rules](src/core/rules.ts) | [Five-game replay](tests/unit/rules.test.ts) |
| Keeping the reserve costs one edit and spending it costs two | [Repair solver](src/core/repair.ts) | [Fixed-suffix witness](tests/unit/repair.test.ts) |
| Repair is exact on larger sampled pools | [Independent CP-SAT encoding](scripts/oracle.py) | [Browser engine versus oracle](tests/unit/oracle.test.ts) |
| Scouting removes unavailable opportunities | [Scouting](src/core/scouting.ts) | [Cutoff and cohort tests](tests/unit/scouting.test.ts) |
| A brief and its state survive offline reload | [Brief](src/components/Brief.tsx) | [Offline print and import](tests/browser/rehearsal.spec.ts) |

## Measured checks

| Check | Result |
|---|---|
| Independent CP-SAT | 43 feasible and 21 infeasible branch decisions matched |
| Tests | 80 TypeScript unit, 3 data-import regressions and 17 real-browser checks |
| Decision core coverage | 98.36% lines and 90.67% branches |
| Held-out repair recovery | Exact search 54/54 versus greedy 45/54 after vetoes, and 52/54 versus 37/54 after unseen non-reserve replies |
| Warm browser comparison | 4.3 ms p95 over 100 opening and late-game edits |
| First playable line | 4.1 ms p95 |
| Cold interactive board | 0.95 s worst of five on simulated fast 4G |
| Initial compressed assets | 155 KB estimated with gzip |
| Printed brief | One page on A4 and US Letter, including the 20-reserve stress case |

The browser runs used Chrome Headless Shell 159 on a Ryzen 5 7600. The throughput profile was 10 Mbps down, 3 Mbps up and 70 ms latency. See the [browser audit](docs/browser-audit.json), [held-out search results](docs/search-audit.json) and [independent browser handoff](docs/handoff-audit.json).

## Run locally

Node.js 24 and npm are sufficient for the browser app.

```sh
npm ci
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/?game=4`. To edit with hot reload, use `npm run dev`. For a container, use `docker compose up --build` and open the same preview address.

```sh
npm run coverage
npx playwright install chromium
npm run test:browser
```

Python is used for regenerating public artifacts and independently checking repaired plans. See [the data rebuild](docs/DATA.md). The root [MIT license](LICENSE) covers the application. Public draft extracts retain [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
