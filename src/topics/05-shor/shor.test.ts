import { describe, expect, it } from 'vitest';
import { gcd, modPow, multiplicativeOrder, orderFindingDistribution, orderFromMeasurement, qftCombDistribution, qftOps, shorClassical } from '../../core';
import { SEED_MAX } from '../../platform/ui/controls';
import { fx, pct } from '../../platform/ui/format';
import { stemAxis } from './StemChart';
import { type Facts, bruteComb, bruteFacts, bruteOrderFinding, gcdOf, orderOf, powMod } from './bruteforce';
import {
  DRAW_MAX,
  LAST_STEP,
  QFT_T_MAX,
  QFT_T_MIN,
  SHOR_T_MAX,
  SHOR_T_MIN,
  type OutcomeKind,
  aChoices,
  classifyGuess,
  clampQft,
  combInput,
  defaultT,
  distanceToPeak,
  drawOutcome,
  effectiveT,
  explainOutcome,
  fCount,
  fValues,
  finish,
  guaranteedT,
  idealPeaks,
  isDrawnOutcome,
  isOnPeak,
  isPossibleOutcome,
  massNearPeaks,
  maxStep,
  nearestPeak,
  nextAction,
  normalizeA,
  normalizeMode,
  normalizeN,
  overview,
  parseOutcome,
  probabilityText,
  qftStats,
  runOutcomeProbabilities,
  shorParams,
  snapToPeak,
  tallestBars,
  verdictCounts,
} from './logic';

const REL = 1e-6;
const close = (got: number, want: number): void => expect(Math.abs(got - want)).toBeLessThanOrEqual(REL * Math.max(1, Math.abs(want)));

/** Independent route: |DFT|² of real input amplitudes, straight from the definition in physics.md §5.1. */
function dftProbs(amp: ArrayLike<number>): number[] {
  const Q = amp.length;
  return Array.from({ length: Q }, (_, y) => {
    let re = 0;
    let im = 0;
    for (let x = 0; x < Q; x++) {
      re += amp[x]! * Math.cos((2 * Math.PI * x * y) / Q);
      im += amp[x]! * Math.sin((2 * Math.PI * x * y) / Q);
    }
    return (re * re + im * im) / Q;
  });
}

describe('topic 5 · QFT explorer logic', () => {
  it('clampQft keeps 3 ≤ t ≤ 10, 1 ≤ r ≤ 2^(t−1), 0 ≤ x0 < r', () => {
    expect(clampQft(6, 8, 0)).toEqual({ t: 6, r: 8, x0: 0 });
    expect(clampQft(2, 99, 99)).toEqual({ t: 3, r: 4, x0: 3 });
    expect(clampQft(12, 0, -4)).toEqual({ t: 10, r: 1, x0: 0 });
    expect(clampQft(Number.NaN, 2.4, 1.6)).toEqual({ t: 3, r: 2, x0: 1 });
  });

  it('combInput is the normalised comb with M teeth of height 1/M', () => {
    const p = combInput(6, 6, 2);
    const teeth = [...p].map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
    expect(teeth).toEqual([2, 8, 14, 20, 26, 32, 38, 44, 50, 56, 62]);
    close([...p].reduce((a, b) => a + b, 0), 1);
    close(p[2]!, 1 / 11);
  });

  it('the drawn output equals |DFT|² of the drawn input amplitudes (second route), for any offset', () => {
    for (const [t, r, x0] of [[6, 8, 0], [6, 6, 0], [6, 6, 5], [5, 7, 3], [7, 12, 11]] as const) {
      const amp = [...combInput(t, r, x0)].map(Math.sqrt);
      const direct = dftProbs(amp);
      const core = qftCombDistribution(t, r, x0);
      direct.forEach((v, y) => expect(Math.abs(v - core[y]!)).toBeLessThan(1e-9));
    }
  });

  it('idealPeaks, distanceToPeak (with wrap-around) and nearestPeak', () => {
    expect(idealPeaks(64, 8)).toEqual([0, 8, 16, 24, 32, 40, 48, 56]);
    close(idealPeaks(64, 6)[1]!, 64 / 6);
    close(distanceToPeak(11, 64, 6), 1 / 3);
    close(distanceToPeak(63, 64, 6), 1); // next to the k = 0 peak, around the circle
    close(distanceToPeak(4, 64, 8), 4);
    expect(nearestPeak(512, 1024, 6)).toEqual({ s: 3, pos: 512, num: 1, den: 2 });
    expect(nearestPeak(171, 1024, 6)).toMatchObject({ s: 1, num: 1, den: 6 });
    expect(nearestPeak(1023, 1024, 6)).toMatchObject({ s: 0, num: 0, den: 1 });
  });

  it('r | Q: exactly r peaks of height 1/r and all probability on them (t = 6, r = 8)', () => {
    const st = qftStats(6, 8, 0);
    expect(st).toMatchObject({ Q: 64, M: 8, spacing: 8, divides: true });
    close(st.tallest, 1 / 8);
    close(st.lowestPeak, 1 / 8);
    close(st.nearMass, 1);
    const p = qftCombDistribution(6, 8, 0);
    for (let y = 0; y < 64; y++) close(p[y]!, y % 8 === 0 ? 1 / 8 : 0);
  });

  it('r ∤ Q: peaks broaden (t = 6, r = 6) — the numbers quoted on the page', () => {
    const st = qftStats(6, 6, 0);
    expect(st).toMatchObject({ Q: 64, M: 11, divides: false });
    close(st.tallest, 11 / 64); // y = 0: M/Q
    expect(st.lowestPeak).toBeLessThan(1 / 6);
    expect(st.lowestPeak).toBeGreaterThan(0.1);
    expect(st.nearMass).toBeGreaterThan(0.85);
    expect(st.nearMass).toBeLessThan(1);
    close(massNearPeaks(qftCombDistribution(6, 6, 0), 6, 64), 1);
  });

  it('the offset x0 does not change P(y) when the tooth count stays the same', () => {
    const a = qftCombDistribution(6, 8, 0);
    const b = qftCombDistribution(6, 8, 5);
    a.forEach((v, y) => close(b[y]!, v));
  });
});

describe('topic 5 · Shor walkthrough logic', () => {
  it('parameter helpers', () => {
    expect(normalizeN(21)).toBe(21);
    expect(normalizeN(77)).toBe(15);
    expect(aChoices(15)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(normalizeA(15, 99)).toBe(14);
    expect(normalizeA(21, 0)).toBe(2);
    expect(defaultT(15)).toBe(8);
    expect(defaultT(21)).toBe(10);
    expect(2 ** defaultT(15)).toBeGreaterThanOrEqual(15 ** 2);
    expect(2 ** defaultT(21)).toBeGreaterThanOrEqual(21 ** 2);
    expect(effectiveT(15, 0)).toBe(8);
    expect(effectiveT(21, 5)).toBe(5);
    expect(effectiveT(21, 12)).toBe(10);
    expect(fCount(4)).toBe(13);
    expect(fCount(6)).toBe(13);
    expect(maxStep(15, 6)).toBe(0);
    expect(maxStep(15, 7)).toBe(LAST_STEP);
  });

  it('f(x) = a^x mod N repeats with the period r', () => {
    expect(fValues(7, 15, 9)).toEqual([1, 7, 4, 13, 1, 7, 4, 13, 1]);
    expect(fValues(2, 21, 13)).toEqual([1, 2, 4, 8, 16, 11, 1, 2, 4, 8, 16, 11, 1]);
    for (const N of [15, 21])
      for (const a of aChoices(N)) {
        const r = multiplicativeOrder(a, N);
        if (r === null) continue;
        const f = fValues(a, N, fCount(r));
        f.forEach((v, x) => expect(v === 1).toBe(x % r === 0));
      }
  });

  it('golden: N = 15, a = 7 → r = 4, factors 3 and 5, outcomes 0, 1/4, 1/2, 3/4 each 1/4', () => {
    expect(multiplicativeOrder(7, 15)).toBe(4);
    expect(finish(15, 7)).toEqual({ kind: 'success', r: 4, power: 49, half: 4, gcds: [3, 5] });
    const t = defaultT(15);
    const p = orderFindingDistribution(t, 4);
    for (let y = 0; y < 256; y++) close(p[y]!, y % 64 === 0 ? 0.25 : 0);
    expect(orderFromMeasurement(64, t, 7, 15)).toMatchObject({ s: 1, rGuess: 4, valid: true });
    expect(orderFromMeasurement(192, t, 7, 15)).toMatchObject({ s: 3, rGuess: 4, valid: true });
    expect(orderFromMeasurement(128, t, 7, 15)).toMatchObject({ s: 1, rGuess: 2, valid: false });
    expect(modPow(7, 2, 15)).toBe(4);
    const run = runOutcomeProbabilities(t, 7, 15);
    close(run.exact, 0.5);
    close(run.zero, 0.25);
    close(run.divisor, 0.25);
    close(run.multiple + run.unrelated, 0);
  });

  it('golden: N = 15, a = 14 → r = 2 but 14 ≡ −1 (mod 15): fails', () => {
    expect(multiplicativeOrder(14, 15)).toBe(2);
    expect(shorClassical(15, 14)).toEqual({ kind: 'minus-one', r: 2 });
    expect(finish(15, 14)).toEqual({ kind: 'minus-one', r: 2, power: 14, half: 14, gcds: [1, 15] });
    expect(gcd(14 - 1, 15)).toBe(1);
    expect(gcd(14 + 1, 15)).toBe(15);
  });

  it('golden: N = 21, a = 2 → r = 6, factors 7 and 3; y = 171 gives 6, y = 512 gives the divisor 2', () => {
    expect(multiplicativeOrder(2, 21)).toBe(6);
    expect(finish(21, 2)).toEqual({ kind: 'success', r: 6, power: 8, half: 8, gcds: [7, 3] });
    const g171 = orderFromMeasurement(171, 10, 2, 21);
    expect(g171).toMatchObject({ s: 1, rGuess: 6, valid: true });
    expect(g171.convergents.map((c) => `${c.num}/${c.den}`)).toEqual(['0/1', '1/5', '1/6', '85/509', '171/1024']);
    expect(classifyGuess(g171, 6)).toBe('exact');
    const g512 = orderFromMeasurement(512, 10, 2, 21);
    expect(g512).toMatchObject({ s: 1, rGuess: 2, valid: false });
    expect(modPow(2, 2, 21)).not.toBe(1);
    expect(classifyGuess(g512, 6)).toBe('divisor');
    expect(classifyGuess(orderFromMeasurement(0, 10, 2, 21), 6)).toBe('zero');
    expect(classifyGuess(orderFromMeasurement(341, 10, 2, 21), 6)).toBe('divisor'); // 1/3
  });

  it('finish covers every kind and its numbers are consistent', () => {
    expect(finish(15, 6)).toEqual({ kind: 'gcd-shortcut', factor: 3, cofactor: 5 });
    expect(finish(21, 4)).toEqual({ kind: 'odd-order', r: 3 });
    expect(finish(21, 5)).toEqual({ kind: 'minus-one', r: 6, power: 125, half: 20, gcds: [1, 21] });
    for (const N of [15, 21])
      for (const a of aChoices(N)) {
        const f = finish(N, a);
        if (f.kind === 'success' || f.kind === 'minus-one') {
          expect(f.power % N).toBe(f.half);
          expect(f.gcds).toEqual([gcd(f.half - 1, N), gcd(f.half + 1, N)]);
          if (f.kind === 'success') expect(f.gcds[0] * f.gcds[1]).toBe(N);
        }
      }
  });

  it('overview: how common each verdict is', () => {
    expect(verdictCounts(15)).toEqual({ 'gcd-shortcut': 6, 'odd-order': 0, 'minus-one': 1, success: 6 });
    const c21 = verdictCounts(21);
    expect(c21['gcd-shortcut'] + c21['odd-order'] + c21['minus-one'] + c21.success).toBe(19);
    expect(c21).toEqual({ 'gcd-shortcut': 8, 'odd-order': 2, 'minus-one': 3, success: 6 });
    expect(overview(15).find((o) => o.a === 7)?.verdict.kind).toBe('success');
  });

  it('single-run probabilities add up to 1 and match the page (N = 21, a = 2, t = 10)', () => {
    for (const [N, a, t] of [[15, 7, 8], [15, 2, 5], [21, 2, 10], [21, 2, 4], [21, 5, 10], [21, 4, 10]] as const) {
      const run = runOutcomeProbabilities(t, a, N);
      close(run.zero + run.exact + run.multiple + run.divisor + run.unrelated, 1);
    }
    const run = runOutcomeProbabilities(10, 2, 21);
    expect(run.exact).toBeGreaterThan(0.3);
    expect(run.exact).toBeLessThan(1 / 3);
    close(run.zero, orderFindingDistribution(10, 6)[0]!);
    expect(() => runOutcomeProbabilities(8, 6, 15)).toThrow();
  });

  it('classifyGuess: a proper multiple of r that passes the check is not the order', () => {
    expect(classifyGuess({ y: 5, Q: 16, convergents: [], s: 1, rGuess: 4, valid: true }, 2)).toBe('multiple');
    expect(classifyGuess({ y: 5, Q: 16, convergents: [], s: 1, rGuess: 5, valid: false }, 6)).toBe('unrelated');
  });

  it('drawOutcome is deterministic per (seed, draw) and only returns possible outcomes', () => {
    const p = orderFindingDistribution(8, 4);
    const seen = new Set<number>();
    for (let d = 1; d <= 60; d++) {
      const y = drawOutcome(p, 1, d);
      expect(drawOutcome(p, 1, d)).toBe(y);
      expect(y % 64).toBe(0);
      seen.add(y);
    }
    expect([...seen].sort((x, y) => x - y)).toEqual([0, 64, 128, 192]);
  });

  it('the outcomes quoted in the page tasks (seed 1): 128 then 64 for N = 15, a = 7; 512 then 171 for N = 21, a = 2', () => {
    const p15 = orderFindingDistribution(defaultT(15), 4);
    expect([drawOutcome(p15, 1, 1), drawOutcome(p15, 1, 2)]).toEqual([128, 64]);
    const p21 = orderFindingDistribution(defaultT(21), 6);
    expect([drawOutcome(p21, 1, 1), drawOutcome(p21, 1, 2)]).toEqual([512, 171]);
    expect(runOutcomeProbabilities(10, 2, 21).exact).toBeCloseTo(0.327, 3);
    expect(runOutcomeProbabilities(5, 2, 21).exact).toBe(0);
    expect(massNearPeaks(p21, 6)).toBeCloseTo(0.903, 3);
    expect(qftStats(6, 6, 0).nearMass).toBeCloseTo(0.908, 3);
    expect(qftStats(10, 6, 0).nearMass).toBeCloseTo(0.903, 3);
    expect(qftStats(6, 6, 0).lowestPeak).toBeCloseTo(0.115, 3);
    expect(qftStats(6, 16, 0)).toMatchObject({ M: 4, spacing: 4, divides: true });
  });

  it('snapToPeak picks the tallest bar near the click', () => {
    const p = orderFindingDistribution(10, 6);
    expect(snapToPeak(p, 165, 12)).toBe(171);
    expect(snapToPeak(p, 171, 0)).toBe(171);
    expect(snapToPeak(p, 2000, 3)).toBe(1023);
  });
});

/** Fast assertion for the exhaustive loops (tens of thousands of cases): throws with the case in the message. */
function must(cond: boolean, what: string, ctx: string): void {
  if (!cond) throw new Error(`${what} — ${ctx}`);
}

/** Every base for which the walkthrough goes past step 0, for both N. */
const COPRIME: ReadonlyArray<readonly [number, number]> = [15, 21].flatMap((N) => aChoices(N).filter((a) => orderOf(a, N) !== null).map((a) => [N, a] as const));
const ALL_T = Array.from({ length: SHOR_T_MAX - SHOR_T_MIN + 1 }, (_, i) => SHOR_T_MIN + i);

const bruteCache = new Map<string, number[]>();
function bruteP(t: number, a: number, N: number): number[] {
  const key = `${t},${a},${N}`;
  let p = bruteCache.get(key);
  if (!p) {
    p = bruteOrderFinding(t, a, N);
    bruteCache.set(key, p);
  }
  return p;
}

/** The kind of explanation an outcome must get, decided from the brute-force facts alone. */
function kindFromFacts(y: number, f: Facts): OutcomeKind {
  if (y === 0) return 'zero';
  if (f.relation === 'exact' || f.relation === 'multiple') return f.relation;
  if (f.peak === null) return 'off';
  return f.chosen.num === f.reduced!.num && f.chosen.den === f.reduced!.den ? 'shared' : 'coarse';
}

describe('topic 5 · chart helpers', () => {
  it('stemAxis: round ticks that never exceed the data, 12 % headroom, fixed top when yMax is given', () => {
    // a probability of 1 (r = 1): ticks 0, 0.5, 1 and nothing above 1
    expect(stemAxis(qftCombDistribution(3, 1, 0), 1)).toMatchObject({ ticks: [0, 0.5, 1] });
    close(stemAxis(qftCombDistribution(3, 1, 0), 1).hi, 1.12);
    // four bars of 1/4
    expect(stemAxis(orderFindingDistribution(8, 4), 0.25).ticks).toEqual([0, 0.1, 0.2]);
    // f(x) chart: the axis ends at N
    expect(stemAxis([1, 7, 4, 13], undefined, 15)).toMatchObject({ hi: 15, ticks: [0, 5, 10, 15], digits: 0 });
    expect(stemAxis([1, 2, 4, 8, 16, 11], undefined, 21)).toMatchObject({ hi: 21, ticks: [0, 10, 20] });
    // no data, or nothing positive: a unit axis instead of NaN
    expect(stemAxis([], undefined).hi).toBeCloseTo(1.12, 12);
    expect(stemAxis([Number.NaN, 0], undefined).hi).toBeCloseTo(1.12, 12);
    for (const [t, r] of [[6, 6], [10, 512], [10, 7], [3, 4]] as const) {
      const p = qftCombDistribution(t, r, 0);
      const top = Math.max(...p, 1 / r);
      const axis = stemAxis(p, 1 / r);
      for (const tick of axis.ticks) expect(tick).toBeLessThanOrEqual(top * (1 + 1e-9));
      expect(axis.ticks.length).toBeGreaterThanOrEqual(3);
      expect(axis.hi).toBeGreaterThan(top);
    }
  });

  it('tallestBars lists the most probable outcomes, tallest first, and leaves out impossible ones', () => {
    expect(tallestBars(orderFindingDistribution(8, 4), 6).map((b) => b.y)).toEqual([0, 64, 128, 192]);
    const leak = tallestBars(qftCombDistribution(6, 6, 0), 6);
    expect(leak.map((b) => b.y).sort((u, v) => u - v)).toEqual([0, 11, 21, 32, 43, 53]);
    expect(leak.slice(0, 2).map((b) => b.y).sort((u, v) => u - v)).toEqual([0, 32]);
    for (let i = 1; i < leak.length; i++) expect(leak[i]!.p).toBeLessThanOrEqual(leak[i - 1]!.p);
    expect(tallestBars([0, 0, 0], 3)).toEqual([]);
  });
});

describe('topic 5 · URL state is validated before use', () => {
  const base = { N: 15, a: 7, tp: 0, y: -1, step: 0, seed: 1, draw: 0 };

  it('normalizeMode accepts only the two tabs', () => {
    expect(normalizeMode('shor')).toBe('shor');
    expect(normalizeMode('qft')).toBe('qft');
    for (const junk of ['', 'SHOR', 'grover', '<script>']) expect(normalizeMode(junk)).toBe('qft');
  });

  it('shorParams: defaults, and every value clamped or replaced', () => {
    expect(shorParams(base)).toEqual({ N: 15, a: 7, r: 4, t: 8, Q: 256, lastStep: 5, step: 0, y: -1, seed: 1, draw: 0 });
    expect(shorParams({ N: 7, a: 1e9, tp: 99, y: 1e9, step: 99, seed: -5, draw: -3 })).toEqual({ N: 15, a: 14, r: 2, t: 8, Q: 256, lastStep: 5, step: 5, y: -1, seed: 0, draw: 0 });
    expect(shorParams({ N: 21, a: 2.4, tp: 5, y: 31, step: 2.6, seed: 2 ** 40, draw: 1e12 })).toEqual({
      N: 21, a: 2, r: 6, t: 5, Q: 32, lastStep: 5, step: 3, y: 31, seed: SEED_MAX, draw: DRAW_MAX,
    });
    // y must be a whole number inside the register
    for (const y of [32, 2.5, -7, Number.NaN, Infinity]) expect(shorParams({ ...base, N: 21, a: 2, tp: 5, y }).y).toBe(-1);
    expect(shorParams({ ...base, y: 255 }).y).toBe(255);
    expect(shorParams({ ...base, y: 256 }).y).toBe(-1);
    // gcd(a, N) > 1: no order, no outcome, the walkthrough stays at step 0
    expect(shorParams({ ...base, a: 6, step: 4, y: 10 })).toMatchObject({ r: 0, lastStep: 0, step: 0, y: -1 });
    // N = 21 with the default a = 7 (a hand-typed link) is a gcd shortcut
    expect(shorParams({ ...base, N: 21 })).toMatchObject({ N: 21, a: 7, r: 0, t: 10, lastStep: 0 });
  });

  it('shorParams: not-a-number and infinite values never get through', () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      const p = shorParams({ N: bad, a: bad, tp: bad, y: bad, step: bad, seed: bad, draw: bad });
      expect(p.N).toBe(15);
      expect(p.a).toBeGreaterThanOrEqual(2);
      expect(p.a).toBeLessThanOrEqual(14);
      expect(p.t).toBe(8);
      expect(p.y).toBe(-1);
      expect(Number.isInteger(p.step) && p.step >= 0 && p.step <= p.lastStep).toBe(true);
      expect(Number.isInteger(p.seed) && p.seed >= 0 && p.seed <= SEED_MAX).toBe(true);
      expect(Number.isInteger(p.draw) && p.draw >= 0 && p.draw <= DRAW_MAX).toBe(true);
    }
  });

  it('whatever the URL holds, a measurement can be drawn and is a valid outcome', () => {
    for (const seed of [0, 1, -5, 0.7, 2 ** 32 - 1, 2 ** 40, 1e305, Number.NaN])
      for (const draw of [0, 5, -3, 1e12, 2.5]) {
        const p = shorParams({ ...base, seed, draw });
        const dist = orderFindingDistribution(p.t, p.r);
        const y = drawOutcome(dist, p.seed, Math.min(DRAW_MAX, p.draw + 1));
        expect(y % 64).toBe(0);
        expect(Number.isSafeInteger(p.seed * 7919 + DRAW_MAX)).toBe(true);
      }
  });

  it('parseOutcome: the y field', () => {
    expect(parseOutcome('', 256)).toBe(-1);
    expect(parseOutcome('   ', 256)).toBe(-1);
    expect(parseOutcome('abc', 256)).toBe(-1);
    expect(parseOutcome('12', 256)).toBe(12);
    expect(parseOutcome('12.6', 256)).toBe(13);
    expect(parseOutcome('-3', 256)).toBe(0);
    expect(parseOutcome('99999', 256)).toBe(255);
    expect(parseOutcome('1e2', 256)).toBe(100);
  });

  it('nextAction: → measures at steps 3 and 4 while there is no outcome, otherwise it advances', () => {
    expect(nextAction(3, false, 5)).toBe('measure');
    expect(nextAction(4, false, 5)).toBe('measure');
    expect(nextAction(3, true, 5)).toBe('advance');
    expect(nextAction(4, true, 5)).toBe('advance');
    for (const step of [0, 1, 2]) expect(nextAction(step, false, 5)).toBe('advance');
    expect(nextAction(5, true, 5)).toBe('none');
    expect(nextAction(5, false, 5)).toBe('none');
    expect(nextAction(0, false, 0)).toBe('none'); // gcd shortcut: the walkthrough ends at step 0
  });

  it('guaranteedT is the smallest t with 2^t ≥ N², and the default register is at least that large', () => {
    expect(guaranteedT(15)).toBe(8);
    expect(guaranteedT(21)).toBe(9);
    for (const N of [15, 21]) {
      expect(2 ** guaranteedT(N)).toBeGreaterThanOrEqual(N * N);
      expect(2 ** (guaranteedT(N) - 1)).toBeLessThan(N * N);
      expect(defaultT(N)).toBeGreaterThanOrEqual(guaranteedT(N));
    }
  });

  it('isDrawnOutcome tells a measured y from a typed one', () => {
    const p15 = orderFindingDistribution(8, 4);
    expect(isDrawnOutcome(p15, 1, 1, 128)).toBe(true);
    expect(isDrawnOutcome(p15, 1, 2, 64)).toBe(true);
    expect(isDrawnOutcome(p15, 1, 1, 64)).toBe(false);
    expect(isDrawnOutcome(p15, 1, 0, 128)).toBe(false); // nothing measured yet
    expect(isDrawnOutcome(p15, 1, 1, -1)).toBe(false);
    expect(isDrawnOutcome(p15, 2, 1, drawOutcome(p15, 2, 1))).toBe(true);
  });

  it('probabilityText: four decimals, scientific below 0.0001, and a plain 0 for an impossible outcome', () => {
    expect(probabilityText(0.25, true)).toBe('0.2500');
    expect(probabilityText(0.0001, true)).toBe('0.0001');
    expect(probabilityText(9e-5, true)).toBe('9.0×10⁻⁵');
    expect(probabilityText(1.27e-6, true)).toBe('1.3×10⁻⁶');
    expect(probabilityText(3e-33, false)).toBe('0');
  });

  it('isOnPeak and isPossibleOutcome', () => {
    expect(isOnPeak(171, 1024, 6)).toBe(true); // ideal 170.67
    expect(isOnPeak(170, 1024, 6)).toBe(false);
    expect(isOnPeak(512, 1024, 6)).toBe(true);
    expect(isOnPeak(0, 1024, 6)).toBe(true);
    expect(isOnPeak(1023, 1024, 6)).toBe(false); // next to the wrap-around image of s = 0, but y = 0 is the nearest integer
    expect(isOnPeak(5, 32, 6)).toBe(true); // ideal 5.33
    expect(isPossibleOutcome(64, 256, 4)).toBe(true);
    expect(isPossibleOutcome(43, 256, 4)).toBe(false);
    expect(isPossibleOutcome(1, 1024, 6)).toBe(true); // r ∤ Q: every y has a non-zero probability
  });
});

describe('topic 5 · second route: Fourier sum of the two-register state (no closed form)', () => {
  it('orderFindingDistribution equals the brute-force distribution for every N, a and t, with r | Q and r ∤ Q', () => {
    let leaky = 0;
    for (const [N, a] of COPRIME) {
      const r = orderOf(a, N)!;
      expect(multiplicativeOrder(a, N)).toBe(r);
      for (const t of ALL_T) {
        const Q = 2 ** t;
        const direct = bruteP(t, a, N);
        const closed = orderFindingDistribution(t, r);
        let total = 0;
        for (let y = 0; y < Q; y++) {
          must(Math.abs(direct[y]! - closed[y]!) < 1e-9, `P(${y}): ${direct[y]} vs ${closed[y]}`, `N=${N} a=${a} t=${t}`);
          must(isPossibleOutcome(y, Q, r) === direct[y]! > 1e-12, `possible(${y})`, `N=${N} a=${a} t=${t}`);
          total += direct[y]!;
        }
        close(total, 1);
        if (Q % r !== 0) leaky++;
      }
    }
    expect(leaky).toBe(8 * ALL_T.length); // the 8 bases of N = 21 with r = 3 or 6
  });

  it('N = 21, a = 2, t = 10 (r ∤ Q): the numbers the page quotes, taken from the brute-force route', () => {
    const p = bruteP(10, 2, 21);
    // unequal mixture weights: the two integer peaks hold M² terms, 174764/2^20, not exactly 1/6
    close(p[0]!, 174764 / 1048576);
    close(p[512]!, 174764 / 1048576);
    expect(Math.abs(p[0]! - 1 / 6)).toBeLessThan(2e-6);
    for (const y of [1, 511, 513, 1023]) expect(p[y]!).toBeLessThan(2e-6); // these two peaks do not visibly leak
    // the four peaks at non-integer positions leak
    for (const y of [171, 341, 683, 853]) expect(fx(p[y]!, 4)).toBe('0.1140');
    for (const y of [170, 342, 682, 854]) expect(fx(p[y]!, 4)).toBe('0.0285');
    for (const y of [172, 340, 684, 852]) expect(fx(p[y]!, 4)).toBe('0.0071');
    let near = 0;
    for (let y = 0; y < 1024; y++) for (let s = 0; s <= 6; s++) if (Math.abs(y - (s * 1024) / 6) <= 1) near += p[y]!;
    expect(pct(near, 1)).toBe('90.3%');
    close(near, massNearPeaks(orderFindingDistribution(10, 6), 6));
  });

  it('the comb spectrum equals the brute-force Fourier sum for every t ≤ 7, r and x0, and at t = 10', () => {
    const check = (t: number, r: number, x0: number): void => {
      const direct = bruteComb(t, r, x0);
      const closed = qftCombDistribution(t, r, x0);
      for (let y = 0; y < direct.length; y++) must(Math.abs(direct[y]! - closed[y]!) < 1e-9, `P(${y})`, `t=${t} r=${r} x0=${x0}`);
    };
    for (let t = QFT_T_MIN; t <= 7; t++) for (let r = 1; r <= 2 ** (t - 1); r++) for (let x0 = 0; x0 < r; x0++) check(t, r, x0);
    for (const [r, x0] of [[6, 0], [6, 5], [8, 3], [512, 511], [7, 0]] as const) check(QFT_T_MAX, r, x0);
  });

  it('readouts of the QFT explorer hold for every setting (t ≤ 8): tallest bar M/Q; r | Q gives r bars of 1/r', () => {
    for (let t = QFT_T_MIN; t <= 8; t++) {
      const Q = 2 ** t;
      for (let r = 1; r <= Q / 2; r++)
        for (let x0 = 0; x0 < r; x0++) {
          const st = qftStats(t, r, x0);
          const ctx = `t=${t} r=${r} x0=${x0}`;
          let teeth = 0;
          for (let x = x0; x < Q; x += r) teeth++;
          must(st.M === teeth, 'M', ctx);
          must(Math.abs(st.tallest - teeth / Q) < 1e-12, 'tallest = M/Q', ctx);
          must(st.divides === (Q % r === 0), 'divides', ctx);
          must(st.nearMass <= 1 + 1e-9 && st.lowestPeak <= st.tallest + 1e-12, 'bounds', ctx);
          if (st.divides) {
            const p = qftCombDistribution(t, r, x0);
            for (let y = 0; y < Q; y++) must(Math.abs(p[y]! - (y % (Q / r) === 0 ? 1 / r : 0)) < 1e-9, `P(${y})`, ctx);
            must(Math.abs(st.lowestPeak - 1 / r) < 1e-9 && Math.abs(st.nearMass - 1) < 1e-9, 'r | Q readouts', ctx);
          } else must(st.lowestPeak < st.tallest, 'a leaking peak is lower than the bar at y = 0', ctx);
        }
    }
  });

  it('the offset enters only through the tooth count: same M, same P(y); different M, different P(y)', () => {
    const a = qftCombDistribution(6, 6, 0); // M = 11
    for (const x0 of [1, 2, 3]) qftCombDistribution(6, 6, x0).forEach((v, y) => close(v, a[y]!));
    const b = qftCombDistribution(6, 6, 4); // M = 10
    expect(qftStats(6, 6, 4).M).toBe(10);
    expect(Math.abs(b[0]! - a[0]!)).toBeGreaterThan(0.01);
    qftCombDistribution(6, 6, 5).forEach((v, y) => close(v, b[y]!));
  });
});

describe('topic 5 · the gate count in the math details', () => {
  it('the QFT circuit has t(t+1)/2 gates (H and controlled phase) plus ⌊t/2⌋ swaps', () => {
    for (let t = 1; t <= 10; t++) {
      const ops = qftOps(Array.from({ length: t }, (_, i) => i));
      const count = (name: string): number => ops.filter((o) => o.name === name).length;
      expect(count('h') + count('cp')).toBe((t * (t + 1)) / 2);
      expect(count('h')).toBe(t);
      expect(count('swap')).toBe(Math.floor(t / 2));
      expect(ops.length).toBe((t * (t + 1)) / 2 + Math.floor(t / 2));
    }
  });
});

describe('topic 5 · every reachable (N, a, t, y) of the continued-fraction step', () => {
  it('explainOutcome agrees with the brute-force facts, and each kind of message is true', () => {
    const seen: Record<OutcomeKind, number> = { zero: 0, exact: 0, multiple: 0, shared: 0, coarse: 0, off: 0 };
    const uses = { 'odd-guess': 0, 'even-ratio': 0, 'odd-ratio': 0 };
    let cases = 0;
    for (const [N, a] of COPRIME)
      for (const t of ALL_T) {
        const Q = 2 ** t;
        for (let y = 0; y < Q; y++) {
          const ctx = `N=${N} a=${a} t=${t} y=${y}`;
          const f = bruteFacts(y, t, a, N);
          const rep = explainOutcome(y, t, a, N);
          const r = f.r;
          const rg = f.chosen.den;
          cases++;

          // what the table shows and which row is highlighted
          must(rep.guess.convergents.length === f.table.length, 'table length', ctx);
          rep.guess.convergents.forEach((c, i) => must(c.num === f.table[i]!.num && c.den === f.table[i]!.den, `row ${i}`, ctx));
          must(rep.chosenRow === f.row && rep.guess.s === f.chosen.num && rep.guess.rGuess === rg, 'chosen convergent', ctx);
          must(f.table.every((c, i) => (i <= f.row ? c.den < N : c.den >= N)), 'the chosen row is the last one with denominator < N', ctx);
          must(rep.check === f.check, 'a^r′ mod N', ctx);
          must(rep.guess.valid === (y !== 0 && f.check === 1), 'valid ⇔ the check passes', ctx);
          must(rep.guess.isOrder === (f.relation === 'exact'), 'isOrder ⇔ r′ = r', ctx);
          must(classifyGuess(rep.guess, r) === (y === 0 ? 'zero' : f.relation), 'classifyGuess', ctx);

          // is y the integer nearest to an ideal position?
          let peaks = 0;
          for (let s = 0; s < r; s++) {
            if (2 * Math.abs(y * r - s * Q) <= r) peaks++;
            must(2 * Math.abs(y * r - s * Q) !== r, 'no tie between two integers', ctx);
          }
          must(peaks <= 1, 'at most one peak', ctx);
          must(rep.onPeak === (f.peak !== null) && isOnPeak(y, Q, r) === rep.onPeak, 'onPeak', ctx);
          if (f.peak !== null) {
            must(rep.peak.s === f.peak && rep.peak.num === f.reduced!.num && rep.peak.den === f.reduced!.den, 'peak fraction', ctx);
            must(rep.peakRow === f.reducedRow, 'row of the peak fraction', ctx);
            must(Math.abs(rep.peak.pos - (f.peak * Q) / r) < 1e-9, 'peak position', ctx);
          }
          // the guarantee the page states: Q ≥ N² and y nearest to s·Q/r ⇒ the rule returns s/r in lowest terms
          if (Q >= N * N && f.peak !== null) {
            must(f.chosen.num === f.reduced!.num && rg === f.reduced!.den, 'guarantee for Q ≥ N²', ctx);
            must(rg === r / gcdOf(f.peak, r), 'r′ = r/gcd(s, r) on a peak', ctx);
          }

          // the kind, and what its text claims
          const kind = kindFromFacts(y, f);
          must(rep.kind === kind, `kind ${rep.kind}, expected ${kind}`, ctx);
          must((rep.multiple !== null) === (kind === 'multiple'), 'multiple details only for multiples', ctx);
          seen[kind]++;
          if (kind === 'zero') {
            must(f.chosen.num === 0 && rg === 1 && f.check === a && a !== 1, 'y = 0 gives 0/1 and fails the check', ctx);
          } else if (kind === 'exact') {
            must(rg === r && f.check === 1, 'r′ = r passes the check', ctx);
          } else if (kind === 'multiple') {
            const use = rep.multiple!;
            const m = rg / r;
            must(Number.isInteger(m) && m >= 2 && f.check === 1 && use.m === m, 'a proper multiple passes the check', ctx);
            uses[use.kind]++;
            if (rg % 2 === 1) {
              must(use.kind === 'odd-guess' && r % 2 === 1, 'odd r′ comes from an odd r', ctx);
            } else {
              const half = powMod(a, rg / 2, N);
              must(use.kind !== 'odd-guess' && use.half === half, 'a^(r′/2)', ctx);
              if (use.kind !== 'odd-guess') must(use.gcds[0] === gcdOf(half - 1, N) && use.gcds[1] === gcdOf(half + 1, N), 'gcds', ctx);
              if (m % 2 === 0) {
                must(use.kind === 'even-ratio' && half === 1 && gcdOf(half - 1, N) === N && gcdOf(half + 1, N) === 1, 'even ratio: trivial factors only', ctx);
              } else {
                must(use.kind === 'odd-ratio' && r % 2 === 0 && half === powMod(a, r / 2, N), 'odd ratio: a^(r′/2) ≡ a^(r/2)', ctx);
                // same outcome as with the true r: the factors come out exactly when this a is a successful one
                const g1 = gcdOf(half - 1, N);
                const g2 = gcdOf(half + 1, N);
                const works = g1 > 1 && g1 < N && g2 > 1 && g2 < N && g1 * g2 === N;
                must(works === (shorClassical(N, a).kind === 'success'), 'factors come out ⇔ the true r works', ctx);
              }
            }
          } else if (kind === 'shared') {
            must(f.peak! > 0 && gcdOf(f.peak!, r) > 1, 's and r share a factor', ctx);
            must(rg < r && r % rg === 0 && f.check !== 1, 'r′ is a proper divisor of r and fails the check', ctx);
          } else if (kind === 'coarse') {
            must(Q < N * N, 'the wrong convergent on a peak needs Q < N²', ctx);
            must(f.check !== 1, 'the check fails', ctx);
          } else {
            must(f.peak === null && f.check !== 1, 'off-peak outcomes that reach this text fail the check', ctx);
          }
        }
      }
    expect(cases).toBe(COPRIME.length * (2 ** (SHOR_T_MAX + 1) - 2 ** SHOR_T_MIN));
    for (const k of Object.keys(seen) as OutcomeKind[]) expect(seen[k], k).toBeGreaterThan(0);
    for (const k of Object.keys(uses) as Array<keyof typeof uses>) expect(uses[k], k).toBeGreaterThan(0);
  });

  it('examples: on-peak but too coarse, and the three ways a multiple behaves', () => {
    // N = 21, a = 2, t = 5: y = 5 is the integer nearest to 5.33 (s = 1), yet the rule picks 2/13
    const coarse = explainOutcome(5, 5, 2, 21);
    expect(coarse).toMatchObject({ kind: 'coarse', onPeak: true, check: 2, peakRow: 1, chosenRow: 2 });
    expect(coarse.guess.convergents.map((c) => `${c.num}/${c.den}`)).toEqual(['0/1', '1/6', '2/13', '5/32']);
    expect(coarse.peak).toMatchObject({ s: 1, num: 1, den: 6 });
    expect(explainOutcome(27, 5, 2, 21)).toMatchObject({ kind: 'coarse', guess: { s: 11, rGuess: 13 } });
    // t = 3: the peak fraction 1/6 is not even a convergent of 1/8
    expect(explainOutcome(1, 3, 2, 21)).toMatchObject({ kind: 'coarse', peakRow: -1, guess: { s: 1, rGuess: 8 } });
    // r′ = 18 = 3r: 2^9 ≡ 8, the factors 7 and 3 still come out
    expect(explainOutcome(56, 10, 2, 21)).toMatchObject({ kind: 'multiple', check: 1, multiple: { kind: 'odd-ratio', m: 3, half: 8, gcds: [7, 3] } });
    // r′ = 12 = 2r: 2^6 ≡ 1, trivial factors only
    expect(explainOutcome(82, 10, 2, 21)).toMatchObject({ kind: 'multiple', multiple: { kind: 'even-ratio', m: 2, half: 1, gcds: [21, 1] } });
    // an odd multiple of an even r does NOT rescue a base whose a^(r/2) ≡ −1
    expect(explainOutcome(11, 6, 14, 15)).toMatchObject({ kind: 'multiple', multiple: { kind: 'odd-ratio', m: 3, half: 14, gcds: [1, 15] } });
    // r = 3 is odd and so is r′ = 9
    expect(explainOutcome(7, 5, 4, 21)).toMatchObject({ kind: 'multiple', multiple: { kind: 'odd-guess', m: 3 } });
    // a typed outcome that cannot occur (r | Q)
    expect(explainOutcome(43, 8, 7, 15)).toMatchObject({ kind: 'off', possible: false, guess: { s: 1, rGuess: 6 }, check: 4 });
    expect(explainOutcome(43, 8, 4, 15)).toMatchObject({ kind: 'multiple', possible: false, multiple: { kind: 'odd-ratio', m: 3, half: 4, gcds: [3, 5] } });
    expect(() => explainOutcome(3, 8, 6, 15)).toThrow();
  });

  it('single-run probabilities: the four rows shown add up to 1 and follow from the brute-force distribution', () => {
    for (const [N, a] of COPRIME)
      for (const t of ALL_T) {
        const p = bruteP(t, a, N);
        const want = { zero: 0, exact: 0, multiple: 0, divisor: 0, unrelated: 0 };
        for (let y = 0; y < p.length; y++) want[y === 0 ? 'zero' : bruteFacts(y, t, a, N).relation] += p[y]!;
        const run = runOutcomeProbabilities(t, a, N);
        for (const k of Object.keys(want) as Array<keyof typeof want>) must(Math.abs(run[k] - want[k]) < 1e-9, k, `N=${N} a=${a} t=${t}`);
        close(run.zero + run.exact + run.divisor + run.multiple + run.unrelated, 1);
      }
    // the figures quoted in the tasks
    expect(pct(runOutcomeProbabilities(8, 7, 15).exact, 1)).toBe('50.0%');
    expect(pct(runOutcomeProbabilities(10, 2, 21).exact, 1)).toBe('32.7%');
    expect(pct(runOutcomeProbabilities(5, 2, 21).exact, 1)).toBe('0.0%');
  });
});

describe('topic 5 · classical finish for every base', () => {
  it('finish agrees with brute force: odd r, a^(r/2) ≡ −1, or two factors whose product is N', () => {
    for (const N of [15, 21])
      for (const a of aChoices(N)) {
        const r = orderOf(a, N);
        const fin = finish(N, a);
        const ctx = `N=${N} a=${a}`;
        if (r === null) {
          const g = gcdOf(a, N);
          must(fin.kind === 'gcd-shortcut' && g > 1 && fin.factor === g && fin.cofactor * g === N, 'gcd shortcut', ctx);
          must(maxStep(N, a) === 0, 'walkthrough ends at step 0', ctx);
          continue;
        }
        must(maxStep(N, a) === LAST_STEP, 'full walkthrough', ctx);
        if (r % 2 === 1) {
          must(fin.kind === 'odd-order' && fin.r === r, 'odd order', ctx);
          continue;
        }
        const half = powMod(a, r / 2, N);
        must(fin.kind === 'minus-one' || fin.kind === 'success', 'even order', ctx);
        if (fin.kind !== 'minus-one' && fin.kind !== 'success') continue;
        must(fin.r === r && fin.half === half && fin.power === a ** (r / 2) && fin.power % N === half, 'a^(r/2)', ctx);
        must(fin.gcds[0] === gcdOf(half - 1, N) && fin.gcds[1] === gcdOf(half + 1, N), 'gcds', ctx);
        if (half === N - 1) must(fin.kind === 'minus-one' && fin.gcds[0] === 1 && fin.gcds[1] === N, 'a^(r/2) ≡ −1: only 1 and N', ctx);
        else must(fin.kind === 'success' && fin.gcds[0] > 1 && fin.gcds[1] > 1 && fin.gcds[0] * fin.gcds[1] === N, 'two non-trivial factors', ctx);
      }
  });
});
