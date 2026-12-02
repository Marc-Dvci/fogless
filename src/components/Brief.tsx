import { Download, Printer } from 'lucide-react'
import type { Scenario } from '../core/plan'
import { comfortLabels, rolePlayer, roles } from '../core/plan'
import { patchProfile } from '../core/patch'
import type { Repair } from '../core/repair'
import { activeGame, availability, other, score } from '../core/rules'
import { scouting, scoutingCutoff } from '../core/scouting'
import { percent } from './Scouting'

export function Brief({ scenario, revision, line, alternate, onExport }: {
  scenario: Scenario; revision: number; line?: Repair | null; alternate?: Repair | null; onExport: () => void
}) {
  const { names, plan, series } = scenario
  const game = series.games.length
  const wins = score(series)
  const opponent = names[other(plan.team)]
  const trigger = plan.opener ? availability(series).get(plan.opener) : undefined
  const blocker = plan.opener && activeGame(series).actions.find(action => action.champion === plan.opener)
  const threat = line?.coverage?.adverse?.champions[0]
  const alternatePlayable = alternate && threat && !alternate.lineup.some(item => item.champion === threat) &&
    !alternate.reserves.some(item => item.champion === threat)
  const differentOpening = line?.coverage?.afterPicks.join('/') !== alternate?.coverage?.afterPicks.join('/')
  const asOf = scoutingCutoff(scenario.patch, scenario.scoutingAsOf)
  const evidence = scouting(opponent, 'ban', 'Orianna', 'G3+', { asOf }).observed
  const alternateRoles = alternate?.lineup.filter(item =>
    line?.lineup.find(assigned => assigned.role === item.role)?.champion !== item.champion)
  const roleMoves = line?.lineup.flatMap(item => {
    const filedRole = roles.find(role => plan.filed[role] === item.champion)
    return filedRole && filedRole !== item.role ? [`${item.champion} from ${filedRole} to ${item.role}`] : []
  }) ?? []
  const reserveGames = [...new Set(line?.reserves.map(reserve => reserve.game))]
  const alternateReserves = alternate?.reserves.filter(reserve => !line?.reserves.some(primary =>
    primary.game === reserve.game && primary.role === reserve.role && primary.champion === reserve.champion)) ?? []
  return <div className="brief-view">
    <div className="view-title no-print"><div><h1>Coach brief</h1><p>One-page handoff for your selected line.</p></div>
      <div className="button-row"><button className="button secondary" onClick={onExport}><Download size={17} /> Export scenario</button>
        <button className="button primary" disabled={!line} onClick={() => window.print()}><Printer size={17} /> Print brief</button></div>
    </div>
    <article className="brief-paper">
      <header className="brief-heading"><div><p className="overline">Flight Plan · Draft rehearsal</p>
        <h2>{line ? `Open ${line.opener}` : 'Prepare a playable line'}</h2></div>
        <div><p>Game {game} · Bo{series.format}</p><p>Patch {scenario.patch}{!patchProfile(scenario.patch) && ' (unchecked)'} · Revision {revision}</p></div>
      </header>
      <p className="brief-trigger"><strong>Trigger</strong> {blocker && blocker.kind === 'ban' ? `${names[blocker.team]} vetoes ${plan.opener}.` :
        blocker && blocker.team !== plan.team ? `${names[blocker.team]} picks ${plan.opener}.` :
        trigger && trigger !== 'Picked this game' ? `${plan.opener} becomes unavailable. ${trigger}.` :
          threat ? `${opponent} can reply with ${threat}.` : 'Review the recorded draft prefix before applying this line.'}</p>
      <p className="muted text-sm">{names.home} {wins.home}–{wins.away} {names.away} · {scenario.source === 'lcs-2026-spring' ? 'LCS Spring Playoffs · Illustrative coach plan' : 'Manual rehearsal'}</p>
      {line ? <>
        <div className="brief-section">
          <h3>Role assignments</h3>
          <table><thead><tr><th>Role</th><th>Champion</th><th>Comfort</th><th>Filed change</th></tr></thead>
            <tbody>{line.lineup.map(item => <tr key={item.role}><th scope="row">{item.role}
              {rolePlayer(plan, item.role, game) && <small className="muted player-name">{rolePlayer(plan, item.role, game)}</small>}
            </th><td>{item.champion}</td>
              <td>{comfortLabels[item.comfort]}</td><td>{item.changed ? `From ${plan.filed[item.role]}` : '—'}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="brief-section">
          <h3>Fallback and reserve</h3>
          {alternate && <p><strong>Alternate</strong> Open {alternate.opener} · {alternate.edits} changed slots.
            {alternatePlayable && (differentOpening
              ? ` Choose this before locking your picks if you expect ${opponent} to take ${threat}.`
              : ` Use this line if ${opponent} replies with ${threat}.`)}</p>}
          {!!alternateRoles?.length && <p><strong>Alternate assignments</strong> {alternateRoles.map(item =>
            `${item.role} · ${item.champion}`).join(', ')}.</p>}
          {!!alternateReserves.length && <p><strong>Alternate reserve changes</strong> {alternateReserves.map(reserve =>
            `G${reserve.game} ${reserve.role} · ${reserve.champion}`).join(', ')}.</p>}
          {threat && !alternatePlayable && <p>If {opponent} removes {threat}, enter the reply and review the updated repair.</p>}
          {reserveGames.map(number => <p key={number}><strong>If the series reaches Game {number}</strong>{' '}
            {line.reserves.filter(reserve => reserve.game === number).map(reserve =>
              `${reserve.role} · ${reserve.champion}${rolePlayer(plan, reserve.role, number) ? ` (${rolePlayer(plan, reserve.role, number)})` : ''}`)
              .join(', ')}.</p>)}
          {!!reserveGames.length && <p>Recheck reserves after the opening bans.</p>}
          <p><strong>Role moves</strong> {roleMoves.join(', ') || 'None from the filed lineup'}.</p>
        </div>
        <div className="brief-section">
          <h3>Scouting and scope</h3>
          {evidence.eligible > 0 && <p>{opponent} opened with an Orianna ban in {evidence.hits}/{evidence.eligible} eligible late games.
            LCS data before {asOf} · 95% Wilson interval {evidence.interval?.map(percent).join('–')}.</p>}
          {line.coverage && <p>Covered reply mass {percent(line.coverage.covered)} · {percent(1 - line.coverage.examined)} unexamined · {line.coverage.horizon}-slot horizon.</p>}
          <p>{line.proven ? 'Minimum' : 'Best found'} · {line.edits} changed filed {line.edits === 1 ? 'slot' : 'slots'} within these pools and this draft prefix.</p>
        </div>
      </> : <p>File a playable line in Prepare and Rehearse to print the assignments.</p>}
      <footer>Hard Fearless 2026 v1 · Scenario export includes the draft and its build provenance.</footer>
    </article>
  </div>
}
