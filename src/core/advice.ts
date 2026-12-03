import calibration from '../data/calibration.json'
import { applyCalibration } from './calibration'
import { openRoles } from './forecast'
import { ROLES, type Kind, type Pack, type Role } from './pack'
import type { Outlook } from './simulate'
import { current, otherTeam, picksOf, turnOf, unavailable, type SeriesState } from './series'

export type Proof = { player: string; role: Role; games: number; wins: number }

export type Want = {
  champion: string
  /** Calibrated chance that the opponent picks the champion later in this game. */
  thisGame: number
  /** Calibrated chance that the opponent picks it in this game or a later one. */
  restOfSeries: number
  /** Calibrated chance that we would pick it in a later game: what taking it now spends. */
  ourLater: number
  theirs: Proof | null
  ours: Proof | null
  /** One of our players has played it at least twice this season in a role we still need. */
  takeable: boolean
}

/** Season games and wins of a team's player on a champion, from the scouting tables. */
export function proof(pack: Pack, team: string, champion: string, roles: readonly Role[] = ROLES): Proof | null {
  const scout = pack.scout[team]
  if (!scout) return null
  let best: Proof | null = null
  for (const [player, row] of Object.entries(scout.players)) {
    if (!roles.includes(row.role)) continue
    const hit = row.pool.find(([c]) => c === champion)
    if (hit && (!best || hit[1] > best.games)) {
      best = { player: pack.memory.players[player]?.name ?? player, role: row.role, games: hit[1], wins: hit[2] }
    }
  }
  return best
}

/** Roles a team still has to fill in the current game, most likely first. */
export function rolesLeft(pack: Pack, series: SeriesState, team: string): Role[] {
  const open = openRoles(picksOf(current(series), team), pack.priors)
  return ROLES.filter((_, i) => open[i] > 0.5)
}

/** Our next action in the current game: a ban, a pick, or nothing left. */
export function ourNext(series: SeriesState, us: string): Kind | null {
  const game = current(series)
  if (game.winner) return null
  for (let i = game.actions.length; i < 20; i++) {
    const turn = turnOf(series, game, i)
    if (turn?.team === us) return turn.kind
  }
  return null
}

/** Every champion the opponent may still pick, with the evidence and what each option costs us. */
export function wants(pack: Pack, series: SeriesState, outlook: Outlook, us: string): Want[] {
  const them = otherTeam(series, us)
  const gone = unavailable(series)
  const theirRoles = rolesLeft(pack, series, them)
  const ourRoles = rolesLeft(pack, series, us)
  const champions = new Set([...Object.keys(outlook.thisGame[them] ?? {}), ...Object.keys(outlook.laterGames[them] ?? {})])
  const out: Want[] = []
  for (const champion of champions) {
    if (gone.has(champion)) continue
    const now = outlook.thisGame[them]?.[champion] ?? 0
    const later = outlook.laterGames[them]?.[champion] ?? 0
    const ours = proof(pack, us, champion, ourRoles.length ? ourRoles : ROLES)
    out.push({
      champion,
      thisGame: applyCalibration(now, calibration.thisGame),
      restOfSeries: applyCalibration(Math.min(1, now + later), calibration.restOfSeries),
      ourLater: applyCalibration(outlook.laterGames[us]?.[champion] ?? 0, calibration.restOfSeries),
      theirs: proof(pack, them, champion, theirRoles.length ? theirRoles : ROLES),
      ours,
      takeable: !!ours && ours.games >= 2 && ourRoles.includes(ours.role),
    })
  }
  return out
}

/**
 * What the opponent wants, ordered for the action we take next: by this game at a ban, because
 * a ban lasts one game, and by the rest of the series at a pick, because a pick lasts the series.
 */
export function wanted(pack: Pack, series: SeriesState, outlook: Outlook, us: string, limit = 6) {
  const next = ourNext(series, us)
  const all = wants(pack, series, outlook, us)
  const key = (w: Want) => (next === 'pick' ? w.restOfSeries : w.thisGame)
  return { next, rows: all.sort((a, b) => key(b) - key(a)).slice(0, limit) }
}

/** Champions the opponent is most likely to pick in this game: what a ban removes. */
export function banTargets(pack: Pack, series: SeriesState, outlook: Outlook, us: string, limit = 5) {
  return wants(pack, series, outlook, us).sort((a, b) => b.thisGame - a.thisGame).slice(0, limit)
}

/** Champions the opponent is likely to play before the series ends that one of our players can take now. */
export function takeTargets(pack: Pack, series: SeriesState, outlook: Outlook, us: string, limit = 5) {
  return wants(pack, series, outlook, us)
    .filter(t => t.takeable)
    .sort((a, b) => b.restOfSeries - a.restOfSeries)
    .slice(0, limit)
}
