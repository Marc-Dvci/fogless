import { repairSeries } from './repair'
import type { Branch, SearchResult } from './repair'
import { hasScoutingHistory, opponentCoverage, scoutingCutoff } from './scouting'
import type { Policy } from './scouting'
import type { Scenario } from './plan'
import { patchCatalog } from './patch'
import { activeGame, turn } from './rules'
import policy from '../data/policy.json'

export type Request = { scenario: Scenario; revision: number }
export type Response = { revision: number; branch: Branch; result: SearchResult; final: boolean }

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { scenario, revision } = data
  const { series, plan, names, patch } = scenario
  const game = activeGame(series)
  const next = turn(game.selection.first, game.actions.length)
  const cutoff = scoutingCutoff(patch, scenario.scoutingAsOf)
  const coverage = next && (next.team !== plan.team || next.kind === 'pick') && hasScoutingHistory(cutoff)
    ? opponentCoverage(series, plan.team, names, patch, policy as Policy, cutoff) : undefined
  for (const branch of ['keep', 'spend'] as const) {
    const result = repairSeries(series, plan, branch, {
      coverage,
      eligible: patchCatalog(patch),
      incumbent: repair => self.postMessage({
        revision, branch, result: { status: 'complete', repair, reasons: [] }, final: false,
      } satisfies Response),
    })
    self.postMessage({ revision, branch, result, final: true } satisfies Response)
  }
}
