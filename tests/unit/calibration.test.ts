import { describe, expect, it } from 'vitest'
import { applyCalibration, fitPlatt } from '../../src/core/calibration'
import { rng } from '../../src/core/simulate'

describe('Platt calibration', () => {
  it('leaves probabilities unchanged with a = 0 and b = 1', () => {
    for (const p of [0.01, 0.2, 0.5, 0.9]) expect(applyCalibration(p, { a: 0, b: 1 })).toBeCloseTo(p, 10)
  })

  it('recovers the shrinkage of an overconfident source', () => {
    const random = rng(4)
    const rows = Array.from({ length: 20000 }, () => {
      const p = 0.005 + 0.6 * random() ** 2
      const truth = applyCalibration(p, { a: -0.8, b: 0.6 })
      return { p, hit: random() < truth ? 1 : 0 }
    })
    const fitted = fitPlatt(rows)
    expect(fitted.a).toBeCloseTo(-0.8, 1)
    expect(fitted.b).toBeCloseTo(0.6, 1)
  })

  it('keeps the order of probabilities when b is positive', () => {
    const platt = { a: -1, b: 0.6 }
    expect(applyCalibration(0.3, platt)).toBeGreaterThan(applyCalibration(0.1, platt))
  })
})
