import catalogData from '../data/catalog.json'
import demoData from '../data/demo.json'
import { blankSeries } from './rules'
import type { Champion, Series, Team } from './rules'

export const roles = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'] as const
export type Role = typeof roles[number]
export const tags = ['Engage', 'Frontline', 'Sustained damage', 'Peel', 'Poke', 'Pick'] as const
export type Tag = typeof tags[number]
export type Comfort = 0 | 1 | 2
export const comfortLabels = ['Practice', 'Playable', 'Comfortable'] as const
export type PoolEntry = { champion: Champion; comfort: Comfort; tags: Tag[]; excluded: boolean; games?: number[] }
export type Plan = {
  team: Team
  targetGame: number
  opener: Champion | null
  filed: Record<Role, Champion | null>
  pools: Record<Role, PoolEntry[]>
  needs: Tag[]
  reserves: { game: number; role: Role; champion: Champion; protected: boolean }[]
}
export type Scenario = {
  version: 1
  source: 'lcs-2026-spring' | 'manual'
  series: Series
  names: Record<Team, string>
  patch: string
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

export const tagsByChampion: Partial<Record<string, Tag[]>> = {
  Aatrox: ['Frontline'], Ahri: ['Pick'], Alistar: ['Engage', 'Frontline', 'Peel'],
  Ambessa: ['Engage', 'Frontline'], Anivia: ['Peel', 'Sustained damage'], Annie: ['Engage', 'Pick'],
  Ashe: ['Engage', 'Pick', 'Sustained damage'], Aurora: ['Poke'], Azir: ['Peel', 'Sustained damage'],
  Bard: ['Pick', 'Peel'], Braum: ['Frontline', 'Peel'], Camille: ['Engage', 'Pick'],
  Caitlyn: ['Poke', 'Sustained damage'], Corki: ['Poke', 'Sustained damage'], Draven: ['Sustained damage'],
  Ekko: ['Pick'], Ezreal: ['Poke', 'Sustained damage'], Galio: ['Engage', 'Frontline', 'Peel'],
  Gnar: ['Engage', 'Frontline'], Gragas: ['Engage', 'Frontline', 'Peel'], Gwen: ['Sustained damage'],
  'Jarvan IV': ['Engage', 'Frontline'], Jax: ['Frontline', 'Sustained damage'], Jayce: ['Poke'],
  Jhin: ['Pick', 'Poke'], Jinx: ['Sustained damage'], Karma: ['Peel', 'Poke'],
  "Kai'Sa": ['Sustained damage'], "K'Sante": ['Frontline', 'Peel'], Kennen: ['Engage'],
  Leona: ['Engage', 'Frontline'], Lillia: ['Engage', 'Sustained damage'], Lucian: ['Sustained damage'],
  Lulu: ['Peel'], Maokai: ['Engage', 'Frontline', 'Pick'], Milio: ['Peel'], MissFortune: ['Poke'],
  'Miss Fortune': ['Poke'], Nautilus: ['Engage', 'Frontline', 'Pick'], Neeko: ['Engage', 'Pick'],
  Nidalee: ['Poke'], Nocturne: ['Engage', 'Pick'], Olaf: ['Frontline', 'Sustained damage'],
  Orianna: ['Peel', 'Poke'], Ornn: ['Engage', 'Frontline'], Poppy: ['Engage', 'Frontline', 'Peel'],
  Rakan: ['Engage', 'Peel'], Rell: ['Engage', 'Frontline', 'Peel'], 'Renata Glasc': ['Peel'],
  Renekton: ['Engage', 'Frontline'], Rumble: ['Engage', 'Poke'], Ryze: ['Sustained damage'],
  Sejuani: ['Engage', 'Frontline'], Senna: ['Peel', 'Poke', 'Sustained damage'], Seraphine: ['Engage', 'Peel'],
  Shen: ['Frontline', 'Peel'], Sion: ['Engage', 'Frontline'], Skarner: ['Engage', 'Frontline'],
  Syndra: ['Pick', 'Poke'], Taliyah: ['Pick', 'Poke'], Thresh: ['Pick', 'Peel'], Tristana: ['Sustained damage'],
  Varus: ['Pick', 'Poke', 'Sustained damage'], Vi: ['Engage', 'Pick'], Viego: ['Sustained damage'],
  Xayah: ['Peel', 'Sustained damage'], XinZhao: ['Frontline', 'Engage'], 'Xin Zhao': ['Frontline', 'Engage'],
  Wukong: ['Engage', 'Frontline'], Yunara: ['Sustained damage'], Ziggs: ['Poke', 'Sustained damage'],
}

export function entry(champion: Champion, comfort: Comfort = 1, games?: number[]): PoolEntry {
  return { champion, comfort, tags: [...(tagsByChampion[champion] ?? [])], excluded: false, ...(games ? { games } : {}) }
}

export const playableIn = (item: PoolEntry, game: number) => !item.excluded && (!item.games || item.games.includes(game))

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
      team: 'home', targetGame: 1, opener: null, filed: { Top: null, Jungle: null, Mid: null, Bot: null, Support: null },
      pools: { Top: [], Jungle: [], Mid: [], Bot: [], Support: [] }, needs: [], reserves: [],
    },
  }
}
