import type { Pack } from './pack'

/**
 * Logistic calibration of a simulated share against league meta:
 * calibrated = sigmoid(c0 + c1 * logit(simulated share) + c2 * logit(league meta) + c3 * logit(team habit)).
 * The app's model has c3 = 0; the held-out check fits the baselines (league meta alone, and a scouting
 * sheet of league meta and the team's own habit) in the same form with other coefficients at zero.
 */
export type Calibration = { coef: readonly number[] }

/** The smallest share 400 rollouts can report above zero is 1/400; a zero share is read as half of that. */
const SIM_FLOOR = 1 / 800
const META_FLOOR = 1e-4

export function logit(p: number, floor = SIM_FLOOR) {
  const q = Math.min(Math.max(p, floor), 1 - floor)
  return Math.log(q / (1 - q))
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

export type Inputs = { sim: number; meta: number; team?: number }

/** The calibration's inputs: intercept, then the logits of the simulated share, the league meta prior and the team habit prior. */
export const features = ({ sim, meta, team = 0 }: Inputs) => [1, logit(sim), logit(meta, META_FLOOR), logit(team, META_FLOOR)]

export function calibrate(inputs: Inputs, calibration: Calibration) {
  const x = features(inputs)
  return sigmoid(x.reduce((z, xi, i) => z + xi * (calibration.coef[i] ?? 0), 0))
}

/**
 * Fit logistic coefficients by Newton's method on the log likelihood of observed hits.
 * `use` selects the features that are fitted; the others keep a coefficient of zero.
 */
export function fitLogistic(rows: readonly { x: readonly number[]; hit: number }[], use: readonly boolean[], iterations = 60): number[] {
  const idx = use.flatMap((on, i) => (on ? [i] : []))
  const k = idx.length
  const beta = new Array<number>(k).fill(0)
  for (let it = 0; it < iterations; it++) {
    const g = new Array<number>(k).fill(0)
    const h = Array.from({ length: k }, () => new Array<number>(k).fill(0))
    for (const { x, hit } of rows) {
      const q = sigmoid(idx.reduce((z, j, m) => z + x[j] * beta[m], 0))
      const w = q * (1 - q)
      for (let m = 0; m < k; m++) {
        g[m] += (q - hit) * x[idx[m]]
        for (let n = 0; n <= m; n++) h[m][n] += w * x[idx[m]] * x[idx[n]]
      }
    }
    for (let m = 0; m < k; m++) for (let n = 0; n < m; n++) h[n][m] = h[m][n]
    const step = solve(h, g)
    if (!step) break
    let size = 0
    for (let m = 0; m < k; m++) {
      beta[m] -= step[m]
      size += Math.abs(step[m])
    }
    if (size < 1e-10) break
  }
  const coef = new Array<number>(use.length).fill(0)
  idx.forEach((j, m) => (coef[j] = beta[m]))
  return coef
}

/** Gaussian elimination with partial pivoting; null when the system is singular. */
function solve(a: readonly number[][], b: readonly number[]): number[] | null {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r
    if (Math.abs(m[pivot][col]) < 1e-12) return null
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = m[r][col] / m[col][col]
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** League pick rate of a champion per team-game, from the pack's league counts. */
export function leagueRate(pack: Pack, champion: string) {
  return (pack.memory.league.pick?.[champion] ?? 0) / Math.max(pack.memory.leagueGames, 1) / 2
}

/** Spread `picks` over the legal champions in proportion to a rate, capped at one per champion. */
function prior(legal: readonly string[], rate: (champion: string) => number) {
  const total = legal.reduce((sum, c) => sum + rate(c), 0) || 1
  return (champion: string, picks: number) => Math.min(1, (picks * rate(champion)) / total)
}

/**
 * League meta prior: the chance that a team's next `picks` picks include the champion when it
 * drafts by league popularity alone, among the champions still legal.
 */
export const leagueMeta = (pack: Pack, legal: readonly string[]) => prior(legal, c => leagueRate(pack, c))

/** Team habit prior: the same, drafting by the team's own recency-weighted picks. */
export const teamHabit = (pack: Pack, team: string, legal: readonly string[]) =>
  prior(legal, c => pack.memory.teams[team]?.pick?.[c] ?? 0)
