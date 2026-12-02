import { catalog, catalogSet, playableIn, rolePool, roles, tags } from './plan'
import type { Plan, PoolEntry, Role, Tag } from './plan'
import { activeGame, availability, isTerminal, lockouts, other, turn } from './rules'
import type { Champion, Series } from './rules'

export type Branch = 'keep' | 'spend'
export type Assignment = PoolEntry & { role: Role; changed: boolean }
export type Reserve = Assignment & { game: number }
export type Reply = { champions: Champion[]; mass: number; survives: boolean }
export type ReplyCoverage = {
  replies: Reply[]; examined: number; covered: number; adverse: Reply | null; horizon: number; afterPicks: Champion[]
}
export type Repair = {
  branch: Branch
  lineup: Assignment[]
  reserves: Reserve[]
  opener: Champion
  move: Champion | null
  edits: number
  lostComfort: number
  worstComfort: number
  proven: boolean
  coverage: ReplyCoverage | null
}
export type SearchResult = { repair: Repair | null; status: 'complete' | 'timeout' | 'infeasible' | 'unavailable'; reasons: string[] }
export type Coverage = (candidate: Repair) => ReplyCoverage | null
type Slot = { role: Role; game: number; filed: Champion | null; pool: PoolEntry[]; current: boolean }
type SearchOptions = {
  duration?: number; budget?: number; coverage?: Coverage; incumbent?: (repair: Repair) => void
  eligible?: ReadonlySet<Champion>
}

const championBits = new Map(catalog.map((champion, index) => [champion, 1n << BigInt(index)]))
const tagBits = new Map(tags.map((tag, index) => [tag, 1 << index]))
const tagMask = (values: Tag[]) => values.reduce((mask, tag) => mask | (tagBits.get(tag) ?? 0), 0)
const bitsFor = (values: Champion[]) => values.reduce((mask, champion) => mask | (championBits.get(champion) ?? 0n), 0n)

function canMatch(slots: Slot[]) {
  const taken = new Map<Champion, Slot>()
  function augment(slot: Slot, seen: Set<Champion>): boolean {
    for (const { champion } of slot.pool) {
      if (seen.has(champion)) continue
      seen.add(champion)
      const owner = taken.get(champion)
      if (!owner || augment(owner, seen)) {
        taken.set(champion, slot)
        return true
      }
    }
    return false
  }
  return slots.every(slot => augment(slot, new Set()))
}

export function repairSeries(series: Series, plan: Plan, branch: Branch, options: SearchOptions = {}): SearchResult {
  const end = performance.now() + (options.duration ?? 350)
  let visits = options.budget ?? 300_000
  const gameNumber = series.games.length
  if (gameNumber !== plan.targetGame || isTerminal(series)) {
    return { status: 'unavailable', repair: null, reasons: ['File a plan for the active game in Prepare.'] }
  }
  const game = activeGame(series)
  const available = availability(series)
  const ownPicks = game.actions.flatMap(action =>
    action.team === plan.team && action.kind === 'pick' && action.champion ? [action.champion] : [])
  const opponentPicks = game.actions.flatMap(action =>
    action.team === other(plan.team) && action.kind === 'pick' && action.champion ? [action.champion] : [])
  const ownSet = new Set(ownPicks)
  const futureUnavailable = new Set([...series.disabled, ...lockouts(series).keys(), ...opponentPicks, ...ownPicks])
  const reserves = plan.reserves.filter(reserve => reserve.game > gameNumber && reserve.game <= series.format)
  const spent = branch === 'spend' ? reserves.find(reserve => reserve.protected) : undefined
  if (branch === 'spend' && !spent) return { status: 'unavailable', repair: null, reasons: [] }
  const assignedOpenerRole = roles.find(role => plan.filed[role] === plan.opener)
  const next = turn(game.selection.first, game.actions.length)
  const locked = bitsFor([...ownPicks, ...(spent ? [spent.champion] : [])])
  const eligible = options.eligible ?? catalogSet
  const playable = (role: Role, game: number) => rolePool(plan, role, game).filter(item => playableIn(item, game) && eligible.has(item.champion))

  function solve(required: Tag[], relaxProtected?: Plan['reserves'][number], report = false): SearchResult {
    const slots: Slot[] = roles.map(role => ({
      role, game: gameNumber, filed: plan.filed[role], current: true,
      pool: playable(role, gameNumber).filter(item => ownSet.has(item.champion) || !available.has(item.champion)),
    }))
    slots.push(...reserves.map(reserve => ({
      role: reserve.role, game: reserve.game, filed: reserve.champion, current: false,
      pool: playable(reserve.role, reserve.game).filter(item =>
        !futureUnavailable.has(item.champion) &&
        (reserve === spent || reserve === relaxProtected || !reserve.protected || reserve.champion === item.champion)),
    })))
    for (const { filed, pool } of slots) {
      pool.sort((a, b) => Number(b.champion === filed) - Number(a.champion === filed) ||
        b.comfort - a.comfort || a.champion.localeCompare(b.champion))
    }
    slots.sort((a, b) => a.pool.length - b.pool.length)
    if (!canMatch(slots)) return { status: 'infeasible', repair: null, reasons: ['The eligible pools cannot fill every role and reserve with distinct champions.'] }

    const requirements = tagMask(required)
    const possibleTags = Array<number>(slots.length + 1).fill(0)
    const possibleCurrent = Array<bigint>(slots.length + 1).fill(0n)
    for (let index = slots.length - 1; index >= 0; index--) {
      const slot = slots[index]
      possibleTags[index] = possibleTags[index + 1] | (slot.current ? tagMask(slot.pool.flatMap(item => item.tags)) : 0)
      possibleCurrent[index] = possibleCurrent[index + 1] | (slot.current ? bitsFor(slot.pool.map(item => item.champion)) : 0n)
    }
    let best: Repair | null = null
    let incomplete = false
    let optimum = false
    const chosen: PoolEntry[] = []
    const candidates = slots.map(slot => ({
      ...slot,
      filedComfort: rolePool(plan, slot.role, slot.game).find(item => item.champion === slot.filed)?.comfort ??
        plan.pools[slot.role].find(item => item.champion === slot.filed)?.comfort ?? 0,
    }))
    const editFloor = Array<number>(slots.length + 1).fill(0)
    const comfortFloor = Array<number>(slots.length + 1).fill(0)
    for (let index = slots.length - 1; index >= 0; index--) {
      const { filed, filedComfort, pool } = candidates[index]
      editFloor[index] = editFloor[index + 1] + Number(filed !== null && !pool.some(item => item.champion === filed))
      comfortFloor[index] = comfortFloor[index + 1] + Math.max(0, filedComfort - Math.max(...pool.map(item => item.comfort)))
    }

    function consider(edits: number, lostComfort: number) {
      const lineup: Assignment[] = []
      const later: Reserve[] = []
      for (const [index, slot] of slots.entries()) {
        const item = chosen[index]
        const assignment = { ...item, role: slot.role, changed: slot.filed !== null && slot.filed !== item.champion }
        if (slot.current) lineup.push(assignment)
        else later.push({ ...assignment, game: slot.game })
      }
      lineup.sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role))
      later.sort((a, b) => a.game - b.game || roles.indexOf(a.role) - roles.indexOf(b.role))
      const opener = ownPicks[0] ?? spent?.champion ??
        lineup.find(item => item.champion === plan.opener)?.champion ??
        lineup.find(item => item.role === assignedOpenerRole)?.champion ?? lineup[0].champion
      const priority = spent && !ownSet.has(spent.champion) ? spent.champion : opener
      const move = next?.team === plan.team && next.kind === 'pick'
        ? !ownSet.has(priority) ? priority : lineup.find(item => !ownSet.has(item.champion))?.champion ?? null
        : null
      const candidate: Repair = {
        branch, lineup, reserves: later, opener, move, edits, lostComfort,
        worstComfort: Math.min(...lineup.map(item => item.comfort)), proven: false, coverage: null,
      }
      if (report) candidate.coverage = options.coverage?.(candidate) ?? null
      if (best && edits === best.edits && lostComfort === best.lostComfort &&
          (candidate.coverage?.covered ?? 0) <= (best.coverage?.covered ?? 0)) return
      best = candidate
      optimum = (!report || !options.coverage) && edits === editFloor[0] && lostComfort === comfortFloor[0]
      if (report) options.incumbent?.(candidate)
    }

    function visit(index: number, used: bigint, current: bigint, capabilities: number, edits: number, lostComfort: number) {
      if (--visits < 0 || performance.now() >= end) {
        incomplete = true
        return
      }
      const editBound = edits + editFloor[index]
      if (best && (editBound > best.edits ||
          (editBound === best.edits && lostComfort + comfortFloor[index] > best.lostComfort))) return
      if (((capabilities | possibleTags[index]) & requirements) !== requirements) return
      if (((current | possibleCurrent[index]) & locked) !== locked) return
      if (index === slots.length) {
        consider(edits, lostComfort)
        return
      }
      const { pool, filed, filedComfort, current: inCurrentGame } = candidates[index]
      for (const item of pool) {
        const bit = championBits.get(item.champion)!
        if ((used & bit) !== 0n) continue
        chosen[index] = item
        visit(index + 1, used | bit, inCurrentGame ? current | bit : current,
          inCurrentGame ? capabilities | tagMask(item.tags) : capabilities,
          edits + Number(filed !== null && filed !== item.champion),
          lostComfort + Math.max(0, filedComfort - item.comfort))
        if (incomplete || optimum) return
      }
    }
    visit(0, 0n, 0n, 0, 0, 0)
    const repair = best as Repair | null
    if (repair) return { status: incomplete ? 'timeout' : 'complete', repair: { ...repair, proven: !incomplete }, reasons: [] }
    if (incomplete) return { status: 'timeout', repair: null, reasons: [] }
    return { status: 'infeasible', repair: null, reasons: ['The filed constraints leave no playable assignment.'] }
  }

  const result = solve(plan.needs, undefined, true)
  if (result.status !== 'infeasible') return result
  const reasons = []
  for (const required of plan.needs) {
    if (solve(plan.needs.filter(tag => tag !== required)).repair) reasons.push(`A playable line exists if you relax ${required}.`)
  }
  for (const reserve of reserves) {
    if (reserve.protected && reserve !== spent && solve(plan.needs, reserve).repair) {
      reasons.push(`A playable line exists if you change the Game ${reserve.game} ${reserve.role.toLowerCase()} reserve (${reserve.champion}).`)
    }
  }
  const outside = ownPicks.filter(champion => roles.every(role => !playable(role, gameNumber).some(item => item.champion === champion)))
  if (outside.length) reasons.push(`Locked picks outside the eligible player pools: ${outside.join(', ')}.`)
  if (spent && available.has(spent.champion) && !ownSet.has(spent.champion)) {
    reasons.push(`${spent.champion} · ${available.get(spent.champion)}.`)
  }
  return { ...result, reasons: reasons.length ? reasons : result.reasons }
}
