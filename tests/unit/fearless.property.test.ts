import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { calibrate } from '../../src/core/calibration'
import {
  act, burned, current, decision, isOver, nextTurn, open, ORDER, record, undo, unavailable, wins,
  type SeriesState,
} from '../../src/core/series'
import calibration from '../../src/data/calibration.json'

const teams = ['a', 'b'] as const
const champions = Array.from({ length: 200 }, (_, i) => `C${i}`)
const seriesRuns = { seed: 20261204, numRuns: 100 }
const calibrationRuns = { seed: 20261204, numRuns: 1000 }

type Step = { before: SeriesState; after: SeriesState }
type GameTrace = { start: SeriesState; steps: Step[]; recorded: SeriesState }

const setup = fc.record({ blue: fc.boolean(), first: fc.boolean(), winner: fc.boolean() })
const seriesArbitrary = fc.record({
  bestOf: fc.constantFrom(3 as const, 5 as const),
  setups: fc.array(setup, { minLength: 5, maxLength: 5 }),
  choices: fc.array(fc.integer({ min: 0, max: 199 }), { minLength: 100, maxLength: 100 }),
}).map(({ bestOf, setups, choices }) => {
  const team = (value: boolean) => teams[value ? 1 : 0]
  let series: SeriesState = {
    bestOf, teams, games: [{ blue: team(setups[0].blue), first: team(setups[0].first), actions: [], winner: null }],
  }
  const trace: GameTrace[] = []
  for (let game = 0; game < bestOf && !isOver(series); game++) {
    const start = series
    const steps: Step[] = []
    for (let slot = 0; slot < ORDER.length; slot++) {
      const gone = unavailable(series)
      const legal = champions.filter(champion => !gone.has(champion))
      const before = series
      series = act(series, legal[choices[game * ORDER.length + slot] % legal.length])
      steps.push({ before, after: series })
    }
    series = record(series, team(setups[game].winner))
    trace.push({ start, steps, recorded: series })
    if (!isOver(series) && game + 1 < bestOf) {
      series = open(series, team(setups[game + 1].blue), team(setups[game + 1].first))
    }
  }
  return { trace, final: series }
})

describe('Fearless series properties', () => {
  it('never picks a champion twice in a series or uses one twice in a game', () => {
    fc.assert(fc.property(seriesArbitrary, ({ final }) => {
      const picks = final.games.flatMap(game => game.actions.filter(action => action.kind === 'pick').map(action => action.champion))
      expect(new Set(picks).size).toBe(picks.length)
      for (const game of final.games) {
        const used = game.actions.map(action => action.champion)
        expect(new Set(used).size).toBe(used.length)
      }
    }), seriesRuns)
  })

  it('burns earlier picks with their game number and resets earlier bans after every action', () => {
    fc.assert(fc.property(seriesArbitrary, ({ trace }) => {
      for (const { start, steps } of trace) {
        for (const state of [start, ...steps.map(step => step.after)]) {
          const priorPicks = new Map<string, number>()
          state.games.slice(0, -1).forEach((game, index) => {
            for (const action of game.actions) if (action.kind === 'pick') priorPicks.set(action.champion, index + 1)
          })
          expect(burned(state)).toEqual(priorPicks)
          const gone = unavailable(state)
          for (const [champion, game] of priorPicks) expect(gone.get(champion)).toEqual({ reason: 'burned', game })
          const currentChampions = new Set(current(state).actions.map(action => action.champion))
          for (const game of state.games.slice(0, -1)) {
            for (const action of game.actions) {
              if (action.kind === 'ban' && !priorPicks.has(action.champion) && !currentChampions.has(action.champion)) {
                expect(gone.has(action.champion)).toBe(false)
              }
            }
          }
          const expected = new Map<string, { reason: 'burned' | 'banned' | 'picked'; game?: number }>()
          for (const [champion, game] of priorPicks) expected.set(champion, { reason: 'burned', game })
          for (const action of current(state).actions) {
            expected.set(action.champion, { reason: action.kind === 'ban' ? 'banned' : 'picked' })
          }
          expect(gone).toEqual(expected)
        }
      }
    }), seriesRuns)
  })

  it('finishes every game with the prescribed order and five picks and bans per team', () => {
    fc.assert(fc.property(seriesArbitrary, ({ trace }) => {
      for (const { steps, recorded } of trace) {
        const game = current(recorded)
        expect(game.actions).toHaveLength(20)
        expect(game.actions.filter(action => action.kind === 'ban')).toHaveLength(10)
        expect(game.actions.filter(action => action.kind === 'pick')).toHaveLength(10)
        for (const team of teams) {
          expect(game.actions.filter(action => action.team === team && action.kind === 'ban')).toHaveLength(5)
          expect(game.actions.filter(action => action.team === team && action.kind === 'pick')).toHaveLength(5)
        }
        for (const [index, { before }] of steps.entries()) {
          const [kind, drafter] = ORDER[index]
          const team = drafter === 'F' ? game.first : teams.find(candidate => candidate !== game.first)!
          expect(game.actions[index]).toMatchObject({ kind, team })
          expect(nextTurn(before)).toEqual({ kind, team })
          expect(decision(before)).toMatchObject({ kind, team, index })
        }
        expect(nextTurn(steps[steps.length - 1].after)).toBeNull()
      }
    }), seriesRuns)
  })

  it('ends exactly at a winning majority and never leaves an earlier game unfinished', () => {
    fc.assert(fc.property(seriesArbitrary, ({ trace, final }) => {
      for (const { start, steps, recorded } of trace) {
        for (const state of [start, ...steps.map(step => step.after), recorded]) {
          const tally = Object.fromEntries(teams.map(team => [team, state.games.filter(game => game.winner === team).length]))
          expect(wins(state)).toEqual(tally)
          expect(isOver(state)).toBe(teams.some(team => tally[team] > state.bestOf / 2))
          expect(state.games.slice(0, -1).every(game => game.winner !== null)).toBe(true)
          if (isOver(state)) expect(() => open(state, teams[0], teams[1])).toThrow(/series is over/i)
        }
      }
      expect(isOver(final)).toBe(true)
      expect(current(final).winner).not.toBeNull()
      expect(final.games.length).toBeLessThanOrEqual(final.bestOf)
    }), seriesRuns)
  })

  it('undoes every action to exactly the preceding state', () => {
    fc.assert(fc.property(seriesArbitrary, ({ trace }) => {
      for (const { steps } of trace) for (const { before, after } of steps) expect(undo(after)).toEqual(before)
    }), seriesRuns)
  })

  it('rejects every unavailable champion at every draft slot', () => {
    fc.assert(fc.property(seriesArbitrary, ({ trace }) => {
      for (const { steps } of trace) {
        for (const { before } of steps) {
          for (const champion of unavailable(before).keys()) expect(() => act(before, champion)).toThrow()
        }
      }
    }), seriesRuns)
  })
})

const share = fc.oneof(
  fc.double({ min: Number.MIN_VALUE, max: 1 - Number.EPSILON / 2, noNaN: true }),
  fc.integer({ min: 1, max: 999999 }).map(value => value / 1000000),
)

it('keeps all shipped calibrations strictly inside (0, 1) and non-decreasing in simulation share', () => {
  fc.assert(fc.property(share, share, share, (a, b, meta) => {
    const [low, high] = [a, b].sort((x, y) => x - y)
    for (const coefficients of [calibration.thisGame, calibration.restOfSeries, calibration.laterGames]) {
      const lower = calibrate({ sim: low, meta }, coefficients)
      const upper = calibrate({ sim: high, meta }, coefficients)
      expect(lower).toBeGreaterThan(0)
      expect(lower).toBeLessThan(1)
      expect(upper).toBeGreaterThan(0)
      expect(upper).toBeLessThan(1)
      expect(upper).toBeGreaterThanOrEqual(lower)
    }
  }), calibrationRuns)
})