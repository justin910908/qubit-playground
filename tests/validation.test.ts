/**
 * Invalid arguments must raise a clear error instead of returning a plausible-looking number.
 * Without the guards each case below would return something, often a wrong number.
 * The "large arguments" cases check that accepted but unusually large arguments still give a correct number.
 */
import { describe, expect, it } from 'vitest';
import {
  NORMALISATION_TOL,
  PauliFrame,
  Tableau,
  add,
  applyPermutation,
  basisState,
  combCount,
  convergents,
  fromAmplitudes,
  gates,
  gcd,
  identity,
  inner,
  krausCompleteness,
  makeRng,
  marginal,
  maxAbsDiff,
  measureQubit,
  modPow,
  multiplicativeOrder,
  orderFindingDistribution,
  orderFromMeasurement,
  projectQubit,
  qftCombDistribution,
  repetitionLogicalError,
  runCircuit,
  sample,
  sampleCounts,
  shorClassical,
} from '../src/core';

describe('sampleCounts refuses anything that is not a probability distribution', () => {
  it('all-zero, NaN, infinite, negative, empty and non-normalised inputs throw', () => {
    expect(() => sampleCounts([0, 0, 0], 10, makeRng(1))).toThrow(/sum to 0/);
    expect(() => sampleCounts([0.5, NaN, 0.5], 10, makeRng(1))).toThrow(/not a finite number/);
    expect(() => sampleCounts([0.5, Infinity], 10, makeRng(1))).toThrow(/not a finite number/);
    expect(() => sampleCounts([1.2, -0.2], 10, makeRng(1))).toThrow(/negative/);
    expect(() => sampleCounts([], 10, makeRng(1))).toThrow(/empty/);
    // must not be renormalised silently to [1/4, 1/4, 1/2]
    expect(() => sampleCounts([1, 1, 2], 100000, makeRng(1))).toThrow(/not 1/);
    expect(() => sampleCounts([0.5, 0.4], 10, makeRng(1))).toThrow(/not 1/);
    expect(() => sampleCounts([0.5, 0.5 + 1e-6], 10, makeRng(1))).toThrow(/not 1/);
  });

  it('round-off is accepted: |Σp − 1| up to the tolerance, entries down to −1e-12', () => {
    expect(NORMALISATION_TOL).toBe(1e-9);
    expect(() => sampleCounts([0.5, 0.5 + 0.5e-9], 10, makeRng(1))).not.toThrow();
    expect(() => sampleCounts([0.5, 0.5 + 2e-9], 10, makeRng(1))).toThrow(/not 1/);
    const c = sampleCounts([1, -1e-13], 1000, makeRng(1));
    expect(Array.from(c)).toEqual([1000, 0]);
    expect(() => sampleCounts([1, -1e-11], 10, makeRng(1))).toThrow(/negative/);
  });

  it('shots must be a non-negative integer', () => {
    expect(Array.from(sampleCounts([0.5, 0.5], 0, makeRng(1)))).toEqual([0, 0]);
    for (const bad of [-5, 2.5, NaN, Infinity, 2 ** 31]) expect(() => sampleCounts([0.5, 0.5], bad, makeRng(1))).toThrow(/shots/);
  });

  it('valid input is unchanged: zero-probability outcomes are never drawn, and the seeded result is stable', () => {
    // Pinned regression value (same numbers as before the guards were added).
    expect(Array.from(sampleCounts([0, 0.5, 0, 0.5, 0], 100000, makeRng(1)))).toEqual([0, 50241, 0, 49759, 0]);
    expect(Array.from(sampleCounts([0.1, 0.2, 0.3, 0.4], 1000, makeRng(42)))).toEqual([101, 205, 282, 412]);
    expect(Array.from(sampleCounts([0, 0, 1, 0, 0], 500, makeRng(3)))).toEqual([0, 0, 500, 0, 0]);
    expect(Array.from(sampleCounts(Float64Array.of(1), 7, makeRng(3)))).toEqual([7]);
  });

  it('an outcome of probability 0 is never returned, even for a draw at the very top of the range', () => {
    // A generator stuck at its largest value, and (outside its contract) at 1: the result must still
    // be the last outcome that has a non-zero probability, never one of the trailing zeros.
    const top = { next: () => 1 - 2 ** -53, int: () => 0, normal: () => 0 };
    const over = { next: () => 1, int: () => 0, normal: () => 0 };
    expect(Array.from(sampleCounts([0.5, 0.5, 0, 0], 3, top))).toEqual([0, 3, 0, 0]);
    expect(Array.from(sampleCounts([0.5, 0.5, 0, 0], 3, over))).toEqual([0, 3, 0, 0]);
    const bottom = { next: () => 0, int: () => 0, normal: () => 0 };
    expect(Array.from(sampleCounts([0, 0, 0.5, 0.5], 3, bottom))).toEqual([0, 0, 3, 0]);
  });

  it('sample() of a state that is not normalised throws instead of renormalising', () => {
    const s = fromAmplitudes([1, 1], undefined, false);
    expect(() => sample(s, 10, makeRng(1))).toThrow(/not 1/);
    expect(() => sample(fromAmplitudes([1, 1]), 10, makeRng(1))).not.toThrow();
  });
});

describe('makeRng seed handling', () => {
  it('a seed that is not a finite number throws', () => {
    for (const bad of [NaN, Infinity, -Infinity, undefined as unknown as number, '7' as unknown as number])
      expect(() => makeRng(bad)).toThrow(/finite/);
  });

  it('finite seeds are truncated toward zero and wrapped modulo 2^32 (documented behaviour)', () => {
    const first = (seed: number): number => makeRng(seed).next();
    expect(first(0.5)).toBe(first(0));
    expect(first(7.9)).toBe(first(7));
    expect(first(2 ** 32 + 1)).toBe(first(1));
    expect(first(-1)).toBe(first(2 ** 32 - 1));
    // distinct integers in range give distinct streams
    const seen = new Set(Array.from({ length: 2000 }, (_, seed) => first(seed)));
    expect(seen.size).toBe(2000);
  });

  it('the stream of a given seed is pinned (same seed, same numbers, everywhere)', () => {
    const three = (seed: number): number[] => {
      const r = makeRng(seed);
      return [r.next(), r.next(), r.next()];
    };
    expect(three(0)).toEqual([0.1377329315611422, 0.025062846558088103, 0.5820309751757552]);
    expect(three(1)).toEqual([0.1845262224666384, 0.03730680054705526, 0.46343498725059606]);
    expect(three(42)).toEqual([0.576721391997273, 0.21293001244572285, 0.23419718206525686]);
    expect(three(2 ** 32 - 1)).toEqual([0.09354572677747586, 0.3809067764425842, 0.06653822929494302]);
  });

  it('next() stays in [0, 1); int(n) needs a positive integer', () => {
    const r = makeRng(12);
    for (let i = 0; i < 20000; i++) {
      const u = r.next();
      expect(u >= 0 && u < 1).toBe(true);
      const k = r.int(6);
      expect(Number.isInteger(k) && k >= 0 && k < 6).toBe(true);
    }
    for (const bad of [0, -3, 2.5, NaN, Infinity]) expect(() => r.int(bad)).toThrow(/positive integer/);
  });
});

describe('state-vector argument checks', () => {
  it('qubit indices must be distinct integers in range', () => {
    const s = basisState(2, 1);
    expect(() => marginal(s, [5])).toThrow(/out of range/); // without the check: [1, 0]
    expect(() => marginal(s, [-1])).toThrow(/out of range/);
    expect(() => marginal(s, [0.5])).toThrow(/out of range/);
    expect(() => marginal(s, [0, 0])).toThrow(/duplicate/);
    expect(() => projectQubit(s, 7, 1)).toThrow(/out of range/); // without the check: prob 0 and a zero vector
    expect(() => projectQubit(s, 0, 2 as unknown as 0)).toThrow(/outcome/);
    expect(() => measureQubit(s, 2, makeRng(1))).toThrow(/out of range/);
    expect(Array.from(marginal(s, [1]))).toEqual([0, 1]);
    expect(Array.from(marginal(s, [1, 0]))).toEqual([0, 0, 1, 0]);
  });

  it('projecting onto an impossible outcome reports probability 0', () => {
    const { prob, state } = projectQubit(basisState(2, 1), 1, 0);
    expect(prob).toBe(0);
    expect(Array.from(state.re)).toEqual([0, 0, 0, 0]);
  });

  it('basisState needs an integer index; fromAmplitudes needs 2^n finite amplitudes', () => {
    expect(() => basisState(2, 1.5)).toThrow(/integer/); // without the check: the zero vector
    expect(() => basisState(2, 4)).toThrow();
    expect(() => basisState(2, NaN)).toThrow();
    expect(() => basisState(0)).toThrow();
    expect(() => fromAmplitudes([1, 0, 0])).toThrow(/2\^n/);
    expect(() => fromAmplitudes([1])).toThrow(/2\^n/);
    expect(() => fromAmplitudes([1, NaN])).toThrow(/finite/);
    expect(() => fromAmplitudes([1, 0], [0])).toThrow(/same length/);
    expect(() => fromAmplitudes([0, 0])).toThrow(/zero vector/);
  });

  it('runCircuit refuses an initial state of the wrong size', () => {
    expect(() => runCircuit(3, [], basisState(2))).toThrow(/3.*2 qubits/); // without the check n is ignored
    expect(runCircuit(2, [], basisState(2, 3)).re[3]).toBe(1);
  });

  it('applyPermutation, inner and the matrix helpers check their arguments', () => {
    expect(() => applyPermutation(basisState(1), () => 0)).toThrow(/not a permutation/);
    expect(() => applyPermutation(basisState(1), (i) => i + 0.5)).toThrow(/not a permutation/);
    expect(() => inner(basisState(1), basisState(2))).toThrow(/different sizes/);
    expect(() => add(identity(2), identity(4))).toThrow(/dimension/);
    expect(() => maxAbsDiff(identity(2), identity(4))).toThrow(/dimension/);
    expect(() => krausCompleteness([])).toThrow(/empty/);
  });

  it('rotation() needs a non-zero axis', () => {
    expect(() => gates.rotation([0, 0, 0], 1)).toThrow(/non-zero/); // without the check: NaN entries
    expect(() => gates.rotation([NaN, 0, 1], 1)).toThrow();
    expect(() => gates.rotation([0, 0, 1], NaN)).toThrow(/angle/);
    expect(maxAbsDiff(gates.rotation([0, 0, 5], 0.4), gates.rz(0.4))).toBeLessThan(1e-12); // the axis is normalised
  });
});

describe('number theory and closed-form argument checks', () => {
  it('modPow needs integers, a non-negative exponent and a modulus ≥ 1', () => {
    expect(() => modPow(2, -1, 7)).toThrow(/non-negative/); // without the check: 1; the inverse of 2 mod 7 is 4
    expect(() => modPow(2, 2.5, 7)).toThrow(/non-negative integer/); // without the check: 4
    expect(() => modPow(2, 3, 0)).toThrow(/≥ 1/); // without the check: NaN
    expect(() => modPow(2.5, 3, 7)).toThrow(/integer/);
    expect(() => modPow(2, 3, 7.5)).toThrow(/integer/);
    expect(() => modPow(2, 3, 94906266)).toThrow(/too large/);
    expect(modPow(2, 0, 7)).toBe(1);
    expect(modPow(2, 10, 1)).toBe(0);
    expect(modPow(-2, 3, 7)).toBe(6); // (−2)³ = −8 ≡ 6 (mod 7)
    expect(modPow(3, 200, 94906265)).toBe(Number(3n ** 200n % 94906265n));
  });

  it('gcd, multiplicativeOrder and convergents need integers', () => {
    expect(() => gcd(0.5, 1)).toThrow(/integer/);
    expect(() => gcd(NaN, 4)).toThrow(/integer/);
    expect(gcd(-12, 18)).toBe(6);
    expect(gcd(0, 5)).toBe(5);
    expect(() => multiplicativeOrder(2, 1)).toThrow(/modulus/);
    expect(() => multiplicativeOrder(2.5, 7)).toThrow(/integer/);
    expect(multiplicativeOrder(-2, 7)).toBe(6); // −2 ≡ 5, whose order mod 7 is 6
    expect(multiplicativeOrder(22, 21)).toBe(1); // 22 ≡ 1
    expect(() => convergents(1, 0)).toThrow();
    expect(() => convergents(-1, 4)).toThrow();
    expect(() => convergents(1.5, 4)).toThrow(/integer/);
    expect(convergents(0, 8).map((c) => [c.num, c.den])).toEqual([[0, 1]]);
  });

  it('order-finding helpers need integer arguments in range', () => {
    expect(() => orderFindingDistribution(2, 2.5)).toThrow(/positive integer/); // without the check: a sum of 1.5
    expect(() => orderFindingDistribution(2, 0)).toThrow(/positive integer/);
    expect(() => orderFindingDistribution(2.5, 2)).toThrow(/t must be/);
    expect(() => orderFindingDistribution(0, 2)).toThrow(/t must be/);
    expect(() => orderFindingDistribution(21, 2)).toThrow(/t must be/);
    expect(() => qftCombDistribution(3, 2.5, 0)).toThrow(/integers/);
    expect(() => qftCombDistribution(3, 4, 0.5)).toThrow(/integers/);
    expect(() => qftCombDistribution(3, 9, 0)).toThrow();
    expect(() => qftCombDistribution(3, 4, 4)).toThrow();
    expect(() => orderFromMeasurement(-1, 6, 2, 21)).toThrow(/y must be/);
    expect(() => orderFromMeasurement(64, 6, 2, 21)).toThrow(/y must be/);
    expect(() => orderFromMeasurement(1.5, 6, 2, 21)).toThrow(/y must be/);
    expect(() => orderFromMeasurement(3, 0, 2, 21)).toThrow(/t must be/);
    expect(() => orderFromMeasurement(3, 6, 2, 1)).toThrow();
    expect(() => shorClassical(15, 1)).toThrow();
    expect(() => shorClassical(15, 15)).toThrow();
    expect(() => shorClassical(15.5, 2)).toThrow();
    expect(combCount(4, 6, 5)).toBe(0); // no tooth below Q
    expect(combCount(1024, 6, 0)).toBe(171);
    expect(combCount(1024, 6, 5)).toBe(170);
  });

  it('repetitionLogicalError needs an odd n and a probability', () => {
    expect(() => repetitionLogicalError(4, 0.1)).toThrow(/odd/); // without the check: 0.0111 (ties ignored)
    expect(() => repetitionLogicalError(0, 0.1)).toThrow(/odd/);
    expect(() => repetitionLogicalError(3.5, 0.1)).toThrow(/odd/);
    expect(() => repetitionLogicalError(3, 1.1)).toThrow(/\[0, 1\]/);
    expect(() => repetitionLogicalError(3, NaN)).toThrow(/\[0, 1\]/);
    expect(repetitionLogicalError(1, 0.1)).toBeCloseTo(0.1, 15);
    // n = 7: Σ_{k=4..7} C(7,k) p^k (1−p)^{7−k} at p = 0.1 = 35·0.1⁴·0.9³ + 21·0.1⁵·0.9² + 7·0.1⁶·0.9 + 0.1⁷
    expect(repetitionLogicalError(7, 0.1)).toBeCloseTo(35 * 1e-4 * 0.729 + 21 * 1e-5 * 0.81 + 7 * 1e-6 * 0.9 + 1e-7, 15);
  });
});

describe('large arguments still give a correct number', () => {
  const relClose = (x: number, y: number): void => {
    expect(Math.abs(x - y)).toBeLessThanOrEqual(1e-9 * Math.abs(y));
  };

  it('qftCombDistribution is a distribution for large t (r·y a multiple of 2^t is recognised exactly)', () => {
    // a naive sine ratio sums to 1.00015, 1.0045, 1.294 and 8.66
    for (const [t, r] of [[12, 1920], [13, 3840], [16, 24576], [20, 393216]] as const) {
      const p = qftCombDistribution(t, r);
      expect(Math.abs(p.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-9);
    }
  });

  it('the peak height is M/Q where Q divides r·y', () => {
    // 458752 · 1034848 ≡ 0 (mod 2^20) and the comb has 3 teeth: 3/2^20 ≈ 2.861e-6
    expect(Number((458752n * 1034848n) % 2n ** 20n)).toBe(0);
    expect(combCount(2 ** 20, 458752, 0)).toBe(3);
    relClose(qftCombDistribution(20, 458752)[1034848]!, 3 / 2 ** 20);
  });

  it('orderFindingDistribution is a distribution for large t', () => {
    // r = 3840 = 15·2^8 at t = 13
    const p = orderFindingDistribution(13, 3840);
    expect(Math.abs(p.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(1e-9);
  });

  it('repetitionLogicalError stays finite and accurate for large n', () => {
    // Reference values: Σ_{k>n/2} C(n,k) p^k (1−p)^{n−k} in exact rational arithmetic.
    relClose(repetitionLogicalError(1025, 0.5), 0.5); // a product of binomials overflows
    relClose(repetitionLogicalError(1025, 0.1), 3.759119712853e-230); // … and underflows
    relClose(repetitionLogicalError(701, 0.1), 3.438177652775e-158);
    relClose(repetitionLogicalError(501, 0.05), 1.832531136445e-183);
    relClose(repetitionLogicalError(159, 1e-4), 4.566485314983e-274); // a direct product loses digits
    for (const n of [1, 3, 1025]) {
      expect(repetitionLogicalError(n, 0)).toBe(0);
      expect(repetitionLogicalError(n, 1)).toBe(1);
    }
  });
});

describe('stabilizer argument checks', () => {
  it('Tableau rejects out-of-range and repeated qubits', () => {
    const t = new Tableau(2);
    expect(() => t.h(5)).toThrow(/out of range/); // without the check other rows are corrupted
    expect(() => t.h(-1)).toThrow(/out of range/);
    expect(() => t.s(2)).toThrow(/out of range/);
    expect(() => t.cx(0, 0)).toThrow(/different/);
    expect(() => t.cz(1, 1)).toThrow(/different/);
    expect(() => t.cx(0, 2)).toThrow(/out of range/);
    expect(() => t.x_(1.5)).toThrow(/out of range/);
    expect(() => t.y_(NaN)).toThrow(/out of range/);
    expect(() => t.z_(2)).toThrow(/out of range/);
    expect(() => t.measure(2, makeRng(1))).toThrow(/out of range/);
    expect(() => t.isDeterministic(2)).toThrow(/out of range/);
    expect(() => new Tableau(0)).toThrow(/positive integer/);
    expect(() => new Tableau(1.5)).toThrow(/positive integer/);
    // nothing was changed by the rejected calls: |00⟩ still measures 0, 0 deterministically
    expect(t.isDeterministic(0) && t.isDeterministic(1)).toBe(true);
    expect([t.measure(0, makeRng(1)), t.measure(1, makeRng(1))]).toEqual([0, 0]);
  });

  it('PauliFrame rejects bad qubits, bad Paulis and probabilities outside [0, 1]', () => {
    const f = new PauliFrame(3);
    expect(() => f.apply(3, 'X')).toThrow(/out of range/);
    expect(() => f.apply(0, 'W' as unknown as 'X')).toThrow(/unknown Pauli/);
    expect(() => f.h(-1)).toThrow(/out of range/);
    expect(() => f.s(3)).toThrow(/out of range/);
    expect(() => f.cx(1, 1)).toThrow(/different/);
    expect(() => f.cz(0, 3)).toThrow(/out of range/);
    expect(() => f.zParity([0, 3])).toThrow(/out of range/);
    expect(() => f.xParity([0.5])).toThrow(/out of range/);
    expect(() => f.bitFlipNoise([0], 1.5, makeRng(1))).toThrow(/\[0, 1\]/);
    expect(() => f.bitFlipNoise([0], -0.1, makeRng(1))).toThrow(/\[0, 1\]/);
    expect(() => f.bitFlipNoise([7], 0.5, makeRng(1))).toThrow(/out of range/);
    expect(() => f.pauliDepolarizingNoise([0], NaN, makeRng(1))).toThrow(/\[0, 1\]/);
    expect(() => f.pauliDepolarizingNoise([0], 2, makeRng(1))).toThrow(/\[0, 1\]/);
    expect(() => f.pauliDepolarizingNoise([3], 0.5, makeRng(1))).toThrow(/out of range/);
    expect(() => new PauliFrame(0)).toThrow(/positive integer/);
    expect(Array.from(f.x)).toEqual([0, 0, 0]);
    expect(Array.from(f.z)).toEqual([0, 0, 0]);
    f.apply(1, 'I');
    expect(Array.from(f.x).concat(Array.from(f.z))).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
