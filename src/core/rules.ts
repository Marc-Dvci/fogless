export type Team = 'home' | 'away'
export type Side = 'blue' | 'red'
export type Kind = 'ban' | 'pick'
export type Champion = string
export type Action = { team: Team; kind: Kind; champion: Champion | null }
export type Selection = { holder: Team | null; dimension: 'side' | 'order' | null; blue: Team; first: Team }
export type Game = { selection: Selection; actions: Action[]; winner: Team | null }
export type Series = {
  ruleset: 'hard-fearless-2026-v1'
  format: 3 | 5
  disabled: Champion[]
  allowPass: boolean
  entitlement: 'explicit' | 'previous-loser'
  games: Game[]
}
export type Decision =
  | { type: 'action'; champion: Champion | null }
  | { type: 'result'; winner: Team }
  | { type: 'start'; selection: Selection }
  | { type: 'selection'; selection: Selection }
  | { type: 'rewind'; game: number; slots: number }

const openingBans = [['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1], ['ban', 0], ['ban', 1]] as const
const openingPicks = [['pick', 0], ['pick', 1], ['pick', 1], ['pick', 0], ['pick', 0], ['pick', 1]] as const
const closingBans = [['ban', 1], ['ban', 0], ['ban', 1], ['ban', 0]] as const
const closingPicks = [['pick', 1], ['pick', 0], ['pick', 0], ['pick', 1]] as const
export const turns = [...openingBans, ...openingPicks, ...closingBans, ...closingPicks]
export const other = (team: Team): Team => team === 'home' ? 'away' : 'home'
export const activeGame = (series: Series) => series.games.at(-1)!
export function turn(first: Team, slot: number): Omit<Action, 'champion'> | undefined {
  const entry = turns[slot]
  if (entry) return { kind: entry[0], team: entry[1] === 0 ? first : other(first) }
}

export function score(series: Series) {
  const wins = { home: 0, away: 0 }
  for (const game of series.games) if (game.winner) wins[game.winner]++
  return wins
}

export function isTerminal(series: Series) {
  const wins = score(series)
  return Math.max(wins.home, wins.away) > series.format / 2
}

export function lockouts(series: Series, gameIndex = series.games.length - 1) {
  const unavailable = new Map<Champion, number>()
  for (const [index, game] of series.games.slice(0, gameIndex).entries()) {
    for (const action of game.actions) {
      if (action.kind === 'pick' && action.champion) unavailable.set(action.champion, index + 1)
    }
  }
  return unavailable
}

export function availability(series: Series, gameIndex = series.games.length - 1) {
  const unavailable = new Map(series.disabled.map(champion => [champion, 'Tournament-disabled']))
  for (const [champion, game] of lockouts(series, gameIndex)) unavailable.set(champion, `Used in Game ${game}`)
  for (const action of series.games[gameIndex].actions) {
    if (action.champion) unavailable.set(action.champion, action.kind === 'ban' ? 'Banned this game' : 'Picked this game')
  }
  return unavailable
}

export function blankSeries(format: 3 | 5, selection: Selection): Series {
  return {
    ruleset: 'hard-fearless-2026-v1', format, disabled: [], allowPass: true, entitlement: 'explicit',
    games: [{ selection, actions: [], winner: null }],
  }
}

export type SelectionChoice = { dimension: 'side'; value: Side } | { dimension: 'order'; value: 'first' | 'second' }
export function resolveSelection(holder: Team, priority: SelectionChoice, response: SelectionChoice): Selection {
  const choices = { [holder]: priority, [other(holder)]: response }
  const sideTeam = priority.dimension === 'side' ? holder : other(holder)
  const orderTeam = other(sideTeam)
  if (priority.dimension === response.dimension) throw new Error('Each team chooses a different selection dimension.')
  return {
    holder, dimension: priority.dimension,
    blue: choices[sideTeam].value === 'blue' ? sideTeam : other(sideTeam),
    first: choices[orderTeam].value === 'first' ? orderTeam : other(orderTeam),
  }
}

export function selectionOptions(holder: Team) {
  return [
    { choice: 'Take first pick', replies: (['blue', 'red'] as const).map(value => ({
      reply: value === 'blue' ? 'Opponent takes blue' : 'Opponent takes red',
      selection: resolveSelection(holder, { dimension: 'order', value: 'first' }, { dimension: 'side', value }),
    })) },
    { choice: 'Take blue side', replies: (['first', 'second'] as const).map(value => ({
      reply: value === 'first' ? 'Opponent drafts first' : 'Opponent drafts second',
      selection: resolveSelection(holder, { dimension: 'side', value: 'blue' }, { dimension: 'order', value }),
    })) },
  ]
}

export function transition(series: Series, decision: Decision, catalog: ReadonlySet<Champion>): Series {
  if (decision.type === 'rewind') {
    const game = series.games[decision.game]
    if (!game || !Number.isInteger(decision.slots) || decision.slots < 0 || decision.slots > game.actions.length) {
      throw new Error('Choose a recorded slot to rewind.')
    }
    return {
      ...series,
      games: [...series.games.slice(0, decision.game), { ...game, actions: game.actions.slice(0, decision.slots), winner: null }],
    }
  }
  const game = activeGame(series)
  if (isTerminal(series)) throw new Error('The series has finished.')
  if (decision.type === 'start') {
    if (!game.winner || series.games.length >= series.format) throw new Error('Record a result before opening the next game.')
    const selection = decision.selection
    verifySelection(selection)
    if (series.entitlement === 'previous-loser' && selection.holder !== other(game.winner)) {
      throw new Error('The previous loser holds First Selection under this ruleset.')
    }
    return { ...series, games: [...series.games, { selection, actions: [], winner: null }] }
  }
  if (game.winner) throw new Error('This game has a result. Open the next game or rewind.')
  if (decision.type === 'selection') {
    if (game.actions.length) throw new Error('Rewind to the start of the game before changing selection.')
    verifySelection(decision.selection)
    const previous = series.games.at(-2)?.winner
    if (series.entitlement === 'previous-loser' && previous && decision.selection.holder !== other(previous)) {
      throw new Error('The previous loser holds First Selection under this ruleset.')
    }
    return replaceCurrent(series, { ...game, selection: decision.selection })
  }
  const next = turn(game.selection.first, game.actions.length)
  if (decision.type === 'result') {
    if (next) throw new Error('Complete all draft slots before recording a result.')
    return replaceCurrent(series, { ...game, winner: decision.winner })
  }
  if (!next) throw new Error('The draft is complete.')
  const champion = decision.champion
  if (champion === null) {
    if (next.kind !== 'ban' || !series.allowPass) throw new Error('This slot requires a champion.')
  } else {
    if (!catalog.has(champion)) throw new Error(`Unknown champion: ${champion}.`)
    const reason = availability(series).get(champion)
    if (reason) throw new Error(`${champion} · ${reason}.`)
  }
  return replaceCurrent(series, { ...game, actions: [...game.actions, { ...next, champion }] })
}

function verifySelection(selection: Selection) {
  if (selection.holder === null && selection.dimension !== null) {
    throw new Error('A selection dimension requires a recorded holder.')
  }
}

function replaceCurrent(series: Series, game: Game): Series {
  return { ...series, games: [...series.games.slice(0, -1), game] }
}

export function validateReplay(input: Series, catalog: ReadonlySet<Champion>) {
  if (new Set(input.disabled).size !== input.disabled.length || input.disabled.some(champion => !catalog.has(champion))) {
    throw new Error('The disabled list must contain distinct known champions.')
  }
  verifySelection(input.games[0].selection)
  let state = { ...input, games: [{ ...input.games[0], actions: [] as Action[], winner: null as Team | null }] }
  for (const [index, game] of input.games.entries()) {
    if (index) state = transition(state, { type: 'start', selection: game.selection }, catalog)
    for (const action of game.actions) {
      const current = activeGame(state)
      const next = turn(current.selection.first, current.actions.length)
      if (next?.team !== action.team || next.kind !== action.kind) throw new Error(`Unexpected actor or action in Game ${index + 1}.`)
      state = transition(state, { type: 'action', champion: action.champion }, catalog)
    }
    if (game.winner) state = transition(state, { type: 'result', winner: game.winner }, catalog)
  }
  return state
}
