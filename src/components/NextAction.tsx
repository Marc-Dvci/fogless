import { useMemo, useState } from 'react'
import { explain } from '../core/explain'
import { forecast, type DecisionState } from '../core/forecast'
import type { Pack, Role } from '../core/pack'
import { percent, ROLE_LABEL } from '../core/scout'
import type { Unavailable } from '../core/series'
import { Portrait } from './Portrait'

type Props = {
  pack: Pack
  state: DecisionState
  us: string
  gone: ReadonlyMap<string, Unavailable>
  real: string | null
  onCommit: (champion: string) => void
}

const ROLE_FILTERS: (Role | 'all')[] = ['all', 'top', 'jungle', 'mid', 'bot', 'support']

/** The slot about to be played: the forecast with its reasons, and every legal champion to enter. */
export function NextAction({ pack, state, us, gone, real, onCommit }: Props) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<Role | 'all'>('all')
  const choices = useMemo(() => forecast(pack, state), [pack, state])
  const top = choices.slice(0, 6)
  const ours = state.team === us
  const team = pack.memory.teams[state.team]?.name ?? state.team
  const enemy = pack.memory.teams[state.enemy]?.name ?? state.enemy
  const verb = state.kind === 'pick' ? 'pick' : 'ban'
  const filtered = pack.champions.filter(c =>
    c.toLowerCase().includes(query.trim().toLowerCase())
    && (role === 'all' || (pack.priors[c]?.[role] ?? 0) >= 0.1))
  const q = query.trim().toLowerCase()
  const legal = filtered.filter(c => !gone.has(c)).sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)))
  const reason = (u: Unavailable) => u.reason === 'burned' ? `Played in Game ${u.game}` : u.reason === 'banned' ? 'Banned this game' : 'Picked this game'
  return (
    <section className="next" aria-labelledby="next-title">
      <header className="next-head">
        <p className="eyebrow">Slot {state.index + 1} of 20 · Game {state.number}</p>
        <h2 id="next-title"><span className={ours ? 'us' : 'them'}>{team}</span> to {verb}</h2>
        <p className="next-sub">{ours ? `What ${enemy} can expect from you, from your own drafts` : `What Fogless expects ${team} to ${verb}`}</p>
      </header>
      <ol className="forecast" aria-label="Forecast">
        {top.map((choice, i) => (
          <li key={choice.champion}>
            <button type="button" className="forecast-row" onClick={() => onCommit(choice.champion)}
              aria-label={`${verb === 'pick' ? 'Pick' : 'Ban'} ${choice.champion}, ${percent(choice.p)} forecast`}>
              <span className="forecast-rank">{i + 1}</span>
              <Portrait champion={choice.champion} size={40} eager decorative />
              <span className="forecast-main">
                <span className="forecast-name">{choice.champion}</span>
                <span className="forecast-why">{explain(pack, state, choice, choices).join(' · ')}</span>
              </span>
              <span className="forecast-bar" aria-hidden><span style={{ width: `${Math.min(100, choice.p * 250)}%` }} /></span>
              <span className="forecast-p">{percent(choice.p)}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="picker">
        <div className="picker-controls">
          <label className="search">
            <span className="sr-only">Find a champion</span>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder={`Enter any legal ${verb}`}
              onKeyDown={e => { if (e.key === 'Enter' && legal[0]) { onCommit(legal[0]); setQuery('') } }} />
          </label>
          <div className="roles" role="group" aria-label="Filter by role">
            {ROLE_FILTERS.map(r => (
              <button key={r} type="button" className={role === r ? 'is-on' : ''} aria-pressed={role === r} onClick={() => setRole(r)}>
                {r === 'all' ? 'All' : ROLE_LABEL[r]}
              </button>
            ))}
          </div>
          {real && (
            <button type="button" className="real" onClick={() => onCommit(real)}>
              Play the real {verb}
            </button>
          )}
        </div>
        <ul className="picker-grid" aria-label="Champions">
          {filtered.map(c => {
            const u = gone.get(c)
            return (
              <li key={c}>
                <button type="button" disabled={!!u} onClick={() => onCommit(c)} title={u ? `${c}: ${reason(u)}` : c}
                  aria-label={u ? `${c}, ${reason(u)}` : `${verb === 'pick' ? 'Pick' : 'Ban'} ${c}`}>
                  <Portrait champion={c} size={44} state={u ? (u.reason === 'burned' ? 'burned' : 'banned') : null}
                    tag={u?.reason === 'burned' ? `G${u.game}` : undefined} decorative />
                  <span>{c}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
