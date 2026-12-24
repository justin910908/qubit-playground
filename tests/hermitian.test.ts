/**
 * Hermitian eigensolver: input checks, scale independence and the per-pair stopping rule
 * (docs/physics.md §8.3). Reference values are closed forms worked out in the comments.
 */
import { describe, expect, it } from 'vitest';
import { type CMat, type Eigen, HERMITIAN_TOL, eigHermitian, gates, kron, makeRng, mat, scale, zeros } from '../src/core';

/** max_k ‖H·v_k − λ_k·v_k‖∞ and the largest deviation of the vectors from orthonormality. */
function residual(h: CMat, e: Eigen): { res: number; orth: number } {
  const n = h.dim;
  let res = 0;
  let orth = 0;
  for (let k = 0; k < n; k++) {
    const v = e.vectors[k]!;
    for (let i = 0; i < n; i++) {
      let re = 0;
      let im = 0;
      for (let j = 0; j < n; j++) {
        re += h.re[i * n + j]! * v.re[j]! - h.im[i * n + j]! * v.im[j]!;
        im += h.re[i * n + j]! * v.im[j]! + h.im[i * n + j]! * v.re[j]!;
      }
      res = Math.max(res, Math.hypot(re - e.values[k]! * v.re[i]!, im - e.values[k]! * v.im[i]!));
    }
    for (let l = 0; l <= k; l++) {
      const w = e.vectors[l]!;
      let re = 0;
      let im = 0;
      for (let j = 0; j < n; j++) {
        re += w.re[j]! * v.re[j]! + w.im[j]! * v.im[j]!;
        im += w.re[j]! * v.im[j]! - w.im[j]! * v.re[j]!;
      }
      orth = Math.max(orth, Math.hypot(re - (k === l ? 1 : 0), im));
    }
  }
  return { res, orth };
}
const maxEntry = (h: CMat): number => {
  let m = 0;
  for (let i = 0; i < h.re.length; i++) m = Math.max(m, Math.hypot(h.re[i]!, h.im[i]!));
  return m;
};
function randomHermitian(n: number, seed: number, size = 1): CMat {
  const rng = makeRng(seed);
  const h = zeros(n);
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      const re = rng.normal() * size;
      const im = i === j ? 0 : rng.normal() * size;
      h.re[i * n + j] = re;
      h.im[i * n + j] = im;
      h.re[j * n + i] = re;
      h.im[j * n + i] = -im;
    }
  return h;
}
const relClose = (actual: number, expected: number, rel: number): void =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(rel * Math.abs(expected));

describe('eigHermitian input checks', () => {
  it('rejects non-finite entries instead of returning NaN eigenvalues', () => {
    expect(() => eigHermitian(mat([[1, NaN], [NaN, 0]]))).toThrow(/non-finite/);
    expect(() => eigHermitian(mat([[1, [0, Infinity]], [[0, -Infinity], 0]]))).toThrow(/non-finite/);
    expect(() => eigHermitian(mat([[NaN]]))).toThrow(/non-finite/);
  });

  it('the Hermitian test is relative to the size of the matrix', () => {
    // [[1, 1], [−1, 0]] is not Hermitian (its eigenvalues are complex) — at any overall scale.
    for (const s of [1, 1e-24, 1e-200, 1e24, 1e200])
      expect(() => eigHermitian(scale(mat([[1, 1], [-1, 0]]), s))).toThrow(/not Hermitian/);
    // a complex diagonal entry is not Hermitian either
    expect(() => eigHermitian(mat([[[1, 0.1], 0], [0, 2]]))).toThrow(/not Hermitian/);
    // round-off of relative size 1.5e-15 on a large imaginary off-diagonal is accepted …
    const big = eigHermitian(mat([[1, [0, 1e8]], [[0, -1e8 * (1 + 1.5e-15)], 2]]));
    // … eigenvalues of [[1, ib], [−ib, 2]] are 3/2 ± √(1/4 + b²)
    relClose(big.values[0]!, 1.5 - Math.sqrt(0.25 + 1e16), 1e-14);
    relClose(big.values[1]!, 1.5 + Math.sqrt(0.25 + 1e16), 1e-14);
    // … while an asymmetry above HERMITIAN_TOL × (largest entry) is not
    expect(HERMITIAN_TOL).toBe(1e-9);
    expect(() => eigHermitian(mat([[1, 0.5], [0.5 + 1e-8, 2]]))).toThrow(/not Hermitian/);
    expect(() => eigHermitian(mat([[1, 0.5], [0.5 + 1e-10, 2]]))).not.toThrow();
  });

  it('rejects bad options, and reports failure to converge instead of returning a partial result', () => {
    const h = randomHermitian(6, 5);
    expect(() => eigHermitian(h, 1e-14, 1)).toThrow(/no convergence/);
    expect(() => eigHermitian(h, 0)).toThrow();
    expect(() => eigHermitian(h, 1e-14, 0)).toThrow();
    expect(eigHermitian(h).sweeps).toBeGreaterThan(1);
  });
});

describe('eigHermitian accuracy', () => {
  it('resolves two nearly degenerate levels next to a much larger one', () => {
    // H = [[1, c], [c, 1.001]] ⊕ [1e12] with c = 0.005. The 2×2 block has eigenvalues
    // m ± √(δ² + c²) with m = 1.0005, δ = 0.0005: 0.99547506…, 1.00552493…
    // (a stopping rule relative to ‖H‖ alone would return the diagonal 1, 1.001 untouched).
    const c = 0.005;
    const e = eigHermitian(mat([[1, c, 0], [c, 1.001, 0], [0, 0, 1e12]]));
    const root = Math.hypot(0.0005, c);
    relClose(e.values[0]!, 1.0005 - root, 1e-13);
    relClose(e.values[1]!, 1.0005 + root, 1e-13);
    expect(e.values[2]).toBe(1e12);
    expect(e.values[1]! - e.values[0]!).toBeCloseTo(2 * root, 12); // gap 0.01005, not 0.001
    // the same block when the big level is also weakly coupled to it
    const e2 = eigHermitian(mat([[1, c, 3], [c, 1.001, -2], [3, -2, 1e12]]));
    // second-order shift of the small levels: −|coupling|²/1e12 ≲ 1e-11
    expect(Math.abs(e2.values[0]! - (1.0005 - root))).toBeLessThan(2e-11);
    expect(Math.abs(e2.values[1]! - (1.0005 + root))).toBeLessThan(2e-11);
    expect(residual(mat([[1, c, 3], [c, 1.001, -2], [3, -2, 1e12]]), e2).res).toBeLessThan(1e-3); // ≈ 1e-15·‖H‖
  });

  it('works at any overall scale: joule-sized and astronomically small or large entries', () => {
    // eigenvalues of [[a, b − ic], [b + ic, −d]]: (a − d)/2 ± √(((a + d)/2)² + b² + c²)
    const a = 1e-24;
    const b = 2e-25;
    const c = 3e-25;
    const d = 4e-24;
    const e = eigHermitian(mat([[a, [b, -c]], [[b, c], -d]]));
    const root = Math.sqrt(((a + d) / 2) ** 2 + b * b + c * c);
    relClose(e.values[0]!, (a - d) / 2 - root, 1e-13);
    relClose(e.values[1]!, (a - d) / 2 + root, 1e-13);
    // 1e-200 × [[1, 2 − i], [2 + i, −1]] has eigenvalues ±√6 × 1e-200 (squares of the entries underflow)
    const tiny = eigHermitian(scale(mat([[1, [2, -1]], [[2, 1], -1]]), 1e-200));
    relClose(tiny.values[0]!, -Math.sqrt(6) * 1e-200, 1e-13);
    relClose(tiny.values[1]!, Math.sqrt(6) * 1e-200, 1e-13);
    const huge = eigHermitian(scale(mat([[1, [2, -1]], [[2, 1], -1]]), 1e200));
    relClose(huge.values[1]!, Math.sqrt(6) * 1e200, 1e-13);
  });

  it('scaling H by a power of two scales the eigenvalues exactly and leaves the vectors unchanged', () => {
    const h = randomHermitian(7, 99);
    const base = eigHermitian(h);
    for (const k of [-80, -3, 40]) {
      const f = 2 ** k;
      const e = eigHermitian(scale(h, f));
      expect(Array.from(e.values)).toEqual(Array.from(base.values).map((v) => v * f));
      expect(e.sweeps).toBe(base.sweeps);
      e.vectors.forEach((v, i) => expect(Array.from(v.re)).toEqual(Array.from(base.vectors[i]!.re)));
    }
  });

  it('small residuals and orthonormal vectors for random, degenerate, rank-deficient and zero-diagonal matrices', () => {
    const cases: CMat[] = [2, 5, 12, 30, 60].map((n, i) => randomHermitian(n, 1000 + i));
    cases.push(kron(gates.X, gates.X), kron(kron(gates.X, gates.Y), gates.Z), zeros(5), gates.Z);
    // rank-2 projector-like matrix in dimension 8: Σ_r |v_r⟩⟨v_r|
    const rng = makeRng(8);
    const low = zeros(8);
    for (let r = 0; r < 2; r++) {
      const vr = Array.from({ length: 8 }, () => rng.normal());
      const vi = Array.from({ length: 8 }, () => rng.normal());
      for (let i = 0; i < 8; i++)
        for (let j = i; j < 8; j++) {
          const re = vr[i]! * vr[j]! + vi[i]! * vi[j]!;
          const im = i === j ? 0 : vi[i]! * vr[j]! - vr[i]! * vi[j]!;
          low.re[i * 8 + j]! += re;
          low.im[i * 8 + j]! += im;
          if (i !== j) {
            low.re[j * 8 + i]! += re;
            low.im[j * 8 + i]! -= im;
          }
        }
    }
    cases.push(low);
    for (const h of cases) {
      const e = eigHermitian(h);
      const { res, orth } = residual(h, e);
      const bound = 1e-14 * h.dim * Math.max(maxEntry(h), Number.MIN_VALUE);
      expect(res).toBeLessThanOrEqual(bound);
      expect(orth).toBeLessThan(1e-12);
      expect(e.sweeps).toBeLessThan(20);
      for (let k = 1; k < h.dim; k++) expect(e.values[k]!).toBeGreaterThanOrEqual(e.values[k - 1]!);
    }
    // known spectra: X⊗X → −1, −1, 1, 1; the rank-2 matrix has six zero eigenvalues
    expect(Array.from(eigHermitian(kron(gates.X, gates.X)).values)).toEqual([-1, -1, 1, 1].map((v) => expect.closeTo(v, 12)));
    const lowValues = eigHermitian(low).values;
    for (let k = 0; k < 6; k++) expect(Math.abs(lowValues[k]!)).toBeLessThan(1e-13 * lowValues[7]!);
    expect(lowValues[6]!).toBeGreaterThan(0.1);
  });
});
