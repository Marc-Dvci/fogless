import { useState } from 'react'
import { Ban, ChevronDown, LockKeyhole, Swords } from 'lucide-react'
import { lockouts, other, turn } from '../core/rules'
import type { Series, Team } from '../core/rules'

export function DraftBoard({ series, selected, names, active, onFork }: {
  series: Series; selected: number; names: Record<Team, string>; active: boolean; onFork?: (slot: number) => void
}) {
  const game = series.games[selected]
  const history = lockouts(series, selected)
  const [slot, setSlot] = useState<number | null>(null)
  const first = game.selection.first
  const second = other(first)
  const turns = Array.from({ length: 20 }, (_, index) => turn(first, index)!)
  const pairings = [
    { title: 'Opening bans', start: 0, end: 6, kind: 'ban' },
    { title: 'Opening picks', start: 6, end: 12, kind: 'pick' },
    { title: 'Closing bans', start: 12, end: 16, kind: 'ban' },
    { title: 'Closing picks', start: 16, end: 20, kind: 'pick' },
  ]
  return <aside className="draft-board" aria-label="Draft board">
    <h2>Draft board <span>{game.actions.length}/20</span></h2>
    <div className="draft-board-sides">
      {[first, second].map(team => <div key={team} className={game.selection.blue === team ? 'blue-side' : 'red-side'}>
        {names[team]}<small>{game.selection.blue === team ? 'Blue' : 'Red'} · {team === first ? 'First' : 'Second'}</small>
      </div>)}
    </div>
    {pairings.map(phase => <section key={phase.title} className="draft-phase">
      <h3>{phase.kind === 'ban' ? <Ban size={13} /> : <Swords size={13} />}{phase.title}</h3>
      <div className="draft-slots">
        {[first, second].map(team => <div key={team}>
          {turns.slice(phase.start, phase.end).map((rule, index) => {
            const slotIndex = phase.start + index
            if (rule.team !== team) return null
            const action = game.actions[slotIndex]
            const current = active && slotIndex === game.actions.length && !game.winner
            const name = action ? action.champion ?? 'Passed' : current ? 'Next' : '—'
            return action && onFork ? <button type="button" className={`draft-slot ${slot === slotIndex ? 'slot-selected' : ''}`}
              onClick={() => setSlot(slot === slotIndex ? null : slotIndex)} key={slotIndex}
              aria-label={`${slotIndex + 1} ${name}, ${names[team]} ${rule.kind}`}>
              <span>{slotIndex + 1}</span> {name}
            </button> : <div className={`draft-slot ${current ? 'active-slot' : action ? '' : 'empty-slot'}`} key={slotIndex}
              aria-label={`Slot ${slotIndex + 1}, ${names[team]} ${rule.kind}, ${name}`}>
              <span>{slotIndex + 1}</span> {name}
            </div>
          })}
        </div>)}
      </div>
    </section>)}
    {slot !== null && onFork && <div className="fork-control">
      <button className="button secondary small" onClick={() => { onFork(slot); setSlot(null) }}>Fork before slot {slot + 1}</button>
      <p className="muted text-sm">Undo returns to the current continuation.</p>
    </div>}
    <details className="lockout-list">
      <summary><span><LockKeyhole size={15} /> {history.size} series lockouts</span><ChevronDown size={15} /></summary>
      {[...history.entries()].map(([champion, by]) => <div key={champion}><span>{champion}</span><small>Game {by}</small></div>)}
      {!history.size && <p className="muted text-sm">Earlier picks appear here.</p>}
    </details>
  </aside>
}
