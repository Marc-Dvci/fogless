/**
 * Held-out check of the browser model and the series simulation, and the calibration the app applies.
 *
 * Needs the local evaluation cache (never committed):
 *   python pipeline/heldout.py
 *   python pipeline/pack.py --as-of 2026-MM-01 --out .cache/eval/pack-2026-MM-01.json   (one per month, May to October)
 *
 * Each series is replayed with the latest monthly pack built before it started. Series that started in May or June
 * fit the calibration; series from July on only check it. Writes `docs/simulation-check.json` and
 * `src/data/calibration.json`.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { applyCalibration, fitPlatt, type Platt } from '../../src/core/calibration'
import { modelOf } from '../../src/core/forecast'
import type { Pack } from '../../src/core/pack'
import { act, decision, type SeriesState } from '../../src/core/series'
import { simulate } from '../../src/core/simulate'

type Held = {
  seriesId: string; date: string; bestOf: 3 | 5; teams: [string, string]
  games: { blue: string; first: string; winner: string; draft: [string, 'pick' | 'ban', string][] }[]
}
type Row = { p: number; hit: number; base: number; game: number; slot: number; fit: boolean }

const HELD = '.cache/eval/heldout.json'
const FIT_BEFORE = '2026-07-01'
const SLOTS = [0, 6, 12, 16]
const ROLLOUTS = 200
const BINS = [0, 0.02, 0.05, 0.1, 0.2, 0.35, 0.5, 1.0001]

const packs = existsSync('.cache/eval')
  ? readdirSync('.cache/eval').filter(f => /^pack-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map(f => JSON.parse(readFileSync(`.cache/eval/${f}`, 'utf8')) as Pack)
  : []
/** The latest pack built strictly before the series started: the model never sees the series. */
const packFor = (date: string) => packs.filter(p => p.asOf <= date).at(-1)!

const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v)

function summary(rows: Row[], platt?: Platt) {
  const p = (r: Row) => (platt ? applyCalibration(r.p, platt) : r.p)
  const brier = rows.reduce((s, r) => s + (p(r) - r.hit) ** 2, 0) / rows.length
  const brierLeague = rows.reduce((s, r) => s + (r.base - r.hit) ** 2, 0) / rows.length
  const bins = BINS.slice(0, -1).map((lo, i) => {
    const inBin = rows.filter(r => p(r) >= lo && p(r) < BINS[i + 1])
    return {
      from: lo, to: Math.min(1, BINS[i + 1]), n: inBin.length,
      predicted: inBin.reduce((s, r) => s + p(r), 0) / Math.max(inBin.length, 1),
      observed: inBin.reduce((s, r) => s + r.hit, 0) / Math.max(inBin.length, 1),
    }
  })
  return { pairs: rows.length, hits: rows.reduce((s, r) => s + r.hit, 0), brier, brierLeague, bins }
}

it.skipIf(!packs.length || !existsSync(HELD))('held-out check of the forecast and the simulation', () => {
  const held = JSON.parse(readFileSync(HELD, 'utf8')) as Held[]
  const thisGame: Row[] = []
  const rest: Row[] = []
  const ranks: { kind: 'pick' | 'ban'; rank: number; league: number; p: number; game: number }[] = []
  const found = { thisGame: { model: 0, league: 0, picks: 0 }, restOfSeries: { model: 0, league: 0, picks: 0 }, nextPick: { model: 0, league: 0, picks: 0 } }
  for (const s of held) {
    const pack = packFor(s.date)
    const model = modelOf(pack)
    const fit = s.date < FIT_BEFORE
    const leagueRate = (c: string) => (pack.memory.league.pick?.[c] ?? 0) / Math.max(pack.memory.leagueGames, 1) / 2
    for (let g = 0; g < s.games.length; g++) {
      const now = s.games[g]
      const earlier = s.games.slice(0, g).map(x => ({
        blue: x.blue, first: x.first, winner: x.winner,
        actions: x.draft.map(([team, kind, champion]) => ({ team, kind, champion })),
      }))
      let state: SeriesState = { bestOf: s.bestOf, teams: s.teams, games: [...earlier, { blue: now.blue, first: now.first, actions: [], winner: null }] }
      for (let slot = 0; slot < now.draft.length; slot++) {
        if (SLOTS.includes(slot)) {
          const outlook = simulate(pack, state, ROLLOUTS, 1000 * g + slot)
          const gone = new Set([
            ...s.games.slice(0, g).flatMap(x => x.draft.filter(a => a[1] === 'pick').map(a => a[2])),
            ...now.draft.slice(0, slot).map(a => a[2]),
          ])
          const legal = pack.champions.filter(c => !gone.has(c))
          const baseTotal = legal.reduce((sum, c) => sum + leagueRate(c), 0)
          for (const team of s.teams) {
            const picksLeft = now.draft.slice(slot).filter(a => a[0] === team && a[1] === 'pick').map(a => a[2])
            const later = new Set(s.games.slice(g + 1).flatMap(x => x.draft.filter(a => a[0] === team && a[1] === 'pick').map(a => a[2])))
            const topBy = (score: (c: string) => number) => new Set([...legal].sort((x, y) => score(y) - score(x)).slice(0, 5))
            const simNow = topBy(c => outlook.thisGame[team][c] ?? 0)
            const simRest = topBy(c => (outlook.thisGame[team][c] ?? 0) + (outlook.laterGames[team][c] ?? 0))
            const meta = topBy(leagueRate)
            for (const c of picksLeft) {
              found.thisGame.picks++
              found.thisGame.model += simNow.has(c) ? 1 : 0
              found.thisGame.league += meta.has(c) ? 1 : 0
            }
            if (picksLeft.length) {
              found.nextPick.picks++
              found.nextPick.model += simNow.has(picksLeft[0]) ? 1 : 0
              found.nextPick.league += meta.has(picksLeft[0]) ? 1 : 0
            }
            for (const c of new Set([...picksLeft, ...later])) {
              found.restOfSeries.picks++
              found.restOfSeries.model += simRest.has(c) ? 1 : 0
              found.restOfSeries.league += meta.has(c) ? 1 : 0
            }
            for (const c of legal) {
              const base = Math.min(1, picksLeft.length * leagueRate(c) / baseTotal)
              const a = outlook.thisGame[team][c] ?? 0
              thisGame.push({ p: a, hit: picksLeft.includes(c) ? 1 : 0, base, game: g + 1, slot, fit })
              rest.push({ p: Math.min(1, a + (outlook.laterGames[team][c] ?? 0)), hit: picksLeft.includes(c) || later.has(c) ? 1 : 0, base: 0, game: g + 1, slot, fit })
            }
          }
        }
        const d = decision(state)!
        const [, kind, champion] = now.draft[slot]
        const { candidates, p } = model.probabilities(d)
        const k = candidates.indexOf(model.index.get(champion) ?? -1)
        const score = (i: number) => pack.memory.league[kind]?.[pack.champions[i]] ?? 0
        if (k >= 0) {
          ranks.push({ kind, game: g + 1, p: p[k], rank: 1 + p.filter(x => x > p[k]).length, league: 1 + candidates.filter(i => score(i) > score(candidates[k])).length })
        }
        state = act(state, champion)
      }
    }
  }
  const calibration = { thisGame: fitPlatt(thisGame.filter(r => r.fit)), restOfSeries: fitPlatt(rest.filter(r => r.fit)) }
  const check = (rows: Row[], platt: Platt) => ({ raw: summary(rows), calibrated: summary(rows, platt) })
  const topk = (subset: typeof ranks) => ({
    decisions: subset.length,
    logLoss: subset.reduce((s, r) => s - Math.log(Math.max(r.p, 1e-12)), 0) / subset.length,
    model: Object.fromEntries([1, 3, 5].map(k => [`top${k}`, subset.filter(r => r.rank <= k).length / subset.length])),
    league: Object.fromEntries([1, 3, 5].map(k => [`top${k}`, subset.filter(r => r.league <= k).length / subset.length])),
  })
  const fitSeries = held.filter(s => s.date < FIT_BEFORE)
  const checkSeries = held.filter(s => s.date >= FIT_BEFORE)
  const report = {
    packs: packs.map(p => p.asOf), rollouts: ROLLOUTS, slots: SLOTS,
    fit: { from: held.map(s => s.date).sort()[0], before: FIT_BEFORE, series: fitSeries.length, games: fitSeries.reduce((s, h) => s + h.games.length, 0) },
    check: { from: FIT_BEFORE, series: checkSeries.length, games: checkSeries.reduce((s, h) => s + h.games.length, 0) },
    calibration,
    thisGame: check(thisGame.filter(r => !r.fit), calibration.thisGame),
    restOfSeries: check(rest.filter(r => !r.fit), calibration.restOfSeries),
    restOfSeriesFromGame1: check(rest.filter(r => !r.fit && r.game === 1 && r.slot === 0), calibration.restOfSeries),
    topFiveShare: {
      note: 'Share of the real remaining picks of a team found in the five champions ranked highest at that slot',
      thisGame: { model: found.thisGame.model / found.thisGame.picks, league: found.thisGame.league / found.thisGame.picks, picks: found.thisGame.picks },
      restOfSeries: { model: found.restOfSeries.model / found.restOfSeries.picks, league: found.restOfSeries.league / found.restOfSeries.picks, picks: found.restOfSeries.picks },
      nextPick: { model: found.nextPick.model / found.nextPick.picks, league: found.nextPick.league / found.nextPick.picks, picks: found.nextPick.picks },
    },
    decisions: {
      pick: topk(ranks.filter(r => r.kind === 'pick')), ban: topk(ranks.filter(r => r.kind === 'ban')),
      pickG3plus: topk(ranks.filter(r => r.kind === 'pick' && r.game >= 3)), banG3plus: topk(ranks.filter(r => r.kind === 'ban' && r.game >= 3)),
    },
  }
  writeFileSync('docs/simulation-check.json', JSON.stringify(report, round, 1) + '\n')
  writeFileSync('src/data/calibration.json', JSON.stringify({ fittedOn: report.fit, ...calibration }, round, 1) + '\n')
  console.log(JSON.stringify({ top: report.topFiveShare, decisions: report.decisions, calibration, fit: report.fit, check: report.check, thisGame: { raw: report.thisGame.raw.brier, cal: report.thisGame.calibrated.brier, league: report.thisGame.raw.brierLeague }, rest: { raw: report.restOfSeries.raw.brier, cal: report.restOfSeries.calibrated.brier } }))
})
