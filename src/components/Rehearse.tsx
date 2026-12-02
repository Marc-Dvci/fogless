import { useMemo, useRef, useState } from 'react'
import { Ban, Check, ChevronDown, CircleAlert, CornerDownLeft, LockKeyhole, Search, ShieldCheck, Swords } from 'lucide-react'
import { comfortLabels, playableIn, rolePool, roles } from '../core/plan'
import { patchCatalog } from '../core/patch'
import type { Role, Scenario } from '../core/plan'
import { activeGame, availability, other, turn } from '../core/rules'
import type { Champion } from '../core/rules'
import type { Branch, Repair, SearchResult } from '../core/repair'
import { percent } from './Scouting'

export function ChampionPicker({ scenario, onAction, suggested, revision }: {
  scenario: Scenario; onAction: (champion: Champion | null) => void; suggested: Champion[]; revision: number
}) {
  const { series, names, plan } = scenario
  const catalog = patchCatalog(scenario.patch)
  const game = activeGame(series)
  const next = turn(game.selection.first, game.actions.length)!
  const unavailable = useMemo(() => availability(series), [series])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Champion | null>(null)
  const [role, setRole] = useState<Role | ''>('')
  const [showAll, setShowAll] = useState(false)
  const [hasCommitted, setHasCommitted] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const filed = Object.values(plan.filed).filter(value => value !== null)
  const pool = role ? new Set(rolePool(plan, role, series.games.length).map(item => item.champion)) : null
  const clean = query.trim().toLowerCase()
  const priority = [...new Set([...(plan.opener ? [plan.opener] : []), ...suggested, ...filed, ...catalog])]
  const matches = priority.filter(champion => catalog.has(champion) && (!pool || pool.has(champion)) && champion.toLowerCase().includes(clean))
  const visible = matches.slice(0, showAll ? catalog.size : clean ? 12 : 7)
  const reason = selected ? unavailable.get(selected) : undefined
  const outside = selected && !roles.some(role => rolePool(plan, role, series.games.length)
    .some(item => item.champion === selected && playableIn(item, series.games.length)))
  const canCommit = !!selected && catalog.has(selected) && !reason
  const demoVeto = scenario.source === 'lcs-2026-spring' && series.games.length === 4 && game.actions.length === 5 && !unavailable.has('Karma')

  function commit(champion: Champion | null) {
    onAction(champion)
    setQuery('')
    setSelected(null)
    setShowAll(false)
    setHasCommitted(true)
    search.current?.focus()
  }

  return <section className="picker-section" aria-label="Active draft decision" data-revision={revision}>
    <div className="decision-heading">
      <div className="decision-symbol">{next.kind === 'ban' ? <Ban size={21} /> : <Swords size={21} />}</div>
      <div><p className="overline">Slot {game.actions.length + 1} of 20 · {next.kind === 'ban' ? 'Ban' : 'Pick'}</p>
        <h2>{names[next.team]} to {next.kind}</h2></div>
      {demoVeto && <button className="button ghost small veto-shortcut" onClick={() => {
        setQuery('Karma'); setSelected('Karma'); setRole(''); search.current?.focus()
      }}>Try the Karma veto</button>}
    </div>
    <form onSubmit={event => {
      event.preventDefault()
      if (canCommit) commit(selected)
      else if (clean && visible.length === 1) setSelected(visible[0])
    }}>
      <div className="picker-fields">
        <label className="search-field"><Search size={17} aria-hidden="true" /><input ref={search} aria-label="Search champions"
          placeholder={next.team === plan.team ? 'Search any champion' : 'Enter any legal reply'} autoComplete="off" value={query} onChange={event => {
            const value = event.target.value
            setQuery(value); setShowAll(false)
            setSelected([...catalog].find(champion => (!pool || pool.has(champion)) &&
              champion.toLowerCase() === value.trim().toLowerCase()) ?? null)
          }} /></label>
        <label className="role-filter"><span className="sr-only">Filter champion role</span>
          <select value={role} onChange={event => {
            setRole(event.target.value as Role | ''); setSelected(null); setShowAll(false)
          }}><option value="">All roles</option>{roles.map(item => <option key={item}>{item}</option>)}</select></label>
      </div>
      <div className={`champion-options ${showAll ? 'champion-options-scroll' : ''}`} role="group" aria-label="Champion options">
        {visible.map(champion => {
          const lock = unavailable.get(champion)
          return <button type="button" className={`champion-option ${lock ? 'is-locked' : ''}`} key={champion}
            aria-pressed={selected === champion} onClick={() => setSelected(champion)}
            aria-label={lock ? `${champion}, ${lock}` : champion}>
            {lock && <LockKeyhole size={12} />}{champion}
          </button>
        })}
        {matches.length > visible.length && <button className="champion-option more" type="button" onClick={() => setShowAll(true)}>More</button>}
        {!visible.length && <span className="muted text-sm">No champion matches this search.</span>}
      </div>
      <div className="commit-row">
        <p className="picker-feedback" aria-live="polite">
          {selected ? <><strong>{selected}</strong>{reason ? ` · ${reason}` :
            next.team === plan.team && next.kind === 'pick' && outside ? ' · Outside the filed player pools' : ' selected'}</> :
            hasCommitted ? 'Action recorded.' : 'Select a champion to preview this slot.'}
        </p>
        {next.kind === 'ban' && series.allowPass && <button type="button" className="button ghost small" onClick={() => commit(null)}>Pass</button>}
        <button className="button primary" type="submit" disabled={!canCommit}>
          <CornerDownLeft size={16} /> Commit {next.kind}
        </button>
      </div>
    </form>
  </section>
}

export function RepairComparison({ scenario, lines, pending, failure, selected, reserveFocus, onReserve, onPreview, onPin, onPlay, onBrief }: {
  scenario: Scenario; lines: Partial<Record<Branch, SearchResult>>; pending: boolean; failure: boolean;
  selected: Branch; reserveFocus: Champion | null; onReserve: (champion: Champion) => void;
  onPreview: (branch: Branch) => void; onPin: (branch: Branch) => void;
  onPlay: (champion: Champion) => void; onBrief: () => void
}) {
  const { plan, series } = scenario
  const line = lines[selected]?.repair ?? lines.keep?.repair ?? lines.spend?.repair
  const held = plan.reserves.find(reserve => reserve.game > series.games.length)
  const resistance = plan.opener ? availability(series).get(plan.opener) : undefined
  const trigger = resistance === 'Banned this game' ? `${plan.opener} was banned` :
    resistance === 'Picked this game' ? `${plan.opener} was picked` : resistance && plan.opener ? `${plan.opener} · ${resistance}` : null
  const alternate = lines.spend?.repair
  const primary = lines.keep?.repair
  const displayAlternate = alternate && (!primary || primary.opener !== alternate.opener || primary.edits !== alternate.edits ||
    primary.reserves.some((reserve, index) => reserve.champion !== alternate.reserves[index]?.champion))
  const keepReasons = lines.keep?.reasons ?? []
  return <section className="repair-section" aria-label="Repair comparison">
    <div className="repair-header"><div><p className="overline">Filed plan · Game {plan.targetGame}</p>
      <h2>{trigger && !activeGame(series).actions.some(action => action.team === plan.team &&
        action.kind === 'pick' && action.champion === plan.opener) ? trigger : 'Compare repair lines'}</h2></div>
      {held && <button type="button" className="reserve-flag" aria-pressed={reserveFocus === held.champion}
        aria-label={`Game ${held.game} reserve · ${held.champion}`} onClick={() => onReserve(held.champion)}>
        <LockKeyhole size={13} /> Game {held.game} reserve
      </button>}
    </div>
    {!resistance && plan.opener && <p className="filed-note">
      <span>Opener <strong>{plan.opener}</strong></span>
      {held && <span>Reserve <strong>{held.champion}</strong></span>}
      {scenario.source === 'lcs-2026-spring' && <span className="muted">Illustrative coach plan</span>}
    </p>}
    <div className="branch-list" role="group" aria-label="Repair lines">
      {([primary, displayAlternate ? alternate : null] as (Repair | null | undefined)[]).filter(Boolean).map(value => {
        const repair = value!
        const active = line?.branch === repair.branch
        const res = repair.reserves[0]
        const reply = repair.coverage?.replies[0]
        return <button type="button" key={repair.branch} className={`branch ${active ? 'branch-active' : ''}`}
          onClick={() => onPreview(repair.branch)} aria-pressed={active}>
          <span className="branch-letter" aria-hidden="true">{repair.branch === 'keep' ? 'A' : 'B'}</span>
          <span className="branch-main"><strong>Open {repair.opener}</strong>
            <span>{repair.branch === 'spend' ? 'Spend reserve now' : res ? 'Keep the reserve' : 'Repair filed roles'}</span>
            {reply && <span>Prepare for {reply.champions.join(' + ')}</span>}</span>
          <span className="branch-value"><strong>{repair.edits} {repair.edits === 1 ? 'change' : 'changes'}</strong>
            {res && <span>G{res.game} · {res.champion}</span>}</span>
          {scenario.pinned === repair.branch ? <><Check size={17} className="branch-icon" aria-hidden="true" /><span className="sr-only">Pinned</span></> :
            <ChevronDown size={16} className="branch-icon" aria-hidden="true" />}
        </button>
      })}
    </div>
    {!line && <div className="result-notice" role="status">
      {pending ? 'Checking eligible pools…' : failure ? 'Search unavailable. You can continue drafting manually.' :
        lines.keep?.status === 'timeout' || lines.spend?.status === 'timeout' ? 'Search incomplete. You can continue drafting manually.' :
          lines.keep?.status === 'unavailable' ? keepReasons[0] : 'No playable repair in the filed pools.'}
    </div>}
    {!primary && !pending && keepReasons.length > 0 && lines.keep?.status === 'infeasible' && <div className="result-notice">
      <CircleAlert size={16} /><ul>{keepReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
    </div>}
    {line && <div className="branch-details">
      <div className="repair-proof"><ShieldCheck size={16} /> <span>{line.proven ? 'Minimum for this prefix and filed pools' : 'Best playable line found'}</span>
        <span className="muted">Floor · {comfortLabels[line.worstComfort]}</span></div>
      <div className="lineup" aria-label="Proposed role assignments">
        {line.lineup.map(item => <div key={item.role} className={item.changed ? 'changed' : ''}>
          <span>{item.role}</span><strong>{item.champion}</strong>{item.changed && <small>Changed</small>}
        </div>)}
      </div>
      <div className="branch-actions">
        <button className="button secondary small" onClick={() => onPin(line.branch)}><Check size={15} />
          {scenario.pinned === line.branch ? 'Unpin line' : 'Pin this line'}</button>
        {line.move && <button className="button primary small" onClick={() => onPlay(line.move!)}>Commit {line.move}</button>}
        <button className="button ghost small" onClick={onBrief}>Open brief</button>
      </div>
      <details className="reply-details">
        <summary>{line.coverage?.replies[0] ? `Prepare for ${line.coverage.replies[0].champions.join(' + ')}` : 'Reply coverage and priorities'}
          <ChevronDown size={15} /></summary>
        <div>
          <p>Priorities are changed filed slots, lost comfort tiers, then reply coverage. A reserve is evaluated at the start of its future game.</p>
          {line.coverage ? <>
            <p><strong>{percent(line.coverage.covered)} covered</strong> · {percent(1 - line.coverage.examined)} unexamined · {line.coverage.horizon} opposing {line.coverage.horizon === 1 ? 'slot' : 'slots'}.</p>
            <p>Reply probabilities use eligible LCS draft choices before 23 May 2026 and a shared analyst role sheet.
              {line.coverage.afterPicks.length > 1 && ` Horizon starts after ${line.coverage.afterPicks.join(' + ')}.`}</p>
            <table><thead><tr><th>Modeled reply</th><th>Mass</th><th>Filed line</th></tr></thead><tbody>
              {line.coverage.replies.map(reply => <tr key={reply.champions.join('/')}><td>{reply.champions.join(' + ')}</td>
                <td>{percent(reply.mass)}</td><td>{reply.survives ? 'Playable' : 'Replan'}</td></tr>)}
            </tbody></table>
            {line.coverage.adverse && <p>Adverse legal reply: <strong>{line.coverage.adverse.champions[0]}</strong>. {other(plan.team) === 'away' ? scenario.names.away : scenario.names.home} can enter it on their turn.</p>}
          </> : <p>Reply coverage appears when an opposing slot is reachable from this decision.</p>}
        </div>
      </details>
    </div>}
  </section>
}
