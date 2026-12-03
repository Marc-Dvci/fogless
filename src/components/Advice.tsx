import { banTargets, takeTargets, type Target } from '../core/advice'
import type { Pack } from '../core/pack'
import { percent, ROLE_LABEL } from '../core/scout'
import { otherTeam, type SeriesState } from '../core/series'
import type { Outlook } from '../core/simulate'
import { Portrait } from './Portrait'

type Props = { pack: Pack; series: SeriesState; us: string; outlook: Outlook | null; pending: boolean }

const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`

/** What the simulation says the coach can take from the opponent, at a ban and at a pick. */
export function Advice({ pack, series, us, outlook, pending }: Props) {
  const them = otherTeam(series, us)
  const theirName = pack.memory.teams[them]?.name ?? them
  const bans = outlook ? banTargets(pack, series, outlook, us) : []
  const takes = outlook ? takeTargets(pack, series, outlook, us) : []
  const games = series.games.length
  const reachLast = outlook ? outlook.reach[series.bestOf] ?? (games === series.bestOf ? 1 : 0) : 0
  return (
    <aside className={`advice ${pending ? 'is-pending' : ''}`} aria-busy={pending} aria-labelledby="advice-title">
      <header>
        <p className="eyebrow">Your move</p>
        <h2 id="advice-title">What you can take from {theirName}</h2>
      </header>
      <section aria-labelledby="ban-title">
        <h3 id="ban-title">Ban what they want this game</h3>
        <p className="hint">Chance that {theirName} picks it later in Game {games}, from simulated finishes of the series, calibrated on 2026 series.</p>
        <TargetList targets={bans} value={t => t.thisGame} proofOf={t => t.theirs} empty={outlook ? 'Nothing left to ban this game.' : null} />
      </section>
      <section aria-labelledby="take-title">
        <h3 id="take-title">Take it before they can</h3>
        <p className="hint">A pick is burned for both teams. Chance that {theirName} plays it before the series ends, for champions one of your players also plays.</p>
        <TargetList targets={takes} value={t => t.restOfSeries} proofOf={t => t.ours} theirs empty={outlook ? 'None of their likely picks sit in your open roles.' : null} />
      </section>
      <p className="footnote">
        {outlook
          ? `${outlook.rollouts} finishes of this series simulated from this slot with the forecast for both teams.${series.bestOf === 5 && games < 5 ? ` Game 5 reached in ${percent(reachLast)}.` : ''}`
          : 'Simulating the rest of the series…'}
      </p>
    </aside>
  )
}

function TargetList({ targets, value, proofOf, theirs = false, empty }: {
  targets: Target[]; value: (t: Target) => number; proofOf: (t: Target) => Target['ours']; theirs?: boolean; empty: string | null
}) {
  if (!targets.length) return <p className="empty">{empty ?? ' '}</p>
  return (
    <ol className="targets">
      {targets.map(t => {
        const proof = proofOf(t)
        return (
          <li key={t.champion}>
            <Portrait champion={t.champion} size={36} eager />
            <span className="target-main">
              <span className="target-name">{t.champion}</span>
              <span className="target-proof">
                {proof ? `${proof.player} · ${ROLE_LABEL[proof.role]} · ${games(proof.games)}, ${proof.wins}–${proof.games - proof.wins}` : 'not played by them this season'}
                {theirs && t.theirs ? ` · theirs: ${t.theirs.player} ${games(t.theirs.games)}` : ''}
              </span>
            </span>
            <span className="target-p">{percent(value(t))}</span>
          </li>
        )
      })}
    </ol>
  )
}
