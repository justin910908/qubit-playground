import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groverAmplitudes, groverOptimal, groverSuccess, groverTheta } from '../../core';
import { fx, pct } from '../../platform/ui/format';
import { jobProblem, runJob } from '../../platform/worker/jobs';
import {
  AMP_CATEGORY_FONT, AMP_CATEGORY_Y, AMP_CHART, AMP_SUB_Y, AMP_VALUE_FONT, ANGLE_DECIMALS, DEFAULT_SHOTS, FULL_BARS_MAX, N_QUBITS_MAX,
  N_QUBITS_MIN, PLANE, P_TOL, SMALL_STEP, SHOT_OPTIONS, THETA_DECIMALS, ampStep, ampValueLabelY, ampY, boxOverlap, clampParams, clampShotOption, classicalFound,
  classicalMeanQueries, classicalSeries, classicalSuccess, degrees, diffuse, distinctDecimals, fullAmplitudes, kMax, kStatus, keyScaling, lengthInBox, markedIndices,
  oracleMeanMove, peakSuccess, ampValueBaseline, ampValueBox, ampValueFont, planeLabels, planeObstacles, planePoint, reflectAngle, standardError, stateAngle, stepNext, stepPrev, successSeries,
} from './logic';
import presets from './presets';

/** Every (N, M) the two sliders can reach: n = 2…10 qubits, M = 1…N/2. */
function* reachable(): Generator<{ N: number; M: number; kmax: number }> {
  for (let n = N_QUBITS_MIN; n <= N_QUBITS_MAX; n++) {
    const N = 2 ** n;
    for (let M = 1; M <= N / 2; M++) yield { N, M, kmax: kMax(N, M) };
  }
}

const rel = (got: number, want: number, tol = 1e-6): void => expect(Math.abs(got - want)).toBeLessThanOrEqual(tol * Math.max(Math.abs(want), 1e-300));

/** Explicit simulation on an N-vector: oracle = sign flip of the marked entries, diffusion = inversion about the mean. */
function oracle(v: Float64Array, marked: readonly number[]): Float64Array {
  const out = Float64Array.from(v);
  for (const i of marked) out[i] = -out[i]!;
  return out;
}
function diffusion(v: Float64Array): Float64Array {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return v.map((a) => 2 * mean - a);
}
const binom = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};

describe('topic 6 · golden cases (docs/physics.md §6)', () => {
  it('N = 4, M = 1, one iteration: success probability 1', () => rel(groverSuccess(4, 1, 1), 1));
  it('N = 8, M = 1, two iterations: 121/128', () => rel(groverSuccess(8, 1, 2), 121 / 128));
  it('N = 1024, M = 1: optimal iteration count 25', () => expect(groverOptimal(1024, 1)).toBe(25));
});

describe('topic 6 · Grover widget logic', () => {
  const cases: Array<[number, number]> = [[4, 1], [8, 1], [8, 2], [8, 4], [16, 3], [32, 5], [64, 1], [64, 4], [64, 32]];

  it('amplitudes and half-steps agree with an explicit oracle + diffusion simulation', () => {
    for (const [N, M] of cases) {
      const marked = markedIndices(N, M);
      let v: Float64Array = new Float64Array(N).fill(1 / Math.sqrt(N));
      for (let k = 0; k <= 12; k++) {
        const full = fullAmplitudes(N, M, k, false);
        const afterOracle = oracle(v, marked);
        const half = fullAmplitudes(N, M, k, true);
        for (let i = 0; i < N; i++) {
          expect(full[i]).toBeCloseTo(v[i]!, 10);
          expect(half[i]).toBeCloseTo(afterOracle[i]!, 10);
        }
        // the mean line drawn in the chart
        expect(ampStep(N, M, k, false).mean).toBeCloseTo(v.reduce((a, b) => a + b, 0) / N, 10);
        expect(ampStep(N, M, k, true).mean).toBeCloseTo(afterOracle.reduce((a, b) => a + b, 0) / N, 10);
        // Born rule on the simulated vector = closed form; the oracle alone changes no probability
        const p = marked.reduce((a, i) => a + v[i]! ** 2, 0);
        expect(p).toBeCloseTo(groverSuccess(N, M, k), 10);
        expect(marked.reduce((a, i) => a + afterOracle[i]! ** 2, 0)).toBeCloseTo(p, 10);
        v = diffusion(afterOracle);
      }
    }
  });

  it('inversion about the mean of a half-step gives the next iteration (the dashed outlines in the chart)', () => {
    for (const [N, M] of cases)
      for (let k = 0; k < 10; k++) {
        const d = diffuse(ampStep(N, M, k, true));
        const next = groverAmplitudes(N, M, k + 1);
        expect(d.marked).toBeCloseTo(next.marked, 10);
        expect(d.unmarked).toBeCloseTo(next.unmarked, 10);
      }
  });

  it('N = 8 first iteration by hand: mean 3/(8√2), marked 5/(4√2), unmarked 1/(4√2), P = 25/32', () => {
    const h = ampStep(8, 1, 0, true);
    rel(h.marked, -1 / Math.sqrt(8));
    rel(h.mean, 3 / (8 * Math.SQRT2));
    const d = diffuse(h);
    rel(d.marked, 5 / (4 * Math.SQRT2));
    rel(d.unmarked, 1 / (4 * Math.SQRT2));
    rel(groverSuccess(8, 1, 1), 25 / 32);
  });

  it('geometric picture: the angle matches the amplitudes, and two reflections make a rotation by 2θ', () => {
    for (const [N, M] of cases) {
      const th = groverTheta(N, M);
      for (let k = 0; k < 10; k++) {
        const a = stateAngle(N, M, k, false);
        const amp = groverAmplitudes(N, M, k);
        expect(Math.cos(a)).toBeCloseTo(amp.unmarked * Math.sqrt(N - M), 10); // component along |α⟩
        expect(Math.sin(a)).toBeCloseTo(amp.marked * Math.sqrt(M), 10); // component along |β⟩
        expect(Math.sin(a) ** 2).toBeCloseTo(groverSuccess(N, M, k), 10); // squared projection on |β⟩
        const h = stateAngle(N, M, k, true);
        expect(h).toBeCloseTo(reflectAngle(a, 0), 12); // oracle: reflection about |α⟩
        expect(reflectAngle(h, th)).toBeCloseTo(a + 2 * th, 12); // diffusion: reflection about |s⟩
        expect(reflectAngle(h, th)).toBeCloseTo(stateAngle(N, M, k + 1, false), 12);
        // the same reflection written with vectors: 2⟨s|v⟩s − v
        const v = [Math.cos(h), Math.sin(h)] as const;
        const s = [Math.cos(th), Math.sin(th)] as const;
        const dot = v[0] * s[0] + v[1] * s[1];
        expect(2 * dot * s[0] - v[0]).toBeCloseTo(Math.cos(a + 2 * th), 10);
        expect(2 * dot * s[1] - v[1]).toBeCloseTo(Math.sin(a + 2 * th), 10);
      }
    }
  });

  it('markedIndices: M distinct, sorted, in range', () => {
    for (let n = 2; n <= 10; n++) {
      const N = 2 ** n;
      for (const M of [1, 2, 3, Math.max(1, N / 4 - 1), N / 2]) {
        const idx = markedIndices(N, M);
        expect(idx.length).toBe(M);
        expect(new Set(idx).size).toBe(M);
        for (let i = 0; i < M; i++) {
          expect(idx[i]!).toBeGreaterThanOrEqual(0);
          expect(idx[i]!).toBeLessThan(N);
          if (i > 0) expect(idx[i]!).toBeGreaterThan(idx[i - 1]!);
        }
      }
    }
    expect(markedIndices(8, 1)).toEqual([4]);
    expect(markedIndices(64, 4)).toEqual([8, 24, 40, 56]);
  });

  it('kMax covers two and a half periods, at least 8; clampParams keeps everything in range', () => {
    expect(kMax(4, 1)).toBe(8);
    expect(kMax(1024, 1)).toBe(126);
    for (const [N, M] of cases) expect(kMax(N, M)).toBeGreaterThanOrEqual(Math.max(8, 2.5 * (Math.PI / (2 * groverTheta(N, M)))));
    expect(clampParams(3, 1, 2)).toEqual({ n: 3, N: 8, M: 1, k: 2, kmax: kMax(8, 1), half: false });
    expect(clampParams(99, 9999, 9999)).toEqual({ n: 10, N: 1024, M: 512, k: 8, kmax: 8, half: false });
    expect(clampParams(-5, 0, -3)).toEqual({ n: 2, N: 4, M: 1, k: 0, kmax: 8, half: false });
    expect(clampParams(Number.NaN, Number.NaN, Number.NaN)).toEqual({ n: 2, N: 4, M: 1, k: 0, kmax: 8, half: false });
    expect(clampParams(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toEqual({ n: 2, N: 4, M: 1, k: 0, kmax: 8, half: false });
    expect(clampParams(3.4, 1.6, 2.5)).toEqual({ n: 3, N: 8, M: 2, k: 3, kmax: kMax(8, 2), half: false }); // fractions are rounded
    expect(clampParams(2, 3, 1).M).toBe(2); // M is clamped to N/2 when n shrinks
    expect(FULL_BARS_MAX).toBe(64);
  });

  it('clampParams keeps a half-step only where an iteration k+1 exists', () => {
    expect(clampParams(3, 1, 2, true).half).toBe(true);
    expect(clampParams(3, 1, 0, true).half).toBe(true);
    expect(clampParams(3, 1, kMax(8, 1), true).half).toBe(false);
    expect(clampParams(3, 1, 9999, true)).toEqual({ n: 3, N: 8, M: 1, k: kMax(8, 1), kmax: kMax(8, 1), half: false });
    expect(clampParams(3, 1, 2, false).half).toBe(false);
    expect(clampParams(3, 1, 2, 'yes' as unknown as boolean).half).toBe(false); // anything but the boolean true
  });

  it('clampShotOption accepts only the offered shot counts', () => {
    for (const v of SHOT_OPTIONS) expect(clampShotOption(v)).toBe(v);
    expect(SHOT_OPTIONS).toContain(DEFAULT_SHOTS);
    for (const bad of [0, -5, 2.5, 1e9, 1e12, 999, 1001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) expect(clampShotOption(bad)).toBe(DEFAULT_SHOTS);
    // every offered value is a whole number the sampler accepts (1 … 1e7), so counts / shots is a frequency
    for (const v of SHOT_OPTIONS) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(10_000_000);
    }
  });

  it('the sampling job the widget sends is accepted by the sampler for every reachable state, and is reproducible', () => {
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k <= kmax; k++) {
        const p = groverSuccess(N, M, k);
        const job = { probs: [p, 1 - p], shots: clampShotOption(10), seed: 7 };
        expect(jobProblem(job)).toBeNull();
        const counts = runJob(job); // throws if [p, 1 − p] were not a probability distribution
        expect(counts.length).toBe(2);
        expect(counts[0]! + counts[1]!).toBe(job.shots);
      }
    // same seed, same counts; the estimate lands within a few standard errors of the exact value
    for (const shots of SHOT_OPTIONS) {
      const p = groverSuccess(8, 1, 1);
      const job = { probs: [p, 1 - p], shots, seed: 1 };
      const a = runJob(job);
      expect(runJob(job)).toEqual(a);
      expect(Math.abs(a[0]! / shots - p)).toBeLessThan(5 * standardError(p, shots) + 1e-12);
    }
    // a certain outcome (N = 4, k = 1) is sampled as certain
    expect(runJob({ probs: [groverSuccess(4, 1, 1), 1 - groverSuccess(4, 1, 1)], shots: 1000, seed: 3 })[0]).toBeGreaterThanOrEqual(999);
  });

  it('standardError = √(p(1−p)/shots)', () => {
    rel(standardError(0.125, 1000), Math.sqrt((0.125 * 0.875) / 1000));
    rel(standardError(0.5, 100), 0.05);
    expect(standardError(1, 1000)).toBe(0);
    expect(standardError(0, 10)).toBe(0);
    for (const v of SHOT_OPTIONS) expect(Number.isFinite(standardError(groverSuccess(8, 1, 2), clampShotOption(v)))).toBe(true);
    for (const bad of [0, -5, Number.NaN]) expect(Number.isFinite(standardError(0.3, clampShotOption(bad)))).toBe(true); // the clamp keeps the divisor valid
  });

  it('successSeries is P_k from core, k = 0…kmax, and its first maximum is at groverOptimal', () => {
    for (const [N, M] of [...cases, [1024, 1] as [number, number], [256, 3] as [number, number]]) {
      const pts = successSeries(N, M, kMax(N, M));
      expect(pts.length).toBe(kMax(N, M) + 1);
      pts.forEach(([k, p]) => expect(p).toBe(groverSuccess(N, M, k)));
      const opt = groverOptimal(N, M);
      for (let k = 0; k < opt; k++) expect(pts[k]![1]).toBeLessThan(pts[k + 1]![1] + 1e-12); // rising up to the optimum
      expect(pts[opt]![1]).toBeGreaterThanOrEqual(pts[opt + 1]![1] - 1e-12); // then it falls
      expect(peakSuccess(N, M)).toBe(pts[opt]![1]);
    }
  });

  it('classicalFound = 1 − C(N−M, k)/C(N, k), monotone, reaches 1 at k = N−M+1', () => {
    for (const [N, M] of [[4, 1], [8, 1], [8, 3], [16, 4], [20, 7]] as Array<[number, number]>) {
      let prev = -1;
      for (let k = 0; k <= N; k++) {
        const p = classicalFound(N, M, k);
        expect(p).toBeCloseTo(1 - binom(N - M, k) / binom(N, k), 12);
        expect(p).toBeGreaterThanOrEqual(prev);
        prev = p;
      }
      expect(classicalFound(N, M, N - M + 1)).toBe(1);
      expect(classicalFound(N, M, N - M)).toBeLessThan(1);
    }
    rel(classicalFound(1024, 1, 25), 25 / 1024);
    rel(classicalFound(64, 4, 3), 1 - (60 * 59 * 58) / (64 * 63 * 62));
  });

  it('classicalSuccess: k queries, then one unchecked guess — same rule as Grover, equal to M/N at k = 0', () => {
    // Route 1, the definition: found within k queries, or else a uniform guess among the N − k items not queried.
    const direct = (N: number, M: number, k: number): number => {
      if (k >= N) return 1;
      const f = classicalFound(N, M, k);
      return f + (1 - f) * Math.min(1, M / (N - k));
    };
    for (const { N, M, kmax } of reachable()) {
      for (let k = 0; k <= kmax; k++) expect(classicalSuccess(N, M, k)).toBeCloseTo(direct(N, M, k), 12);
      // k = 0: nobody has asked anything; both sides hold one blind guess
      expect(classicalSuccess(N, M, 0)).toBeCloseTo(M / N, 14);
      expect(groverSuccess(N, M, 0)).toBeCloseTo(M / N, 12);
      expect(classicalSuccess(N, M, 0)).toBeCloseTo(groverSuccess(N, M, 0), 12);
    }
    // Route 2, counting: the queries are items 0…k−1, the guess is uniform over items k…N−1; average over all C(N, M) marked sets.
    for (let N = 2; N <= 9; N++)
      for (let M = 1; M < N; M++)
        for (let k = 0; k <= N + 1; k++) {
          let total = 0;
          let sets = 0;
          for (let mask = 1; mask < 1 << N; mask++) {
            let bits = 0;
            let hit = false;
            let rest = 0; // marked items among those not queried
            for (let i = 0; i < N; i++) {
              if (((mask >> i) & 1) === 0) continue;
              bits++;
              if (i < k) hit = true;
              else rest++;
            }
            if (bits !== M) continue;
            sets++;
            total += hit ? 1 : rest / (N - k);
          }
          expect(sets).toBe(binom(N, M));
          expect(classicalSuccess(N, M, k)).toBeCloseTo(total / sets, 12);
          // closed form quoted in the text (defined while k + 1 ≤ N; after that every item has been queried)
          expect(classicalSuccess(N, M, k)).toBeCloseTo(k + 1 <= N ? 1 - binom(N - M, k + 1) / binom(N, k + 1) : 1, 12);
        }
    // never falls, reaches 1 and stays there (the slider can go past k = N for small N)
    for (const { N, M, kmax } of reachable()) {
      const pts = classicalSeries(N, M, kmax);
      expect(pts.length).toBe(kmax + 1);
      pts.forEach(([k, v], i) => {
        expect(k).toBe(i);
        expect(v).toBe(classicalSuccess(N, M, k));
        expect(v).toBeGreaterThanOrEqual(i > 0 ? pts[i - 1]![1] : 0);
        expect(v).toBeLessThanOrEqual(1);
      });
    }
    expect(classicalSuccess(4, 1, 3)).toBe(1);
    expect(classicalSuccess(4, 1, 8)).toBe(1);
    // exact values: one marked item gives (k+1)/N
    expect(classicalSuccess(8, 1, 0)).toBe(0.125);
    rel(classicalSuccess(8, 1, 2), 3 / 8);
    rel(classicalSuccess(8, 1, 4), 5 / 8);
    rel(classicalSuccess(4, 1, 1), 1 / 2);
    rel(classicalSuccess(1024, 1, 25), 26 / 1024);
  });

  it('classicalMeanQueries = (N+1)/(M+1): brute force over every placement of the marked items', () => {
    for (let N = 2; N <= 9; N++)
      for (let M = 1; M < N; M++) {
        // The query order is a fixed scan 1…N; average the position of the first marked item over all C(N, M) subsets.
        let total = 0;
        let count = 0;
        for (let mask = 1; mask < 1 << N; mask++) {
          let bits = 0;
          for (let i = 0; i < N; i++) bits += (mask >> i) & 1;
          if (bits !== M) continue;
          let first = 0;
          while (((mask >> first) & 1) === 0) first++;
          total += first + 1;
          count++;
        }
        expect(count).toBe(binom(N, M));
        expect(total / count).toBeCloseTo(classicalMeanQueries(N, M), 12);
        // second route: E[T] = Σ_{k≥0} P(T > k)
        let e = 0;
        for (let k = 0; k <= N; k++) e += 1 - classicalFound(N, M, k);
        expect(e).toBeCloseTo(classicalMeanQueries(N, M), 12);
      }
  });

  it('keyScaling: (π/4)·2^(b/2) is within one call of the exact optimum for M = 1; exponent halves', () => {
    for (let b = 4; b <= 40; b += 2) {
      const s = keyScaling(b);
      expect(Math.abs(2 ** s.groverLog2 - groverOptimal(2 ** b, 1))).toBeLessThanOrEqual(1);
      rel(2 ** s.classicalLog2, classicalMeanQueries(2 ** b, 1), 2 ** -b * 1.01);
    }
    rel(2 ** keyScaling(128).groverLog2, (Math.PI / 4) * 2 ** 64);
    expect(keyScaling(128).classicalLog2).toBe(127);
    expect(keyScaling(256).groverLog2 - keyScaling(128).groverLog2).toBe(64);
  });

  it('stepper: → goes oracle, diffusion, oracle…; ← undoes it; both stop at the ends', () => {
    let s = { k: 0, half: false };
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      s = stepNext(s, 2);
      seen.push(`${s.k}${s.half ? 'h' : ''}`);
    }
    expect(seen).toEqual(['0h', '1', '1h', '2', '2']);
    for (let i = 0; i < 4; i++) s = stepPrev(s);
    expect(s).toEqual({ k: 0, half: false });
    expect(stepPrev(s)).toEqual({ k: 0, half: false });
    expect(stepPrev(stepNext({ k: 3, half: true }, 9))).toEqual({ k: 3, half: true });
  });
});

describe('topic 6 · what the widget says about the current k is true for every reachable (n, M, k)', () => {
  /** P_k straight from the definition, not through core. */
  const P = (N: number, M: number, k: number): number => Math.sin((2 * k + 1) * Math.asin(Math.sqrt(M / N))) ** 2;
  /** Exact ties P_{k+1} = P_k need sin(4(k+1)θ) = 0; with sin²θ = M/N rational that happens only for θ = 45° and θ = 30°. */
  const exactTie = (N: number, M: number, k: number): boolean => 2 * M === N || (4 * M === N && (k + 1) % 3 === 0);

  it('next: up / down / same is the sign of P_{k+1} − P_k, and every exact tie is reported as "same"', () => {
    let states = 0;
    let smallestRealChange = 1;
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k <= kmax; k++) {
        states++;
        const d = P(N, M, k + 1) - P(N, M, k);
        const st = kStatus(N, M, k);
        if (exactTie(N, M, k)) {
          expect(Math.abs(d)).toBeLessThan(1e-12);
          expect(st.next).toBe('same');
        } else {
          smallestRealChange = Math.min(smallestRealChange, Math.abs(d));
          expect(st.next).toBe(d > 0 ? 'up' : 'down');
        }
      }
    expect(states).toBe(12701);
    // a real change is never anywhere near the tolerance, so the tolerance cannot mislabel one
    expect(smallestRealChange).toBeGreaterThan(1e4 * P_TOL);
  });

  it('place: constant ⇔ θ = 45° (P = 1/2 for every k); before ⇒ rising; peak ⇒ a strict local maximum; past ⇒ k > k_opt', () => {
    for (const { N, M, kmax } of reachable()) {
      const kopt = groverOptimal(N, M);
      const flat = 2 * M === N;
      // k_opt = 0 happens only on the flat curve, so "before the first peak" at k = 0 is always true otherwise
      expect(kopt === 0).toBe(flat);
      expect(kopt).toBeLessThan(kmax);
      for (let k = 0; k <= kmax; k++) {
        const st = kStatus(N, M, k);
        if (flat) {
          expect(st.place).toBe('constant');
          expect(st.next).toBe('same');
          expect(P(N, M, k)).toBeCloseTo(0.5, 12);
          expect(st.worseThanFirstPeak).toBe(false);
          continue;
        }
        expect(st.place).toBe(k < kopt ? 'before' : k === kopt ? 'peak' : 'past');
        if (st.place === 'before') {
          expect(st.next).toBe('up'); // "the next iteration raises the success probability"
          expect(P(N, M, k + 1)).toBeGreaterThan(P(N, M, k) + P_TOL);
        }
        if (st.place === 'peak') {
          expect(st.next).toBe('down'); // "the next iteration lowers the success probability"
          expect(P(N, M, k + 1)).toBeLessThan(P(N, M, k) - P_TOL);
          expect(P(N, M, k - 1)).toBeLessThan(P(N, M, k) - P_TOL);
        }
      }
      // not flat: "oscillates with k" is true — the first peak is a strict local maximum (checked above), with lower values on both sides
    }
  });

  it('warning colour: only past the first peak and only when the success probability is lower than there', () => {
    let equalOrBetter = 0;
    let closest = 1;
    for (const { N, M, kmax } of reachable()) {
      const kopt = groverOptimal(N, M);
      const peak = P(N, M, kopt);
      for (let k = 0; k <= kmax; k++) {
        const st = kStatus(N, M, k);
        const gap = peak - P(N, M, k);
        if (k <= kopt) expect(st.worseThanFirstPeak).toBe(false);
        else if (Math.abs(gap) < 1e-12) {
          equalOrBetter++;
          expect(st.worseThanFirstPeak).toBe(false); // exact repeat of the peak (θ = 30° or 45°)
        } else {
          closest = Math.min(closest, Math.abs(gap));
          expect(st.worseThanFirstPeak).toBe(gap > 0);
          if (gap < 0) equalOrBetter++;
        }
      }
    }
    expect(equalOrBetter).toBeGreaterThan(0);
    expect(closest).toBeGreaterThan(100 * P_TOL);
  });

  it('named cases: the overshoot presets and their neighbours', () => {
    expect(kStatus(1024, 1, 50)).toEqual({ place: 'past', next: 'up', worseThanFirstPeak: true }); // the "k = 50 (overshoot)" preset: rising again
    expect(kStatus(1024, 1, 30)).toEqual({ place: 'past', next: 'down', worseThanFirstPeak: true });
    expect(kStatus(1024, 1, 74)).toEqual({ place: 'past', next: 'up', worseThanFirstPeak: true });
    expect(kStatus(1024, 1, 75)).toEqual({ place: 'past', next: 'down', worseThanFirstPeak: false }); // second peak, a little higher than the first
    expect(groverSuccess(1024, 1, 75)).toBeGreaterThan(groverSuccess(1024, 1, 25));
    expect(kStatus(1024, 1, 25)).toEqual({ place: 'peak', next: 'down', worseThanFirstPeak: false });
    expect(kStatus(1024, 1, 24)).toEqual({ place: 'before', next: 'up', worseThanFirstPeak: false });
    expect(kStatus(8, 1, 4)).toEqual({ place: 'past', next: 'up', worseThanFirstPeak: true });
    expect(kStatus(8, 1, 3)).toEqual({ place: 'past', next: 'down', worseThanFirstPeak: true });
    expect(kStatus(4, 1, 2)).toEqual({ place: 'past', next: 'same', worseThanFirstPeak: true }); // 25 % → 25 %
    expect(kStatus(4, 1, 3)).toEqual({ place: 'past', next: 'up', worseThanFirstPeak: true });
    expect(kStatus(4, 1, 4)).toEqual({ place: 'past', next: 'down', worseThanFirstPeak: false }); // back at 100 %: no warning
    for (let k = 0; k <= kMax(64, 32); k++) expect(kStatus(64, 32, k)).toEqual({ place: 'constant', next: 'same', worseThanFirstPeak: false });
  });

  it('half-step text: the oracle moves the mean down when the marked amplitude was positive, up when it was negative', () => {
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k < kmax; k++) {
        const marked = Math.sin((2 * k + 1) * Math.asin(Math.sqrt(M / N))) / Math.sqrt(M);
        expect(Math.abs(marked)).toBeGreaterThan(1e-6); // never exactly zero, so the mean always moves
        expect(oracleMeanMove(N, M, k)).toBe(marked > 0 ? 'down' : 'up');
        // and the two means quoted in the text differ by −2·M·marked/N
        expect(ampStep(N, M, k, true).mean - ampStep(N, M, k, false).mean).toBeCloseTo((-2 * M * marked) / N, 12);
      }
    // "before → after" pairs are always printed as two different numbers (4 decimals, or 6 when 4 would coincide)
    let meansNeedSix = 0;
    let ampsNeedSix = 0;
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k < kmax; k++) {
        const b = ampStep(N, M, k, false);
        const h = ampStep(N, M, k, true);
        for (const [x0, x1, isMean] of [[b.mean, h.mean, true], [b.marked, h.marked, false]] as const) {
          const d = distinctDecimals(x0, x1);
          expect([4, 6]).toContain(d);
          expect(fx(x0, d)).not.toBe(fx(x1, d));
          if (d === 6) {
            expect(fx(x0, 4)).toBe(fx(x1, 4));
            if (isMean) meansNeedSix++;
            else ampsNeedSix++;
          }
        }
        expect(h.marked).toBe(-b.marked);
      }
    expect(meansNeedSix).toBeGreaterThan(0);
    expect(ampsNeedSix).toBeGreaterThan(0);
    expect(distinctDecimals(ampStep(8, 1, 0, false).mean, ampStep(8, 1, 0, true).mean)).toBe(4);
    expect(distinctDecimals(ampStep(1024, 1, 100, false).mean, ampStep(1024, 1, 100, true).mean)).toBe(6);
    expect(distinctDecimals(0.00004, -0.00004)).toBe(6); // would print 0.0000 → 0.0000
    expect(distinctDecimals(0.3536, -0.3536)).toBe(4);
    expect(oracleMeanMove(8, 1, 0)).toBe('down'); // task 1
    expect(oracleMeanMove(8, 1, 4)).toBe('up'); // 186.3°: the marked amplitude is negative before the oracle
  });
});

describe('topic 6 · what is printed can be checked by hand', () => {
  it('θ with 6 decimals and the angle with 3 decimals reproduce the displayed probability; 1 decimal would not', () => {
    expect(THETA_DECIMALS).toBe(6);
    expect(ANGLE_DECIMALS).toBe(3);
    let fromTheta = 0;
    let fromAngle = 0;
    let fromOneDecimalTheta = 0;
    let angleMismatch = 0;
    for (const { N, M, kmax } of reachable()) {
      const th = degrees(groverTheta(N, M));
      const shownTheta = Number(fx(th, THETA_DECIMALS));
      const coarseTheta = Number(fx(th, 1));
      for (let k = 0; k <= kmax; k++) {
        const p = groverSuccess(N, M, k);
        const shownAngle = Number(fx((2 * k + 1) * th, ANGLE_DECIMALS));
        const sin2 = (d: number): number => Math.sin((d * Math.PI) / 180) ** 2;
        fromTheta = Math.max(fromTheta, Math.abs(sin2((2 * k + 1) * shownTheta) - p));
        fromAngle = Math.max(fromAngle, Math.abs(sin2(shownAngle) - p));
        fromOneDecimalTheta = Math.max(fromOneDecimalTheta, Math.abs(sin2((2 * k + 1) * coarseTheta) - p));
        // (2k+1) × the printed θ agrees with the printed angle to within one unit of its last digit
        angleMismatch = Math.max(angleMismatch, Math.abs((2 * k + 1) * shownTheta - shownAngle));
      }
    }
    // the probability is printed as a percentage with two decimals (steps of 1e-4): the hand value is within a tenth of a step
    expect(fromTheta).toBeLessThan(1e-5);
    expect(fromAngle).toBeLessThan(1e-5);
    expect(angleMismatch).toBeLessThan(1e-3);
    expect(fromOneDecimalTheta).toBeGreaterThan(0.05); // θ with only one decimal would be off by hundreds of display steps
    // with θ rounded to one decimal, 51 × 1.8° gave 99.90 %, the widget shows 99.95 %
    expect(fx(degrees(groverTheta(1024, 1)), THETA_DECIMALS)).toBe('1.790785');
    expect(pct(Math.sin((51 * 1.790785 * Math.PI) / 180) ** 2, 2)).toBe(pct(groverSuccess(1024, 1, 25), 2));
    expect(pct(Math.sin((101 * 1.790785 * Math.PI) / 180) ** 2, 2)).toBe(pct(groverSuccess(1024, 1, 50), 2));
    expect(degrees(Math.PI)).toBe(180);
  });

  it('amplitude chart: in every state the mean line and the end of the outline pass clear of every printed number', () => {
    const categoryTop = AMP_CATEGORY_Y - AMP_CATEGORY_FONT;
    let moved = 0;
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k <= kmax; k++)
        for (const half of [false, true])
          for (const zoom of [false, true]) {
            const s = ampStep(N, M, k, half);
            const peak = zoom ? 1.6 * Math.max(Math.abs(s.unmarked), Math.abs(s.mean), 1 / Math.sqrt(N)) : 1 / Math.sqrt(M);
            const size = ampValueFont(N <= 8 ? N : 2);
            const line = ampY(s.mean, peak);
            const next = diffuse(s);
            for (const [v, ghost] of [[s.marked, next.marked], [s.unmarked, next.unmarked]] as const) {
              const base = ampValueBaseline(v, peak, s.mean, size, half ? ghost : null);
              const end = ampY(ghost, peak);
              const bar = [ampY(v, peak), ampY(0, peak)].sort((a, b) => a - b) as [number, number];
              if (base !== ampValueLabelY(v, peak)) moved++;
              const { top, bottom } = ampValueBox(base, size);
              const ok =
                (line < top - 1.9 || line > bottom + 1.9) && // clear of the mean line
                base - 0.75 * size >= 0 && bottom < categoryTop && // inside the chart (digits are 0.72 em tall), above the category labels
                (bottom <= bar[0] || top >= bar[1]) && // off its own bar
                (!half || end < top - 1.9 || end > bottom + 1.9) && // the end of the outline stays visible …
                !(half && Math.abs(end - bar[0]) > 0.01 && end < bar[0] && bottom < end) && // … and the number is not beyond it
                !(half && Math.abs(end - bar[1]) > 0.01 && end > bar[1] && top > end) &&
                !(line < bar[0] - 1.1 && bottom < line) && !(line > bar[1] + 1.1 && top > line); // nor beyond a mean line that is visibly apart from the bar's end
              if (!ok) throw new Error(`N=${N} M=${M} k=${k} half=${half} zoom=${zoom} v=${v}`);
            }
          }
    expect(moved).toBeGreaterThan(50);
  }, 30_000);

  it('amplitude chart: equal amplitudes have their numbers at the same height, also when the outline ends at the bar', () => {
    let equal = 0;
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k <= kmax; k++) {
        const s = ampStep(N, M, k, true);
        if (Math.abs(s.marked - s.unmarked) > 1e-9) continue;
        equal++;
        const next = diffuse(s);
        const peak = 1 / Math.sqrt(M);
        const at = (v: number, ghost: number): number => ampValueBaseline(v, peak, s.mean, 12, ghost);
        expect(at(s.marked, next.marked), `N=${N} M=${M} k=${k}`).toBeCloseTo(at(s.unmarked, next.unmarked), 6);
      }
    expect(equal).toBeGreaterThan(5);
  });

  it('amplitude chart: numbers side by side stay apart, also with a minus sign', () => {
    // widest text "−0.3094": measured 49.0 units at font size 12
    for (const bars of [4, 8]) expect((AMP_CHART.W - AMP_CHART.padL - AMP_CHART.padR) / bars - (49 / 12) * ampValueFont(bars)).toBeGreaterThan(7);
  });

  it('amplitude chart: the number under a negative bar never reaches the category labels', () => {
    const { H, padT, padB } = AMP_CHART;
    expect(ampY(1, 1)).toBe(padT);
    expect(ampY(-1, 1)).toBe(H - padB);
    expect(ampY(0, 1)).toBe((padT + H - padB) / 2);
    expect(ampY(5, 1)).toBe(padT); // off the scale (zoom): drawn at the end of the axis
    expect(ampY(-5, 1)).toBe(H - padB);
    const categoryTop = AMP_CATEGORY_Y - AMP_CATEGORY_FONT; // a text box reaches at most one font size above its baseline
    for (const peak of [1, 1 / Math.sqrt(2), 0.5, 0.05, 0.002])
      for (let i = -150; i <= 150; i++) {
        const v = (peak * i) / 100; // includes values beyond the scale
        const base = ampValueLabelY(v, peak);
        expect(base + 3).toBeLessThan(categoryTop); // below the baseline: nothing but a little slack (digits have no descenders)
        expect(base - 0.75 * AMP_VALUE_FONT).toBeGreaterThanOrEqual(0); // digits are about 0.72 em tall: inside the picture
        if (v >= 0) expect(base).toBeLessThan(ampY(v, peak)); // above a positive bar
        else if (v < -1e-9) expect(base - AMP_VALUE_FONT).toBeGreaterThanOrEqual(ampY(v, peak)); // entirely below a negative bar
      }
    expect(AMP_SUB_Y - 12).toBeGreaterThanOrEqual(AMP_CATEGORY_Y); // the "× M" line sits under the category label
    expect(AMP_SUB_Y + 3).toBeLessThan(H);
    // the two tightest cases: N = 1024, k = 75 and N = 4, k = 4 (amplitude −1.0000 at the very bottom)
    for (const [N, M, k] of [[1024, 1, 75], [4, 1, 4]] as const) {
      const a = ampStep(N, M, k, false).marked;
      expect(a).toBeLessThan(-0.999);
      expect(ampValueLabelY(a, 1 / Math.sqrt(M)) + 3).toBeLessThan(categoryTop);
    }
  });
});

describe('topic 6 · geometry panel: the labels θ and 2θ can be read', () => {
  it('lengthInBox and boxOverlap', () => {
    const b = { x: 0, y: 0, w: 10, h: 6 };
    expect(lengthInBox({ x1: -20, y1: 0, x2: 20, y2: 0, half: 0 }, b)).toBeCloseTo(10, 12);
    expect(lengthInBox({ x1: -20, y1: 0, x2: 20, y2: 0, half: 1 }, b, 2)).toBeCloseTo(16, 12);
    expect(lengthInBox({ x1: 0, y1: 0, x2: 30, y2: 0, half: 0 }, b)).toBeCloseTo(5, 12);
    expect(lengthInBox({ x1: -20, y1: 4, x2: 20, y2: 4, half: 0.5 }, b)).toBe(0);
    expect(lengthInBox({ x1: -10, y1: -10, x2: 10, y2: 10, half: 0 }, b)).toBeCloseTo(6 * Math.SQRT2, 12);
    expect(boxOverlap(b, { x: 8, y: 0, w: 10, h: 6 })).toBe(12);
    expect(boxOverlap(b, { x: 10, y: 0, w: 10, h: 6 })).toBe(0);
  });

  it('in every state no arrow, projection bar or other text touches them, and they stay near their arcs', () => {
    const bad: string[] = [];
    let states = 0;
    for (const { N, M, kmax } of reachable())
      for (let k = 0; k <= kmax; k++)
        for (const half of [false, true]) {
          states++;
          const { theta, step, stepOutside, leader } = planeLabels(N, M, k, half);
          // an arrow between the label θ and its wedge → a leader line from the label to the arc
          const at = Math.atan2(PLANE.cy - theta.y, theta.x - PLANE.cx);
          const s0 = stateAngle(N, M, k, half);
          const inBetween = (half ? [s0, stateAngle(N, M, k, false), reflectAngle(s0, groverTheta(N, M))] : [s0])
            .map((a) => Math.atan2(Math.sin(a), Math.cos(a)))
            .some((a) => (a > groverTheta(N, M) + 1e-9 && a < at) || (a < -1e-9 && a > at));
          if (inBetween !== (leader !== null)) bad.push(`leader N=${N} M=${M} k=${k} ${half}`);
          if (leader && Math.hypot(leader[2] - planePoint(groverTheta(N, M) / 2, PLANE.thetaArc)[0], leader[3] - planePoint(groverTheta(N, M) / 2, PLANE.thetaArc)[1]) > 1e-9) bad.push(`leader end N=${N}`);
          const { arrows, texts } = planeObstacles(N, M, k, half);
          const th = groverTheta(N, M);
          if ((step !== null) !== (half || k > 0) || stepOutside !== 2 * th < SMALL_STEP) bad.push(`shown N=${N} M=${M} k=${k} ${half}`);
          const [ax, ay] = planePoint(th / 2, PLANE.thetaArc);
          if (Math.hypot(theta.x - ax, theta.y - ay) > 50) bad.push(`θ far N=${N} M=${M} k=${k} ${half}`);
          if (step) {
            const [bx, by] = planePoint(2 * (half ? k + 1 : k) * th, stepOutside ? PLANE.R + 6 : PLANE.stepArc);
            if (Math.hypot(step.x - bx, step.y - by) > 85) bad.push(`2θ far N=${N} M=${M} k=${k} ${half}`);
          }
          for (const b of step ? [theta, step] : [theta]) {
            const others = b === theta && step ? [...texts, step] : texts;
            if (arrows.some((l) => lengthInBox(l, b) > 0) || others.some((o) => boxOverlap(b, o) > 0) || b.x - b.w / 2 < 0 || b.x + b.w / 2 > PLANE.W)
              bad.push(`${b === step ? '2θ' : 'θ'} N=${N} M=${M} k=${k} ${half}`);
          }
        }
    expect(states).toBeGreaterThan(25000);
    expect(bad.slice(0, 10)).toEqual([]);
  }, 30_000);

  it('the two reported states have a leader line, the default state has none', () => {
    expect(planeLabels(1024, 1, 1, true).leader).not.toBeNull();
    expect(planeLabels(1024, 1, 0, true).leader).not.toBeNull();
    expect(planeLabels(8, 1, 0, false).leader).toBeNull();
  });

  it('the old fixed place of 2θ (radius 0.62 R + 16) was covered in the two reported states', () => {
    const covered = (N: number, k: number): boolean => {
      const [x, y] = planePoint(2 * k * groverTheta(N, 1), PLANE.R * 0.62 + 16);
      return planeObstacles(N, 1, k, false).arrows.some((l) => lengthInBox(l, { x, y, w: 18, h: 13 }) > 0);
    };
    expect(covered(1024, 25)).toBe(true);
    expect(covered(1024, 1)).toBe(true);
  });

  it('the widget draws both labels after the arrows, with a halo', () => {
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    const last = widget.lastIndexOf('<Arrow cx={cx}');
    expect(widget.indexOf('<text class="halo" x={labels.theta.x}')).toBeGreaterThan(last);
    expect(widget.indexOf('<text class="halo" x={labels.step.x}')).toBeGreaterThan(last);
  });
});

describe('topic 6 · numbers quoted in the text and presets', () => {
  it('presets are valid and land on the stated values', () => {
    const at = (i: number): { N: number; M: number; k: number } => {
      const st = presets[i]!.state as { n: number; M: number; k: number };
      const c = clampParams(st.n, st.M, st.k);
      expect(c.n).toBe(st.n);
      expect(c.M).toBe(st.M);
      expect(c.k).toBe(st.k);
      return c;
    };
    let c = at(0);
    rel(groverSuccess(c.N, c.M, c.k), 1);
    c = at(1);
    rel(groverSuccess(c.N, c.M, c.k), 121 / 128);
    c = at(2);
    expect(c.k).toBe(groverOptimal(c.N, c.M));
    expect(groverSuccess(c.N, c.M, c.k)).toBeCloseTo(0.99946, 5);
    c = at(3);
    expect(groverSuccess(c.N, c.M, c.k)).toBeCloseTo(0.00023, 5); // overshoot: below the starting 1/1024
    expect(groverSuccess(c.N, c.M, c.k)).toBeLessThan(1 / 1024);
    c = at(4);
    expect(c.k).toBe(groverOptimal(64, 4));
    expect(groverSuccess(64, 4, 3)).toBeCloseTo(0.9613, 4);
  });

  it('task and self-check numbers', () => {
    // N = 8: P_0…P_4, θ, classical
    expect(groverSuccess(8, 1, 0)).toBeCloseTo(0.125, 12);
    expect(groverSuccess(8, 1, 1)).toBeCloseTo(0.78125, 12);
    expect(groverSuccess(8, 1, 3)).toBeCloseTo(0.3301, 4);
    expect(groverSuccess(8, 1, 4)).toBeCloseTo(0.0122, 4);
    expect((groverTheta(8, 1) * 180) / Math.PI).toBeCloseTo(20.7, 1);
    expect(classicalFound(8, 1, 2)).toBeCloseTo(0.25, 12);
    // N = 4: θ = 30°, k = 2 is back to 1/4
    expect((groverTheta(4, 1) * 180) / Math.PI).toBeCloseTo(30, 10);
    expect(groverSuccess(4, 1, 2)).toBeCloseTo(0.25, 12);
    // N = 1024
    expect((groverTheta(1024, 1) * 180) / Math.PI).toBeCloseTo(1.79, 2);
    expect(classicalFound(1024, 1, 25)).toBeCloseTo(0.0244, 4);
    expect(classicalFound(1024, 1, 50)).toBeCloseTo(0.0488, 4);
    expect(classicalMeanQueries(1024, 1)).toBe(512.5);
    expect(classicalMeanQueries(1024, 1) / 25).toBeCloseTo(20.5, 10);
    expect(groverSuccess(1024, 1, 75)).toBeGreaterThan(0.9999); // second peak
    // "as N grows this ratio grows only like √N": ratio / √N settles at (1/2) / (π/4) = 2/π
    for (let n = 10; n <= 22; n += 2) expect(Math.abs(classicalMeanQueries(2 ** n, 1) / groverOptimal(2 ** n, 1) / 2 ** (n / 2) / (2 / Math.PI) - 1)).toBeLessThan(0.02);
    expect(readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8')).toContain('這個倍數只照 $\\sqrt{N}$ 成長');
    expect(readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8')).toContain('this ratio grows only like $\\sqrt{N}$');
    // N = 64: M = 1 → 6 iterations, M = 4 → 3 iterations (√4 = 2 times fewer)
    expect(groverOptimal(64, 1)).toBe(6);
    expect(groverSuccess(64, 1, 6)).toBeCloseTo(0.9966, 4);
    expect(groverOptimal(64, 4)).toBe(3);
    expect(classicalMeanQueries(64, 4)).toBe(13);
    // M = N/2: θ = 45°, stuck at 1/2
    for (let k = 0; k < 6; k++) expect(groverSuccess(8, 4, k)).toBeCloseTo(0.5, 12);
    // self-check: N = 16 → 3 iterations, P = 0.9613
    expect(groverOptimal(16, 1)).toBe(3);
    expect(groverSuccess(16, 1, 3)).toBeCloseTo(0.9613, 4);
    // self-check: 2^20 items
    expect(groverOptimal(2 ** 20, 1)).toBe(804);
    expect(groverOptimal(2 ** 22, 1)).toBe(1608);
    expect(groverSuccess(16, 1, 4)).toBeCloseTo(0.582, 3);
    expect(groverSuccess(64, 32, 5)).toBeCloseTo(0.5, 12);
    expect(classicalFound(8, 1, 4)).toBeCloseTo(0.5, 12);
    expect(classicalMeanQueries(2 ** 20, 1)).toBeCloseTo(524288.5, 6);
    expect(classicalMeanQueries(2 ** 22, 1)).toBeCloseTo(2097152.5, 6);
  });

  it('zh.mdx and en.mdx quote the numbers the logic gives, formatted as the widget prints them', () => {
    const zh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
    const en = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
    const ang = (N: number, M: number, k: number, digits: number): string => `${fx(degrees((2 * k + 1) * groverTheta(N, M)), digits)}°`;
    const half = ampStep(8, 1, 0, true);
    const one = diffuse(half);
    const quoted: string[] = [
      // predict + myth
      pct(groverSuccess(8, 1, 2), 1), pct(groverSuccess(8, 1, 4), 1), pct(groverSuccess(8, 1, 0), 1),
      // task 1
      fx(ampStep(8, 1, 0, false).marked, 4), `−${fx(-half.marked, 4)}`, pct(groverSuccess(8, 1, 0), 2), fx(half.mean, 4),
      fx(one.marked, 4), fx(one.unmarked, 4), pct(groverSuccess(8, 1, 1), 2), ang(8, 1, 0, ANGLE_DECIMALS), ang(8, 1, 1, ANGLE_DECIMALS),
      // task 2
      pct(groverSuccess(8, 1, 2), 2), pct(groverSuccess(8, 1, 3), 2), pct(groverSuccess(8, 1, 4), 2), pct(classicalSuccess(8, 1, 2), 2), pct(classicalSuccess(8, 1, 4), 2),
      // task 3
      pct(groverSuccess(4, 1, 1), 2), pct(groverSuccess(4, 1, 2), 2),
      // task 4
      pct(groverSuccess(1024, 1, 25), 2), pct(classicalSuccess(1024, 1, 25), 2), pct(groverSuccess(1024, 1, 50), 2), pct(groverSuccess(1024, 1, 0), 2),
      pct(groverSuccess(1024, 1, 75), 2), fx(classicalMeanQueries(1024, 1), 2), fx(classicalMeanQueries(1024, 1) / groverOptimal(1024, 1), 1),
      // task 5
      pct(groverSuccess(64, 4, groverOptimal(64, 4)), 2), pct(peakSuccess(64, 1), 2), pct(groverSuccess(64, 32, 7), 2),
      // self-check 1
      `${fx(degrees(groverTheta(16, 1)), 4)}°`, ang(16, 1, 3, 2), pct(groverSuccess(16, 1, 3), 2), ang(16, 1, 4, 2), pct(groverSuccess(16, 1, 4), 2),
      // self-check 2
      String(groverOptimal(2 ** 20, 1)), String(groverOptimal(2 ** 22, 1)), fx(Math.SQRT2, 2),
    ];
    expect(quoted).toEqual([
      '94.5%', '1.2%', '12.5%',
      '0.3536', '−0.3536', '12.50%', '0.2652', '0.8839', '0.1768', '78.13%', '20.705°', '62.114°',
      '94.53%', '33.01%', '1.22%', '37.50%', '62.50%',
      '100.00%', '25.00%',
      '99.95%', '2.54%', '0.02%', '0.10%', '99.99%', '512.50', '20.5',
      '96.13%', '99.66%', '50.00%',
      '14.4775°', '101.34°', '96.13%', '130.30°', '58.17%',
      '804', '1608', '1.41',
    ]);
    for (const text of [zh, en]) for (const q of quoted) expect(text, q).toContain(q);
    // the hand calculation in self-check 1 works with the rounded θ that is printed there
    expect(fx(7 * 14.4775, 2)).toBe('101.34');
    expect(fx(9 * 14.4775, 2)).toBe('130.30');
    // numbers that belonged to the old classical curve (one query behind) are gone
    for (const text of [zh, en]) {
      expect(text).not.toContain('2.44%');
      expect(text).not.toMatch(/tries? all|同時嘗試所有/);
    }
    // key-search sentence: (π/4)·2^(b/2) = 2^(b/2 − 0.35)
    expect(fx(-Math.log2(Math.PI / 4), 2)).toBe('0.35');
    // growth per extra bit and for the 4× larger search space of self-check 2
    rel(classicalMeanQueries(2 ** 22, 1) / classicalMeanQueries(2 ** 20, 1), 4, 1e-5);
    expect(groverOptimal(2 ** 22, 1) / groverOptimal(2 ** 20, 1)).toBe(2);
    rel(2 ** keyScaling(21).groverLog2 / 2 ** keyScaling(20).groverLog2, Math.SQRT2, 1e-12);
    rel(2 ** keyScaling(21).classicalLog2 / 2 ** keyScaling(20).classicalLog2, 2, 1e-12);
    expect(Math.round(classicalMeanQueries(2 ** 20, 1) / 1e4)).toBe(52); // 「約 52 萬」 / "about 0.52 million"
    expect(Math.round(classicalMeanQueries(2 ** 22, 1) / 1e4)).toBe(210); // 「約 210 萬」 / "about 2.1 million"
  });

  it('whole statements, not only their numbers, agree with the logic', () => {
    const zh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
    const en = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
    const p = (N: number, M: number, k: number, d = 2): string => pct(groverSuccess(N, M, k), d);
    const kopt = groverOptimal;
    const deg = (N: number): string => fx(degrees(groverTheta(N, 1)), 0);
    expect(kopt(2 ** 22, 1)).toBe(2 * kopt(2 ** 20, 1));
    expect(kopt(8, 1)).toBe(2); // "the first peak"
    const share = `${fx(groverSuccess(8, 1, 2) * 128, 0)}/128 = ${p(8, 1, 2)}`;
    for (const q of [
      `k = 2 時 ${share}（第一個峰）；k = 3 掉到 ${p(8, 1, 3)}；k = 4 只剩 ${p(8, 1, 4)}`,
      `N = 4 時 θ 剛好 ${deg(4)}°`,
      `M = 4：最佳 ${kopt(64, 4)} 次，成功率 ${p(64, 4, kopt(64, 4))}`,
      `讀數裡最佳變成 ${kopt(64, 1)} 次（k_opt 時的成功率 ${pct(peakSuccess(64, 1), 2)}）——答案變成 4 倍，迭代次數只減為一半`,
      `從 ${kopt(2 ** 20, 1)} 變成 ${kopt(2 ** 22, 1)}，是 2 倍`,
      '問題變成 4 倍，工作量只變成 2 倍',
      `N = 8 時 2 次是 ${p(8, 1, 2, 1)}，4 次是 ${p(8, 1, 4, 1)}`,
    ]) expect(zh, q).toContain(q);
    for (const q of [
      `k = 2 gives ${share} (the first peak); k = 3 falls to ${p(8, 1, 3)}; k = 4 leaves ${p(8, 1, 4)}`,
      `For N = 4, θ is exactly ${deg(4)}°`,
      `M = 4: optimum ${kopt(64, 4)} iterations, ${p(64, 4, kopt(64, 4))}`,
      `an optimum of ${kopt(64, 1)} (success probability at k_opt: ${pct(peakSuccess(64, 1), 2)}) — four times as many answers only halves the iteration count`,
      `from ${kopt(2 ** 20, 1)} to ${kopt(2 ** 22, 1)}, twice as many`,
      '4 times the problem, twice the work',
      `For N = 8 it is ${p(8, 1, 2, 1)} after 2 iterations and ${p(8, 1, 4, 1)} after 4`,
    ]) expect(en, q).toContain(q);
  });

  it('claims that need a condition carry it', () => {
    const zh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
    const en = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
    // "close to 1" only for few answers: the peak is at least 1 − M/N, and drops to 1/2 at M = N/2
    for (const { N, M } of reachable()) if (peakSuccess(N, M) < 1 - M / N - 1e-12) throw new Error(`N=${N} M=${M}`);
    expect(pct(peakSuccess(8, 3), 2)).toBe('84.38%');
    expect(pct(peakSuccess(64, 32), 2)).toBe('50.00%');
    expect(zh).toContain('答案只占全部項目的一小部分時，轉到對的次數就停，成功率接近 1');
    expect(en).toContain('When the answers are a small fraction of the items, stopping at the right count gives a success probability close to 1');
    // the unmarked amplitudes drop by the fraction 4M/N in the first step: half at N = 8, all of it at N = 4
    for (const [N, M] of [[4, 1], [8, 1], [64, 4], [1024, 1]] as const) expect(ampStep(N, M, 1, false).unmarked).toBeCloseTo((1 - (4 * M) / N) * ampStep(N, M, 0, false).unmarked, 12);
    expect(zh).toContain('其餘項目則下降（$N\\gg M$ 時每次只降一點）');
    expect(en).toContain('the others go down (only a little per step when $N\\gg M$)');
    // round(π/(4θ) − 1/2): a tie only at M = N/2, and it is rounded down
    for (const { N, M } of reachable()) {
      const x = Math.PI / (4 * groverTheta(N, M)) - 0.5;
      const tie = Math.abs(x - Math.floor(x) - 0.5) < 1e-9;
      if (tie !== (2 * M === N) || (tie && groverOptimal(N, M) !== 0)) throw new Error(`tie N=${N} M=${M}`);
    }
    expect(zh).toContain('（剛好是 .5 時取較小的整數；這只發生在 $M=N/2$，那時 $k_{\\rm opt}=0$）');
    expect(en).toContain('(an exact .5 is rounded down; this happens only at $M=N/2$, where $k_{\\rm opt}=0$)');
    // the classical formula is 0/0 from k = N on, which the slider reaches; the widget shows 1 there
    expect(kMax(4, 1)).toBeGreaterThanOrEqual(4);
    for (const [N, M] of [[4, 1], [8, 1], [8, 3], [16, 1]] as const) for (let k = N - M; k <= kMax(N, M); k++) expect(classicalSuccess(N, M, k)).toBe(1);
    expect(zh).toContain('（$k<N$；$k\\ge N-M$ 時必定成功，機率是 1）');
    expect(en).toContain('(for $k<N$; once $k\\ge N-M$ success is certain, so the probability is 1)');
    // Shor: superpolynomial compared with the best KNOWN classical algorithms, no lower bound is proved
    expect(zh).toContain('Shor 相對於目前已知最好的古典演算法是超多項式（superpolynomial）加速');
    expect(en).toContain('a superpolynomial speedup over the best classical algorithms known');
  });

  it('docs/physics.md §6: ⌊(π/4)√(N/M)⌋ is within 1 of k_opt for M/N ≤ 0.1, N ≤ 4096', () => {
    let worst = 0;
    for (let N = 2; N <= 4096; N++)
      for (let M = 1; 10 * M <= N; M++) worst = Math.max(worst, Math.abs(Math.floor((Math.PI / 4) * Math.sqrt(N / M)) - groverOptimal(N, M)));
    expect(worst).toBe(1);
  }, 30_000);

  it('every DOI is printed, and journal articles have full page ranges', () => {
    for (const lang of ['zh', 'en']) {
      const text = readFileSync(join(import.meta.dirname, `${lang}.mdx`), 'utf8');
      expect(text).not.toContain('[doi](');
      expect(text).toContain('[doi:10.1002/(SICI)1521-3978(199806)46:4/5\\<493::AID-PROP493\\>3.0.CO;2-P](<https://doi.org/10.1002/(SICI)1521-3978(199806)46:4/5%3C493::AID-PROP493%3E3.0.CO;2-P>)');
      for (const pages of ['**79**, 325–328 (1997)', '**46**, 493–505 (1998)', '**26**, 1510–1523 (1997)', '**60**, 2746–2751 (1999)']) expect(text).toContain(pages);
    }
  });

  it('the NIST FAQ is cited and paraphrased: no sentence of it is quoted, and no timeline statement is repeated', () => {
    const zh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
    const en = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
    const entry = '"To protect against the threat of quantum computers, should we double the key length for AES now?"';
    const titles = [
      '"Quantum Mechanics Helps in Searching for a Needle in a Haystack"',
      '"Tight Bounds on Quantum Searching"',
      '"Strengths and Weaknesses of Quantum Computing"',
      '"Grover\'s quantum searching algorithm is optimal"',
      entry,
    ];
    for (const text of [zh, en]) {
      // the citation stays: entry title, link, access date
      expect(text).toContain(entry);
      expect(text).toContain('(https://csrc.nist.gov/projects/post-quantum-cryptography/faqs)');
      expect(text).toContain('2026-12-23');
      // no timeline wording in either language
      expect(text).not.toMatch(/數十年|幾十年|十年|\bdecades?\b|\byears?\b|for a very long time/i);
      // every English phrase of five words or more in straight double quotes is a title in the references,
      // a preset label, or the page's own example of an oracle question; <Myth claim="…"> attributes are the page's own words
      const own = [...titles, ...presets.map((p) => `"${p.label.en}"`), '"does this key decrypt this ciphertext?"'];
      const body = text.replace(/claim="[^"]*"/g, '');
      const quoted = (body.match(/"[^"\n]*"/g) ?? []).filter((q) => /^"[\x20-\x7e]*"$/.test(q) && q.split(' ').length >= 5);
      expect(quoted.length).toBeGreaterThanOrEqual(titles.length);
      for (const q of quoted) expect(own, q).toContain(q);
      expect(text).not.toMatch(/[“”]/);
    }
    // zh has no quoted English at all outside the five titles; en also quotes its own preset labels and questions
    const zhQuoted = (zh.replace(/claim="[^"]*"/g, '').match(/"[^"\n]*[A-Za-z]{3,} [A-Za-z]{2,}[^"\n]*"/g) ?? []).sort();
    expect(zhQuoted).toEqual([...titles].sort());
    // the paraphrase names whose position it is
    expect(en).toContain("That is NIST's stated position (link in the references), not an assessment made by this site.");
    expect(zh).toContain('這是 NIST 的立場（連結見參考資料），不是本站的評估。');
  });
});
