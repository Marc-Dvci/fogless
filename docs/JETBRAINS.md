# JetBrains development

PyCharm 2026.3.0.2 ran its command-line inspector on the public data pack builder, reply model and CP-SAT oracle. The dedicated profile is checked into `.idea/inspectionProfiles/DraftData.xml`. The inspection flagged redundant parentheses in the numerical matrix return and a shadowed name in the chronology setup. The final inspection in a fresh project returned zero findings across the three scripts.

In PyCharm, select a Python 3.10+ project interpreter with `scripts/requirements-audit.txt` installed. **Build public draft pack** runs the parser against the pinned archive. Set a breakpoint at the prefix validator and inspect the actor, absolute slot, and lockout set for the Game 4 match ID `1056499518174471530`. **Check repair oracle** runs the independent CP-SAT model against the committed comparison cases. In WebStorm, **Rehearsal browser tests** runs the Playwright workflow against a built production preview.

The strongest implementation check replays all five games, with Game 4 first draft from red, and exercises the two legal repairs through their complete historical continuations. [Rule fixtures](../tests/unit/rules.test.ts) · [Repair fixtures](../tests/unit/repair.test.ts) · [Independent optimization](../scripts/oracle.py)

The bundled PyCharm 2026.3.0.2 profiler reproduced a replay defect against the draft data importer. The prior parser truncated 5.5 and 5.000000000000000001 into slot 5 and raised on NaN. The fixed parser requires an exact integer from 0 to 19. It also distinguishes a duplicate slot from an ordered pass. After the fix, the profiler snapshot captured five parser calls and 101 slot reads with all three regression tests passing.

**Reproduce draft slot parser** is the saved run configuration for debugging the test directly. The [regression fixture](../tests/test_draft_data.py) exercises the real archive reader and replay validator. To reproduce the headless profile, run `python scripts/jetbrains_profile.py --runner PATH_TO_PYCHARM_PROFILER/run_profiler.py --snapshot .cache/slot-parser`. The output is a local `.pstat` snapshot.
