import { describe, expect, it } from 'vitest'
import data from '../../src/data/history.json'
import { catalog, catalogSet, demoScenario } from '../../src/core/plan'
import { activeGame, availability, blankSeries, isTerminal, lockouts, resolveSelection, score, transition, turn, validateReplay } from '../../src/core/rules'
import type { Selection, Series, Team } from '../../src/core/rules'

const selection: Selection = { holder: 'home', dimension: 'order', blue: 'away', first: 'home' }
const advance = (series: Series, champion: string | null) => transition(series, { type: 'action', champion }, catalogSet)
function fill(series: Series) {
  let state = series
  for (let slot = activeGame(state).actions.length; slot < 20; slot++) {
    state = advance(state, catalog.find(champion => !availability(state).has(champion))!)
  }
  return state
}

describe('Hard Fearless 2026', () => {
  it('replays all five recorded games, preserving both pick order and side', () => {
    const series = { ...demoScenario().series, games: data.games as Series['games'] }
    expect(validateReplay(series, catalogSet)).toEqual(series)
    expect(score(series)).toEqual({ home: 3, away: 2 })
    expect(lockouts(series, 3).size).toBe(30)
    expect(lockouts(series, 4).size).toBe(40)
    expect(series.games[3].selection).toMatchObject({ first: 'home', blue: 'away' })
    expect(series.games[3].actions.slice(5, 9).map(action => action.champion)).toEqual(['Ziggs', 'Karma', 'Ezreal', 'Nocturne'])
  })

  it('resolves either selection dimension independently', () => {
    expect(resolveSelection('home', { dimension: 'order', value: 'first' }, { dimension: 'side', value: 'blue' }))
      .toEqual(selection)
    expect(resolveSelection('away', { dimension: 'side', value: 'red' }, { dimension: 'order', value: 'second' }))
      .toEqual({ holder: 'away', dimension: 'side', blue: 'home', first: 'away' })
    expect(() => resolveSelection('home', { dimension: 'side', value: 'red' }, { dimension: 'side', value: 'blue' })).toThrow()
  })

  it.each<Team>(['home', 'away'])('assigns consecutive slots to the right team with %s drafting first', first => {
    const slots = Array.from({ length: 20 }, (_, index) => turn(first, index))
    expect(slots.filter(slot => slot?.team === first && slot.kind === 'pick')).toHaveLength(5)
    expect(slots[7]).toEqual(slots[8])
    expect(slots[9]).toEqual(slots[10])
    expect(slots[17]).toEqual(slots[18])
    expect(turn(first, 20)).toBeUndefined()
  })

  it('keeps picks by both teams and expires normal bans after a game', () => {
    let series = fill(blankSeries(3, selection))
    const previousBan = series.games[0].actions[0].champion!
    const picks = series.games[0].actions.filter(action => action.kind === 'pick')
    series = transition(series, { type: 'result', winner: 'home' }, catalogSet)
    series = transition(series, { type: 'start', selection }, catalogSet)
    expect(availability(series).has(previousBan)).toBe(false)
    expect(picks.every(action => availability(series).get(action.champion!) === 'Used in Game 1')).toBe(true)
    expect(() => advance(series, picks[0].champion)).toThrow('Used in Game 1')
    expect(activeGame(advance(series, previousBan)).actions).toHaveLength(1)
  })

  it('permits a passed ban only when enabled and rejects a passed pick', () => {
    let series = blankSeries(3, selection)
    expect(() => advance({ ...series, allowPass: false }, null)).toThrow('requires a champion')
    for (let i = 0; i < 6; i++) series = advance(series, null)
    expect(activeGame(series).actions[5]).toMatchObject({ champion: null, kind: 'ban' })
    expect(() => advance(series, null)).toThrow('requires a champion')
  })

  it('rejects unknown, disabled and used champions and an early result', () => {
    const series = { ...blankSeries(3, selection), disabled: ['Karma'] }
    expect(() => advance(series, 'Karma')).toThrow('Tournament-disabled')
    expect(() => advance(series, 'Unknown')).toThrow('Unknown champion')
    expect(() => advance(advance(series, 'Braum'), 'Braum')).toThrow('Banned this game')
    expect(() => transition(series, { type: 'result', winner: 'home' }, catalogSet)).toThrow('Complete all draft slots')
    expect(() => transition(series, { type: 'start', selection }, catalogSet)).toThrow('Record a result')
  })

  it('opens the next game only for the entitled team and stops at two wins in Bo3', () => {
    let series: Series = { ...fill(blankSeries(3, selection)), entitlement: 'previous-loser' }
    series = transition(series, { type: 'result', winner: 'home' }, catalogSet)
    expect(() => transition(series, { type: 'start', selection }, catalogSet)).toThrow('previous loser')
    series = fill(transition(series, { type: 'start', selection: { ...selection, holder: 'away' } }, catalogSet))
    series = transition(series, { type: 'result', winner: 'home' }, catalogSet)
    expect(isTerminal(series)).toBe(true)
    expect(() => transition(series, { type: 'start', selection }, catalogSet)).toThrow('series has finished')
  })

  it('forks before the chosen slot and clears the result and descendant games', () => {
    const { series } = demoScenario()
    const state = transition(series, { type: 'rewind', game: 1, slots: 6 }, catalogSet)
    expect(state.games).toHaveLength(2)
    expect(activeGame(state)).toMatchObject({ actions: series.games[1].actions.slice(0, 6), winner: null })
    expect(series.games).toHaveLength(4)
    expect(() => transition(series, { type: 'rewind', game: 0, slots: 22 }, catalogSet)).toThrow()
  })

  it('rejects corrupted replay actor and selection metadata', () => {
    const { series } = demoScenario()
    series.games[0].actions[0].team = 'away'
    expect(() => validateReplay(series, catalogSet)).toThrow('Unexpected actor')
    expect(() => transition(blankSeries(3, selection),
      { type: 'selection', selection: { ...selection, holder: null } }, catalogSet)).toThrow('recorded holder')
    expect(() => validateReplay({ ...series, disabled: ['Braum', 'Braum'] }, catalogSet)).toThrow('distinct')
  })
})
