import { z } from 'zod'
import { catalog, catalogSet, roles, tags } from './plan'
import type { Scenario } from './plan'
import { patchCatalog } from './patch'
import { referenceSchema } from './handoff'
import { validateReplay } from './rules'

const champion = z.string().refine(value => catalogSet.has(value), 'Unknown champion')
const team = z.enum(['home', 'away'])
const selection = z.object({
  holder: team.nullable(), dimension: z.enum(['side', 'order']).nullable(), blue: team, first: team,
})
const game = z.object({
  selection, winner: team.nullable(),
  actions: z.array(z.object({ team, kind: z.enum(['pick', 'ban']), champion: champion.nullable() })).max(20),
})
const poolEntry = z.object({
  champion, comfort: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  excluded: z.boolean(), tags: z.array(z.enum(tags)).max(tags.length), games: z.array(z.int().min(1).max(5)).max(5).optional(),
})
const pools = z.record(z.enum(roles), z.array(poolEntry).max(catalog.length))
const filed = z.record(z.enum(roles), champion.nullable())
class PatchEligibilityError extends Error {}
const scenario = z.object({
  version: z.literal(1), source: z.enum(['lcs-2026-spring', 'manual']),
  names: z.object({ home: z.string().trim().min(1).max(40), away: z.string().trim().min(1).max(40) }),
  patch: z.string().trim().min(1).max(24),
  scoutingAsOf: z.iso.date().optional(),
  importedHandoff: referenceSchema.optional(),
  handoffOrigin: referenceSchema.optional(),
  series: z.object({
    ruleset: z.literal('hard-fearless-2026-v1'), format: z.union([z.literal(3), z.literal(5)]),
    games: z.array(game).min(1).max(5), disabled: z.array(champion).max(catalog.length), allowPass: z.boolean(),
    entitlement: z.enum(['explicit', 'previous-loser']),
  }),
  plan: z.object({
    team, targetGame: z.int().min(1).max(5), opener: champion.nullable(),
    filed, pools,
    otherGames: z.partialRecord(z.enum(['1', '2', '3', '4', '5']), z.object({ opener: champion.nullable(), filed })).optional(),
    needs: z.array(z.enum(tags)).max(tags.length),
    reserves: z.array(z.object({
      game: z.int().min(2).max(5), role: z.enum(roles), champion, protected: z.boolean(),
    })).max(20),
    starters: z.partialRecord(z.enum(roles), z.string().trim().min(1).max(40)).optional(),
    substitutions: z.array(z.object({
      game: z.int().min(1).max(5), role: z.enum(roles), player: z.string().trim().min(1).max(40),
      pool: z.array(poolEntry).max(catalog.length),
    })).max(25).optional(),
  }),
  pinned: z.enum(['keep', 'spend']).nullable(),
})

export function parsePools(input: unknown) {
  const parsed = pools.parse(input)
  for (const role of roles) validatePool(parsed[role], role)
  return parsed
}

function validatePool(pool: z.infer<typeof poolEntry>[], label: string) {
  if (new Set(pool.map(item => item.champion)).size !== pool.length) {
    throw new Error(`${label} pool contains a duplicate champion.`)
  }
  if (pool.some(item => item.games && new Set(item.games).size !== item.games.length)) {
    throw new Error(`${label} pool contains a duplicate game.`)
  }
}

export function parseScenario(input: unknown): Scenario {
  const parsed = scenario.parse(input)
  const { plan, series } = parsed
  parsePools(plan.pools)
  if (parsed.names.home === parsed.names.away || plan.targetGame > series.format || series.games.length > series.format) {
    throw new Error('Review the team names and game numbers.')
  }
  const reserveKeys = plan.reserves.map(item => `${item.game}/${item.role}`)
  if (new Set(reserveKeys).size !== reserveKeys.length || plan.reserves.some(item => item.game > series.format)) {
    throw new Error('File at most one reserve per role and series game.')
  }
  if (Object.keys(plan.otherGames ?? {}).some(game => Number(game) === plan.targetGame || Number(game) > series.format)) {
    throw new Error('Review the filed lineups for the other games.')
  }
  const substitutions = plan.substitutions ?? []
  if (new Set(substitutions.map(item => `${item.game}/${item.role}`)).size !== substitutions.length ||
      substitutions.some(item => item.game > series.format)) {
    throw new Error('File at most one substitute per role in each series game.')
  }
  for (const { role, player, pool } of substitutions) validatePool(pool, `${role} substitute ${player}`)
  const eligible = patchCatalog(parsed.patch)
  const unreleased = [...series.disabled, ...series.games.flatMap(item => item.actions.flatMap(action =>
    action.champion === null ? [] : [action.champion]))].find(champion => !eligible.has(champion))
  if (unreleased) throw new PatchEligibilityError(`${unreleased} is unavailable on patch ${parsed.patch}.`)
  validateReplay(series, eligible)
  return parsed
}

export function importHandoff(input: unknown): Scenario {
  const version = z.object({ version: z.literal([1, 2]) }).parse(input).version
  if (version === 1) return parseScenario(input)
  const envelope = scenario.omit({ version: true }).extend({
    version: z.literal(2),
    revision: z.int().min(1),
    handoff: referenceSchema,
  }).parse(input)
  if (envelope.revision !== envelope.handoff.revision) throw new Error('The saved handoff revision does not match.')
  return parseScenario({ ...envelope, version: 1, importedHandoff: envelope.handoff, handoffOrigin: envelope.handoffOrigin })
}

export type Timeline = { past: Scenario[]; current: Scenario; future: Scenario[]; revision: number }
export type TimelineAction =
  | { type: 'update'; next: Scenario }
  | { type: 'undo' | 'redo' }
  | { type: 'hydrate'; saved: Timeline }
export const initialTimeline = (current: Scenario): Timeline => ({ past: [], current, future: [], revision: 1 })

export function timelineReducer(state: Timeline, action: TimelineAction): Timeline {
  if (action.type === 'hydrate') return state.revision === 1 ? action.saved : state
  if (action.type === 'undo' && state.past.length) {
    return { past: state.past.slice(0, -1), current: state.past.at(-1)!,
      future: [state.current, ...state.future], revision: state.revision + 1 }
  }
  if (action.type === 'redo' && state.future.length) {
    return { past: [...state.past, state.current], current: state.future[0],
      future: state.future.slice(1), revision: state.revision + 1 }
  }
  if (action.type === 'update' && action.next !== state.current) {
    return { past: [...state.past.slice(-49), state.current], current: action.next, future: [], revision: state.revision + 1 }
  }
  return state
}

export function decodeTimeline(input: unknown): Timeline {
  const value = z.object({
    current: z.unknown(), past: z.array(z.unknown()).max(50), future: z.array(z.unknown()).max(50), revision: z.int().min(1),
  }).parse(input)
  function restoreScenario(input: unknown) {
    try {
      return parseScenario(input)
    } catch (issue) {
      if (!(issue instanceof PatchEligibilityError)) throw issue
      // Older local saves treated the patch as a label. Keep the replay accessible.
      const legacy = scenario.parse(input)
      return parseScenario({ ...legacy, patch: `${legacy.patch} (legacy)` })
    }
  }
  return { current: restoreScenario(value.current), past: value.past.map(restoreScenario),
    future: value.future.map(restoreScenario), revision: value.revision }
}

const storage = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('flight-plan', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('session')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
// The UI owns storage failure reporting even when first access happens later.
void storage.catch(() => {})

export async function restore() {
  const db = await storage
  return new Promise<Timeline | undefined>((resolve, reject) => {
    const request = db.transaction('session').objectStore('session').get(storageKey())
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      try {
        resolve(request.result ? decodeTimeline(request.result) : undefined)
      } catch (error) {
        reject(error)
      }
    }
  })
}

export async function save(timeline: Timeline, expectedRevision: number | undefined) {
  const db = await storage
  const transaction = db.transaction('session', 'readwrite')
  const store = transaction.objectStore('session')
  const key = storageKey()
  let saved = false
  return new Promise<boolean>((resolve, reject) => {
    transaction.oncomplete = () => resolve(saved)
    transaction.onabort = () => reject(transaction.error)
    transaction.onerror = () => reject(transaction.error)
    const request = store.get(key)
    request.onsuccess = () => {
      if (request.result?.revision !== expectedRevision) return
      store.put(timeline, key)
      saved = true
    }
  })
}

export function storageKey() {
  return new URLSearchParams(location.search).get('game') === '4' ? 'showcase-game-4' : 'draft'
}
