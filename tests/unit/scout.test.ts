import { describe, expect, it } from 'vitest'
import packJson from '../../public/data/pack.json'
import type { Pack } from '../../src/core/pack'
import { comfortCurve, fearlessShift, percent, poolsInSeries, repeatedBans, repeatedPicks, share } from '../../src/core/scout'
import { fromShowcase, unavailable } from '../../src/core/series'

const pack = packJson as unknown as Pack
const fly = Object.keys(pack.scout).find(t => pack.scout[t].name === 'FlyQuest')!

describe('scouting selectors', () => {
  it('turns counts into shares', () => {
    expect(share(3, 12)).toEqual({ hits: 3, total: 12, rate: 0.25 })
    expect(share(0, 0).rate).toBe(0)
    expect(percent(0.256)).toBe('26%')
  })

  it('lists repeated bans and picks out of the games played', () => {
    const bans = repeatedBans(pack.scout[fly])
    expect(bans[0].n).toBeGreaterThanOrEqual(bans[1].n)
    expect(bans[0].games).toBe(pack.scout[fly].record.games)
    const picks = repeatedPicks(pack.scout[fly], 3)
    expect(picks).toHaveLength(3)
  })

  it('reads the league comfort curve falling from Game 1 to Game 5', () => {
    const curve = comfortCurve(pack.league.comfortByGame)
    expect(curve[0].rate).toBeGreaterThan(curve[4].rate)
    expect(curve.map(c => c.game)).toEqual([1, 2, 3, 4, 5])
  })

  it('separates Game 1 favourites from later picks', () => {
    const shift = fearlessShift(pack.scout[fly])
    for (const r of shift.early) expect(r.g1.rate).toBeGreaterThan(r.g3.rate)
    for (const r of shift.late) expect(r.g3.rate).toBeGreaterThan(r.g1.rate)
  })

  it('counts as available only champions nobody has banned or picked in this game', () => {
    const series = fromShowcase(pack, 4, 6)
    const gone = unavailable(series)
    const before = poolsInSeries(pack, fly, unavailable(fromShowcase(pack, 4, 0)), 99)
    const after = poolsInSeries(pack, fly, gone, 99)
    const banned = [...gone.entries()].filter(([, u]) => u.reason === 'banned').map(([c]) => c)
    for (const [i, row] of after.entries()) {
      const lost = before[i].pool.filter(p => p.games >= 2 && !p.status && banned.includes(p.champion)).length
      expect(row.left).toBe(before[i].left - lost)
    }
  })

  it('marks what the series has burned in each pool', () => {
    const series = fromShowcase(pack, 4, 0)
    const pools = poolsInSeries(pack, fly, unavailable(series))
    expect(pools.map(p => p.role)).toEqual(['top', 'jungle', 'mid', 'bot', 'support'])
    for (const row of pools) {
      expect(row.left).toBeLessThanOrEqual(row.proven)
      for (const entry of row.pool) if (entry.status) expect(entry.status.reason).toBe('burned')
    }
  })
})
