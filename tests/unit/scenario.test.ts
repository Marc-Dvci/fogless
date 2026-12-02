import { expect, it } from 'vitest'
import { catalogSet, demoScenario, newScenario, selectPlanGame } from '../../src/core/plan'
import { exportHandoff, matchesHandoffBuild } from '../../src/core/handoff'
import { patchCatalog } from '../../src/core/patch'
import { repairSeries } from '../../src/core/repair'
import { transition } from '../../src/core/rules'
import { decodeTimeline, importHandoff, initialTimeline, parsePools, parseScenario, timelineReducer } from '../../src/core/scenario'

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

it('round trips each filed lineup and keeps shared commitments', () => {
  const demo = demoScenario()
  const later = selectPlanGame(demo.plan, 5)
  expect(later.filed.Support).toBe('Renata Glasc')
  const saved = parseScenario(JSON.parse(JSON.stringify({ ...demo, plan: later })))
  const original = selectPlanGame(saved.plan, 4)
  expect(original.filed).toEqual(demo.plan.filed)
  expect(original.opener).toBe('Karma')
  expect(original.reserves).toEqual(demo.plan.reserves)
})

it('rejects patch-illegal imports and preserves existing local replays from the label-only version', () => {
  const draft = { ...newScenario(3), patch: '25.13' }
  const decision = { type: 'action', champion: 'Yunara' } as const
  expect(() => transition(draft.series, decision, patchCatalog('25.13'))).toThrow()
  const series = transition(draft.series, decision, patchCatalog('25.14'))
  const legacy = { ...draft, series }
  expect(() => parseScenario(legacy)).toThrow('Yunara is unavailable on patch 25.13')
  expect(decodeTimeline(initialTimeline(legacy)).current).toMatchObject({ patch: '25.13 (legacy)', series })
})

it('records the computed handoff, detects a mismatched build, and accepts version 1', () => {
  const scenario = demoScenario()
  const series = transition(scenario.series, { type: 'action', champion: 'Karma' }, catalogSet)
  const result = repairSeries(series, scenario.plan, 'keep')
  const shared = exportHandoff({ ...scenario, series }, 6, 'keep', result)
  const imported = importHandoff(JSON.parse(JSON.stringify(shared)))
  expect(imported.importedHandoff?.result).toMatchObject({
    status: 'complete', line: { opener: 'Braum', proven: true },
  })
  expect(matchesHandoffBuild(imported.importedHandoff!)).toBe(true)
  shared.handoff.build = { ...shared.handoff.build, scouting: '0'.repeat(64) }
  const mismatched = importHandoff(shared)
  expect(matchesHandoffBuild(mismatched.importedHandoff!)).toBe(false)
  const reimported = importHandoff(exportHandoff(mismatched, 9, 'keep', result))
  expect(reimported.importedHandoff?.revision).toBe(9)
  expect(reimported.handoffOrigin?.revision).toBe(6)
  expect(importHandoff(scenario)).toEqual(scenario)
  expect(() => importHandoff({ ...shared, revision: 7 })).toThrow('revision does not match')
})
