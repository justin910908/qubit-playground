import { describe, expect, it } from 'vitest';
import { CHSH_QUANTUM_BOUND, chshS, correlationXZ, makeRng, purity, reducedDensity, runCircuit, sampleCounts } from '../../core';
import { deg, fx } from '../../platform/ui/format';
import { decodeState, encodeState } from '../../platform/urlstate';
import {
  ANGLE_STEP, CLAIM_SIGMAS, DEFAULTS, OPTIMAL, PAIR_SEED_MAX, type PairRow, type Placement, SHOT_OPTIONS, checkedCounts, chshFromE,
  chshPlacements, chshRows, clampAngle, clampPairSeed, clampShotOption, clampStep, correlation, correlationOf, direction, errorText, estimateE,
  exceedsClassical, fxBeside, isEntangled, jointPM, jointZ, localModelExists, marginalsPM, maxChshInPlane, optimalAngles, pairSeeds, prepOps,
  prepare, reducedInfo, sText, sampleVerdict, sanitizeState, sigmasAboveClassical, sigmasText, snapAngle, spreadAngles, stdErrE, stdErrS,
  strongestPlacement, swapAngles, swapForPlacement, visibleTerms,
} from './logic';
import presets from './presets';

const H = Math.PI / 2;
const Q = Math.PI / 4;
const R = Math.SQRT1_2;
/** Relative tolerance 1e-6 (absolute for expected values near zero). */
const close = (got: number, want: number): void => expect(Math.abs(got - want)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(want)));
const S = (step: 0 | 1 | 2, alpha: number, a: number, a2: number, b: number, b2: number): number =>
  chshFromE(chshRows(prepare(step, alpha), a, a2, b, b2).map((r) => r.E));

describe('topic 3 · golden cases', () => {
  it('H + CNOT gives (|00⟩ + |11⟩)/√2, and ry(π/2) + CNOT gives the same state', () => {
    const bell = runCircuit(2, [{ name: 'h', qubits: [0] }, { name: 'cx', qubits: [0, 1] }]);
    [R, 0, 0, R].forEach((v, i) => {
      close(bell.re[i]!, v);
      close(bell.im[i]!, 0);
    });
    const mine = prepare(2, H);
    for (let i = 0; i < 4; i++) {
      close(mine.re[i]!, bell.re[i]!);
      close(mine.im[i]!, 0);
    }
    // after the first gate only: ry(π/2)|0⟩ = H|0⟩
    const h1 = runCircuit(2, [{ name: 'h', qubits: [0] }]);
    const r1 = prepare(1, H);
    for (let i = 0; i < 4; i++) close(r1.re[i]!, h1.re[i]!);
  });

  it('each reduced state of |Φ+⟩ is I/2 with purity 0.5 and a zero Bloch vector', () => {
    const bell = prepare(2, H);
    for (const q of [0, 1] as const) {
      const rho = reducedDensity(bell, [q]);
      close(rho.re[0]!, 0.5);
      close(rho.re[3]!, 0.5);
      close(rho.re[1]!, 0);
      close(rho.im[1]!, 0);
      close(purity(rho), 0.5);
      const info = reducedInfo(bell, q);
      close(info.len, 0);
      close(info.purity, 0.5);
    }
  });

  it('|Φ+⟩ in the x–z plane: E(a,b) = cos(a − b)', () => {
    const bell = prepare(2, H);
    const rng = makeRng(5);
    for (let i = 0; i < 40; i++) {
      const a = (rng.next() - 0.5) * 2 * Math.PI;
      const b = (rng.next() - 0.5) * 2 * Math.PI;
      close(correlation(bell, a, b), Math.cos(a - b));
    }
  });

  it('a = 0, a′ = π/2, b = π/4, b′ = −π/4 gives S = 2√2', () => {
    close(S(2, H, 0, H, Q, -Q), 2 * Math.SQRT2);
    close(S(2, H, OPTIMAL.a, OPTIMAL.a2, OPTIMAL.b, OPTIMAL.b2), CHSH_QUANTUM_BOUND);
    const rows = chshRows(prepare(2, H), 0, H, Q, -Q);
    [R, R, R, -R].forEach((v, i) => close(rows[i]!.E, v));
  });
});

describe('topic 3 · widget logic', () => {
  it('clampStep and prepOps', () => {
    expect([-1, 0, 0.5, 1, 1.9, 2, 7].map(clampStep)).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(prepOps(0, 1)).toEqual([]);
    expect(prepOps(1, 1)).toEqual([{ name: 'ry', qubits: [0], params: [1] }]);
    expect(prepOps(2, 1).map((o) => o.name)).toEqual(['ry', 'cx']);
  });

  it('simulated correlations agree with the closed form for every α (display path vs core formula)', () => {
    const rng = makeRng(11);
    for (let i = 0; i < 40; i++) {
      const alpha = rng.next() * Math.PI;
      const [a, a2, b, b2] = [0, 1, 2, 3].map(() => (rng.next() - 0.5) * 2 * Math.PI) as [number, number, number, number];
      const st = prepare(2, alpha);
      close(correlation(st, a, b), correlationXZ(alpha, a, b));
      close(S(2, alpha, a, a2, b, b2), chshS((x, y) => correlationXZ(alpha, x, y), a, a2, b, b2));
    }
  });

  it('jointPM is a probability table whose marginals do not depend on the other side (no signalling)', () => {
    const rng = makeRng(2);
    for (const alpha of [H, Q, 1.1]) {
      const st = prepare(2, alpha);
      for (let i = 0; i < 20; i++) {
        const a = (rng.next() - 0.5) * 6;
        const b = (rng.next() - 0.5) * 6;
        const b2 = (rng.next() - 0.5) * 6;
        const p = jointPM(st, a, b);
        close(p[0] + p[1] + p[2] + p[3], 1);
        close(marginalsPM(p).left, marginalsPM(jointPM(st, a, b2)).left);
        close(marginalsPM(jointPM(st, b, a)).right, marginalsPM(jointPM(st, b2, a)).right);
        if (alpha === H) close(marginalsPM(p).left, 0.5);
      }
    }
    expect(correlationOf([0.4, 0.1, 0.2, 0.3])).toBeCloseTo(0.4, 12);
  });

  it('reduced states: on the surface for product states, (0,0,cos α) with purity (1+cos²α)/2 after the CNOT', () => {
    close(reducedInfo(prepare(0, H), 0).len, 1);
    const p1 = reducedInfo(prepare(1, H), 0);
    close(p1.r[0], 1);
    close(p1.r[2], 0);
    close(p1.len, 1);
    close(p1.purity, 1);
    close(reducedInfo(prepare(1, H), 1).r[2], 1);
    for (const alpha of [0, 0.3, Q, 1.2, H, 2.5, Math.PI]) {
      for (const q of [0, 1] as const) {
        const info = reducedInfo(prepare(2, alpha), q);
        close(info.r[0], 0);
        close(info.r[1], 0);
        close(info.r[2], Math.cos(alpha));
        close(info.purity, (1 + Math.cos(alpha) ** 2) / 2);
        close(info.purity, (1 + info.len ** 2) / 2);
      }
    }
    expect(isEntangled(prepare(0, H))).toBe(false);
    expect(isEntangled(prepare(1, H))).toBe(false);
    expect(isEntangled(prepare(2, H))).toBe(true);
    expect(isEntangled(prepare(2, Q))).toBe(true);
    expect(isEntangled(prepare(2, 0))).toBe(false);
  });

  it('jointZ: Bell state is 1/2 on the diagonal with 50/50 marginals', () => {
    const t = jointZ(prepare(2, H));
    close(t.p[0][0], 0.5);
    close(t.p[0][1], 0);
    close(t.p[1][0], 0);
    close(t.p[1][1], 0.5);
    [t.q0[0], t.q0[1], t.q1[0], t.q1[1]].forEach((v) => close(v, 0.5));
    const u = jointZ(prepare(1, H)); // (|00⟩ + |10⟩)/√2
    close(u.p[0][0], 0.5);
    close(u.p[1][0], 0.5);
    close(u.q1[0], 1);
  });

  it('maxChshInPlane equals a brute-force search and the closed form 2√(1 + sin²α)', () => {
    const brute = (step: 0 | 1 | 2, alpha: number): number => {
      const st = prepare(step, alpha);
      const n = 24;
      const ang = Array.from({ length: n }, (_, i) => -Math.PI + (i * 2 * Math.PI) / n);
      // E(a,b) on the grid, then for each (b, b′) the best a and a′ are chosen independently.
      const E = ang.map((a) => ang.map((b) => correlation(st, a, b)));
      let best = -Infinity;
      for (let j = 0; j < n; j++)
        for (let k = 0; k < n; k++) {
          let m1 = -Infinity;
          let m2 = -Infinity;
          for (let i = 0; i < n; i++) {
            m1 = Math.max(m1, E[i]![j]! + E[i]![k]!);
            m2 = Math.max(m2, E[i]![j]! - E[i]![k]!);
          }
          best = Math.max(best, m1 + m2);
        }
      return best;
    };
    for (const [step, alpha] of [[0, H], [1, H], [1, 0.7], [2, H], [2, Q], [2, 1.0], [2, 0]] as const) {
      const exact = maxChshInPlane(prepare(step, alpha));
      const grid = brute(step, alpha);
      expect(grid).toBeLessThanOrEqual(exact + 1e-9);
      expect(exact - grid).toBeLessThan(0.05); // 15° grid
      close(exact, step === 2 ? 2 * Math.sqrt(1 + Math.sin(alpha) ** 2) : 2);
    }
    close(maxChshInPlane(prepare(2, H)), 2 * Math.SQRT2);
  });

  it('product states never exceed 2', () => {
    const rng = makeRng(77);
    for (let i = 0; i < 300; i++) {
      const step = i % 2 === 0 ? 0 : 1;
      const v = Array.from({ length: 5 }, () => (rng.next() - 0.5) * 2 * Math.PI);
      expect(Math.abs(S(step, Math.abs(v[0]!), v[1]!, v[2]!, v[3]!, v[4]!))).toBeLessThanOrEqual(2 + 1e-9);
    }
  });

  it('sampling statistics', () => {
    expect(estimateE([40, 10, 10, 40])).toBeCloseTo(0.6, 12);
    expect(estimateE([0, 0, 0, 0])).toBe(0);
    close(stdErrE(0, 100), 0.1);
    close(stdErrE(R, 100), Math.sqrt(0.5 / 100));
    expect(stdErrE(1, 100)).toBe(0);
    close(stdErrS([R, R, R, -R], 100), Math.sqrt(2 / 100));
    close(stdErrS([R, R, R, -R], 100), Math.hypot(...[R, R, R, -R].map((e) => stdErrE(e, 100))));
    close(sigmasAboveClassical(2.8, 0.2), 4);
    close(sigmasAboveClassical(-2.8, 0.2), 4);
    close(sigmasAboveClassical(1.5, 0.25), -2);
    expect(sigmasAboveClassical(2.5, 0)).toBe(Infinity);
    expect(sigmasAboveClassical(2, 0)).toBe(0);
    expect(sigmasAboveClassical(1, 0)).toBe(-Infinity);
  });

  it('seeded sampling of the four pairs lands within 5σ of the exact S, and is reproducible', () => {
    const rows = chshRows(prepare(2, H), 0, H, Q, -Q);
    const N = 20000;
    const run = (seed: number): number =>
      chshFromE(rows.map((r, k) => estimateE(sampleCounts(r.probs, N, makeRng(pairSeeds(seed)[k]!)))));
    const s1 = run(1);
    expect(Math.abs(s1 - 2 * Math.SQRT2)).toBeLessThan(5 * stdErrS(rows.map((r) => r.E), N));
    expect(run(1)).toBe(s1);
    expect(run(2)).not.toBe(s1);
    expect(new Set([...pairSeeds(0), ...pairSeeds(1), ...pairSeeds(2)]).size).toBe(12);
  });

  it('spreadAngles: keeps angles that are far apart, separates close ones around their mean, and works across 0°', () => {
    const gap = 0.25;
    const far = spreadAngles([0, H, Q, -Q], gap).map((v) => Math.cos(v));
    [1, 0, R, R].forEach((v, i) => close(far[i]!, v));
    [0.375, 0.625, 0.875, 1.125].forEach((v, i) => close(spreadAngles([0.75, 0.75, 0.75, 0.75], gap)[i]!, v));
    const rng = makeRng(21);
    const turn = (v: number): number => Math.abs(Math.atan2(Math.sin(v), Math.cos(v)));
    for (let i = 0; i < 3000; i++) {
      const spread = [0.1, 0.6, 7][i % 3]!;
      const centre = rng.next() * 7 - 3.5;
      const ang = [0, 1, 2, 3].map(() => centre + (rng.next() - 0.5) * spread);
      const out = spreadAngles(ang, gap);
      for (let p = 0; p < 4; p++) {
        expect(turn(out[p]! - ang[p]!)).toBeLessThanOrEqual(1.5 * gap + 1e-9);
        for (let q = 0; q < p; q++) expect(turn(out[p]! - out[q]!)).toBeGreaterThanOrEqual(gap - 1e-9);
      }
    }
  });

  it('direction: angle measured from +z towards +x', () => {
    close(direction(0)[0], 0);
    close(direction(0)[1], 1);
    close(direction(H)[0], 1);
    close(direction(H)[1], 0);
    close(direction(-Q)[0], -R);
  });
});

/** One seeded run of the four setting pairs, exactly as the widget does it (pairSeeds → sampler → estimateE). */
function sampleRun(rows: readonly PairRow[], shots: number, seed: number): { sHat: number; sigma: number; counts: number[][] } {
  const seeds = pairSeeds(seed);
  const counts = rows.map((r, k) => Array.from(sampleCounts(r.probs, shots, makeRng(seeds[k]!))));
  return { sHat: chshFromE(counts.map((c) => estimateE(c))), sigma: stdErrS(rows.map((r) => r.E), shots), counts };
}
const exactS = (rows: readonly PairRow[]): number => chshFromE(rows.map((r) => r.E));
const BELL_OPT = (): PairRow[] => chshRows(prepare(2, H), OPTIMAL.a, OPTIMAL.a2, OPTIMAL.b, OPTIMAL.b2);
/** A preset as the page loads it: the link written by encodeState, read back and checked. */
const loadPreset = (i: number): ReturnType<typeof sanitizeState> => sanitizeState(decodeState(`#${encodeState(presets[i]!.state)}`, DEFAULTS));

describe('topic 3 · URL state is checked before use', () => {
  it('the slider grid holds the special angles exactly, and snapAngle repairs the rounding of a link', () => {
    expect(24 * ANGLE_STEP).toBe(H);
    expect(12 * ANGLE_STEP).toBe(Q);
    expect(48 * ANGLE_STEP).toBe(Math.PI);
    expect(snapAngle(3.141592654)).toBe(Math.PI); // 10 significant digits (links written now)
    expect(snapAngle(3.141593)).toBe(Math.PI); // 7 significant digits (links written earlier)
    expect(snapAngle(1.570796327)).toBe(H);
    expect(snapAngle(-0.7853982)).toBe(-Q);
    expect(snapAngle(0)).toBe(0);
    expect(Object.is(snapAngle(-0), 0)).toBe(true);
    // an angle that is really off the grid is kept: the best b for α = π/4
    const off = Math.atan(Math.SQRT1_2);
    expect(snapAngle(off)).toBe(off);
    expect(snapAngle(3.1416)).toBe(3.1416); // 7e-6 away from π: not a rounding artefact of a link
  });

  it('clampAngle, clampShotOption, clampPairSeed', () => {
    expect(clampAngle(7, 0, Math.PI, H)).toBe(Math.PI);
    expect(clampAngle(-0.3, 0, Math.PI, H)).toBe(0);
    expect(clampAngle(1e300, -Math.PI, Math.PI, 0)).toBe(Math.PI);
    expect(clampAngle(-1e300, -Math.PI, Math.PI, 0)).toBe(-Math.PI);
    expect(clampAngle(NaN, -Math.PI, Math.PI, 0.25)).toBe(0.25);
    expect(clampAngle(Infinity, 0, Math.PI, H)).toBe(H);
    expect(clampAngle(1.234, -Math.PI, Math.PI, 0)).toBe(1.234);
    for (const n of SHOT_OPTIONS) expect(clampShotOption(n)).toBe(n);
    for (const bad of [0, -5, 7, 1e12, 100.5, NaN, Infinity]) expect(clampShotOption(bad)).toBe(DEFAULTS.shots);
    expect([0, 1, 3.7, -3.7, 1e12, NaN, -Infinity].map(clampPairSeed)).toEqual([0, 1, 3, 0, PAIR_SEED_MAX, DEFAULTS.seed, DEFAULTS.seed]);
  });

  it('sanitizeState: defaults pass unchanged, hostile values end up inside the allowed ranges', () => {
    expect(sanitizeState(DEFAULTS)).toEqual(DEFAULTS);
    const bad = sanitizeState(decodeState('#step=9&alpha=-4&a=50&a2=-50&b=1e300&b2=abc&shots=1e12&seed=-3.7', DEFAULTS));
    expect(bad).toEqual({ step: 2, alpha: 0, a: Math.PI, a2: -Math.PI, b: Math.PI, b2: DEFAULTS.b2, shots: DEFAULTS.shots, seed: 0 });
    const frac = sanitizeState({ ...DEFAULTS, step: 1.9, shots: 0, seed: 2 ** 40 });
    expect(frac.step).toBe(1);
    expect(frac.shots).toBe(DEFAULTS.shots);
    expect(frac.seed).toBe(PAIR_SEED_MAX);
    // whatever comes in, the state can be prepared, the four tables are probability tables and the seeds are usable
    const rng = makeRng(9);
    for (let i = 0; i < 200; i++) {
      const wild = (): number => (rng.next() - 0.5) * 10 ** rng.int(12);
      const st = sanitizeState({ step: wild(), alpha: wild(), a: wild(), a2: wild(), b: wild(), b2: wild(), shots: wild(), seed: wild() });
      expect(st.alpha).toBeGreaterThanOrEqual(0);
      expect(st.alpha).toBeLessThanOrEqual(Math.PI);
      for (const v of [st.a, st.a2, st.b, st.b2]) expect(Math.abs(v)).toBeLessThanOrEqual(Math.PI);
      expect(SHOT_OPTIONS as readonly number[]).toContain(st.shots);
      expect(Number.isInteger(st.seed) && st.seed >= 0 && st.seed <= PAIR_SEED_MAX).toBe(true);
      for (const r of chshRows(prepare(st.step, st.alpha), st.a, st.a2, st.b, st.b2)) close(r.probs[0] + r.probs[1] + r.probs[2] + r.probs[3], 1);
    }
  });

  it('a link at α = π shows one term, not "−0.000 |00⟩ + 1.000 |11⟩"', () => {
    const viaLink = sanitizeState(decodeState(`#${encodeState({ ...DEFAULTS, step: 2, alpha: Math.PI }, DEFAULTS)}`, DEFAULTS));
    expect(viaLink.alpha).toBe(Math.PI);
    expect(visibleTerms(prepare(2, viaLink.alpha).re)).toEqual([{ index: 3, value: 1 }]);
    // even an angle typed by hand (not snapped) prints no term that would read 0.000
    expect(visibleTerms(prepare(2, 3.1416).re).map((t) => t.index)).toEqual([3]);
    expect(visibleTerms(prepare(1, 3.141593).re).map((t) => t.index)).toEqual([2]);
    expect(visibleTerms([0.0004, -0.0005, 0.5, -0.5]).map((t) => t.index)).toEqual([1, 2, 3]);
    expect(visibleTerms(prepare(2, H).re).map((t) => [t.index, fx(t.value, 3)])).toEqual([[0, '0.707'], [3, '0.707']]);
  });

  it('pairSeeds: four distinct generator seeds for every user seed, also at the top of the range', () => {
    const top = pairSeeds(PAIR_SEED_MAX);
    // makeRng reads a seed modulo 2³²: the four must stay different after that, and different from those of other seeds
    const mod = (v: number): number => v % 2 ** 32;
    expect(new Set([...top, ...pairSeeds(PAIR_SEED_MAX - 1), ...pairSeeds(0), ...pairSeeds(1)].map(mod)).size).toBe(16);
    expect(pairSeeds(2 ** 31)).toEqual(top); // an out-of-range seed is clamped, not wrapped onto another seed's streams
    expect(pairSeeds(-7)).toEqual(pairSeeds(0));
    expect(pairSeeds(2.9)).toEqual(pairSeeds(2));
  });

  it('checkedCounts accepts only four lists of four whole counts that add up to the shot count', () => {
    const ok = [[5, 0, 0, 5], [4, 0, 0, 6], [0, 3, 0, 7], [0, 4, 4, 2]];
    expect(checkedCounts(ok, 10)).toBe(ok);
    expect(checkedCounts(ok, 100)).toBeNull(); // counts of another run: dividing them by 100 would be wrong
    expect(checkedCounts(null, 10)).toBeNull();
    expect(checkedCounts(ok.slice(0, 3), 10)).toBeNull();
    expect(checkedCounts([[5, 0, 5], [4, 0, 0, 6], [0, 3, 0, 7], [0, 4, 4, 2]], 10)).toBeNull();
    expect(checkedCounts([[5.5, 0, 0, 4.5], [4, 0, 0, 6], [0, 3, 0, 7], [0, 4, 4, 2]], 10)).toBeNull();
    expect(checkedCounts([[11, 0, 0, -1], [4, 0, 0, 6], [0, 3, 0, 7], [0, 4, 4, 2]], 10)).toBeNull();
    const run = sampleRun(BELL_OPT(), 1000, 4);
    expect(checkedCounts(run.counts, 1000)).toBe(run.counts);
  });
});

describe('topic 3 · the four places of the minus sign', () => {
  /** The 16 deterministic answer tables: A, A′, B, B′ each ±1. */
  const TABLES: number[][] = [];
  for (let i = 0; i < 16; i++) TABLES.push([0, 1, 2, 3].map((k) => ((i >> k) & 1 ? -1 : 1)));
  /** What a table predicts: ⟨A⟩, ⟨A′⟩, ⟨B⟩, ⟨B′⟩ and the four products in chshRows order. */
  const predict = (t: readonly number[]): number[] => [t[0]!, t[1]!, t[2]!, t[3]!, t[0]! * t[2]!, t[0]! * t[3]!, t[1]! * t[2]!, t[1]! * t[3]!];
  /** The same eight numbers for the four exact outcome tables of the widget. */
  const observed = (rows: readonly PairRow[]): number[] => [
    2 * marginalsPM(rows[0]!.probs).left - 1,
    2 * marginalsPM(rows[2]!.probs).left - 1,
    2 * marginalsPM(rows[0]!.probs).right - 1,
    2 * marginalsPM(rows[1]!.probs).right - 1,
    ...rows.map((r) => r.E),
  ];
  /** All ways of choosing 9 of the 16 tables. */
  const NINES: number[][] = [];
  const choose = (start: number, picked: number[]): void => {
    if (picked.length === 9) {
      NINES.push([...picked]);
      return;
    }
    for (let i = start; i <= 16 - (9 - picked.length); i++) choose(i + 1, [...picked, i]);
  };
  choose(0, []);
  /**
   * Brute force: is there a probability mixture of the 16 tables that gives these eight numbers?
   * The weights obey 9 linear equations (the eight numbers and "weights add up to 1"), so if any
   * mixture exists, one exists that uses at most 9 tables: try every set of 9 and solve for the weights.
   */
  const mixtureExists = (target: readonly number[]): boolean => {
    const rhs = [1, ...target];
    for (const set of NINES) {
      const m = Array.from({ length: 9 }, (_, row) => [...set.map((ti) => (row === 0 ? 1 : predict(TABLES[ti]!)[row - 1]!)), rhs[row]!]);
      let singular = false;
      for (let c = 0; c < 9 && !singular; c++) {
        let piv = c;
        for (let r = c + 1; r < 9; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
        if (Math.abs(m[piv]![c]!) < 1e-9) {
          singular = true;
          break;
        }
        [m[c], m[piv]] = [m[piv]!, m[c]!];
        for (let r = 0; r < 9; r++) {
          if (r === c) continue;
          const f = m[r]![c]! / m[c]![c]!;
          if (f !== 0) for (let k = c; k < 10; k++) m[r]![k] = m[r]![k]! - f * m[c]![k]!;
        }
      }
      if (singular) continue;
      if (m.every((row, i) => row[9]! / row[i]! >= -1e-9)) return true;
    }
    return false;
  };

  it('entry 3 is the S of the page; the others are the same sum with the minus sign moved', () => {
    const E = [0.3, -0.2, 0.9, 0.5];
    const all = chshPlacements(E);
    expect(all[3]).toBe(chshFromE(E));
    close(all[0], -0.3 - 0.2 + 0.9 + 0.5);
    close(all[1], 0.3 + 0.2 + 0.9 + 0.5);
    close(all[2], 0.3 - 0.2 - 0.9 + 0.5);
    expect(strongestPlacement(E).index).toBe(1);
    close(strongestPlacement(E).S, 1.9);
    expect(strongestPlacement([1, 1, 1, 1])).toEqual({ index: 3, S: 2 }); // a tie goes to the S that is shown
  });

  it('every one of the 16 answer tables gives exactly ±2 for all four placements', () => {
    expect(TABLES.length).toBe(16);
    for (const t of TABLES) {
      const E = predict(t).slice(4);
      for (const v of chshPlacements(E)) expect(Math.abs(v)).toBe(2);
      expect(localModelExists(E)).toBe(true);
    }
  });

  it('Bell state with b and b′ exchanged: the shown S is 0.000, another placement gives 2√2, so no local model', () => {
    const rows = chshRows(prepare(2, H), 0, H, -Q, Q);
    const E = rows.map((r) => r.E);
    expect(fx(Math.abs(chshFromE(E)), 3)).toBe('0.000');
    expect(exceedsClassical(chshFromE(E))).toBe(false);
    const best = strongestPlacement(E);
    expect(best.index).toBe(2); // the minus sign on E(a′, b)
    expect(rows[best.index]!.id).toBe('a2b');
    close(best.S, 2 * Math.SQRT2);
    expect(localModelExists(E)).toBe(false);
    expect(mixtureExists(observed(rows))).toBe(false);
    // the swap the widget offers moves that placement onto the gauge
    expect(swapForPlacement(best.index)).toEqual({ left: false, right: true });
    const sw = swapAngles({ a: 0, a2: H, b: -Q, b2: Q }, swapForPlacement(best.index));
    expect(sw).toEqual({ a: 0, a2: H, b: Q, b2: -Q });
    close(S(2, H, sw.a, sw.a2, sw.b, sw.b2), 2 * Math.SQRT2);
    // the same with a and a′ exchanged instead
    const E2 = chshRows(prepare(2, H), H, 0, Q, -Q).map((r) => r.E);
    expect(strongestPlacement(E2).index).toBe(1);
    expect(localModelExists(E2)).toBe(false);
  });

  it('exchanging the labels turns the shown S into the chosen placement, for any state and angles', () => {
    const rng = makeRng(31);
    for (let i = 0; i < 60; i++) {
      const alpha = rng.next() * Math.PI;
      const ang = { a: (rng.next() - 0.5) * 6, a2: (rng.next() - 0.5) * 6, b: (rng.next() - 0.5) * 6, b2: (rng.next() - 0.5) * 6 };
      const all = chshPlacements(chshRows(prepare(2, alpha), ang.a, ang.a2, ang.b, ang.b2).map((r) => r.E));
      for (const k of [0, 1, 2, 3] as Placement[]) {
        const sw = swapAngles(ang, swapForPlacement(k));
        close(S(2, alpha, sw.a, sw.a2, sw.b, sw.b2), all[k]);
      }
      // at most one of the four can exceed 2
      expect(all.filter((v) => exceedsClassical(v)).length).toBeLessThanOrEqual(1);
    }
  });

  it('"shared random numbers can produce these tables" agrees with a brute-force search over mixtures of the 16 tables', () => {
    expect(NINES.length).toBe(11440);
    const cases: PairRow[][] = [
      chshRows(prepare(0, H), 0, H, 0, H), // the page as first opened
      chshRows(prepare(2, H), 0, H, 0, H), // Bell state, default angles
      BELL_OPT(),
      chshRows(prepare(1, H), H, H, 0, 0), // product-state preset: exactly on the bound
      chshRows(prepare(2, H), Q, Q, Q, Q), // all four angles equal: exactly on the bound
      chshRows(prepare(2, Q), 0, H, Q, -Q), // partly entangled preset
      chshRows(prepare(2, Q), 0, H, -Q, Q),
    ];
    const rng = makeRng(123);
    for (let i = 0; i < 14; i++) {
      const step = i % 4 === 3 ? 1 : 2;
      const alpha = [H, Q, 1.0, 2.2][i % 4]!;
      const [a, a2, b, b2] = [0, 1, 2, 3].map(() => (rng.next() - 0.5) * 2 * Math.PI) as [number, number, number, number];
      cases.push(chshRows(prepare(step, alpha), a, a2, b, b2));
    }
    let local = 0;
    let nonLocal = 0;
    for (const rows of cases) {
      const E = rows.map((r) => r.E);
      const answer = localModelExists(E);
      expect(mixtureExists(observed(rows)), `E = ${E.map((e) => fx(e, 3)).join(', ')}`).toBe(answer);
      if (answer) local++;
      else nonLocal++;
    }
    // both answers occur among the cases, and among them a case where the shown |S| ≤ 2 hides a violation
    expect(local).toBeGreaterThanOrEqual(5);
    expect(nonLocal).toBeGreaterThanOrEqual(3);
    expect(exceedsClassical(exactS(cases[6]!))).toBe(false);
    expect(localModelExists(cases[6]!.map((r) => r.E))).toBe(false);
  }, 60000);
});

describe('topic 3 · the best angles for the current state', () => {
  const reached = (step: 0 | 1 | 2, alpha: number): number => {
    const o = optimalAngles(prepare(step, alpha));
    return S(step, alpha, o.a, o.a2, o.b, o.b2);
  };
  it('the button reaches maxChshInPlane for every state of the page', () => {
    for (const step of [0, 1, 2] as const)
      for (let i = 0; i <= 48; i++) {
        const alpha = i * ANGLE_STEP;
        const st = prepare(step, alpha);
        expect(Math.abs(reached(step, alpha) - maxChshInPlane(st))).toBeLessThan(1e-9);
        const o = optimalAngles(st);
        for (const v of [o.a, o.a2, o.b, o.b2]) expect(Math.abs(v)).toBeLessThanOrEqual(Math.PI); // inside the slider range
      }
    for (const alpha of [0.3, 1.0, 2.5]) expect(Math.abs(reached(2, alpha) - 2 * Math.sqrt(1 + Math.sin(alpha) ** 2))).toBeLessThan(1e-9);
    // the closed form quoted in the text: a = 0, a′ = π/2, b = −b′ = arctan(sin α) reaches S_max at stage 2
    for (let i = 0; i <= 48; i++) {
      const alpha = i * ANGLE_STEP;
      const beta = Math.atan(Math.sin(alpha));
      close(S(2, alpha, 0, H, beta, -beta), maxChshInPlane(prepare(2, alpha)));
    }
    expect([deg(Math.atan(Math.sin(H))), deg(Math.atan(Math.sin(Q)))]).toEqual(['45.0°', '35.3°']);
  });
  it('Bell state: exactly the golden angles; partly entangled: b = −b′ = arctan(sin α); product state: S = 2', () => {
    expect(optimalAngles(prepare(2, H))).toEqual({ ...OPTIMAL });
    const o = optimalAngles(prepare(2, Q));
    expect(o.a).toBe(0);
    expect(o.a2).toBe(H);
    close(o.b, Math.atan(Math.sin(Q)));
    close(o.b2, -Math.atan(Math.sin(Q)));
    expect([deg(o.b), deg(o.b2)]).toEqual(['35.3°', '-35.3°']);
    expect(fx(reached(2, Q), 3)).toBe('2.449');
    expect(fx(maxChshInPlane(prepare(2, Q)), 3)).toBe('2.449');
    expect(fx(S(2, Q, OPTIMAL.a, OPTIMAL.a2, OPTIMAL.b, OPTIMAL.b2), 3)).toBe('2.414'); // the Bell angles are not the best ones here
    // stage 1 with α = π/2: the same angles as the "product state" preset
    expect(optimalAngles(prepare(1, H))).toEqual({ a: H, a2: H, b: 0, b2: 0 });
    expect(fx(reached(1, H), 3)).toBe('2.000');
    expect(optimalAngles(prepare(0, H))).toEqual({ a: 0, a2: H, b: 0, b2: 0 });
  });
});

describe('topic 3 · what a sample allows one to say', () => {
  it('the texts of the page assume a threshold of 2 standard errors', () => {
    expect(CLAIM_SIGMAS).toBe(2);
  });

  it('sampleVerdict: the five cases', () => {
    expect(sampleVerdict(1.2, 0.2, 2.828).kind).toBe('notAbove');
    expect(sampleVerdict(1.2, 0.2, 2.828).exactViolates).toBe(true);
    expect(sampleVerdict(2, 0, 2).kind).toBe('notAbove');
    expect(sampleVerdict(2.3, 0.2, 2.828).kind).toBe('notEnough'); // 1.5 standard errors
    expect(sampleVerdict(2.3, 0.2, 2).kind).toBe('scatter');
    expect(sampleVerdict(2.3, 0.2, 1.2).kind).toBe('scatter');
    expect(sampleVerdict(2.5, 0.25, 2.828).kind).toBe('claim'); // exactly 2 standard errors
    expect(sampleVerdict(2.49, 0.25, 2.828).kind).toBe('notEnough');
    expect(sampleVerdict(-2.9, 0.2, -2.828).kind).toBe('claim'); // the sign of S does not matter
    expect(sampleVerdict(2.5, 0.2, 2).kind).toBe('fluctuation');
    expect(sampleVerdict(2.5, 0.2, 1.9999999999999998).kind).toBe('fluctuation');
    close(sampleVerdict(2.5, 0.2, 2).sigmas, 2.5);
    expect(exceedsClassical(2)).toBe(false);
    expect(exceedsClassical(1.9999999999999998)).toBe(false);
    expect(exceedsClassical(2.0000000000000004)).toBe(false);
    expect(exceedsClassical(-2.001)).toBe(true);
  });

  it('a claim is never made for a state whose exact |S| ≤ 2, and never below the threshold', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 2000; i++) {
      const sHat = (rng.next() - 0.5) * 8;
      const sigma = rng.next() * 0.6;
      const exact = (rng.next() - 0.5) * 2 * 2 * Math.SQRT2;
      const v = sampleVerdict(sHat, sigma, exact);
      if (v.kind === 'claim') {
        expect(Math.abs(exact)).toBeGreaterThan(2);
        expect(v.sigmas).toBeGreaterThanOrEqual(CLAIM_SIGMAS);
      }
      if (Math.abs(exact) <= 2) expect(['notAbove', 'scatter', 'fluctuation']).toContain(v.kind);
      if (v.kind !== 'notAbove') expect(v.sigmas).toBeGreaterThan(0); // a negative number of standard errors is never printed
    }
  });

  it('sampleVerdict: when another placement of the exact correlations exceeds 2, no value of Ŝ is called harmless or a false alarm', () => {
    for (const sHat of [0, 1.9, 2, 2.1, 2.9, -2.9]) {
      expect(sampleVerdict(sHat, 0.2, 1.9, false).kind).toBe('otherPlacement');
      expect(sampleVerdict(sHat, 0.2, 1.9, true).kind).not.toBe('otherPlacement');
      expect(sampleVerdict(sHat, 0.2, 2.5, false).kind).not.toBe('otherPlacement'); // the page's own S already exceeds 2
    }
  });

  it('the printed number of standard errors is rounded normally, and never contradicts the verdict', () => {
    expect([0.894, 1.789, 1.94, 1.951, 1.96, 1.996, 2, 2.04, 2.23606797749979, 7.354].map(sigmasText)).toEqual(['0.9', '1.8', '1.9', '1.95', '1.96', '1.996', '2.0', '2.0', '2.2', '7.4']);
    expect(sigmasText(1.9999999)).toBe('1.9999999');
    expect(sigmasText(1.9999999999999996)).toBe('2.0'); // round-off of an exact 2
    expect(sigmasText(Infinity)).toBe('∞');
    const rng = makeRng(8);
    for (let i = 0; i < 2000; i++) {
      const k = rng.next() * 6;
      expect(Math.abs(Number(sigmasText(k)) - k)).toBeLessThanOrEqual(0.05 + 1e-12);
      expect(Number(sigmasText(k)) >= CLAIM_SIGMAS).toBe(k >= CLAIM_SIGMAS);
    }
  });

  it('S and Ŝ get more decimals only when |v| > 2 would print as 2.000; a real error never prints as 0.000', () => {
    expect([2.0002261, -2.0002261, 2.0004999, 2.00002].map(sText)).toEqual(['2.0002', '-2.0002', '2.0005', '2.00002']);
    expect([2, 2 + 4e-16, 2 + 5e-10, 1.9998, 2.001, 2 * Math.SQRT2, -1.4142, 0, -1e-17].map(sText)).toEqual(['2.000', '2.000', '2.000', '2.000', '2.001', '2.828', '-1.414', '0.000', '0.000']);
    expect(fxBeside(2.5, 2, 1, 'above')).toBe('2.5');
    expect([0, 1e-9, 0.00029, 0.000014, 0.009, 0.4472].map(errorText)).toEqual(['0.000', '0.000', '0.00029', '0.000014', '0.009', '0.447']);
  });

  it('a sample exactly 2 standard errors above 2 reaches the threshold in spite of round-off', () => {
    // Bell state, a = b = 0, b′ = 60°, a′ = −60°: E = (1, ½, ½, −½), σ_S = √(3·¾/100) = 0.15; Ŝ = 2.30 is 2.0 standard errors above 2
    const E = chshRows(prepare(2, H), 0, -16 * ANGLE_STEP, 0, 16 * ANGLE_STEP).map((r) => r.E);
    [1, 0.5, 0.5, -0.5].forEach((v, i) => close(E[i]!, v));
    const sigma = stdErrS(E, 100);
    close(sigma, 0.15);
    // Ŝ from every split of the counts that gives 2.30: Ê = (1, x, y, −z) with x + y + z = 1.3
    for (let x = 0; x <= 1.0001; x += 0.02)
      for (let y = 0; y <= 1.0001; y += 0.02) {
        const v = sampleVerdict(chshFromE([1, x, y, -(1.3 - x - y)]), sigma, chshFromE(E));
        expect(v.kind).toBe('claim');
        expect(sigmasText(v.sigmas)).toBe('2.0');
      }
    expect(sampleVerdict(2.28, sigma, 2.5).kind).toBe('notEnough');
  });

  it('product state with exact S = 2 and a sample 2.4 standard errors above 2: called a fluctuation, not a violation', () => {
    // #step=1&a=1.570796327&shots=1000&seed=3 → E = (1, 0, 1, 0)
    const st = sanitizeState(decodeState('#step=1&a=1.570796327&shots=1000&seed=3', DEFAULTS));
    const rows = chshRows(prepare(st.step, st.alpha), st.a, st.a2, st.b, st.b2);
    expect(rows.map((r) => fx(r.E, 3))).toEqual(['1.000', '0.000', '1.000', '0.000']);
    expect(fx(exactS(rows), 3)).toBe('2.000');
    expect(isEntangled(prepare(st.step, st.alpha))).toBe(false);
    const run = sampleRun(rows, st.shots, st.seed);
    expect([fx(run.sHat, 3), fx(run.sigma, 3)]).toEqual(['2.106', '0.045']);
    const v = sampleVerdict(run.sHat, run.sigma, exactS(rows));
    expect(v.kind).toBe('fluctuation');
    expect(sigmasText(v.sigmas)).toBe('2.4'); // 0.106/0.0447 = 2.370
  });

  it('the false-alarm rate of the 2-standard-error threshold: at most about 2 % where the normal approximation holds, several times more with few shots and correlations near ±1', { timeout: 30_000 }, () => {
    // (about 2 s of sampling: 1000 seeded runs per setting, up to 10000 shots each; the time limit only guards a busy machine)
    // normal approximation: P(Z ≥ 2), by Simpson's rule
    const pdf = (x: number): number => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
    const n = 4000;
    const h = (10 - CLAIM_SIGMAS) / n;
    let tail = pdf(CLAIM_SIGMAS) + pdf(10);
    for (let i = 1; i < n; i++) tail += (i % 2 === 1 ? 4 : 2) * pdf(CLAIM_SIGMAS + i * h);
    tail *= h / 3;
    expect(tail).toBeGreaterThan(0.022);
    expect(tail).toBeLessThan(0.0235);
    /** Fraction of the seeds `from` … `to − 1` for which the widget would print the false-alarm verdict. */
    const alarmRate = (pairs: readonly PairRow[], shots: number, from: number, to: number): number => {
      let alarms = 0;
      for (let seed = from; seed < to; seed++) {
        const run = sampleRun(pairs, shots, seed);
        const kind = sampleVerdict(run.sHat, run.sigma, exactS(pairs)).kind;
        expect(kind).not.toBe('claim');
        expect(kind).not.toBe('notEnough');
        if (kind === 'fluctuation') alarms++;
      }
      return alarms / (to - from);
    };

    // (1) Normal-like case — the widget's own sampler, on a product state whose exact S is 2: E = (1, 0, 1, 0).
    //     Measured with seeds 0 … 999: 2.5 %, 2.4 %, 2.4 % at 100, 1000, 10000 shots.
    const rows = chshRows(prepare(1, H), H, H, 0, H);
    expect(rows.map((r) => fx(r.E, 3))).toEqual(['1.000', '0.000', '1.000', '0.000']);
    for (const shots of [100, 1000, 10000]) {
      const rate = alarmRate(rows, shots, 0, 1000);
      expect(rate).toBeGreaterThan(0.012);
      expect(rate).toBeLessThan(0.035);
    }

    // (2) Few shots and correlations close to ±1 — Bell state, a = b = b′ = 0, a′ one slider step (3.75°).
    //     The exact S is 2 and shared random numbers can produce the tables, yet at the default 100 shots
    //     about one run in eleven is a false alarm.
    const near = chshRows(prepare(2, H), 0, ANGLE_STEP, 0, 0);
    expect(near.map((r) => fx(r.E, 5))).toEqual(['1.00000', '1.00000', '0.99786', '0.99786']);
    expect(fx(exactS(near), 3)).toBe('2.000');
    expect(exceedsClassical(exactS(near))).toBe(false);
    expect(localModelExists(near.map((r) => r.E))).toBe(true);
    expect(fx(stdErrS(near.map((r) => r.E), 100), 5)).toBe('0.00925');
    // one such run, as the widget shows it from a link: "Ŝ = 2.020 ± 0.009", 2.2 standard errors above 2, false alarm
    const link = sanitizeState(decodeState('#step=2&a2=0.06544984695&b2=0&shots=100&seed=10', DEFAULTS));
    expect([link.step, link.alpha, link.a, link.a2, link.b, link.b2, link.shots, link.seed]).toEqual([2, H, 0, ANGLE_STEP, 0, 0, 100, 10]);
    const one = sampleRun(near, link.shots, link.seed);
    expect([fx(one.sHat, 3), fx(one.sigma, 3)]).toEqual(['2.020', '0.009']);
    const oneVerdict = sampleVerdict(one.sHat, one.sigma, exactS(near));
    expect(oneVerdict.kind).toBe('fluctuation');
    expect(sigmasText(oneVerdict.sigmas)).toBe('2.2');
    /**
     * Exact false-alarm probability for E = (1, 1, x, x). The first two pairs never disagree; in each
     * of the other two the number of disagreeing outcomes is k ~ Binomial(shots, (1 − x)/2), so
     * Ŝ − 2 = 2(k₄ − k₃)/shots. Sums P(k₃)·P(k₄) over the pairs the widget would call a false alarm.
     */
    const exactRate = (x: number, shots: number): number => {
      const q = (1 - x) / 2;
      const pmf: number[] = [];
      let term = (1 - q) ** shots;
      for (let k = 0; k <= Math.min(shots, 400); k++) {
        pmf.push(term);
        term *= ((shots - k) / (k + 1)) * (q / (1 - q));
      }
      expect(pmf.reduce((acc, v) => acc + v, 0)).toBeCloseTo(1, 12); // the part left out (k > 400) is negligible
      const sigma = stdErrS([1, 1, x, x], shots);
      let total = 0;
      pmf.forEach((p3, k3) =>
        pmf.forEach((p4, k4) => {
          if (sampleVerdict(2 + (2 * (k4 - k3)) / shots, sigma, 2).kind === 'fluctuation') total += p3 * p4;
        }),
      );
      return total;
    };
    const x = near[2]!.E;
    // 100 shots: one extra disagreement is 0.02 = 2.16 standard errors, so the rate is P(k₄ > k₃) = 9.2 %
    // closed form: σ_S = √(2 sin²(3.75°)/100), so 0.02/σ_S = √2/(10 sin 3.75°) = 2.1623
    close(sigmasAboveClassical(2.02, stdErrS(near.map((r) => r.E), 100)), Math.SQRT2 / (10 * Math.sin(ANGLE_STEP)));
    expect(fx(Math.SQRT2 / (10 * Math.sin(ANGLE_STEP)), 4)).toBe('2.1623');
    expect(exactRate(x, 100)).toBeGreaterThan(0.0915);
    expect(exactRate(x, 100)).toBeLessThan(0.092);
    expect(exactRate(x, 100) / tail).toBeGreaterThan(4); // "several times more often": four times the normal value
    // the sampler agrees (seeds 0 … 1999: measured 9.2 %; binomial scatter of that estimate is ±0.65 %)
    const sampled100 = alarmRate(near, 100, 0, 2000);
    expect(sampled100).toBeGreaterThan(0.07);
    expect(sampled100).toBeLessThan(0.115);
    expect(sampled100).toBeGreaterThan(3 * tail);
    // with more shots the same setting comes back to the normal value: 4.2 % at 1000 shots, 2.0 % at 10000
    expect(exactRate(x, 1000)).toBeGreaterThan(0.041);
    expect(exactRate(x, 1000)).toBeLessThan(0.0425);
    expect(exactRate(x, 10000)).toBeGreaterThan(0.0195);
    expect(exactRate(x, 10000)).toBeLessThan(0.0205);
    const sampled10000 = alarmRate(near, 10000, 0, 1000); // measured 3.0 % (scatter of the estimate ±0.44 %)
    expect(sampled10000).toBeGreaterThan(0.01);
    expect(sampled10000).toBeLessThan(0.04);
    // "few shots" alone is not enough: at 10 shots this setting gives 1.1 %, because a disagreement is then rare
    expect(exactRate(x, 10)).toBeGreaterThan(0.0100);
    expect(exactRate(x, 10)).toBeLessThan(0.0110);

    // the presets with exact S = 2 have E = ±1 only: no scatter at all, so no false alarm
    for (const i of [1, 2]) {
      const p = loadPreset(i);
      const pr = chshRows(prepare(p.step, p.alpha), p.a, p.a2, p.b, p.b2);
      for (let seed = 0; seed < 20; seed++) expect(sampleVerdict(sampleRun(pr, 100, seed).sHat, stdErrS(pr.map((r) => r.E), 100), exactS(pr)).kind).toBe('notAbove');
    }
  });
});

describe('topic 3 · numbers quoted in the text and presets', () => {
  const val = (i: number): number => {
    const d = loadPreset(i);
    return S(d.step, d.alpha, d.a, d.a2, d.b, d.b2);
  };
  it('presets', () => {
    close(val(0), 2 * Math.SQRT2);
    close(val(1), 2);
    close(val(2), 2);
    close(val(3), Math.SQRT2 * (1 + R)); // 2.41421…
    close(val(4), 2 * Math.SQRT2);
    close(maxChshInPlane(prepare(2, Q)), Math.sqrt(6)); // 2.449…
    close(maxChshInPlane(prepare(1, H)), 2);
    // labels: "S ≈ 2.414, best 2.449" and the angles of the first preset are exactly the golden ones
    expect([fx(val(3), 3), fx(maxChshInPlane(prepare(2, loadPreset(3).alpha)), 3)]).toEqual(['2.414', '2.449']);
    const p0 = loadPreset(0);
    expect({ a: p0.a, a2: p0.a2, b: p0.b, b2: p0.b2 }).toEqual({ ...OPTIMAL });
    expect(p0.alpha).toBe(H);
    // every preset survives the round trip through a link on exact slider positions
    for (let i = 0; i < presets.length; i++) {
      const p = loadPreset(i);
      for (const v of [p.alpha, p.a, p.a2, p.b, p.b2]) expect(Math.round(v / ANGLE_STEP) * ANGLE_STEP).toBe(v);
    }
  });
  it('preset "only 10 shots": first sample is not enough; changing the seed flips the verdict', () => {
    const p = loadPreset(4);
    expect([p.shots, p.seed]).toEqual([10, 0]);
    const rows = chshRows(prepare(p.step, p.alpha), p.a, p.a2, p.b, p.b2);
    const run = sampleRun(rows, p.shots, p.seed);
    expect([fx(run.sHat, 3), fx(run.sigma, 3)]).toEqual(['2.400', '0.447']);
    const v = sampleVerdict(run.sHat, run.sigma, exactS(rows));
    expect(v.kind).toBe('notEnough');
    expect(sigmasText(v.sigmas)).toBe('0.9'); // 0.4/0.4472 = 0.894
  });
  it('defaults and tasks', () => {
    close(S(0, H, 0, H, 0, H), 1); // page as first opened
    close(S(2, H, 0, H, 0, H), 0); // Bell state with the default angles: E = 1, 0, 0, 1
    const bell = prepare(2, H);
    close(correlation(bell, 0.7, 0.7), 1);
    close(correlation(bell, 0.7, 0.7 + H), 0);
    // task 1: stage 0 and 1 are pure (|r| = 1, purity 1), stage 2 has |r| = 0 and purity 0.5
    expect([0, 1, 2].map((st) => fx(reducedInfo(prepare(st as 0 | 1 | 2, H), 0).len, 3))).toEqual(['1.000', '1.000', '0.000']);
    expect([0, 1, 2].map((st) => fx(reducedInfo(prepare(st as 0 | 1 | 2, H), 1).purity, 3))).toEqual(['1.000', '1.000', '0.500']);
    // task 2 starts from the defaults at stage 2: b = a = 0 gives E = +1, b = 90° gives 0; P(+) stays 0.500
    close(correlation(bell, DEFAULTS.a, DEFAULTS.b), 1);
    close(correlation(bell, DEFAULTS.a, H), 0);
    for (const b of [-2, -0.4, 0, 1, 2.9]) expect(fx(marginalsPM(jointPM(bell, DEFAULTS.a, b)).left, 3)).toBe('0.500');
    // goal / limit: a partly entangled pair (α = π/4) is not a fair coin, yet its marginal ignores the other side's angle
    expect([fx(jointZ(prepare(2, Q)).q0[0], 3), fx(jointZ(prepare(2, Q)).q0[1], 3)]).toEqual(['0.854', '0.146']);
    expect(fx(reducedInfo(prepare(2, Q), 0).purity, 3)).toBe('0.750');
    expect(fx(marginalsPM(jointPM(prepare(2, Q), 0, 0.3)).left, 3)).toBe(fx(marginalsPM(jointPM(prepare(2, Q), 0, 2.1)).left, 3));
    // task 3: the button at the Bell state
    expect(chshRows(bell, OPTIMAL.a, OPTIMAL.a2, OPTIMAL.b, OPTIMAL.b2).map((r) => fx(r.E, 3))).toEqual(['0.707', '0.707', '0.707', '-0.707']);
    expect(fx(S(2, H, OPTIMAL.a, OPTIMAL.a2, OPTIMAL.b, OPTIMAL.b2), 3)).toBe('2.828');
    // task 4: back to stage 1 with those angles, then the button, then stage 2 with α = π/4 and the button again
    close(S(1, H, 0, H, Q, -Q), 0); // back to step 1 with the optimal angles
    const o1 = optimalAngles(prepare(1, H));
    expect([o1.a, o1.a2, o1.b, o1.b2].map(deg)).toEqual(['90.0°', '90.0°', '0.0°', '0.0°']);
    expect(fx(S(1, H, o1.a, o1.a2, o1.b, o1.b2), 3)).toBe('2.000');
    const o2 = optimalAngles(prepare(2, Q));
    expect([o2.a, o2.a2, o2.b, o2.b2].map(deg)).toEqual(['0.0°', '90.0°', '35.3°', '-35.3°']);
    expect(fx(S(2, Q, o2.a, o2.a2, o2.b, o2.b2), 3)).toBe('2.449');
    close(stdErrS([R, R, R, -R], 10), 0.4472136);
    close(stdErrS([R, R, R, -R], 100), 0.1414214);
    close(stdErrS([R, R, R, -R], 10000), 0.01414214);
    // self-check: 5σ needs N ≥ 2/((2√2 − 2)/5)² = 72.9 → 73 shots per setting pair
    expect(Math.ceil(2 / ((2 * Math.SQRT2 - 2) / 5) ** 2)).toBe(73);
    // partially entangled α = π/3: left marginal P(+) at a = 0 is cos²(α/2) = 0.75 whatever b is
    close(marginalsPM(jointPM(prepare(2, Math.PI / 3), 0, 1.3)).left, 0.75);
  });

  it('task 5: Bell state with its best angles, 10 / 100 / 10000 shots, seeds 0 to 5', () => {
    const rows = BELL_OPT();
    const shown = (shots: number, seed: number): { sHat: string; kind: string; k: string } => {
      const run = sampleRun(rows, shots, seed);
      const v = sampleVerdict(run.sHat, run.sigma, exactS(rows));
      return { sHat: fx(run.sHat, 3), kind: v.kind, k: sigmasText(v.sigmas) };
    };
    expect([10, 100, 10000].map((n) => fx(stdErrS(rows.map((r) => r.E), n), 3))).toEqual(['0.447', '0.141', '0.014']);
    expect(fx(exactS(rows) - 2, 3)).toBe('0.828');
    const ten = [0, 1, 2, 3, 4, 5].map((seed) => shown(10, seed));
    expect(ten.map((r) => r.sHat)).toEqual(['2.400', '2.800', '2.600', '3.000', '2.800', '3.400']);
    expect(ten.map((r) => r.kind)).toEqual(['notEnough', 'notEnough', 'notEnough', 'claim', 'notEnough', 'claim']);
    expect(ten.map((r) => r.k)).toEqual(['0.9', '1.8', '1.3', '2.2', '1.8', '3.1']);
    // with 10 shots Ŝ is a multiple of 0.2, and every sample that reaches the threshold is above 2√2
    const sigma10 = stdErrS(rows.map((r) => r.E), 10);
    for (let j = -20; j <= 20; j++) {
      const sHat = j * 0.2;
      if (sampleVerdict(sHat, sigma10, exactS(rows)).kind === 'claim') expect(Math.abs(sHat)).toBeGreaterThan(CHSH_QUANTUM_BOUND);
    }
    for (let seed = 0; seed < 50; seed++) {
      const fifths = sampleRun(rows, 10, seed).sHat * 5;
      expect(Math.abs(fifths - Math.round(fifths))).toBeLessThan(1e-9);
    }
    const hundred = [0, 1, 2, 3, 4, 5].map((seed) => shown(100, seed));
    expect(hundred.every((r) => r.kind === 'claim')).toBe(true);
    expect(hundred.map((r) => r.k)).toEqual(['6.5', '6.9', '5.2', '4.2', '5.7', '7.4']);
    const many = [0, 1, 2, 3, 4, 5].map((seed) => shown(10000, seed));
    expect(many.every((r) => r.kind === 'claim')).toBe(true);
    expect(many.map((r) => r.k)).toEqual(['58.1', '59.4', '58.3', '57.5', '58.8', '60.0']);
    // the gauge draws 80 units per unit of S: at 10000 shots the ±σ bar (2.3 units long) is hidden by the dot (13 units)
    expect(2 * stdErrS(rows.map((r) => r.E), 10000) * 80).toBeLessThan(13);
  });

  it('"about half of the runs land above 2√2 at any shot count" (when the exact S is 2√2)', () => {
    const rows = BELL_OPT();
    for (const shots of [10, 100, 10000]) {
      let above = 0;
      const seeds = 400;
      for (let seed = 0; seed < seeds; seed++) if (sampleRun(rows, shots, seed).sHat > CHSH_QUANTUM_BOUND) above++;
      expect(above / seeds).toBeGreaterThan(0.4);
      expect(above / seeds).toBeLessThan(0.6);
    }
    // … and it is not a general statement: at the product-state preset it never happens
    const p = loadPreset(1);
    const pr = chshRows(prepare(p.step, p.alpha), p.a, p.a2, p.b, p.b2);
    for (let seed = 0; seed < 50; seed++) expect(sampleRun(pr, 10, seed).sHat).toBeLessThanOrEqual(2);
  });
});
