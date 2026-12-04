import type { Pack } from '../core/pack'
import { poolsInSeries, ROLE_LABEL } from '../core/scout'
import type { SeriesState, Unavailable } from '../core/series'
import { Portrait } from './Portrait'

type Props = { pack: Pack; series: SeriesState; us: string; gone: ReadonlyMap<string, Unavailable> }

/** Each player's most-played champions with what the series has burned and banned. */
export function Ledger({ pack, series, us, gone }: Props) {
  const teams = [us, series.teams[0] === us ? series.teams[1] : series.teams[0]]
  return (
    <section className="ledger" aria-labelledby="ledger-title">
      <header>
        <p className="eyebrow">Fearless ledger</p>
        <h2 id="ledger-title">What each player has left</h2>
        <p className="hint">Each player's six most-played champions this season, from GRID games. Struck champions were played earlier in this series; dimmed ones are banned or picked in this game. Proven means 2 or more games this season.</p>
      </header>
      <div className="ledger-teams">
        {teams.map(team => (
          <div key={team} className={`ledger-team ${team === us ? 'is-us' : 'is-them'}`}>
            <h3>{pack.memory.teams[team]?.name ?? team}</h3>
            <ul>
              {poolsInSeries(pack, team, gone).map(row => (
                <li key={row.role} className="ledger-row">
                  <span className="ledger-who"><span className="ledger-role">{ROLE_LABEL[row.role]}</span>{row.name}</span>
                  <span className="ledger-pool">
                    {row.pool.map(entry => (
                      <Portrait key={entry.champion} champion={entry.champion} size={32}
                        state={entry.status ? (entry.status.reason === 'burned' ? 'burned' : 'banned') : null}
                        tag={entry.status?.reason === 'burned' ? `G${entry.status.game}` : String(entry.games)}
                        label={entry.status?.reason === 'burned' ? `${entry.champion}, played in Game ${entry.status.game}` : `${entry.champion}, ${entry.games} ${entry.games === 1 ? 'game' : 'games'}`} />
                    ))}
                  </span>
                  <span className={`ledger-left ${row.left <= 2 ? 'is-thin' : ''}`}><b>{row.left}</b> of {row.proven} proven available</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
