/**
 * Order finding (docs/physics.md §5.2): the statements of the spec, checked by brute force.
 *  1. The first register is a mixture of shifted combs with weights M_x0/Q (equal only if r | Q),
 *     and the printed P(y) follows from it — checked against an explicit density-matrix calculation.
 *  2. What the continued-fraction step does and does not guarantee, and the `valid` / `isOrder` flags.
 */
import { describe, expect, it } from 'vitest';
import {
  type GateOp,
  applyPermutation,
  applyUnitaryD,
  convergents,
  densityFromState,
  gates,
  gcd,
  maxAbsDiff,
  modPow,
  multiplicativeOrder,
  orderFindingDistribution,
  orderFromMeasurement,
  partialTrace,
  probabilitiesD,
  qftOps,
  runCircuit,
  zeros,
} from '../src/core';

/** a^x mod N by repeated multiplication (deliberately not the core's modPow). */
const powMod = (a: number, x: number, N: number): number => {
  let v = 1 % N;
  for (let i = 0; i < x; i++) v = (v * a) % N;
  return v;
};
/** Order of a modulo N by direct search (deliberately not the core's multiplicativeOrder). */
const orderOf = (a: number, N: number): number => {
  for (let r = 1; r <= N; r++) if (powMod(a, r, N) === 1) return r;
  throw new Error('no order: gcd(a, N) ≠ 1');
};
/** The formula printed in docs/physics.md §5.2, typed in again here. */
const printedP = (y: number, Q: number, r: number): number => {
  let sum = 0;
  for (let x0 = 0; x0 < r; x0++) {
    const M = Math.max(0, Math.ceil((Q - x0) / r));
    const den = Math.sin((Math.PI * r * y) / Q);
    sum += Math.abs(den) < 1e-12 ? M * M : Math.sin((Math.PI * M * r * y) / Q) ** 2 / den ** 2;
  }
  return sum / (Q * Q);
};
/** P(y) = (1/Q²) Σ_{x,x′: f(x)=f(x′)} cos(2π(x−x′)y/Q): the Born rule after tracing out f, with no closed form. */
const bruteP = (t: number, a: number, N: number): number[] => {
  const Q = 2 ** t;
  const f = Array.from({ length: Q }, (_, x) => powMod(a, x, N));
  return Array.from({ length: Q }, (_, y) => {
    let acc = 0;
    for (let x = 0; x < Q; x++) for (let x2 = 0; x2 < Q; x2++) if (f[x] === f[x2]) acc += Math.cos((2 * Math.PI * (((x - x2) * y) % Q)) / Q);
    return acc / (Q * Q);
  });
};

describe('order finding: the first register is a weighted mixture of combs', () => {
  // [N, a, t]: r ∤ Q (twice), r | Q, and r > Q
  const CASES = [[21, 2, 4], [21, 4, 5], [15, 7, 4], [21, 2, 2]] as const;
  const L = 5; // qubits of the second register (N < 32)

  it('density matrix after tracing out the second register = Σ (M_x0/Q)|comb_x0⟩⟨comb_x0|, and P(y) is the printed formula', () => {
    for (const [N, a, t] of CASES) {
      const r = orderOf(a, N);
      const Q = 2 ** t;
      const first = Array.from({ length: t }, (_, i) => i);
      // (1/√Q) Σ_x |x⟩|a^x mod N⟩ on t + L qubits, built with the simulator
      let s = runCircuit(t + L, first.map((q) => ({ name: 'h', qubits: [q] }) as GateOp));
      s = applyPermutation(s, (i) => i ^ powMod(a, i >> L, N));
      const rho = partialTrace(densityFromState(s), first);
      expect(rho.n).toBe(t);

      // the claimed mixture, with weights M_x0/Q
      const weighted = zeros(Q);
      const equal = zeros(Q);
      const Ms: number[] = [];
      for (let x0 = 0; x0 < r; x0++) {
        const teeth: number[] = [];
        for (let x = x0; x < Q; x += r) teeth.push(x);
        const M = teeth.length;
        Ms.push(M);
        expect(M).toBe(Math.max(0, Math.ceil((Q - x0) / r)));
        if (M === 0) continue;
        for (const x of teeth) for (const x2 of teeth) {
          weighted.re[x * Q + x2]! += (M / Q) * (1 / M);
          equal.re[x * Q + x2]! += (1 / r) * (1 / M);
        }
      }
      expect(Ms.reduce((p, q) => p + q, 0)).toBe(Q); // the weights M_x0/Q sum to 1
      expect(maxAbsDiff(rho.rho, weighted)).toBeLessThan(1e-12);
      // "equal mixture" is the same thing only when r divides Q
      if (Q % r === 0) expect(maxAbsDiff(weighted, equal)).toBeLessThan(1e-15);
      else expect(maxAbsDiff(rho.rho, equal)).toBeGreaterThan(1e-4);

      // inverse QFT on the density matrix, then the Born rule on its diagonal
      let d = rho;
      for (const op of qftOps(first, true)) d = applyUnitaryD(d, gates.gateMatrix(op.name, op.params), op.qubits);
      const p = probabilitiesD(d);
      const core = orderFindingDistribution(t, r);
      const brute = bruteP(t, a, N);
      let total = 0;
      for (let y = 0; y < Q; y++) {
        expect(Math.abs(p[y]! - printedP(y, Q, r))).toBeLessThan(1e-12);
        expect(Math.abs(brute[y]! - printedP(y, Q, r))).toBeLessThan(1e-12);
        expect(Math.abs(core[y]! - printedP(y, Q, r))).toBeLessThan(1e-12);
        total += p[y]!;
      }
      expect(total).toBeCloseTo(1, 12);
    }
  });

  it('the forward QFT gives the same distribution as the inverse one (P(y) is even in y modulo Q)', () => {
    const [N, a, t] = [21, 2, 4];
    const r = orderOf(a, N);
    const Q = 2 ** t;
    const first = Array.from({ length: t }, (_, i) => i);
    let s = runCircuit(t + L, first.map((q) => ({ name: 'h', qubits: [q] }) as GateOp));
    s = applyPermutation(s, (i) => i ^ powMod(a, i >> L, N));
    let d = partialTrace(densityFromState(s), first);
    for (const op of qftOps(first)) d = applyUnitaryD(d, gates.gateMatrix(op.name, op.params), op.qubits);
    const p = probabilitiesD(d);
    for (let y = 0; y < Q; y++) expect(Math.abs(p[y]! - printedP(y, Q, r))).toBeLessThan(1e-12);
  });

  it('the numbers quoted in the spec: N = 21, a = 2, Q = 1024', () => {
    const Q = 1024;
    const count = new Map<number, number>();
    for (let x = 0; x < Q; x++) count.set(powMod(2, x, 21), (count.get(powMod(2, x, 21)) ?? 0) + 1);
    // a^x0 mod 21 for x0 = 0..5 is 1, 2, 4, 8, 16, 11
    expect([1, 2, 4, 8, 16, 11].map((v) => count.get(v))).toEqual([171, 171, 171, 171, 170, 170]);
    const p = orderFindingDistribution(10, 6);
    // P(0) = Σ M² / Q² = (4·171² + 2·170²)/1024² = 174764/1048576, not the 1/6 of an equal mixture
    expect(4 * 171 ** 2 + 2 * 170 ** 2).toBe(174764);
    expect(p[0]).toBeCloseTo(174764 / 1048576, 14);
    expect(printedP(0, Q, 6)).toBeCloseTo(174764 / 1048576, 14);
    expect(Math.abs(p[0]! - 1 / 6)).toBeGreaterThan(1e-6);
    expect((174764 / 1048576).toFixed(8)).toBe('0.16666794');
  });

  it('r | Q: exactly r peaks of height 1/r; r > Q: uniform', () => {
    const p = orderFindingDistribution(6, 4);
    for (let y = 0; y < 64; y++) expect(p[y]).toBeCloseTo(y % 16 === 0 ? 0.25 : 0, 12);
    const u = orderFindingDistribution(2, 6);
    expect(Array.from(u)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it('agrees with the brute-force sum for more (t, a, N), including every a for N = 15 and 21 at t = 5', () => {
    for (const [t, a, N] of [[6, 2, 21], [5, 4, 21], [6, 5, 21], [3, 2, 21], [6, 7, 15], [6, 2, 33], [7, 3, 35]] as const) {
      const core = orderFindingDistribution(t, orderOf(a, N));
      bruteP(t, a, N).forEach((v, y) => expect(Math.abs(v - core[y]!)).toBeLessThan(1e-12));
    }
    for (const N of [15, 21]) for (let a = 2; a < N; a++) {
      if (gcd(a, N) !== 1) continue;
      const core = orderFindingDistribution(5, orderOf(a, N));
      bruteP(5, a, N).forEach((v, y) => expect(Math.abs(v - core[y]!)).toBeLessThan(1e-12));
    }
  });
});

describe('order finding: continued-fraction post-processing', () => {
  const MODULI = [15, 21, 33, 35, 39, 51, 55];

  it('the example of the spec: N = 21, a = 2, Q = 64, y = 25 passes the check with r′ = 18 = 3r', () => {
    expect(convergents(25, 64).map((c) => `${c.num}/${c.den}`)).toEqual(['0/1', '1/2', '1/3', '2/5', '7/18', '9/23', '25/64']);
    const g = orderFromMeasurement(25, 6, 2, 21);
    expect([g.s, g.rGuess, g.valid, g.isOrder]).toEqual([7, 18, true, false]);
    expect(orderOf(2, 21)).toBe(6);
    expect(powMod(2, 18, 21)).toBe(1);
    // y = 25 is not the integer nearest to any s·Q/r (10.67, 21.33, 32, 42.67, 53.33), and Q = 64 < N² = 441
    for (let s = 0; s < 6; s++) expect(Math.abs(25 - (s * 64) / 6)).toBeGreaterThan(0.5);
    // r′ = 18 is an odd multiple of an even r: a^(r′/2) ≡ a^(r/2), so the factors still come out
    expect(powMod(2, 9, 21)).toBe(powMod(2, 3, 21));
    expect([gcd(powMod(2, 9, 21) - 1, 21), gcd(powMod(2, 9, 21) + 1, 21)]).toEqual([7, 3]);
  });

  it('valid ⇔ r divides r′ (and y ≠ 0); isOrder ⇔ r′ = r — for every outcome y', () => {
    let multiples = 0;
    for (const N of MODULI.slice(0, 4))
      for (let a = 2; a < N; a++) {
        if (gcd(a, N) !== 1) continue;
        const r = orderOf(a, N);
        for (const t of [3, 6, 9]) {
          for (let y = 0; y < 2 ** t; y++) {
            const g = orderFromMeasurement(y, t, a, N);
            expect(g.valid).toBe(y !== 0 && g.rGuess % r === 0);
            expect(g.isOrder).toBe(g.rGuess === r);
            expect(g.valid).toBe(y !== 0 && powMod(a, g.rGuess, N) === 1);
            if (g.valid && !g.isOrder) multiples++;
            // the chosen convergent is the last one with denominator < N
            const below = g.convergents.filter((c) => c.den < N);
            expect([g.s, g.rGuess]).toEqual([below[below.length - 1]!.num, below[below.length - 1]!.den]);
          }
        }
      }
    expect(multiples).toBeGreaterThan(0); // the case exists, so `valid` alone is not enough
  });

  it('guarantee: if Q ≥ N² and y is the integer nearest to s·Q/r, the chosen convergent is s/r in lowest terms', () => {
    let checked = 0;
    for (const N of MODULI) {
      const tMin = Math.ceil(2 * Math.log2(N));
      for (let a = 2; a < N; a++) {
        if (gcd(a, N) !== 1) continue;
        const r = orderOf(a, N);
        for (const t of [tMin, tMin + 1, tMin + 3]) {
          const Q = 2 ** t;
          expect(Q).toBeGreaterThanOrEqual(N * N);
          for (let s = 0; s < r; s++) {
            for (const y of new Set([Math.floor((s * Q) / r), Math.ceil((s * Q) / r)])) {
              if (2 * Math.abs(y * r - s * Q) > r || y >= Q) continue; // |y − sQ/r| ≤ 1/2
              const g = orderFromMeasurement(y, t, a, N);
              const d = gcd(s, r); // gcd(0, r) = r
              expect([g.s, g.rGuess]).toEqual([s / d, r / d]);
              expect(g.valid).toBe(d === 1);
              expect(g.isOrder).toBe(d === 1);
              checked++;
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(4000);
  });

  it('without Q ≥ N² the condition |y/Q − s/r| ≤ 1/(2r²) alone does not make the rule pick s/r', () => {
    // N = 21, a = 4 (r = 3), Q = 512, y = 143: |143/512 − 1/3| = 0.0540 ≤ 1/18, and 1/3 IS a convergent …
    const [y, Q, r] = [143, 512, 3];
    expect(orderOf(4, 21)).toBe(r);
    expect(2 * r * Math.abs(y * r - 1 * Q)).toBeLessThanOrEqual(Q);
    expect(convergents(y, Q).some((c) => c.num === 1 && c.den === 3)).toBe(true);
    // … but it is not the last one with denominator < 21: the rule picks 5/18, a proper multiple of r
    const g = orderFromMeasurement(y, 9, 4, 21);
    expect([g.s, g.rGuess, g.valid, g.isOrder]).toEqual([5, 18, true, false]);
  });

  it('[NC] Theorem 5.1 as used here: |y/Q − s/r| ≤ 1/(2r²) with 0 ≤ s < r ⇒ s/r (reduced) is one of the convergents', () => {
    let checked = 0;
    for (const t of [3, 5, 6, 8, 10]) {
      const Q = 2 ** t;
      for (let r = 1; r <= 40; r++)
        for (let s = 0; s < r; s++)
          for (let y = 0; y < Q; y++) {
            if (2 * r * Math.abs(y * r - s * Q) > Q) continue;
            const d = gcd(s, r);
            expect(convergents(y, Q).some((c) => c.num === s / d && c.den === r / d)).toBe(true);
            checked++;
          }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('using a proper multiple r′ = m·r: odd m behaves like r, even m gives only trivial factors', () => {
    for (const N of MODULI)
      for (let a = 2; a < N; a++) {
        if (gcd(a, N) !== 1) continue;
        const r = orderOf(a, N);
        for (let m = 2; m <= 7; m++) {
          const rp = m * r;
          expect(modPow(a, rp, N)).toBe(1);
          if (rp % 2 !== 0) {
            expect(r % 2).toBe(1); // r′ odd only if r is odd: the run fails either way
            continue;
          }
          const half = modPow(a, rp / 2, N);
          if (m % 2 === 0) {
            expect(half).toBe(1);
            expect(gcd(half - 1, N)).toBe(N); // gcd(0, N) = N: trivial
          } else {
            expect(half).toBe(modPow(a, r / 2, N));
          }
        }
      }
  });

  it('core helpers agree with the independent ones used in this file', () => {
    for (const N of MODULI) for (let a = 2; a < N; a++) {
      if (gcd(a, N) !== 1) {
        expect(multiplicativeOrder(a, N)).toBeNull();
        continue;
      }
      expect(multiplicativeOrder(a, N)).toBe(orderOf(a, N));
      for (const x of [0, 1, 2, 7, 18, 40]) expect(modPow(a, x, N)).toBe(powMod(a, x, N));
    }
  });
});
