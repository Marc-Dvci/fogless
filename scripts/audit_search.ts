import heldOut from '../tests/fixtures/lcs-forward.json'
import policy from '../src/data/policy.json'
import roleSheet from '../src/data/role-priors.json'
import { catalogSet, entry, playableIn, rolePool, roles } from '../src/core/plan'
import type { Plan, PoolEntry, Role, Tag } from '../src/core/plan'
import { repairSeries } from '../src/core/repair'
import { activeGame, availability, lockouts, other, transition, turn, validateReplay } from '../src/core/rules'
import type { Champion, Series, Side, Team } from '../src/core/rules'
import { nextDistribution, opponentCoverage } from '../src/core/scouting'
import type { Policy, ScoutGame } from '../src/core/scouting'

const samples = heldOut.games as ScoutGame[]
const priors = roleSheet.roles as Partial<Record<Champion, Role[]>>
const budgetMs = 350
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

function createTask(row: ScoutGame) {
  const names = { home: row[row.first], away: row[row.first === 'blue' ? 'red' : 'blue'] }
  const ownPicks = row.actions.flatMap((champion, slot) => {
    const action = turn('home', slot)
    return champion && action?.kind === 'pick' && action.team === 'home' ? [champion] : []
  })
  const filed = filedRoles(ownPicks)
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
  validateReplay(series, catalogSet)
  const reserveOptions = Object.keys(priors).filter(champion => catalogSet.has(champion) &&
    priors[champion]?.includes('Support') && !ownPicks.includes(champion) && !availability(series).has(champion)).sort()
  const reserve = row.game < 5 ? reserveOptions[Number(row.id.slice(-3)) % reserveOptions.length] : undefined
  const pools = Object.fromEntries(roles.map((role, index) => {
    // Roster settings are declared for the benchmark and never estimated as individual player comfort.
    const alternatives = Object.keys(priors).filter(champion => catalogSet.has(champion) &&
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
  return { series: transition(series, { type: 'action', champion: ownPicks[0] }, catalogSet), plan, names }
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
  return { edits: roles.filter((role, i) => plan.filed[role] !== chosen[i].champion).length }
}

export function benchmark() {
  const results = { veto: [], unseenReply: [], reserveContest: [] } as Record<string, {
    exactEdits: number | null; exactStatus: string; exactMs: number; greedyEdits: number | null; greedyMs: number; reserveConflict: boolean
  }[]>
  function measure(phase: string, series: Series, plan: Plan, names: Record<Team, string>, patch: string) {
    const started = performance.now()
    const exact = repairSeries(series, plan, 'keep', { duration: budgetMs, coverage: opponentCoverage(series, plan.team, names, patch, policy as Policy) })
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
    const next = transition(series, { type: 'action', champion: repair.move }, catalogSet)
    const listed = new Set(repair.coverage?.replies.map(reply => reply.champions[0]))
    const legal = nextDistribution(next, names, row.patch, policy as Policy)
    const reserveNames = new Set(plan.reserves.map(reserve => reserve.champion))
    const unseen = legal.filter(item => !listed.has(item.champion))
    const reply = repair.lineup.find(item => unseen.some(choice => choice.champion === item.champion))?.champion ??
      unseen.find(item => !reserveNames.has(item.champion))?.champion
    if (reply) measure('unseenReply', transition(next, { type: 'action', champion: reply }, catalogSet), plan, names, row.patch)
    const contest = unseen.find(item => reserveNames.has(item.champion))
    if (contest) measure('reserveContest', transition(next, { type: 'action', champion: contest.champion }, catalogSet), plan, names, row.patch)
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
    series: new Set(samples.map(row => row.series)).size, budgetMs, ...summary }
}
