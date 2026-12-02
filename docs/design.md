# Flight Plan | Fearless draft rehearsal

A League of Legends coach needs a shareable Game 4 opener after their opponent bans the filed pick. Flight Plan replays the draft and compares the smallest playable roster change with spending a Game 5 reserve.

The public example starts with the fifth opening ban entered. The judge enters Karma, previews Braum and Renata Glasc, tries a different FlyQuest reply, and prints the current plan. The white and navy layout takes its cues from a paper scouting sheet, with violet for active work and explicit text for every lockout or edit.

JetBrains run configurations connect the historical replay and repair tests to a breakpoint-driven investigation. These tools help inspect each turn, branch, and availability mask across the 20 draft slots.

| Ground-truth case | Expected |
|---|---|
| Historical Game 4 opens from red | Cloud9 drafts first and has 30 existing series lockouts |
| Historical sixth ban | FlyQuest bans Ziggs |
| Karma veto with fixed historical continuation | Braum preserves Renata with one changed assignment |
| Same veto, reserve committed now | Renata replaces Karma and Alistar replaces the Game 5 reserve |
| Opponent picks a reserved champion this game | The affected plan must repair the reserve or report a proven conflict |
| Tournament bans expire after the game | A ban with no pick is available next game |
| A terminal series result | Further games cannot start |
| Observed FlyQuest Orianna opening ban | 3/12 in G1, 3/8 in G2, 2/5 in G3+ before 23 May 2026 |

Target timings are measured separately for cold loading, interaction feedback, first feasible repair and final comparison. The coach study uses two counterbalanced veto tasks and measures time to a correct handoff. The deterministic core decides legality and repair cost. Historical evidence ranks candidate replies.
