import { describe, expect, it } from 'vitest'
import packJson from '../../public/data/pack.json'
import type { Pack } from '../../src/core/pack'
import {
  act, burned, current, decision, fromShowcase, isOver, nextTurn, open, ORDER, otherTeam, record, seriesBans, undo,
  unavailable, wins, type SeriesState,
} from '../../src/core/series'

const pack = packJson as unknown as Pack
const A = 'a'
const B = 'b'
const fresh = (first = A, blue = B): SeriesState => ({ bestOf: 3, teams: [A, B], games: [{ blue, first, actions: [], winner: null }] })
const champions = Array.from({ length: 60 }, (_, i) => `C${i}`)
const draftAll = (series: SeriesState, offset: number) => ORDER.reduce((s, _, i) => act(s, champions[offset + i]), series)

describe('hard Fearless series rules', () => {
  it('follows the tournament order for whichever team drafts first', () => {
    let series = fresh(B, A)
    const seen = ORDER.map((_, i) => {
      const turn = nextTurn(series)!
      series = act(series, champions[i])
      return `${turn.kind}:${turn.team}`
    })
    expect(seen.slice(0, 6)).toEqual(['ban:b', 'ban:a', 'ban:b', 'ban:a', 'ban:b', 'ban:a'])
    expect(seen.slice(6, 12)).toEqual(['pick:b', 'pick:a', 'pick:a', 'pick:b', 'pick:b', 'pick:a'])
    expect(seen.slice(16)).toEqual(['pick:a', 'pick:b', 'pick:b', 'pick:a'])
    expect(nextTurn(series)).toBeNull()
  })

  it('burns every pick of earlier games for both teams and resets bans', () => {
    let series = record(draftAll(fresh(), 0), A)
    series = open(series, A, B)
    const gone = unavailable(series)
    const picks = series.games[0].actions.filter(a => a.kind === 'pick').map(a => a.champion)
    const bans = series.games[0].actions.filter(a => a.kind === 'ban').map(a => a.champion)
    for (const c of picks) expect(gone.get(c)).toEqual({ reason: 'burned', game: 1 })
    for (const c of bans) expect(gone.has(c)).toBe(false)
    expect(burned(series).size).toBe(10)
    expect(() => act(series, picks[0])).toThrow(/burned in Game 1/)
  })

  it('refuses a champion already banned or picked in this game', () => {
    const series = act(fresh(), 'C1')
    expect(() => act(series, 'C1')).toThrow(/banned/)
    expect(unavailable(series).get('C1')).toEqual({ reason: 'banned' })
  })

  it('records results only after the draft and ends a best of three at two wins', () => {
    expect(() => record(fresh(), A)).toThrow(/Finish the draft/)
    let series = record(draftAll(fresh(), 0), A)
    expect(() => open(open(series, A, B), A, B)).toThrow(/Record the result/)
    series = record(draftAll(open(series, A, B), 20), A)
    expect(wins(series)).toEqual({ a: 2, b: 0 })
    expect(isOver(series)).toBe(true)
    expect(() => open(series, A, B)).toThrow(/over/)
  })

  it('undoes a result, then an action, then a whole game', () => {
    let series = record(draftAll(fresh(), 0), A)
    series = open(series, A, B)
    series = undo(series)
    expect(series.games).toHaveLength(1)
    series = undo(series)
    expect(current(series).winner).toBeNull()
    series = undo(series)
    expect(current(series).actions).toHaveLength(19)
    expect(undo(fresh())).toEqual(fresh())
  })

  it('remembers bans a team made earlier in the series', () => {
    let series = record(draftAll(fresh(A, B), 0), B)
    series = open(series, B, A)
    expect(seriesBans(series, A)).toEqual({ C0: 1, C2: 1, C4: 1, C13: 1, C15: 1 })
    const state = decision(series)!
    expect(state.team).toBe(A)
    expect(state.number).toBe(2)
    expect(state.seriesBans).toEqual(seriesBans(series, A))
  })

  it('rebuilds the showcase series with Fearless lockouts', () => {
    const series = fromShowcase(pack, 4, 0)
    expect(series.games).toHaveLength(4)
    expect(burned(series).size).toBe(30)
    expect(current(series).actions).toHaveLength(0)
    expect(otherTeam(series, series.teams[0])).toBe(series.teams[1])
    const mid = fromShowcase(pack, 4, 7)
    expect(current(mid).actions).toHaveLength(7)
  })
})
