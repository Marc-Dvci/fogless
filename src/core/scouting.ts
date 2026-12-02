import scoutData from '../data/scout.json'
import { catalog } from './plan'
import { patchCatalog, patchProfile } from './patch'
import { activeGame, availability, other, transition, turn } from './rules'
import { plausibleFit } from './rolePriors'
import type { Champion, Series, Side, Team } from './rules'
import type { Repair, Reply, ReplyCoverage } from './repair'

export type Cohort = 'G1' | 'G2' | 'G3+' | 'G3' | 'G4' | 'G5'
export type Filters = {
  patch?: string; side?: Side; order?: 'first' | 'second'; opponent?: string
  matched?: boolean; matchedThrough?: 3 | 4 | 5; opponentPool?: 'seen' | 'unseen'; asOf?: string
}
export type ScoutingRow = { hits: number; eligible: number; total: number; rate: number | null; interval: [number, number] | null }
export type ScoutGame = {
  id: string; series: string; game: number; date: string; patch: string; blue: string; red: string;
  first: Side; winner: Side; lockouts: string[]; actions: (string | null)[]
}
export const snapshot = scoutData as { games: ScoutGame[]; cutoff: string; revision: string }
const decisionSlot = (rotation: 'ban' | 'pick', first: boolean) => (rotation === 'ban' ? 0 : 6) + Number(!first)
const onGame = (row: ScoutGame, cohort: Cohort) => cohort === 'G3+' ? row.game >= 3 : row.game === Number(cohort[1])
const teamOn = (row: ScoutGame, side: Side) => row[side]
const seriesDates = new Map<string, { first: string; last: string; reached: number }>()
for (const row of snapshot.games) {
  const series = seriesDates.get(row.series)
  seriesDates.set(row.series, {
    first: series && series.first < row.date ? series.first : row.date,
    last: series && series.last > row.date ? series.last : row.date,
    reached: Math.max(series?.reached ?? 0, row.game),
  })
}
const earlierPools = new Map<string, Set<Champion>>()

export function scoutingCutoff(patch: string, before?: string) {
  const profile = patchProfile(patch)
  let cutoff = snapshot.cutoff
  if (profile && profile.version !== '16.10.1') {
    const [year, minor] = profile.version.split('.').map(Number)
    for (const row of snapshot.games) {
      const version = patchProfile(row.patch)?.version
      if (!version) continue
      const [rowYear, rowMinor] = version.split('.').map(Number)
      if (rowYear > year || (year === rowYear && (rowMinor > minor || (!before && rowMinor === minor)))) {
        cutoff = row.date < cutoff ? row.date : cutoff
      }
    }
  }
  return before && before < cutoff ? before : cutoff
}

function eligibleHistory(row: ScoutGame, asOf: string) {
  return seriesDates.get(row.series)!.last < asOf
}

export function hasScoutingHistory(asOf: string) {
  return snapshot.games.some(row => eligibleHistory(row, asOf))
}

function priorOpponentPool(series: string, team: string) {
  const key = `${series}/${team}`
  const saved = earlierPools.get(key)
  if (saved) return saved
  const start = seriesDates.get(series)!.first
  const picks = new Set<Champion>()
  for (const row of snapshot.games) {
    if (seriesDates.get(row.series)!.last >= start || (row.blue !== team && row.red !== team)) continue
    const side = row.blue === team ? 'blue' : 'red'
    row.actions.forEach((champion, slot) => {
      const actor = turn('home', slot)
      if (champion && actor?.kind === 'pick' && (actor.team === 'home') === (side === row.first)) picks.add(champion)
    })
  }
  earlierPools.set(key, picks)
  return picks
}

export function scouting(team: string, rotation: 'ban' | 'pick', champion: Champion, cohort: Cohort, filters: Filters = {}) {
  const reached = filters.matchedThrough ?? (filters.matched ? 3 : 1)
  const teams = snapshot.games.flatMap(row =>
    onGame(row, cohort) && (!filters.patch || filters.patch === row.patch) &&
    eligibleHistory(row, filters.asOf ?? snapshot.cutoff) &&
    seriesDates.get(row.series)!.reached >= reached
      ? ([{ row, side: 'blue' as const }, { row, side: 'red' as const }]).filter(({ side }) => {
        const opponent = teamOn(row, side === 'blue' ? 'red' : 'blue')
        return (!filters.side || filters.side === side) && (!filters.order || (row.first === side) === (filters.order === 'first')) &&
          (!filters.opponent || opponent === filters.opponent) &&
          (!filters.opponentPool || priorOpponentPool(row.series, opponent).has(champion) === (filters.opponentPool === 'seen'))
      })
      : [])
  const teamRows = teams.filter(({ row, side }) => teamOn(row, side) === team)
  const reference = teams.filter(({ row, side }) => teamOn(row, side) !== team)

  function count(rows: typeof teams): ScoutingRow {
    let hits = 0
    let eligible = 0
    for (const { row, side } of rows) {
      const slot = decisionSlot(rotation, row.first === side)
      if (!patchCatalog(row.patch).has(champion) || row.lockouts.includes(champion) || row.actions.slice(0, slot).includes(champion)) continue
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

export function matchedChange(team: string, rotation: 'ban' | 'pick', champion: Champion, cohort: Cohort, filters: Filters) {
  const reached = filters.matchedThrough ?? (cohort === 'G4' ? 4 : cohort === 'G5' ? 5 : 3)
  const matched = { ...filters, matchedThrough: reached } as const
  const finding = scouting(team, rotation, champion, cohort === 'G1' ? 'G3+' : cohort, matched).observed
  const early = scouting(team, rotation, champion, 'G1', matched).observed
  if (early.rate === null || finding.rate === null) return { early, later: finding, reached, availability: null, choices: null }
  const availability = (finding.eligible / finding.total - early.eligible / early.total) * early.rate
  const choices = finding.eligible / finding.total * (finding.rate - early.rate)
  return { early, later: finding, reached, availability, choices }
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
type PolicyContext = { slot: number; team: string; side: Side; patch: string; late: boolean; asOf: string }
type Features = { league: number; team: number; patch: number; stage: number; side: number }
const cache = new Map<string, Map<Champion, Features>>()

function priorFeatures(context: PolicyContext) {
  const key = JSON.stringify(context)
  const existing = cache.get(key)
  if (existing) return existing
  const groups = [new Map<Champion, Counts>(), new Map<Champion, Counts>(), new Map<Champion, Counts>(),
    new Map<Champion, Counts>(), new Map<Champion, Counts>()]
  for (const row of snapshot.games) {
    if (!eligibleHistory(row, context.asOf)) continue
    const actingSide = turn('home', context.slot)?.team === 'home' ? row.first : row.first === 'blue' ? 'red' : 'blue'
    const qualifies = [true, row[actingSide] === context.team, row.patch === context.patch,
      (row.game >= 3) === context.late, actingSide === context.side]
    const barred = new Set([...row.lockouts, ...row.actions.slice(0, context.slot)])
    for (const champion of patchCatalog(row.patch)) {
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

export type PolicyWeights = [number, number, number, number, number, number]
const fallback: PolicyWeights = [1, 0, 0, 0, 0, 0]
export type Policy = { pick: PolicyWeights; ban: PolicyWeights }
export function nextDistribution(series: Series, names: Record<Team, string>, patch: string, policy?: Policy, asOf = scoutingCutoff(patch)) {
  const game = activeGame(series)
  const slot = game.actions.length
  const action = turn(game.selection.first, slot)
  if (!action || !hasScoutingHistory(asOf)) return []
  const side = action.team === game.selection.blue ? 'blue' : 'red'
  const prior = priorFeatures({ slot, team: names[action.team], side, patch, late: series.games.length >= 3, asOf })
  const unavailable = availability(series)
  const weights = (asOf >= snapshot.cutoff ? policy?.[action.kind] : undefined) ?? fallback
  const team = action.kind === 'pick' ? action.team : other(action.team)
  const roleFit = plausibleFit(game.actions.flatMap(action =>
    action.team === team && action.kind === 'pick' && action.champion ? [action.champion] : []))
  const scores = [...patchCatalog(patch)].filter(champion => !unavailable.has(champion)).map(champion => {
    const f = prior.get(champion)!
    const score = Math.exp(f.league * weights[0] + f.team * weights[1] + f.patch * weights[2] +
      f.stage * weights[3] + f.side * weights[4] + roleFit(champion) * weights[5])
    return { champion, score }
  })
  const total = scores.reduce((sum, item) => sum + item.score, 0)
  return scores.sort((a, b) => b.score - a.score || a.champion.localeCompare(b.champion))
    .map(({ champion, score }) => ({ champion, mass: score / total }))
}

export function opponentCoverage(series: Series, team: Team, names: Record<Team, string>, patch: string, policy?: Policy, before?: string) {
  const asOf = scoutingCutoff(patch, before)
  const eligible = patchCatalog(patch)
  const sequences = new Map<string, { state: Series; replies: Omit<Reply, 'survives'>[]; horizon: number }>()
  function ownRotation(candidate: Repair) {
    if (!candidate.move) return []
    const game = activeGame(series)
    const locked = new Set(game.actions.filter(action => action.team === team && action.kind === 'pick').map(action => action.champion))
    const ordered = [candidate.move, ...candidate.lineup.map(item => item.champion).filter(item => item !== candidate.move && !locked.has(item))]
    let count = 0
    while (count < ordered.length) {
      const action = turn(game.selection.first, game.actions.length + count)
      if (action?.team !== team || action.kind !== 'pick') break
      count++
    }
    return ordered.slice(0, count)
  }
  return (candidate: Repair): ReplyCoverage | null => {
    const afterPicks = ownRotation(candidate)
    const key = afterPicks.join('/')
    let entry = sequences.get(key)
    if (!entry) {
      const state = afterPicks.reduce((draft, champion) => transition(draft, { type: 'action', champion }, eligible), series)
      const game = activeGame(state)
      if (turn(game.selection.first, game.actions.length)?.team !== other(team)) return null
      const horizon = turn(game.selection.first, game.actions.length + 1)?.team === other(team) ? 2 : 1
      const firstReplies = nextDistribution(state, names, patch, policy, asOf).slice(0, 3)
      const replies = firstReplies.flatMap(({ champion, mass }) => {
        if (horizon === 1) return [{ champions: [champion], mass }]
        const prefix = transition(state, { type: 'action', champion }, eligible)
        return nextDistribution(prefix, names, patch, policy, asOf).slice(0, 2).map(second =>
          ({ champions: [champion, second.champion], mass: mass * second.mass }))
      }).sort((a, b) => b.mass - a.mass)
      entry = { state, replies, horizon }
      sequences.set(key, entry)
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
      adverse, horizon: entry.horizon, afterPicks,
    }
  }
}
