import { expect, it } from 'vitest'
import { catalogSet, entry, newScenario, roles } from '../../src/core/plan'
import type { Plan, PoolEntry } from '../../src/core/plan'
import { repairSeries } from '../../src/core/repair'
import { availability, transition } from '../../src/core/rules'
import type { Series } from '../../src/core/rules'

function exhaustive(series: Series, plan: Plan) {
  const unavailable = availability(series)
  let candidates: PoolEntry[][] = [[]]
  for (const role of roles) {
    candidates = candidates.flatMap(group => plan.pools[role].map(item => [...group, item]))
  }
  const allowed = candidates.filter(group =>
    new Set(group.map(item => item.champion)).size === roles.length &&
    group.every(item => !item.excluded && !unavailable.has(item.champion)) &&
    plan.needs.every(tag => group.some(item => item.tags.includes(tag))))
  return allowed.map(group => group.reduce(([edits, lost], item, index) => {
    const role = roles[index]
    return [
      edits + Number(plan.filed[role] !== item.champion),
      lost + Math.max(0, plan.pools[role][0].comfort - item.comfort),
    ]
  }, [0, 0])).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]
}

for (const ban of ['Gragas', 'Ornn', 'Maokai', 'Azir', 'Yunara', 'Braum']) {
  it(`matches full enumeration after the ${ban} veto in tiny flex pools`, () => {
    const { plan, series } = newScenario(3)
    plan.pools = {
      Top: [entry('Gragas', 2), entry('Ornn')],
      Jungle: [entry('Maokai', 2), entry('Gragas')],
      Mid: [entry('Azir', 2), entry('Aurora')],
      Bot: [entry('Yunara', 2), entry('Jinx')],
      Support: [entry('Braum', 2), entry('Leona')],
    }
    for (const role of roles) plan.filed[role] = plan.pools[role][0].champion
    plan.needs = ['Frontline', 'Peel']
    const prefix = transition(series, { type: 'action', champion: ban }, catalogSet)
    const expected = exhaustive(prefix, plan)
    const result = repairSeries(prefix, plan, 'keep')
    if (expected) {
      expect(result.status).toBe('complete')
      expect([result.repair?.edits, result.repair?.lostComfort]).toEqual(expected)
    } else {
      expect(result.status).toBe('infeasible')
    }
  })
}
