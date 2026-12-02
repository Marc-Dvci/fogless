# Flight Plan methodology

Flight Plan turns a filed draft into a reproducible rehearsal. The coach enters both teams' actions, previews two different commitments after a veto, then exports the selected line and its conditions.

## Replay and repair

Each draft transition checks the absolute turn, the actor, tournament exclusions, prior games' picks and current picks and bans. Map side and drafting order are independent. The LCS profile assigns First Selection after Game 1 to the previous loser and records the observed order and side. The showcase's selection dimension is left unknown by the source. The coach can fork before any recorded slot and use undo to recover the earlier continuation. [Riot 2026 First Selection](https://lolesports.com/en-GB/news/season-start-2026-lol-esports) · [2026 LCS rulebook, Right of Choice](https://static.wikia.nocookie.net/lolesports_gamepedia_en/images/2/22/LCS_2026_Rulebook.pdf/revision/latest#page=7)

A filed lineup stays with its game. First selecting a later game can seed its lineup from the previous plan and its arriving reserves. Saved lineups and reserve commitments remain available when switching games. The picker, replay import, search and scouting share [patch eligibility profiles](DATA.md).

A branch fills five distinct roles and active future reserves. Bipartite matching rejects obvious collisions. Branch-and-bound then enforces locked picks, pool and game eligibility, coach exclusions, composition capabilities and hard Fearless across every included slot. It minimizes changed filed slots, then lost comfort tiers, then compares explicitly enumerated reply mass. Timeouts return any playable incumbent with an incomplete search label. A relaxation explanation requires an actual witness after relaxing one requirement or protected slot.

A named substitute replaces the starter pool only for the filed role and game. The solver uses the active player pool both for current roles and protected later slots. The brief prints the relevant player names when present. The First Selection comparison enumerates both choices for the opponent under each starting strategy.

The fixed Game 4 regression replays all 20 slots with Braum or Renata Glasc replacing Karma. A browser check also enters Renata Glasc as an unexpected FlyQuest reply after the Braum opener. The protected reserve then conflicts with current picks. Relaxing that future slot produces Alistar. The CP-SAT audit independently encodes 64 branch decisions from 32 sampled profiles and compares feasibility and both optimization costs.

## Scouting and reply coverage

The scouting snapshot contains 128 complete LCS games before 23 May 2026. A first ban or first pick opportunity counts only if the champion was available then. The UI shows one opportunity per team and game, a league reference excluding that team, an eight-opportunity shrinkage estimate and a Wilson interval around the raw rate. The phase, patch, map side, order and matchup filters define the displayed cohort. The paired first-ban comparison can restrict the sample to series reaching Game 3, 4 or 5. It adds the change due to champion availability to the change in conditional use. Prior opponent pool evidence comes from previously observed team picks in series completed on an earlier UTC day.

The reply model masks current and earlier unavailability, then normalizes the action weights. Separate regularized models for picks and bans use slot league priority and opportunity-adjusted team, patch, series stage and side priors. The shared analyst role sheet adds a soft feature for how a candidate fits across plausible role assignments given the teams' observed picks. An earlier pick in a consecutive pair updates both the legal set and the role context. Priors in evaluation use only series completed on earlier UTC days. Train, validation and test preserve whole series and exclude the showcase. The baselines use legal league frequency, patch-and-stage frequency or shrunk team frequency. The paired 95% intervals resample complete series.

Feature selection now happens in pre-showcase validation, followed by a separate confirmation split. The later-season evaluation uses the fixed shipped priors and deployed weights across 540 picks and 540 bans from 23 series. Pick log loss was 4.424 versus 4.599 for the selected reference. Ban log loss was 4.475 versus 4.570. The [policy audit](policy-audit.json) records top-k results, calibration error, paired intervals and membership checksums. This historical cohort informed an earlier release. For a fresh cohort, pass a disjoint series pack to `python scripts/fit_policy.py --evaluate-forward <pack.json>` to score it without updating the policy.

An earlier scouting date uses only completed series strictly before that UTC date. Earlier supported patches default to the start of the patch cohort. A date before the policy's training cutoff uses observed league frequencies without the fitted weights.

The worker examines up to three options at the first opposing slot and two at the second when the opponent acts twice. It can project consecutive friendly picks in the active line before the horizon begins. Covered reply mass sums the enumerated sequences that preserve the exhibited five roles and future reserves. The legal adverse case is reported separately. An adversary can choose any legal reply. Reservation is checked at the start of the later game and should be reviewed after that game's bans.

The browser and Python policy agree over the full legal champion distribution in four Game 4 positions, including the first opposing ban and both steps of the reply to Braum. The training script exports the [reference probabilities](../tests/fixtures/policy-parity.json) with the policy artifact.

## Outcome display gate

The outcome audit compares regularized champion, role and composition terms at slots 6, 9, 12, 16 and 20 with an Elo and side/order baseline. It uses recorded winners and observed prefixes. Dedicated chronological calibration, validation and test splits preserve whole series. A later-season confirmation uses 54 additional LCS games. The display gate requires a paired 95% log-loss improvement, no Brier regression and populated reliability bins with at least ten games per bin. Zero prefixes passed. The rehearsal board displays legality, repairs and opponent behavior.

The offline completion audit ran 256 paired Game 4 continuations using the same random draws for both opener choices and explicit policies for both teams. All continuations preserved the recorded prefix and Hard Fearless legality, and every identical-prefix control matched. See [policy-audit.json](policy-audit.json), [edge-audit.json](edge-audit.json) and [completion-audit.json](completion-audit.json).

## Held-out repair recovery

The search comparison uses 54 later LCS games from 23 series excluded from the showcase policy fit. Each task uses five recorded bans followed by a legal veto of the filed opener. The declared test pools begin with the recorded lineup and include role-eligible alternatives. Both algorithms receive the same 350 ms limit, pool, capabilities, and protected reserve. The greedy baseline assigns the most comfortable eligible champion per role with a single pass.

Exact search found 54/54 playable repairs after the veto versus 45/54 for greedy. For the shared unseen-reply prefixes the figures were 52/54 versus 37/54. On the 37 reply cases both solved, exact search used 74 total edits versus 76. An unseen reply that took a protected reserve created 53/53 proven conflicts. The [search audit](search-audit.json) reports edit counts, infeasibility and timing by cohort.

The branch-conditioned comparison files its lineups from earlier team picks and the legal set at the five-ban prefix. Each method faces the same frozen opponent policy and seeded quantile after its own opening pick. Exact search recovered 54/54 and greedy 33/54, with a paired series-bootstrap recovery difference of 27.3–51.9 percentage points. The opponent chose different replies in four pairs. These are replay measurements under the declared policy.

## Local handoff and release

Autosave compares the persisted revision inside the IndexedDB write transaction. A stale tab keeps its local edits available for export and can reload the saved draft. Version 2 scenario exports record the build fingerprints, result snapshot when search has settled, and original handoff lineage. Imports replay current legality and indicate fingerprint mismatches. Version 1 scenarios remain readable.

The active service worker serves a coherent release from its cache until its last controlled tab closes. The next worker precaches before activation. Browser regression tests replace both asset versions on a local server, exercise repair and offline reload in the old tab, then verify the saved draft in the new release.

## Coach task measurement

The [scripted developer walkthrough](handoff-audit.json) exported the Game 4 repair three times and recovered all five role assignments and the reserve in independent receiving-browser sessions. Its recorded times describe automated interaction. For a field study, assign at least three competitive drafters or analysts two comparable veto tasks, counterbalanced across spreadsheet and Flight Plan. Start the clock at the veto and stop when an assistant can independently reproduce the five roles and the reserve conditions. Record each person's time, illegal assignments, lost reserves and reason for any override.
