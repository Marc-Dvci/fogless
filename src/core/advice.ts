import calibration from '../data/calibration.json'
import { applyCalibration } from './calibration'
import { ROLES, type Pack, type Role } from './pack'
import { openRoles } from './forecast'
import type { Outlook } from './simulate'
import { current, otherTeam, picksOf, unavailable, type SeriesState } from './series'

export type Proof = { player: string; role: Role; games: number; wins: number }

export type Target = {
  champion: string
  /** Calibrated chance that the opponent picks the champion later in this game. */
  thisGame: number
  /** Calibrated chance that the opponent picks it in this game or a later one. */
  restOfSeries: number
  theirs: Proof | null
  ours: Proof | null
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

function targets(pack: Pack, series: SeriesState, outlook: Outlook, us: string): Target[] {
  const them = otherTeam(series, us)
  const gone = unavailable(series)
  const theirRoles = rolesLeft(pack, series, them)
  const ourRoles = rolesLeft(pack, series, us)
  const champions = new Set([...Object.keys(outlook.thisGame[them] ?? {}), ...Object.keys(outlook.laterGames[them] ?? {})])
  const out: Target[] = []
  for (const champion of champions) {
    if (gone.has(champion)) continue
    const thisGame = outlook.thisGame[them]?.[champion] ?? 0
    const later = outlook.laterGames[them]?.[champion] ?? 0
    out.push({
      champion,
      thisGame: applyCalibration(thisGame, calibration.thisGame),
      restOfSeries: applyCalibration(Math.min(1, thisGame + later), calibration.restOfSeries),
      theirs: proof(pack, them, champion, theirRoles.length ? theirRoles : ROLES),
      ours: proof(pack, us, champion, ourRoles.length ? ourRoles : ROLES),
    })
  }
  return out
}

/** Champions the opponent is most likely to pick in this game: what a ban removes. */
export function banTargets(pack: Pack, series: SeriesState, outlook: Outlook, us: string, limit = 5) {
  return targets(pack, series, outlook, us).sort((a, b) => b.thisGame - a.thisGame).slice(0, limit)
}

/**
 * Champions the opponent is likely to play before the series ends that one of our players also
 * plays in a role we still need. Picking one plays it now and removes it from their pool for
 * the rest of a Fearless series.
 */
export function takeTargets(pack: Pack, series: SeriesState, outlook: Outlook, us: string, limit = 5) {
  return targets(pack, series, outlook, us)
    .filter(t => t.ours && t.ours.games >= 2)
    .sort((a, b) => b.restOfSeries - a.restOfSeries)
    .slice(0, limit)
}
