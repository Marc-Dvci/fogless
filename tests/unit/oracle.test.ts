import { expect, it } from 'vitest'
import fixtures from '../fixtures/oracle.json'
import { catalogSet, newScenario } from '../../src/core/plan'
import type { Plan } from '../../src/core/plan'
import { repairSeries } from '../../src/core/repair'
import { transition } from '../../src/core/rules'

it.each(fixtures)('matches a proven CP-SAT oracle on larger sampled pools ($id)', fixture => {
  let series = { ...newScenario(3).series, disabled: fixture.disabled }
  for (const champion of [...fixture.bans, ...fixture.picks]) series = transition(series, { type: 'action', champion }, catalogSet)
  for (const branch of ['keep', 'spend'] as const) {
    const result = repairSeries(series, fixture.plan as Plan, branch, { duration: 2000, budget: 2_000_000 })
    const expected = fixture.expected[branch]
    if (expected) {
      expect(result.status).toBe('complete')
      expect([result.repair?.edits, result.repair?.lostComfort]).toEqual(expected)
    } else {
      expect(result.status).toBe('infeasible')
    }
  }
})
