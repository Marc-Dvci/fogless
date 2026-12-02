import { expect, it } from 'vitest'
import { demoScenario } from '../../src/core/plan'
import { decodeTimeline, initialTimeline, parsePools, parseScenario, timelineReducer } from '../../src/core/scenario'

it('serializes the bracket with long source identifiers represented outside numeric fields', () => {
  const scenario = demoScenario()
  expect(parseScenario(JSON.parse(JSON.stringify(scenario)))).toEqual(scenario)
  expect(() => parseScenario({ ...scenario, version: 2 })).toThrow()
  expect(() => parseScenario({ ...scenario, series: { ...scenario.series, games: [] } })).toThrow()
})

it('rejects duplicate assignments for a reserve or a champion in a player pool', () => {
  const scenario = demoScenario()
  scenario.plan.reserves.push(scenario.plan.reserves[0])
  expect(() => parseScenario(scenario)).toThrow('at most one reserve')
  scenario.plan.pools.Top.push(scenario.plan.pools.Top[0])
  expect(() => parsePools(scenario.plan.pools)).toThrow('duplicate champion')
})

it('restores a pinned line through undo and persisted redo history', () => {
  const initial = initialTimeline(demoScenario())
  const pinned = { ...initial.current, pinned: 'spend' } as const
  const changed = timelineReducer(initial, { type: 'update', next: pinned })
  const previous = timelineReducer(changed, { type: 'undo' })
  const saved = decodeTimeline(JSON.parse(JSON.stringify(previous)))
  expect(saved.current.pinned).toBeNull()
  expect(timelineReducer(saved, { type: 'redo' }).current.pinned).toBe('spend')
  expect(timelineReducer(saved, { type: 'update', next: { ...saved.current } }).future).toHaveLength(0)
})
