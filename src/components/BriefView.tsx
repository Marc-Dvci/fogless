import { banTargets, takeTargets } from '../core/advice'
import type { Pack } from '../core/pack'
import { percent, poolsInSeries, repeatedBans, ROLE_LABEL } from '../core/scout'
import { burned, current, otherTeam, unavailable, wins, type SeriesState } from '../core/series'
import type { Outlook } from '../core/simulate'
import { Portrait } from './Portrait'

type Props = { pack: Pack; series: SeriesState; us: string; outlook: Outlook | null }

/** One printable page for the next game: what is gone, what to ban, what to take, who runs thin. */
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
  const thin = poolsInSeries(pack, them, gone).sort((a, b) => a.left - b.left).slice(0, 3)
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
      <div className="brief-columns">
        <section>
          <h2>Ban what they want this game</h2>
          {outlook ? (
            <ol>{banTargets(pack, series, outlook, us).map(t => <li key={t.champion}><b>{t.champion}</b> {percent(t.thisGame)}{t.theirs ? ` · ${t.theirs.player} ${t.theirs.games === 1 ? '1 game' : `${t.theirs.games} games`}` : ''}</li>)}</ol>
          ) : <p>Simulating…</p>}
        </section>
        <section>
          <h2>Take it before they can</h2>
          {outlook ? (
            <ol>{takeTargets(pack, series, outlook, us).map(t => <li key={t.champion}><b>{t.champion}</b> {percent(t.restOfSeries)} before the series ends{t.ours ? ` · ${t.ours.player} ${t.ours.games === 1 ? '1 game' : `${t.ours.games} games`} · you would play it later in ${percent(t.ourLater)}` : ''}</li>)}</ol>
          ) : <p>Simulating…</p>}
        </section>
        <section>
          <h2>Their repeated bans</h2>
          {scout && <ol>{repeatedBans(scout, 5).map(b => <li key={b.champion}><b>{b.champion}</b> {b.n} of {b.games}</li>)}</ol>}
        </section>
        <section>
          <h2>Who runs thin</h2>
          <ol>{thin.map(row => <li key={row.role}><b>{row.name}</b> ({ROLE_LABEL[row.role]}) {row.left} of {row.proven} proven available</li>)}</ol>
        </section>
      </div>
      {macro && (
        <section>
          <h2>{name(them)} on {side} side, first fifteen minutes ({macro.games} games)</h2>
          <p>Jungler started top side {macro.startSide.top ?? 0}, bot side {macro.startSide.bot ?? 0}. First scuttle top {macro.scuttle.top ?? 0}, bot {macro.scuttle.bot ?? 0}. First epic monster theirs in {macro.firstObjectiveOurs} of {macro.games}. First blood in {macro.firstBlood} of {macro.games}.</p>
        </section>
      )}
      <footer>Fogless · GRID official match data · forecast and scouting from the {pack.source.games.toLocaleString('en-US')} games played before {pack.asOf}</footer>
    </article>
  )
}
