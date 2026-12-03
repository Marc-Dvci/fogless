/** Platt scaling in logit space: calibrated = sigmoid(a + b * logit(raw)). */
export type Platt = { a: number; b: number }

const EPS = 1 / 400

const logit = (p: number) => {
  const q = Math.min(Math.max(p, EPS / 2), 1 - EPS / 2)
  return Math.log(q / (1 - q))
}

export function applyCalibration(raw: number, platt: Platt) {
  return 1 / (1 + Math.exp(-(platt.a + platt.b * logit(raw))))
}

/** Fit a and b by Newton's method on the log likelihood of observed hits. */
export function fitPlatt(rows: readonly { p: number; hit: number }[], iterations = 50): Platt {
  let a = 0
  let b = 1
  for (let it = 0; it < iterations; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0
    for (const { p, hit } of rows) {
      const x = logit(p)
      const q = 1 / (1 + Math.exp(-(a + b * x)))
      const w = q * (1 - q)
      ga += q - hit
      gb += (q - hit) * x
      haa += w
      hab += w * x
      hbb += w * x * x
    }
    const det = haa * hbb - hab * hab
    if (!det) break
    const da = (hbb * ga - hab * gb) / det
    const db = (haa * gb - hab * ga) / det
    a -= da
    b -= db
    if (Math.abs(da) + Math.abs(db) < 1e-10) break
  }
  return { a, b }
}
