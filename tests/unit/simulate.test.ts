import { describe, expect, it } from 'vitest'
import packJson from '../../public/data/pack.json'
import calibration from '../../src/data/calibration.json'
import { banTargets, laterGamesMax, optionFor, ourBansLeft, ourNext, picksLeft, proof, rolesLeft, takeTargets, wanted, type Want } from '../../src/core/advice'
import { calibrate, leagueMeta } from '../../src/core/calibration'
import { explain, rankOf } from '../../src/core/explain'
import { forecast, openRoles } from '../../src/core/forecast'
import type { Pack } from '../../src/core/pack'
import { act, decision, fromShowcase, record, unavailable } from '../../src/core/series'
import { NEXT_GAME_SETUPS, rng, simulate } from '../../src/core/simulate'

const pack = packJson as unknown as Pack
const start = fromShowcase(pack, 4, 0)
const outlook = simulate(pack, start, 120, 5)
const us = start.teams.find(t => pack.showcase!.names[t] === 'Cloud9 Kia')!
const them = start.teams.find(t => t !== us)!

describe('series simulation', () => {
  it('is reproducible for a seed', () => {
    expect(simulate(pack, start, 40, 9)).toEqual(simulate(pack, start, 40, 9))
    const a = rng(1)
    const b = rng(1)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('gives shares between 0 and 1 and never a burned champion', () => {
    const gone = unavailable(start)
    for (const table of [outlook.thisGame, outlook.laterGames]) {
      for (const team of start.teams) {
        for (const [champion, share] of Object.entries(table[team])) {
          expect(share).toBeGreaterThan(0)
          expect(share).toBeLessThanOrEqual(1)
          expect(gone.get(champion)?.reason).not.toBe('burned')
        }
      }
    }
  })

  it('fills five picks per team in every simulated game', () => {
    for (const team of start.teams) {
      const total = Object.values(outlook.thisGame[team]).reduce((a, b) => a + b, 0)
      expect(total).toBeCloseTo(5, 6)
    }
  })

  it('reaches Game 5 only from a 2-1 lead when the game is lost', () => {
    expect(outlook.reach[5]).toBeGreaterThan(0.25)
    expect(outlook.reach[5]).toBeLessThan(0.75)
    expect(NEXT_GAME_SETUPS.reduce((s, x) => s + x.weight, 0)).toBe(247)
  })
})

describe('advice from the simulation', () => {
  it('ranks ban targets by the opponent picking them this game', () => {
    const bans = banTargets(pack, start, outlook, us)
    expect(bans).toHaveLength(5)
    for (let i = 1; i < bans.length; i++) expect(bans[i - 1].thisGame).toBeGreaterThanOrEqual(bans[i].thisGame)
    const legal = pack.champions.filter(c => !unavailable(start).has(c))
    const c = bans[0].champion
    const n = picksLeft(start, them)
    const inputs = { sim: outlook.thisGame[them][c] ?? 0, meta: leagueMeta(pack, legal)(c, n) }
    expect(bans[0].thisGame).toBeCloseTo(calibrate(inputs, calibration.thisGame), 12)
  })

  it('offers only champions one of our players has played at least twice', () => {
    for (const t of takeTargets(pack, start, outlook, us)) {
      expect(t.ours!.games).toBeGreaterThanOrEqual(2)
      const raw = Math.min(1, (outlook.thisGame[them][t.champion] ?? 0) + (outlook.laterGames[them][t.champion] ?? 0))
      const legal = pack.champions.filter(c => !unavailable(start).has(c))
      const picks = picksLeft(start, them) + 5 * laterGamesMax(start)
      const inputs = { sim: raw, meta: leagueMeta(pack, legal)(t.champion, picks) }
      expect(t.restOfSeries).toBeCloseTo(calibrate(inputs, calibration.restOfSeries), 12)
    }
  })

  it('counts five picks each at the first ban of Game 4 of 5, and one game after it at most', () => {
    expect(picksLeft(start, us)).toBe(5)
    expect(picksLeft(start, them)).toBe(5)
    expect(laterGamesMax(start)).toBe(1)
    expect(ourNext(start, us)).toBe('ban')
    expect(ourBansLeft(start, us)).toEqual([1, 3, 5, 14, 16])
  })

  it('sorts what they want by this game at a ban and by the series at a pick', () => {
    const atBan = wanted(pack, start, outlook, us)
    expect(atBan.next).toBe('ban')
    for (let i = 1; i < atBan.rows.length; i++) expect(atBan.rows[i - 1].thisGame).toBeGreaterThanOrEqual(atBan.rows[i].thisGame)
    const atPick = fromShowcase(pack, 4, 9)
    const result = wanted(pack, atPick, simulate(pack, atPick, 120, 5), us)
    expect(result.next).toBe('pick')
    for (let i = 1; i < result.rows.length; i++) expect(result.rows[i - 1].restOfSeries).toBeGreaterThanOrEqual(result.rows[i].restOfSeries)
  })

  it.each([
    [true, 'pick', [14, 16], [7, 10], 'take', 'Take it'],
    [true, 'ban', [1, 3], [7, 10], 'ban or take', 'Ban now or take at slot 7'],
    [true, 'ban', [14, 16], [], 'ban', 'Ban it'],
    [false, 'ban', [1, 3], [7, 10], 'ban', 'Ban it'],
    [false, 'pick', [14, 16], [7], 'ban', 'Ban it at slot 14'],
    [false, 'pick', [], [18], 'expect', 'Expect it'],
    [true, null, [], [], 'expect', 'Expect it'],
  ] as const)('offers one option: takeable %s, next %s, bans %j, picks %j gives %s', (takeable, next, bans, picks, kind, label) => {
    const want = { takeable } as Want
    expect(optionFor(want, next, { bans, picks })).toEqual({ kind, label })
  })

  it('has no next action, pick or ban left once the game has a winner', () => {
    let done = fromShowcase(pack, 4, 0)
    const real = pack.showcase!.games.find(g => g.number === 4)!.draft
    for (const [, , champion] of real) done = act(done, champion)
    done = record(done, us)
    expect(ourNext(done, us)).toBeNull()
    expect(picksLeft(done, them)).toBe(0)
    expect(ourBansLeft(done, us)).toEqual([])
  })

  it('never lists a champion that is banned, picked or burned', () => {
    const atPick = fromShowcase(pack, 4, 9)
    const gone = unavailable(atPick)
    for (const w of wanted(pack, atPick, simulate(pack, atPick, 120, 5), us, 40).rows) expect(gone.has(w.champion)).toBe(false)
  })

  it('finds the player behind a champion and the roles a team still needs', () => {
    const scoutPool = Object.values(pack.scout[them].players)[0].pool[0]
    expect(proof(pack, them, scoutPool[0])!.games).toBeGreaterThanOrEqual(scoutPool[1])
    expect(proof(pack, them, 'Not A Champion')).toBeNull()
    expect(rolesLeft(pack, start, us)).toEqual(['top', 'jungle', 'mid', 'bot', 'support'])
  })
})

describe('forecast explanations', () => {
  const state = decision(start)!
  const choices = forecast(pack, state)

  it('explains the top choices with short phrases', () => {
    for (const choice of choices.slice(0, 5)) {
      const phrases = explain(pack, state, choice, choices)
      expect(phrases.length).toBeLessThanOrEqual(3)
      for (const p of phrases) expect(p.length).toBeLessThan(60)
    }
  })

  it('names a ban repeated from earlier games of the series', () => {
    const repeated = choices.find(c => (state.seriesBans[c.champion] ?? 0) > 0)!
    expect(explain(pack, state, repeated, choices, 10).some(p => p.includes('earlier this series'))).toBe(true)
  })

  it('ranks the chosen champion the same way the forecast orders it', () => {
    expect(rankOf(pack, state, choices[0].champion)!.rank).toBe(1)
    expect(rankOf(pack, state, choices[3].champion)!.rank).toBe(4)
    expect(rankOf(pack, { ...state, unavailable: new Set([choices[0].champion]) }, choices[0].champion)).toBeNull()
  })

  it('opens roles in proportion to a flex pick', () => {
    expect(openRoles([], pack.priors)).toEqual([1, 1, 1, 1, 1])
    const open = openRoles(['Lee Sin'], pack.priors)
    expect(open[1]).toBeLessThan(0.2)
  })
})

describe('explanations across the whole showcase series', () => {
  const phrases = new Set<string>()
  for (let game = 1; game <= pack.showcase!.games.length; game++) {
    for (let slot = 0; slot < 20; slot++) {
      const series = fromShowcase(pack, game, slot)
      const state = decision(series)
      if (!state) continue
      const choices = forecast(pack, state)
      for (const choice of choices.slice(0, 12)) for (const p of explain(pack, state, choice, choices, 10)) phrases.add(p.replace(/[0-9]+/g, 'N'))
    }
  }
  it.each([
    ['meta', /in N% of recent drafts/], ['team habit', / habit$/], ['player pool', /'s pool$/], ['role', /^fills /],
    ['synergy', /^pairs with [^']+$/], ['answer', /^answers [^']+$/], ['repeated ban', /earlier this series/],
    ['ban on their player', /^takes .+'s pick$/],
  ])('uses the %s phrase somewhere in the series', (_name, pattern) => {
    expect([...phrases].some(p => pattern.test(p))).toBe(true)
  })
})

describe('the showcase series, replayed with the shipped pack', () => {
  it('puts 13, 11, 10, 12 and 9 of each game\'s 20 real actions in the forecast\'s top five: 55 of 100', () => {
    const hits = pack.showcase!.games.map(g => {
      let state = fromShowcase(pack, g.number, 0)
      let n = 0
      for (const [, , champion] of g.draft) {
        const rank = rankOf(pack, decision(state)!, champion)
        if (rank && rank.rank <= 5) n++
        state = act(state, champion)
      }
      return n
    })
    expect(hits).toEqual([13, 11, 10, 12, 9])
    expect(hits.reduce((a, b) => a + b, 0)).toBe(55)
  })
})
