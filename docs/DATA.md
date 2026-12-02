# Public data and attribution

The Game 4 opening and opponent scouting use the LoL-Draft snapshot at revision `447d68cd5b5e770aba90979be9efe6b0c398a724`. DeusExMachina1993 publishes the LoL-Draft dataset from Leaguepedia records under CC BY-SA 4.0. The transformed action packs retain that license. Flight Plan's application code uses MIT. [LoL-Draft source and attribution](https://github.com/DeusExMachina1993/LoL-Draft) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

The transformation filters to primary LCS 2026 rows, merges both teams by absolute slot, verifies all 20 actions and hard Fearless eligibility, normalizes champion names by champion ID, and extracts earlier-lockout masks. The opponent policy excludes the showcase date and series. Five filed player pools, comfort and game eligibility are illustrative coach inputs. The game identifier and all series identifiers are strings.

The champion catalog contains names and IDs from Riot's patch 16.10.1 Data Dragon listing. The board uses typography, original visual styling and Lucide UI icons under the ISC license. [Riot Data Dragon documentation](https://developer.riotgames.com/docs/lol#data-dragon) · [Lucide license](https://lucide.dev/license)

## Rebuild

```powershell
New-Item -ItemType Directory -Force .cache
curl.exe -fsSL -o .cache/source.zip https://codeload.github.com/DeusExMachina1993/LoL-Draft/zip/447d68cd5b5e770aba90979be9efe6b0c398a724
curl.exe -fsSL -o .cache/champions.json https://ddragon.leagueoflegends.com/cdn/16.10.1/data/en_US/champion.json
python scripts/make_pack.py --archive .cache/source.zip --champions .cache/champions.json
python -m pip install -r scripts/requirements-audit.txt
python scripts/fit_policy.py
python scripts/audit_edge.py
python scripts/oracle.py --check
```

Source ZIP and champion-catalog hashes, game counts, aliases and exclusion counts are in [data-audit.json](data-audit.json).
