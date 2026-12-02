import { Download, Printer } from 'lucide-react'
import type { Scenario } from '../core/plan'
import { comfortLabels, playableIn } from '../core/plan'
import type { Repair } from '../core/repair'
import { availability, other, score } from '../core/rules'
import { scouting } from '../core/scouting'
import { percent } from './Scouting'

export function Brief({ scenario, revision, line, alternate, onExport }: {
  scenario: Scenario; revision: number; line?: Repair | null; alternate?: Repair | null; onExport: () => void
}) {
  const { names, plan, series } = scenario
  const game = series.games.length
  const wins = score(series)
  const opponent = names[other(plan.team)]
  const trigger = plan.opener ? availability(series).get(plan.opener) : undefined
  const threat = line?.coverage?.adverse?.champions[0]
  const alternatePlayable = alternate && threat && !alternate.lineup.some(item => item.champion === threat) &&
    !alternate.reserves.some(item => item.champion === threat)
  const evidence = scouting(opponent, 'ban', 'Orianna', 'G3+').observed
  return <div className="brief-view">
    <div className="view-title no-print"><div><h1>Coach brief</h1><p>One-page handoff for your selected line.</p></div>
      <div className="button-row"><button className="button secondary" onClick={onExport}><Download size={17} /> Export scenario</button>
        <button className="button primary" disabled={!line} onClick={() => window.print()}><Printer size={17} /> Print brief</button></div>
    </div>
    <article className="brief-paper">
      <header className="brief-heading"><div><p className="overline">Flight Plan · Draft rehearsal</p>
        <h2>{line ? `Open ${line.opener}` : 'Prepare a playable line'}</h2></div>
        <div><p>Game {game} · Bo{series.format}</p><p>Patch {scenario.patch} · Revision {revision}</p></div>
      </header>
      <p className="brief-trigger"><strong>Trigger</strong> {trigger === 'Banned this game' ? `${opponent} vetoes ${plan.opener}.` :
        trigger && trigger !== 'Picked this game' ? `${plan.opener} becomes unavailable. ${trigger}.` :
          threat ? `${opponent} can reply with ${threat}.` : 'Review the recorded draft prefix before applying this line.'}</p>
      <p className="muted text-sm">{names.home} {wins.home}–{wins.away} {names.away} · {scenario.source === 'lcs-2026-spring' ? 'LCS Spring Playoffs · Illustrative coach plan' : 'Manual rehearsal'}</p>
      {line ? <>
        <div className="brief-section">
          <h3>Role assignments</h3>
          <table><thead><tr><th>Role</th><th>Champion</th><th>Comfort</th><th>Filed change</th></tr></thead>
            <tbody>{line.lineup.map(item => <tr key={item.role}><th scope="row">{item.role}</th><td>{item.champion}</td>
              <td>{comfortLabels[item.comfort]}</td><td>{item.changed ? `From ${plan.filed[item.role]}` : '—'}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="brief-section">
          <h3>Fallback and reserve</h3>
          {alternate && <p><strong>Alternate</strong> Open {alternate.opener} · {alternate.edits} changed slots
            {alternate.reserves.map(reserve => ` · G${reserve.game} ${reserve.champion}`).join('')}.
            {alternatePlayable ? ` Check this line if ${opponent} replies with ${threat}.` : ''}</p>}
          {threat && !alternatePlayable && <p>If {opponent} takes {threat}, enter the reply and review the updated repair before committing.</p>}
          {line.reserves.map(reserve => <p key={`${reserve.game}/${reserve.role}`}><strong>If the series reaches Game {reserve.game}</strong> {reserve.role} · {reserve.champion}.
            Recheck after the opening bans.</p>)}
          <p>Flex roles: {line.lineup.filter(item =>
            Object.values(plan.pools).filter(pool => pool.some(option => playableIn(option, game) && option.champion === item.champion)).length > 1)
            .map(item => item.champion).join(', ') || 'None filed for these five assignments'}.</p>
        </div>
        <div className="brief-section">
          <h3>Scouting and scope</h3>
          {evidence.eligible > 0 && <p>{opponent} opened with an Orianna ban in {evidence.hits}/{evidence.eligible} eligible late games.
            LCS data before 23 May 2026 · 95% Wilson interval {evidence.interval?.map(percent).join('–')}.</p>}
          {line.coverage && <p>Covered reply mass {percent(line.coverage.covered)} · {percent(1 - line.coverage.examined)} unexamined · {line.coverage.horizon}-slot horizon.</p>}
          <p>{line.proven ? 'Minimum' : 'Best found'} · {line.edits} changed filed {line.edits === 1 ? 'slot' : 'slots'} within these pools and this draft prefix.</p>
        </div>
      </> : <p>File a playable line in Prepare and Rehearse to print the assignments.</p>}
      <footer>Hard Fearless 2026 v1 · Local scenario export records the draft and player pools.</footer>
    </article>
  </div>
}
