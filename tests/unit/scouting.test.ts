import { expect, it } from 'vitest'
import { catalogSet, demoScenario, newScenario } from '../../src/core/plan'
import { repairSeries } from '../../src/core/repair'
import { hasScoutingHistory, matchedChange, nextDistribution, opponentCoverage, rankedTendencies, scouting, scoutingCutoff, snapshot, wilson } from '../../src/core/scouting'
import { plausibleFit } from '../../src/core/rolePriors'
import type { Cohort } from '../../src/core/scouting'
import { availability, transition } from '../../src/core/rules'
import policy from '../../src/data/policy.json'
import cases from '../fixtures/policy-parity.json'
import type { Policy } from '../../src/core/scouting'

it.each(cases)('matches the Python policy for $label across the full legal set', ({ entered, distribution }) => {
  const { series, names, patch } = demoScenario()
  const draft = entered.reduce((current, champion) => transition(current, { type: 'action', champion }, catalogSet), series)
  const expected = new Map(Object.entries(distribution))
  const actual = nextDistribution(draft, names, patch, policy as Policy)
  expect(actual).toHaveLength(expected.size)
  for (const { champion, mass } of actual) expect(mass).toBeCloseTo(expected.get(champion)!, 12)
})

it.each<Cohort>(['G1', 'G2', 'G3+'])('reproduces the eligible FlyQuest Orianna opening bans in %s', cohort => {
  const expected = { G1: [3, 12], G2: [3, 8], 'G3+': [2, 5], G3: [], G4: [], G5: [] }
  const { observed, league, shrunk } = scouting('FlyQuest', 'ban', 'Orianna', cohort)
  expect([observed.hits, observed.eligible]).toEqual(expected[cohort])
  expect(observed.interval?.[0]).toBeLessThan(observed.rate!)
  expect(observed.interval?.[1]).toBeGreaterThan(observed.rate!)
  expect(shrunk).toBeCloseTo((observed.hits + 8 * league.rate!) / (observed.eligible + 8))
})

it('counts one eligible choice per game and filters the matched cohort', () => {
  const all = scouting('FlyQuest', 'ban', 'Orianna', 'G1').observed.total
  const matched = scouting('FlyQuest', 'ban', 'Orianna', 'G1', { matched: true }).observed.total
  expect(matched).toBeLessThan(all)
  const none = scouting('FlyQuest', 'pick', 'Yunara', 'G5', { patch: '00.00', side: 'red', order: 'first' })
  expect(none.observed).toEqual({ hits: 0, eligible: 0, total: 0, rate: null, interval: null })
  expect(rankedTendencies('FlyQuest', 'pick', 'G3+')[0].observed.hits).toBeGreaterThan(0)
  expect(snapshot.games.every(game => game.date < snapshot.cutoff)).toBe(true)
  expect(snapshot.games.some(game => game.series === '410270001492237495')).toBe(false)
  expect(wilson(0, 0)).toBeNull()
})

it('uses an exclusive scouting date and excludes future patch records from a historical rehearsal', () => {
  const firstDay = snapshot.games.map(game => game.date).sort()[0]
  const { series, names } = newScenario(3)
  const cutoff = scoutingCutoff('25.13')
  expect(cutoff).toBe(firstDay)
  expect(hasScoutingHistory(firstDay)).toBe(false)
  expect(nextDistribution(series, names, '25.13')).toEqual([])
  expect(scoutingCutoff('26.03', '2025-01-01')).toBe('2025-01-01')
  expect(scoutingCutoff('26.10', '2027-01-01')).toBe(snapshot.cutoff)
  expect(scouting('FlyQuest', 'ban', 'Orianna', 'G1', { asOf: firstDay }).observed.total).toBe(0)
  expect(hasScoutingHistory(snapshot.cutoff)).toBe(true)
  const historical = nextDistribution(series, names, '26.10', policy as Policy, '2026-05-01')
  expect(historical.length).toBeGreaterThan(0)
  expect(historical).toEqual(nextDistribution(series, names, '26.10', undefined, '2026-05-01'))
})

it('decomposes change in unconditional use on matched series and splits earlier opponent pool observations', () => {
  const change = matchedChange('FlyQuest', 'ban', 'Orianna', 'G3+', {})
  expect(change.reached).toBe(3)
  expect(change.availability! + change.choices!).toBeCloseTo(change.later.hits / change.later.total - change.early.hits / change.early.total)
  const all = scouting('FlyQuest', 'ban', 'Orianna', 'G1').observed
  const seen = scouting('FlyQuest', 'ban', 'Orianna', 'G1', { opponentPool: 'seen' }).observed
  const unseen = scouting('FlyQuest', 'ban', 'Orianna', 'G1', { opponentPool: 'unseen' }).observed
  expect(seen.total + unseen.total).toBe(all.total)
  expect(seen.eligible + unseen.eligible).toBe(all.eligible)
  const finals = scouting('FlyQuest', 'ban', 'Orianna', 'G1', { matchedThrough: 5 }).observed
  expect(finals.total).toBeLessThanOrEqual(change.early.total)
})

it('reduces fit for roles already filled without assigning a flex champion prematurely', () => {
  expect(plausibleFit(['Ezreal'])('Yunara')).toBeLessThan(plausibleFit([])('Yunara'))
  expect(plausibleFit(['Karma'])('Orianna')).toBeLessThan(0)
  expect(plausibleFit(['Karma'])('Ezreal')).toBe(0)
})

it('normalizes over legal champions and conditions the second pick on the first', () => {
  const scenario = demoScenario()
  const vetoed = transition(scenario.series, { type: 'action', champion: 'Karma' }, catalogSet)
  const line = repairSeries(vetoed, scenario.plan, 'keep').repair!
  const opened = transition(vetoed, { type: 'action', champion: line.opener }, catalogSet)
  const scores = nextDistribution(opened, scenario.names, scenario.patch)
  expect(scores.reduce((sum, item) => sum + item.mass, 0)).toBeCloseTo(1)
  expect(scores.every(item => !availability(opened).has(item.champion))).toBe(true)
  const reply = transition(opened, { type: 'action', champion: scores[0].champion }, catalogSet)
  const next = nextDistribution(reply, scenario.names, scenario.patch)
  expect(next.some(item => item.champion === scores[0].champion)).toBe(false)
  const measure = opponentCoverage(vetoed, 'home', scenario.names, scenario.patch)(line)!
  expect(measure.horizon).toBe(2)
  expect(measure.replies).toHaveLength(6)
  expect(measure.examined).toBeLessThan(1)
  expect(measure.covered).toBeLessThanOrEqual(measure.examined)
  expect(availability(opened).has(measure.adverse!.champions[0])).toBe(false)
})

it('projects both filed picks in a friendly rotation before evaluating the next opponent reply', () => {
  const { series, names, patch, plan } = demoScenario()
  const draft = ['Karma', 'Braum', 'Ezreal', 'Nocturne'].reduce((current, champion) =>
    transition(current, { type: 'action', champion }, catalogSet), series)
  const line = repairSeries(draft, plan, 'keep').repair!
  const coverage = opponentCoverage(draft, plan.team, names, patch)(line)!
  expect(coverage.afterPicks).toEqual(['Renekton', 'Wukong'])
  expect(coverage.horizon).toBe(2)
  expect(coverage.replies.every(reply => reply.champions.every(champion => !coverage.afterPicks.includes(champion)))).toBe(true)
})
