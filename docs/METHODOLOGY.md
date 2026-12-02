# Flight Plan methodology

Flight Plan turns a filed draft into a reproducible rehearsal. The coach enters both teams' actions, previews two different commitments after a veto, then exports the selected line and its conditions.

## Replay and repair

Each draft transition checks the absolute turn, the actor, tournament exclusions, prior games' picks and current picks and bans. Map side and drafting order are independent. The LCS profile assigns First Selection after Game 1 to the previous loser and records the observed order and side. The showcase's selection dimension is left unknown by the source. The coach can fork before any recorded slot and use undo to recover the earlier continuation. [Riot 2026 First Selection](https://lolesports.com/en-GB/news/season-start-2026-lol-esports) · [2026 LCS rulebook, Right of Choice](https://static.wikia.nocookie.net/lolesports_gamepedia_en/images/2/22/LCS_2026_Rulebook.pdf/revision/latest#page=7)

A branch fills five distinct roles and active future reserves. Bipartite matching rejects obvious collisions. Branch-and-bound then enforces locked picks, pool and game eligibility, coach exclusions, composition capabilities and hard Fearless across every included slot. It minimizes changed filed slots, then lost comfort tiers, then compares explicitly enumerated reply mass. Timeouts return any playable incumbent with an incomplete search label. A relaxation explanation requires an actual witness after relaxing one requirement or protected slot.

The fixed Game 4 regression replays all 20 slots with Braum or Renata Glasc replacing Karma. A browser check also enters Renata Glasc as an unexpected FlyQuest reply after the Braum opener. The protected reserve then conflicts with current picks. Relaxing that future slot produces Alistar. The CP-SAT audit independently encodes 64 branch decisions from 32 sampled profiles and compares feasibility and both optimization costs.

## Scouting and reply coverage

The scouting snapshot contains 128 complete LCS games before 23 May 2026. A first ban or first pick opportunity counts only if the champion was available then. The UI shows one opportunity per team and game, a league reference excluding that team, an eight-opportunity shrinkage estimate and a Wilson interval around the raw rate. The phase, patch, map side, order and matchup filters define the displayed cohort.

The reply model masks current and earlier unavailability, then normalizes the action weights. Separate regularized models for picks and bans use slot league priority and opportunity-adjusted team, patch, series stage and side priors. An earlier pick in a consecutive pair updates the second action's legal set. Priors in evaluation use only series completed on earlier UTC days. Train, validation and test preserve whole series and exclude the showcase. Two baselines use legal league frequency and shrunk team frequency. The paired 95% intervals resample complete series. The shipped policy was refit using only the pre-showcase snapshot after the validation and test gates were checked.

The worker examines up to three options at the first opposing slot and two at the second when the opponent acts twice. Covered reply mass sums the enumerated sequences that preserve the exhibited five roles and future reserves. The legal adverse case is reported separately. An adversary can choose any legal reply. Reservation is checked at the start of the later game and should be reviewed after that game's bans.

The browser and Python policy agree over the full legal champion distribution in four Game 4 positions, including the first opposing ban and both steps of the reply to Braum. The training script exports the [reference probabilities](../tests/fixtures/policy-parity.json) with the policy artifact.

## Outcome display gate

The outcome audit compares regularized champion terms at slots 6, 9, 12, 16 and 20 with an Elo and side/order baseline. All game objectives use recorded winners and observed prefixes. Dedicated chronological calibration, validation and test splits preserve whole series. The display gate requires a paired 95% log-loss improvement, no Brier regression and populated reliability bins with at least ten games per bin. Zero prefixes passed. The rehearsal board displays legality, repairs and opponent behavior. See [policy-audit.json](policy-audit.json) and [edge-audit.json](edge-audit.json) for counts, metrics and intervals.

## Coach task measurement

For a field study, assign at least three competitive drafters or analysts two comparable veto tasks, counterbalanced across spreadsheet and Flight Plan. Start the clock at the veto and stop when an assistant can independently reproduce the five roles and the reserve conditions. Record each person's time, illegal assignments, lost reserves and reason for any override. The current browser measurements describe application latency.
