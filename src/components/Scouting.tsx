import { useMemo, useState } from 'react'
import { BarChart3, ChevronDown, Database } from 'lucide-react'
import { rankedTendencies, scouting, snapshot } from '../core/scouting'
import type { Cohort, Filters, ScoutingRow } from '../core/scouting'

export const percent = (value: number | null | undefined) => value == null ? '—' : `${Math.round(value * 100)}%`
const cohorts: Cohort[] = ['G1', 'G2', 'G3+', 'G3', 'G4', 'G5']
const opponents = [...new Set(snapshot.games.flatMap(row => [row.blue, row.red]))].sort()
const patches = [...new Set(snapshot.games.map(row => row.patch))].sort()

function EvidenceRow({ name, label, observed, reference, shrink }: {
  name: string; label: string; observed: ScoutingRow; reference: ScoutingRow; shrink: number | null
}) {
  const interval = observed.interval ? observed.interval.map(percent).join('–') : '—'
  return <div className="evidence-row">
    <div className="evidence-label"><span>{label}</span><span className="evidence-count">{observed.hits}/{observed.eligible}</span></div>
    <div className="evidence-name"><strong>{name}</strong><span>{percent(observed.rate)}</span></div>
    <div className="evidence-track" aria-hidden="true"><div style={{ width: percent(observed.rate ?? 0) }} /></div>
    <div className="evidence-note">League {percent(reference.rate)} · 95% CI {interval}</div>
    <div className="evidence-note">Shrunk {percent(shrink)} · {observed.eligible}/{observed.total} eligible</div>
  </div>
}

export function Scouting({ team }: { team: string }) {
  const [cohort, setCohort] = useState<Cohort>('G3+')
  const [evidenceOpen] = useState(() => !window.matchMedia('(max-width: 610px)').matches)
  const [filters, setFilters] = useState<Filters>({})
  const [rowName, setRowName] = useState('')
  const recognized = opponents.includes(team)
  const rankings = useMemo(() => recognized ? {
    ban: rankedTendencies(team, 'ban', cohort, filters),
    pick: rankedTendencies(team, 'pick', cohort, filters),
  } : null, [team, cohort, filters, recognized])
  const banName = rowName || (team === 'FlyQuest' ? 'Orianna' : rankings?.ban[0]?.champion)
  const ban = banName ? scouting(team, 'ban', banName, cohort, filters) : null
  const pick = rankings?.pick[0]
  return <aside className="scouting" aria-label="Opponent evidence">
    <details className="scouting-panel" open={evidenceOpen}>
      <summary><span><BarChart3 size={17} /> Opponent evidence</span><ChevronDown size={16} /></summary>
      <div className="scouting-body">
        <p className="scouting-context"><strong>{team}</strong><span>LCS · Before 23 May 2026</span></p>
        {recognized ? <>
          <div className="segments" role="group" aria-label="Scouting game cohort">
            {cohorts.map(value => <button key={value} aria-pressed={cohort === value} onClick={() => setCohort(value)}>{value}</button>)}
          </div>
          {ban && banName && <EvidenceRow name={banName} label="First ban" observed={ban.observed} reference={ban.league} shrink={ban.shrunk} />}
          {pick ? <EvidenceRow name={pick.champion} label="First pick rotation" observed={pick.observed} reference={pick.league} shrink={pick.shrunk} /> :
            <p className="muted text-sm">No first pick observations meet these filters.</p>}
          <details className="source-details">
            <summary><span><Database size={15} /> Cohort and source</span><ChevronDown size={15} /></summary>
            <div className="source-content">
              <p>One opportunity per team and game. Champions used in a prior game or removed earlier in the current draft are excluded.</p>
              <p>League reference excludes {team}. The shrunk estimate adds eight reference opportunities. The interval describes the raw rate.</p>
              <label>First ban champion<select value={rowName} onChange={event => setRowName(event.target.value)}>
                <option value="">Featured champion</option>
                {rankings?.ban.map(item => <option key={item.champion}>{item.champion}</option>)}
              </select></label>
              <label>Patch<select value={filters.patch ?? ''} onChange={event => setFilters({ ...filters, patch: event.target.value })}>
                <option value="">All patches</option>{patches.map(patch => <option key={patch}>{patch}</option>)}
              </select></label>
              <label>Map side<select value={filters.side ?? ''} onChange={event =>
                setFilters({ ...filters, side: (event.target.value || undefined) as Filters['side'] })}>
                <option value="">Both</option><option value="blue">Blue</option><option value="red">Red</option>
              </select></label>
              <label>Draft order<select value={filters.order ?? ''} onChange={event =>
                setFilters({ ...filters, order: (event.target.value || undefined) as Filters['order'] })}>
                <option value="">Both</option><option value="first">First</option><option value="second">Second</option>
              </select></label>
              <label>Opponent matchup<select value={filters.opponent ?? ''} onChange={event =>
                setFilters({ ...filters, opponent: event.target.value })}>
                <option value="">All opponents</option>{opponents.filter(name => name !== team).map(name => <option key={name}>{name}</option>)}
              </select></label>
              <label className="check"><input type="checkbox" checked={!!filters.matched}
                onChange={event => setFilters({ ...filters, matched: event.target.checked })} /> Series reaching Game 3</label>
              <a href={`https://github.com/DeusExMachina1993/LoL-Draft/tree/${snapshot.revision}/2026`} target="_blank" rel="noreferrer">Pinned LoL-Draft records</a>
            </div>
          </details>
        </> : <p className="muted">Team evidence is available for teams in the bundled LCS snapshot.</p>}
      </div>
    </details>
  </aside>
}
