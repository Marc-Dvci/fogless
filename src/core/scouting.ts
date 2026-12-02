import scoutData from '../data/scout.json'
import { catalog } from './plan'
import { activeGame, availability, other, transition, turn } from './rules'
import type { Champion, Series, Side, Team } from './rules'
import type { Repair, Reply, ReplyCoverage } from './repair'

export type Cohort = 'G1' | 'G2' | 'G3+' | 'G3' | 'G4' | 'G5'
export type Filters = { patch?: string; side?: Side; order?: 'first' | 'second'; opponent?: string; matched?: boolean }
export type ScoutingRow = { hits: number; eligible: number; total: number; rate: number | null; interval: [number, number] | null }
export type ScoutGame = {
  id: string; series: string; game: number; date: string; patch: string; blue: string; red: string;
  first: Side; winner: Side; lockouts: string[]; actions: (string | null)[]
}
export const snapshot = scoutData as { games: ScoutGame[]; cutoff: string; revision: string }
const catalogSet = new Set(catalog)
const decisionSlot = (rotation: 'ban' | 'pick', first: boolean) => (rotation === 'ban' ? 0 : 6) + Number(!first)
const onGame = (row: ScoutGame, cohort: Cohort) => cohort === 'G3+' ? row.game >= 3 : row.game === Number(cohort[1])
const teamOn = (row: ScoutGame, side: Side) => row[side]

export function scouting(team: string, rotation: 'ban' | 'pick', champion: Champion, cohort: Cohort, filters: Filters = {}) {
  const seriesWithLateGame = new Set(snapshot.games.filter(row => row.game >= 3).map(row => row.series))
  const teams = snapshot.games.flatMap(row =>
    onGame(row, cohort) && (!filters.patch || filters.patch === row.patch) &&
    (!filters.matched || seriesWithLateGame.has(row.series))
      ? ([{ row, side: 'blue' as const }, { row, side: 'red' as const }]).filter(({ side }) =>
        (!filters.side || filters.side === side) && (!filters.order || (row.first === side) === (filters.order === 'first')) &&
        (!filters.opponent || teamOn(row, side === 'blue' ? 'red' : 'blue') === filters.opponent))
      : [])
  const teamRows = teams.filter(({ row, side }) => teamOn(row, side) === team)
  const reference = teams.filter(({ row, side }) => teamOn(row, side) !== team)

  function count(rows: typeof teams): ScoutingRow {
    let hits = 0
    let eligible = 0
    for (const { row, side } of rows) {
      const slot = decisionSlot(rotation, row.first === side)
      if (row.lockouts.includes(champion) || row.actions.slice(0, slot).includes(champion)) continue
      eligible++
      if (row.actions[slot] === champion) hits++
    }
    return {
      hits, eligible, total: rows.length, rate: eligible ? hits / eligible : null,
      interval: wilson(hits, eligible),
    }
  }
  const observed = count(teamRows)
  const league = count(reference)
  const shrunk = observed.eligible && league.rate !== null
    ? (observed.hits + 8 * league.rate) / (observed.eligible + 8)
    : null
  return { observed, league, shrunk }
}
export function wilson(hits: number, eligible: number): [number, number] | null {
  if (!eligible) return null
  const z = 1.959963984540054
  const p = hits / eligible
  const scale = 1 + z * z / eligible
  const point = (p + z * z / (2 * eligible)) / scale
  const error = z * Math.sqrt(p * (1 - p) / eligible + z * z / (4 * eligible * eligible)) / scale
  return [Math.max(0, point - error), Math.min(1, point + error)]
}

export function rankedTendencies(team: string, rotation: 'ban' | 'pick', cohort: Cohort, filters: Filters = {}) {
  return catalog.map(champion => ({ champion, ...scouting(team, rotation, champion, cohort, filters) }))
    .filter(row => row.observed.hits > 0)
    .sort((a, b) => (b.shrunk ?? b.observed.rate ?? 0) - (a.shrunk ?? a.observed.rate ?? 0) ||
      b.observed.hits - a.observed.hits || a.champion.localeCompare(b.champion))
}

type Counts = { eligible: number; chosen: number }
type PolicyContext = { slot: number; team: string; side: Side; patch: string; late: boolean }
type Features = { league: number; team: number; patch: number; stage: number; side: number }
const cache = new Map<string, Map<Champion, Features>>()

function priorFeatures(context: PolicyContext) {
  const key = JSON.stringify(context)
  const existing = cache.get(key)
  if (existing) return existing
  const groups = [new Map<Champion, Counts>(), new Map<Champion, Counts>(), new Map<Champion, Counts>(),
    new Map<Champion, Counts>(), new Map<Champion, Counts>()]
  for (const row of snapshot.games) {
    const actingSide = turn('home', context.slot)?.team === 'home' ? row.first : row.first === 'blue' ? 'red' : 'blue'
    const qualifies = [true, row[actingSide] === context.team, row.patch === context.patch,
      (row.game >= 3) === context.late, actingSide === context.side]
    const barred = new Set([...row.lockouts, ...row.actions.slice(0, context.slot)])
    for (const champion of catalog) {
      if (barred.has(champion)) continue
      for (const [index, counts] of groups.entries()) {
        if (!qualifies[index]) continue
        let count = counts.get(champion)
        if (!count) {
          count = { eligible: 0, chosen: 0 }
          counts.set(champion, count)
        }
        count.eligible++
        if (row.actions[context.slot] === champion) count.chosen++
      }
    }
  }
  const features = new Map(catalog.map(champion => {
    const [league, ...subgroups] = groups.map(group => group.get(champion) ?? { eligible: 0, chosen: 0 })
    const base = (league.chosen + 0.5) / (league.eligible + 12)
    const ratios = subgroups.map(count => Math.log((count.chosen + 8 * base) / (count.eligible + 8) / base))
    return [champion, { league: Math.log(base), team: ratios[0], patch: ratios[1], stage: ratios[2], side: ratios[3] }]
  }))
  if (cache.size >= 100) cache.clear()
  cache.set(key, features)
  return features
}

export type PolicyWeights = [number, number, number, number, number]
const fallback: PolicyWeights = [1, 0, 0, 0, 0]
export type Policy = { pick: PolicyWeights; ban: PolicyWeights }
export function nextDistribution(series: Series, names: Record<Team, string>, patch: string, policy?: Policy) {
  const game = activeGame(series)
  const slot = game.actions.length
  const action = turn(game.selection.first, slot)
  if (!action) return []
  const side = action.team === game.selection.blue ? 'blue' : 'red'
  const prior = priorFeatures({ slot, team: names[action.team], side, patch, late: series.games.length >= 3 })
  const unavailable = availability(series)
  const weights = policy?.[action.kind] ?? fallback
  const scores = catalog.filter(champion => !unavailable.has(champion)).map(champion => {
    const f = prior.get(champion)!
    const score = Math.exp(f.league * weights[0] + f.team * weights[1] + f.patch * weights[2] +
      f.stage * weights[3] + f.side * weights[4])
    return { champion, score }
  })
  const total = scores.reduce((sum, item) => sum + item.score, 0)
  return scores.sort((a, b) => b.score - a.score || a.champion.localeCompare(b.champion))
    .map(({ champion, score }) => ({ champion, mass: score / total }))
}

export function opponentCoverage(series: Series, team: Team, names: Record<Team, string>, patch: string, policy?: Policy) {
  const sequences = new Map<Champion | null, { state: Series; replies: Omit<Reply, 'survives'>[]; horizon: number }>()
  return (candidate: Repair): ReplyCoverage | null => {
    let entry = sequences.get(candidate.move)
    if (!entry) {
      const state = candidate.move ? transition(series, { type: 'action', champion: candidate.move }, catalogSet) : series
      const game = activeGame(state)
      if (turn(game.selection.first, game.actions.length)?.team !== other(team)) return null
      const horizon = turn(game.selection.first, game.actions.length + 1)?.team === other(team) ? 2 : 1
      const firstReplies = nextDistribution(state, names, patch, policy).slice(0, 3)
      const replies = firstReplies.flatMap(({ champion, mass }) => {
        if (horizon === 1) return [{ champions: [champion], mass }]
        const prefix = transition(state, { type: 'action', champion }, catalogSet)
        return nextDistribution(prefix, names, patch, policy).slice(0, 2).map(second =>
          ({ champions: [champion, second.champion], mass: mass * second.mass }))
      })
      entry = { state, replies, horizon }
      sequences.set(candidate.move, entry)
    }
    const game = activeGame(entry.state)
    const lineup = new Set(candidate.lineup.map(item => item.champion))
    const reserves = new Set(candidate.reserves.map(item => item.champion))
    function survives(champions: Champion[]) {
      return champions.every((champion, offset) => !lineup.has(champion) &&
        !(reserves.has(champion) && turn(game.selection.first, game.actions.length + offset)?.kind === 'pick'))
    }
    const replies = entry.replies.map(reply => ({ ...reply, survives: survives(reply.champions) }))
    const unavailable = availability(entry.state)
    const next = turn(game.selection.first, game.actions.length)
    const threatens = [...(next?.kind === 'pick' ? reserves : []), ...lineup].find(champion => !unavailable.has(champion))
    const adverse = threatens ? { champions: [threatens], mass: 0, survives: false } : null
    return {
      replies, examined: replies.reduce((sum, item) => sum + item.mass, 0),
      covered: replies.reduce((sum, item) => sum + (item.survives ? item.mass : 0), 0),
      adverse, horizon: entry.horizon,
    }
  }
}
