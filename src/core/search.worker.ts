import { repairSeries } from './repair'
import type { Branch, SearchResult } from './repair'
import { opponentCoverage } from './scouting'
import type { Policy } from './scouting'
import type { Scenario } from './plan'
import policy from '../data/policy.json'

export type Request = { scenario: Scenario; revision: number }
export type Response = { revision: number; branch: Branch; result: SearchResult; final: boolean }

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { scenario, revision } = data
  const { series, plan, names, patch } = scenario
  const coverage = opponentCoverage(series, plan.team, names, patch, policy as Policy)
  for (const branch of ['keep', 'spend'] as const) {
    const result = repairSeries(series, plan, branch, {
      coverage,
      incumbent: repair => self.postMessage({
        revision, branch, result: { status: 'complete', repair, reasons: [] }, final: false,
      } satisfies Response),
    })
    self.postMessage({ revision, branch, result, final: true } satisfies Response)
  }
}
