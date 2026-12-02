import { expect, it } from 'vitest'
import historical from '../../src/data/history.json'
import { catalog, catalogSet, demoScenario, entry, newScenario, roles } from '../../src/core/plan'
import type { Plan } from '../../src/core/plan'
import { repairSeries } from '../../src/core/repair'
import { activeGame, transition } from '../../src/core/rules'
import type { Series } from '../../src/core/rules'

function vetoed() {
  const { series, plan } = demoScenario()
  return { series: transition(series, { type: 'action', champion: 'Karma' }, catalogSet), plan }
}

it.each([
  ['keep', 'Braum', 'Renata Glasc', 1],
  ['spend', 'Renata Glasc', 'Alistar', 2],
] as const)('certifies the %s line and replays its complete fixed continuation', (branch, opener, reserve, edits) => {
  const { series, plan } = vetoed()
  const result = repairSeries(series, plan, branch)
  const line = result.repair!
  expect(result.status).toBe('complete')
  expect(line).toMatchObject({ opener, edits, proven: true, reserves: [{ champion: reserve }] })
  expect(line.lineup.map(item => item.champion)).toEqual(['Renekton', 'Wukong', 'Aurora', 'Yunara', opener])
  const continuation = historical.games[3].actions.slice(7).map(action => action.champion)
  let state = series
  for (const champion of [opener, ...continuation]) state = transition(state, { type: 'action', champion }, catalogSet)
  expect(activeGame(state).actions).toHaveLength(20)
  expect(activeGame(state).actions.some(action => action.kind === 'pick' && action.champion === reserve)).toBe(false)
})

it('retains the lower bound while refusing to certify an interrupted search', () => {
  const { series, plan } = vetoed()
  expect(repairSeries(series, plan, 'keep', { budget: 0 })).toEqual({ status: 'timeout', repair: null, reasons: [] })
  expect(repairSeries(series, plan, 'keep', { budget: 7, coverage: () => null }).repair)
    .toMatchObject({ opener: 'Braum', proven: false })
})

it.each([20, 40, 100])('proves a zero-cost result in a tied pool of %i champions', size => {
  const { series, plan } = newScenario(3)
  for (const role of roles) plan.pools[role] = catalog.slice(0, size).map(champion => entry(champion, 2))
  const result = repairSeries(series, plan, 'keep', { budget: 10 })
  expect(result).toMatchObject({ status: 'complete', repair: { proven: true, edits: 0, lostComfort: 0 } })
  expect(new Set(result.repair?.lineup.map(item => item.champion)).size).toBe(5)
})

it('explains a verified protected reserve conflict after an unexpected reply', () => {
  const { series, plan } = vetoed()
  const opened = transition(series, { type: 'action', champion: 'Braum' }, catalogSet)
  const reply = transition(opened, { type: 'action', champion: 'Renata Glasc' }, catalogSet)
  const keep = repairSeries(reply, plan, 'keep')
  expect(keep.status).toBe('infeasible')
  expect(keep.reasons).toContain('A playable line exists if you change the Game 5 support reserve (Renata Glasc).')
  const relaxed = { ...plan, reserves: plan.reserves.map(item => ({ ...item, protected: false })) }
  expect(repairSeries(reply, relaxed, 'keep').repair?.reserves[0].champion).toBe('Alistar')
})

it('recommends spending the reserve on the next own pick after a different opener', () => {
  const { series, plan } = vetoed()
  const prefix = ['Wukong', 'Ezreal', 'Nocturne'].reduce((draft, champion) =>
    transition(draft, { type: 'action', champion }, catalogSet), series)
  const spent = repairSeries(prefix, plan, 'spend')
  expect(spent.repair).toMatchObject({ opener: 'Wukong', move: 'Renata Glasc', proven: true })
})

it('uses the substitute pool only in the substituted game, including protected later roles', () => {
  const { series, plan } = vetoed()
  plan.substitutions = [
    { role: 'Support', game: 4, player: 'First Sub', pool: [entry('Braum', 2)] },
    { role: 'Support', game: 5, player: 'Second Sub', pool: [entry('Alistar', 2)] },
  ]
  const keep = repairSeries(series, plan, 'keep')
  expect(keep.status).toBe('infeasible')
  plan.reserves[0].protected = false
  expect(repairSeries(series, plan, 'keep').repair).toMatchObject({
    opener: 'Braum', worstComfort: 2, reserves: [{ champion: 'Alistar' }],
  })
})

it('keeps a reserve when it is banned this game and becomes legal again next game', () => {
  const { series, plan } = demoScenario()
  const current = transition(series, { type: 'action', champion: 'Renata Glasc' }, catalogSet)
  const answer = repairSeries(current, plan, 'keep').repair
  expect(answer?.opener).toBe('Karma')
  expect(answer?.reserves[0].champion).toBe('Renata Glasc')
  expect(repairSeries(current, plan, 'spend').reasons[0]).toContain('Banned this game')
})

it('checks distinct role matching and names an unsupported capability only with a witness', () => {
  const { series, plan } = vetoed()
  const constrained = { ...plan, needs: ['Pick'] } satisfies Plan
  for (const role of roles) constrained.pools[role] = constrained.pools[role].map(item => ({ ...item, tags: [] }))
  expect(repairSeries(series, constrained, 'keep').reasons).toContain('A playable line exists if you relax Pick.')
  constrained.pools.Top = [entry('Wukong')]
  constrained.pools.Jungle = [entry('Wukong')]
  expect(repairSeries(series, constrained, 'keep').reasons.join()).toContain('distinct champions')
})

it('allows a locked flex to land in the only feasible role and keeps the five distinct', () => {
  const { plan, series } = newScenario(3)
  plan.pools = {
    Top: [entry('Gragas'), entry('Ornn')],
    Jungle: [entry('Gragas')],
    Mid: [entry('Aurora')],
    Bot: [entry('Yunara')],
    Support: [entry('Braum')],
  }
  let state: Series = series
  for (let i = 0; i < 6; i++) state = transition(state, { type: 'action', champion: null }, catalogSet)
  state = transition(state, { type: 'action', champion: 'Gragas' }, catalogSet)
  expect(repairSeries(state, plan, 'keep').repair?.lineup.slice(0, 2).map(item => item.champion)).toEqual(['Ornn', 'Gragas'])
  plan.pools.Jungle[0].excluded = true
  expect(repairSeries(state, plan, 'keep').reasons.join()).toContain('distinct champions')
})

it('rejects locked picks outside the declared pools', () => {
  const { series, plan } = vetoed()
  const locked = transition(series, { type: 'action', champion: 'Ziggs' }, catalogSet)
  expect(repairSeries(locked, plan, 'keep').reasons.join()).toContain('Locked picks outside the eligible player pools: Ziggs')
})
