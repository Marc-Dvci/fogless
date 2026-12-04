import { optionFor, wanted } from '../core/advice'
import type { Pack } from '../core/pack'
import { fearlessShift, percent, poolsInSeries, repeatedBans, ROLE_LABEL } from '../core/scout'
import { burned, current, otherTeam, unavailable, wins, type SeriesState } from '../core/series'
import type { Outlook } from '../core/simulate'
import { Portrait } from './Portrait'

type Props = { pack: Pack; series: SeriesState; us: string; outlook: Outlook | null }

/** One printable page for the next game: what is gone, what they want with one option each, who runs thin. */
export function BriefView({ pack, series, us, outlook }: Props) {
  const them = otherTeam(series, us)
  const name = (team: string) => pack.memory.teams[team]?.name ?? team
  const game = current(series)
  const gone = unavailable(series)
  const lockouts = [...burned(series).entries()]
  const score = wins(series)
  const scout = pack.scout[them]
  const side = game.blue === them ? 'blue' : 'red'
  const macro = scout?.macro[side]
  const thin = (team: string) => poolsInSeries(pack, team, gone).sort((a, b) => a.left - b.left).slice(0, 3)
  const bans = scout ? repeatedBans(scout, 60).filter(b => !gone.has(b.champion)).slice(0, 5) : []
  const want = outlook ? wanted(pack, series, outlook, us, 8) : null
  const later = scout ? fearlessShift(scout, 12).late.filter(r => !gone.has(r.champion)).slice(0, 5) : []
  const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`
  return (
    <article className="brief" aria-label="Brief">
      <div className="brief-actions">
        <button type="button" className="primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <header>
        <p className="eyebrow">Game {series.games.length} brief · data as of {pack.asOf}</p>
        <h1>{name(us)} {score[us]}–{score[them]} {name(them)}</h1>
        <p>{name(game.first)} drafts first · {name(game.blue)} on blue · {lockouts.length} champions burned</p>
      </header>
      <section>
        <h2>Burned</h2>
        <p className="brief-burned">{lockouts.map(([c, g]) => <span key={c}><Portrait champion={c} size={20} state="burned" decorative />{c} <small>G{g}</small></span>)}</p>
      </section>
      <section>
        <h2>What {name(them)} wants{want?.next ? ` · your next action is a ${want.next}` : ''}</h2>
        {want ? (
          <table className="brief-wants">
            <thead>
              <tr><th scope="col">Champion</th><th scope="col">Their player</th><th scope="col">This game</th><th scope="col">Series</th><th scope="col">Option</th></tr>
            </thead>
            <tbody>
              {want.rows.map(w => {
                const option = optionFor(w, want.next, want.slots)
                return (
                  <tr key={w.champion}>
                    <th scope="row">{w.champion}</th>
                    <td>{w.theirs ? `${w.theirs.player}, ${games(w.theirs.games)}` : 'not in their pools'}</td>
                    <td>{percent(w.thisGame)}</td>
                    <td>{percent(w.restOfSeries)}</td>
                    <td><b>{option.label}</b>{(option.kind === 'take' || option.kind === 'ban or take') && w.ours ? ` · ${w.ours.player}, ${games(w.ours.games)} · you would play it later in ${percent(w.ourLater)}` : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : <p>Simulating…</p>}
      </section>
      <div className="brief-columns">
        <section>
          <h2>Their repeated bans, still open</h2>
          {scout && <ol>{bans.map(b => <li key={b.champion}><b>{b.champion}</b> {b.n} of {b.games}</li>)}</ol>}
        </section>
        {scout && (
          <section>
            <h2>What they turn to in Games 3 to 5, still open</h2>
            {later.length
              ? <ol>{later.map(r => <li key={r.champion}><b>{r.champion}</b> {r.g3.hits} of {r.g3.total} in G3+, {r.g1.hits} of {r.g1.total} in G1</li>)}</ol>
              : <p>No late-series pick of theirs is still available.</p>}
          </section>
        )}
        <section>
          <h2>Who runs thin</h2>
          {[them, us].map(team => (
            <ol key={team} className="brief-thin">
              {thin(team).map(row => <li key={row.role}><b>{row.name}</b> ({name(team)}, {ROLE_LABEL[row.role]}) {row.left} of {row.proven} proven available</li>)}
            </ol>
          ))}
        </section>
        {macro && (
          <section>
            <h2>On {side} side, first 15 minutes</h2>
            <ol>
              <li>Jungler starts top side <b>{macro.startSide.top ?? 0}</b>, bot side <b>{macro.startSide.bot ?? 0}</b> of {macro.games}</li>
              <li>First scuttle top <b>{macro.scuttle.top ?? 0}</b>, bot <b>{macro.scuttle.bot ?? 0}</b></li>
              <li>First epic monster theirs in <b>{macro.firstObjectiveOurs}</b> of {macro.games}</li>
              <li>First blood theirs in <b>{macro.firstBlood}</b> of {macro.games}</li>
            </ol>
          </section>
        )}
      </div>
      <footer>Fogless · GRID official match data, {pack.source.games.toLocaleString('en-US')} games before {pack.asOf}</footer>
    </article>
  )
}
