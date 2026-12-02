import { z } from 'zod'
import { roles } from './plan'
import type { Scenario } from './plan'
import type { SearchResult } from './repair'

const engineBuild = z.object({
  rules: z.string().regex(/^[a-f0-9]{64}$/),
  catalog: z.string().regex(/^[a-f0-9]{64}$/),
  scouting: z.string().regex(/^[a-f0-9]{64}$/),
})
type EngineBuild = z.infer<typeof engineBuild>
export const handoffBuild: EngineBuild = __FLIGHT_PLAN_BUILD__

const assignment = z.object({ role: z.enum(roles), champion: z.string().min(1).max(40) })
const line = z.object({
  branch: z.enum(['keep', 'spend']),
  opener: z.string().min(1).max(40),
  lineup: z.array(assignment).length(5),
  reserves: z.array(assignment.extend({ game: z.int().min(2).max(5) })).max(20),
  edits: z.int().nonnegative(),
  lostComfort: z.int().nonnegative(),
  proven: z.boolean(),
})
export const referenceSchema = z.object({
  revision: z.int().min(1),
  build: engineBuild,
  result: z.object({
    status: z.enum(['complete', 'timeout', 'infeasible', 'unavailable']),
    line: line.nullable(),
  }).nullable(),
})
export type HandoffReference = z.infer<typeof referenceSchema>

export function matchesHandoffBuild(reference: HandoffReference) {
  return reference.build.rules === handoffBuild.rules && reference.build.catalog === handoffBuild.catalog &&
    reference.build.scouting === handoffBuild.scouting
}

export function exportHandoff(scenario: Scenario, revision: number, pinned: Scenario['pinned'], result?: SearchResult) {
  const repair = result?.repair
  const record = repair ? {
    branch: repair.branch, opener: repair.opener,
    lineup: repair.lineup.map(({ role, champion }) => ({ role, champion })),
    reserves: repair.reserves.map(({ role, champion, game }) => ({ role, champion, game })),
    edits: repair.edits, lostComfort: repair.lostComfort, proven: repair.proven,
  } : null
  return {
    ...scenario, pinned, version: 2, revision, importedHandoff: undefined,
    handoffOrigin: scenario.handoffOrigin ?? scenario.importedHandoff,
    handoff: {
      revision, build: handoffBuild,
      result: result ? { status: result.status, line: record } : null,
    } satisfies HandoffReference,
  }
}
