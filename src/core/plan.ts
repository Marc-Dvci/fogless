import catalogData from '../data/catalog.json'
import demoData from '../data/demo.json'
import capabilities from '../data/capabilities.json'
import { blankSeries } from './rules'
import type { Champion, Series, Team } from './rules'
import type { HandoffReference } from './handoff'

export const roles = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'] as const
export type Role = typeof roles[number]
export const tags = ['Engage', 'Frontline', 'Sustained damage', 'Peel', 'Poke', 'Pick'] as const
export type Tag = typeof tags[number]
export type Comfort = 0 | 1 | 2
export const comfortLabels = ['Practice', 'Playable', 'Comfortable'] as const
export type PoolEntry = { champion: Champion; comfort: Comfort; tags: Tag[]; excluded: boolean; games?: number[] }
export type Substitution = { game: number; role: Role; player: string; pool: PoolEntry[] }
export type FiledLineup = { opener: Champion | null; filed: Record<Role, Champion | null> }
export type Plan = {
  team: Team
  targetGame: number
  opener: Champion | null
  filed: Record<Role, Champion | null>
  otherGames?: Partial<Record<number, FiledLineup>>
  pools: Record<Role, PoolEntry[]>
  needs: Tag[]
  reserves: { game: number; role: Role; champion: Champion; protected: boolean }[]
  starters?: Partial<Record<Role, string>>
  substitutions?: Substitution[]
}
export type Scenario = {
  version: 1
  source: 'lcs-2026-spring' | 'manual'
  series: Series
  names: Record<Team, string>
  patch: string
  scoutingAsOf?: string
  importedHandoff?: HandoffReference
  handoffOrigin?: HandoffReference
  plan: Plan
  pinned: 'keep' | 'spend' | null
}

export const catalog = catalogData as readonly Champion[]
export const catalogSet = new Set(catalog)
export const presets: Record<string, Tag[]> = {
  'Front to back': ['Engage', 'Frontline', 'Sustained damage'],
  'Protect the carry': ['Frontline', 'Peel', 'Sustained damage'],
  'Pick and poke': ['Pick', 'Poke'],
}

export const tagVersion = 'Coach tag sheet v1'

export const tagsByChampion = capabilities as Partial<Record<string, Tag[]>>

export function entry(champion: Champion, comfort: Comfort = 1, games?: number[]): PoolEntry {
  return { champion, comfort, tags: [...(tagsByChampion[champion] ?? [])], excluded: false, ...(games ? { games } : {}) }
}

export const playableIn = (item: PoolEntry, game: number) => !item.excluded && (!item.games || item.games.includes(game))

function emptyFiled(): FiledLineup['filed'] {
  return { Top: null, Jungle: null, Mid: null, Bot: null, Support: null }
}

export function selectPlanGame(plan: Plan, targetGame: number): Plan {
  if (targetGame === plan.targetGame) return plan
  const otherGames = { ...plan.otherGames, [plan.targetGame]: { opener: plan.opener, filed: plan.filed } }
  const earlierGame = Object.keys(otherGames).map(Number).filter(game => game < targetGame).sort((a, b) => b - a)[0]
  const earlier = otherGames[earlierGame]
  const saved = otherGames[targetGame]
  const filed = { ...((saved ?? earlier)?.filed ?? emptyFiled()) }
  let opener = (saved ?? earlier)?.opener ?? null
  if (!saved) {
    for (const reserve of plan.reserves.filter(item => item.game === targetGame)) {
      if (opener !== null && opener === filed[reserve.role]) opener = reserve.champion
      filed[reserve.role] = reserve.champion
    }
  }
  delete otherGames[targetGame]
  return { ...plan, targetGame, otherGames, opener, filed }
}

export function rolePool(plan: Plan, role: Role, game: number) {
  return plan.substitutions?.find(item => item.game === game && item.role === role)?.pool ?? plan.pools[role]
}

export function rolePlayer(plan: Plan, role: Role, game: number) {
  return plan.substitutions?.find(item => item.game === game && item.role === role)?.player ?? plan.starters?.[role]
}

export function examplePlan(): Plan {
  return {
    team: 'home', targetGame: 4, opener: 'Karma',
    filed: { Top: 'Renekton', Jungle: 'Wukong', Mid: 'Aurora', Bot: 'Yunara', Support: 'Karma' },
    pools: {
      Top: [entry('Renekton', 2), entry('Ornn'), entry('Gragas'), entry('Shen')],
      Jungle: [entry('Wukong', 2), entry('Vi'), entry('Nocturne'), entry('Sejuani')],
      Mid: [entry('Aurora', 2), entry('Ahri'), entry('Syndra'), entry('Galio')],
      Bot: [entry('Yunara', 2), entry('Caitlyn'), entry('Ezreal'), entry('Jinx')],
      Support: [entry('Karma', 2, [4]), entry('Braum', 1, [4]), entry('Renata Glasc', 2, [4, 5]), entry('Alistar', 1, [5])],
    },
    needs: [...presets['Front to back']],
    reserves: [{ game: 5, role: 'Support', champion: 'Renata Glasc', protected: true }],
  }
}

export function demoScenario(): Scenario {
  return {
    version: 1, source: 'lcs-2026-spring', names: { home: 'Cloud9', away: 'FlyQuest' }, patch: '26.10', pinned: null,
    series: {
      ruleset: 'hard-fearless-2026-v1', format: 5, allowPass: true, disabled: [],
      entitlement: 'previous-loser', games: structuredClone(demoData.games) as Series['games'],
    },
    plan: examplePlan(),
  }
}

export function newScenario(format: 3 | 5): Scenario {
  return {
    version: 1, source: 'manual', names: { home: 'My team', away: 'Opponent' }, patch: 'Unspecified', pinned: null,
    series: blankSeries(format, { holder: null, dimension: null, blue: 'home', first: 'home' }),
    plan: {
      team: 'home', targetGame: 1, opener: null, filed: emptyFiled(),
      pools: { Top: [], Jungle: [], Mid: [], Bot: [], Support: [] }, needs: [], reserves: [],
    },
  }
}
