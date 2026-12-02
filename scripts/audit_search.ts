import heldOut from '../tests/fixtures/lcs-forward.json'
import policy from '../src/data/policy.json'
import roleSheet from '../src/data/role-priors.json'
import { entry, playableIn, rolePool, roles } from '../src/core/plan'
import { patchCatalog } from '../src/core/patch'
import type { Plan, PoolEntry, Role, Tag } from '../src/core/plan'
import { repairSeries } from '../src/core/repair'
import { activeGame, availability, lockouts, other, transition, turn, validateReplay } from '../src/core/rules'
import type { Champion, Series, Side, Team } from '../src/core/rules'
import { nextDistribution, opponentCoverage, snapshot } from '../src/core/scouting'
import type { Policy, ScoutGame } from '../src/core/scouting'

const samples = heldOut.games as ScoutGame[]
const priors = roleSheet.roles as Partial<Record<Champion, Role[]>>
const budgetMs = 350
const pairedSeed = 20260523
const percent95 = (values: number[]) => values.length
  ? Number(values.sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1].toFixed(3))
  : null

function filedRoles(picks: Champion[]) {
  let best: Champion[] = []
  let bad = Infinity
  function choose(candidate: Champion[], remaining: Champion[], penalty: number) {
    if (penalty >= bad) return
    if (!remaining.length) { best = candidate; bad = penalty; return }
    for (const champion of remaining) {
      const options = priors[champion]
      choose([...candidate, champion], remaining.filter(item => item !== champion),
        penalty + Number(!!options && !options.includes(roles[candidate.length])))
    }
  }
  choose([], picks, 0)
  return Object.fromEntries(roles.map((role, i) => [role, best[i]])) as Record<Role, Champion>
}

function earlierLineup(row: ScoutGame, team: string, series: Series) {
  const completed = new Map<string, string>()
  for (const game of snapshot.games) {
    if (game.date > (completed.get(game.series) ?? '')) completed.set(game.series, game.date)
  }
  const counts = new Map<Champion, number>()
  for (const game of snapshot.games) {
    if (completed.get(game.series)! >= row.date || (game.blue !== team && game.red !== team)) continue
    const side = game.blue === team ? 'blue' : 'red'
    game.actions.forEach((champion, slot) => {
      const action = turn('home', slot)
      if (champion && action?.kind === 'pick' && (action.team === 'home') === (side === game.first)) {
        counts.set(champion, (counts.get(champion) ?? 0) + 1)
      }
    })
  }
  const eligible = patchCatalog(row.patch)
  const barred = availability(series)
  const selected: Champion[] = []
  for (const role of roles) {
    const champion = Object.keys(priors).filter(champion => eligible.has(champion) && !barred.has(champion) &&
      !selected.includes(champion) && priors[champion]?.includes(role))
      .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b))[0]
    if (!champion) throw new Error(`Insufficient eligible ${role} options in ${row.id}`)
    selected.push(champion)
  }
  return selected
}

function createTask(row: ScoutGame, independent = false) {
  const names = { home: row[row.first], away: row[row.first === 'blue' ? 'red' : 'blue'] }
  const eligible = patchCatalog(row.patch)
  const games = samples.filter(game => game.series === row.series && game.game <= row.game).sort((a, b) => a.game - b.game)
  const teamAt = (game: ScoutGame, side: Side): Team => game[side] === names.home ? 'home' : 'away'
  const series: Series = {
    format: 5, ruleset: 'hard-fearless-2026-v1', disabled: [], allowPass: true, entitlement: 'explicit',
    games: games.map(game => ({
      selection: { holder: null, dimension: null, blue: teamAt(game, 'blue'), first: teamAt(game, game.first) },
      actions: game.actions.slice(0, game.game === row.game ? 5 : 20).map((champion, slot) => ({
        ...turn(teamAt(game, game.first), slot)!, champion,
      })),
      winner: game.game === row.game ? null : teamAt(game, game.winner),
    })),
  }
  validateReplay(series, eligible)
  const ownPicks = independent ? earlierLineup(row, names.home, series) : row.actions.flatMap((champion, slot) => {
    const action = turn('home', slot)
    return champion && action?.kind === 'pick' && action.team === 'home' ? [champion] : []
  })
  const filed = independent
    ? Object.fromEntries(roles.map((role, index) => [role, ownPicks[index]])) as Record<Role, Champion>
    : filedRoles(ownPicks)
  const reserveOptions = Object.keys(priors).filter(champion => eligible.has(champion) &&
    priors[champion]?.includes('Support') && !ownPicks.includes(champion) && !availability(series).has(champion)).sort()
  const reserve = row.game < 5 ? reserveOptions[Number(row.id.slice(-3)) % reserveOptions.length] : undefined
  const pools = Object.fromEntries(roles.map((role, index) => {
    // Roster settings are declared for the benchmark and never estimated as individual player comfort.
    const alternatives = Object.keys(priors).filter(champion => eligible.has(champion) &&
      priors[champion]?.includes(role) && champion !== filed[role] && !availability(series).has(champion)).sort()
    const offset = Number(row.id.slice(-4)) + index * 3
    const picks = new Set([filed[role], ...Array.from({ length: Math.min(5, alternatives.length) },
      (_, position) => alternatives[(offset + position) % alternatives.length])])
    if (role === 'Support' && reserve) picks.add(reserve)
    return [role, [...picks].map((champion, i) => entry(champion, i % 3 === 1 ? 1 : 2))]
  })) as Record<Role, PoolEntry[]>
  const needs = [...new Set(roles.flatMap(role => pools[role][0].tags))].slice(0, 3) as Tag[]
  const plan: Plan = {
    team: 'home', targetGame: row.game, opener: ownPicks[0], filed, pools, needs,
    reserves: reserve ? [{ game: row.game + 1, role: 'Support', champion: reserve, protected: true }] : [],
  }
  return { series: transition(series, { type: 'action', champion: ownPicks[0] }, eligible), plan, names }
}

function greedy(series: Series, plan: Plan) {
  const deadline = performance.now() + budgetMs
  const actions = activeGame(series).actions
  const locked = actions.flatMap(action => action.champion && action.kind === 'pick' && action.team === plan.team ? [action.champion] : [])
  const past = new Set([...lockouts(series).keys(), ...series.disabled, ...actions.flatMap(action =>
    action.champion && action.kind === 'pick' ? [action.champion] : [])])
  const taken = new Set<Champion>()
  for (const reserve of plan.reserves) {
    if (past.has(reserve.champion) || taken.has(reserve.champion) || !rolePool(plan, reserve.role, reserve.game)
      .some(item => item.champion === reserve.champion && playableIn(item, reserve.game))) return null
    taken.add(reserve.champion)
  }
  const unavailable = availability(series)
  const chosen: PoolEntry[] = []
  for (const role of roles) {
    if (performance.now() > deadline) return null
    const options = rolePool(plan, role, plan.targetGame).filter(item => playableIn(item, plan.targetGame) &&
      !taken.has(item.champion) && (!unavailable.has(item.champion) || locked.includes(item.champion)))
    options.sort((a, b) => Number(locked.includes(b.champion)) - Number(locked.includes(a.champion)) ||
      b.comfort - a.comfort || Number(b.champion === plan.filed[role]) - Number(a.champion === plan.filed[role]) ||
      a.champion.localeCompare(b.champion))
    if (!options[0]) return null
    chosen.push(options[0])
    taken.add(options[0].champion)
  }
  if (!locked.every(champion => taken.has(champion)) || !plan.needs.every(tag => chosen.some(item => item.tags.includes(tag)))) return null
  const openerRole = roles.findIndex(role => plan.filed[role] === plan.opener)
  return {
    edits: roles.filter((role, i) => plan.filed[role] !== chosen[i].champion).length,
    move: chosen.find(item => item.champion === plan.opener)?.champion ?? chosen[Math.max(0, openerRole)].champion,
  }
}

function draw(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function benchmarkIndependent() {
  const cohorts = new Map<string, { cases: number; delta: number }>()
  const timings = { exact: [] as number[], greedy: [] as number[] }
  const recovered = { exact: 0, greedy: 0 }
  const reserveConflicts = { exact: 0, greedy: 0 }
  const proofs = { feasible: 0, infeasible: 0, timeouts: 0 }
  let differentReplies = 0
  for (const row of samples) {
    const { series, plan, names } = createTask(row, true)
    const eligible = patchCatalog(row.patch)
    const seed = [...row.id].reduce((value, char) => Math.imul(value ^ char.charCodeAt(0), 16777619), pairedSeed)
    const quantile = draw(seed)()
    function exact(state: Series) {
      return repairSeries(state, plan, 'keep', {
        eligible, duration: budgetMs, coverage: opponentCoverage(state, plan.team, names, row.patch, policy as Policy),
      })
    }
    function play(move: Champion | null | undefined) {
      if (!move) return null
      const state = transition(series, { type: 'action', champion: move }, eligible)
      const choices = nextDistribution(state, names, row.patch, policy as Policy)
      let mass = 0
      const reply = choices.find(item => (mass += item.mass) >= quantile)?.champion ?? choices.at(-1)?.champion
      return reply ? { reply, state: transition(state, { type: 'action', champion: reply }, eligible) } : null
    }
    const exactStart = performance.now()
    const exactReply = play(exact(series).repair?.move)
    const exactResult = exactReply ? exact(exactReply.state) : null
    timings.exact.push(performance.now() - exactStart)
    const greedyStart = performance.now()
    const greedyReply = play(greedy(series, plan)?.move)
    const greedyResult = greedyReply ? greedy(greedyReply.state, plan) : null
    timings.greedy.push(performance.now() - greedyStart)
    const exactSuccess = Number(!!exactResult?.repair)
    const greedySuccess = Number(!!greedyResult)
    recovered.exact += exactSuccess
    recovered.greedy += greedySuccess
    reserveConflicts.exact += Number(plan.reserves.some(item => item.champion === exactReply?.reply))
    reserveConflicts.greedy += Number(plan.reserves.some(item => item.champion === greedyReply?.reply))
    proofs.feasible += Number(!!exactResult?.repair?.proven)
    proofs.infeasible += Number(exactResult?.status === 'infeasible')
    proofs.timeouts += Number(exactResult?.status === 'timeout')
    differentReplies += Number(!!exactReply && !!greedyReply && exactReply.reply !== greedyReply.reply)
    const pair = cohorts.get(row.series) ?? { cases: 0, delta: 0 }
    cohorts.set(row.series, { cases: pair.cases + 1, delta: pair.delta + exactSuccess - greedySuccess })
  }
  const groups = [...cohorts.values()]
  const random = draw(pairedSeed)
  const intervals = Array.from({ length: 2000 }, () => {
    let cases = 0
    let delta = 0
    for (let index = 0; index < groups.length; index++) {
      const sample = groups[Math.floor(random() * groups.length)]
      cases += sample.cases
      delta += sample.delta
    }
    return delta / cases
  }).sort((a, b) => a - b)
  return {
    seed: pairedSeed, cases: samples.length, differentReplies, recovered, reserveConflicts, proofs,
    pairedRecoveryDeltaCI: [intervals[50], intervals[1949]],
    timingP95Ms: { exact: percent95(timings.exact), greedy: percent95(timings.greedy) },
  }
}

export function benchmark() {
  const results = { veto: [], unseenReply: [], reserveContest: [] } as Record<string, {
    exactEdits: number | null; exactStatus: string; exactMs: number; greedyEdits: number | null; greedyMs: number; reserveConflict: boolean
  }[]>
  function measure(phase: string, series: Series, plan: Plan, names: Record<Team, string>, patch: string) {
    const started = performance.now()
    const exact = repairSeries(series, plan, 'keep', {
      eligible: patchCatalog(patch), duration: budgetMs, coverage: opponentCoverage(series, plan.team, names, patch, policy as Policy),
    })
    const exactMs = performance.now() - started
    const baselineStart = performance.now()
    const baseline = greedy(series, plan)
    const greedyMs = performance.now() - baselineStart
    const reserveConflict = plan.reserves.some(reserve => activeGame(series).actions.some(action =>
      action.team === other(plan.team) && action.kind === 'pick' && action.champion === reserve.champion))
    results[phase].push({ exactEdits: exact.repair?.edits ?? null, exactStatus: exact.status, exactMs, greedyEdits: baseline?.edits ?? null, greedyMs, reserveConflict })
    if (exact.status === 'infeasible' && baseline) throw Error('Greedy witness conflicts with an exact proof of infeasibility.')
    if (exact.repair?.proven && baseline && exact.repair.edits > baseline.edits) throw Error('The greedy witness beats the claimed minimum.')
    return exact.repair
  }

  for (const row of samples) {
    const { series, plan, names } = createTask(row)
    const repair = measure('veto', series, plan, names, row.patch)
    if (!repair?.move) continue
    const eligible = patchCatalog(row.patch)
    const next = transition(series, { type: 'action', champion: repair.move }, eligible)
    const listed = new Set(repair.coverage?.replies.map(reply => reply.champions[0]))
    const legal = nextDistribution(next, names, row.patch, policy as Policy)
    const reserveNames = new Set(plan.reserves.map(reserve => reserve.champion))
    const unseen = legal.filter(item => !listed.has(item.champion))
    const reply = repair.lineup.find(item => unseen.some(choice => choice.champion === item.champion))?.champion ??
      unseen.find(item => !reserveNames.has(item.champion))?.champion
    if (reply) measure('unseenReply', transition(next, { type: 'action', champion: reply }, eligible), plan, names, row.patch)
    const contest = unseen.find(item => reserveNames.has(item.champion))
    if (contest) measure('reserveContest', transition(next, { type: 'action', champion: contest.champion }, eligible), plan, names, row.patch)
  }

  const summary = Object.fromEntries(Object.entries(results).map(([phase, rows]) => {
    const summarize = (edits: 'exactEdits' | 'greedyEdits', ms: 'exactMs' | 'greedyMs') => {
      const values = rows.flatMap(row => row[edits] === null ? [] : [row[edits]])
      return { feasible: values.length, totalEditsOnFeasible: values.reduce((sum, value) => sum + value, 0), p95Ms: percent95(rows.map(row => row[ms])) }
    }
    const paired = rows.filter(row => row.exactEdits !== null && row.greedyEdits !== null)
    return [phase, {
      cases: rows.length, inputReserveConflicts: rows.filter(row => row.reserveConflict).length,
      provenInfeasible: rows.filter(row => row.exactStatus === 'infeasible').length,
      exactTimeouts: rows.filter(row => row.exactStatus === 'timeout').length,
      exact: summarize('exactEdits', 'exactMs'), greedy: summarize('greedyEdits', 'greedyMs'),
      pairedFeasible: paired.length,
      pairedExactEdits: paired.reduce((sum, row) => sum + row.exactEdits!, 0),
      pairedGreedyEdits: paired.reduce((sum, row) => sum + row.greedyEdits!, 0),
    }]
  }))
  return { sourceRevision: heldOut.revision, startsAt: heldOut.cutoff, games: samples.length,
    series: new Set(samples.map(row => row.series)).size, budgetMs, ...summary, independentResponse: benchmarkIndependent() }
}
