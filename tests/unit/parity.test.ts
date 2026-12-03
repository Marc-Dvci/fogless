import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/parity.json'
import packJson from '../../public/data/pack.json'
import { forecast } from '../../src/core/forecast'
import type { Kind, Pack } from '../../src/core/pack'

const pack = packJson as unknown as Pack

type Case = (typeof fixture.cases)[number]

function stateOf(c: Case) {
  return {
    kind: c.kind as Kind, index: c.index, team: c.team, enemy: c.enemy, number: c.number,
    unavailable: new Set(c.unavailable), ownPicks: c.ownPicks, enemyPicks: c.enemyPicks,
    seriesBans: c.seriesBans as Record<string, number>,
  }
}

describe('forecast parity with the Python model', () => {
  it.each(fixture.cases.map((c, i) => [i, c] as const))('decision %i ranks and scores like Python', (_i, c) => {
    const ranked = forecast(pack, stateOf(c))
    c.top.forEach(([champion, p], rank) => {
      expect(ranked[rank].champion).toBe(champion)
      expect(ranked[rank].p).toBeCloseTo(p as number, 9)
    })
  })

  it('gives every legal champion a probability and sums to one', () => {
    const ranked = forecast(pack, stateOf(fixture.cases[0]))
    expect(ranked).toHaveLength(pack.champions.length - fixture.cases[0].unavailable.length)
    expect(ranked.reduce((sum, c) => sum + c.p, 0)).toBeCloseTo(1, 12)
  })
})
