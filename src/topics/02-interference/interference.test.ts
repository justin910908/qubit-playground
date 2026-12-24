import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { applyChannel, applyGate, applyUnitaryD, basisState, densityFromState, gates, makeRng, phaseDamping, probabilities, probabilitiesD, sampleCounts } from '../../core';
import { SEED_MAX } from '../../platform/ui/controls';
import { decodeState, encodeState } from '../../platform/urlstate';
import { type SampleResponse, handleRequest, jobProblem, runJob } from '../../platform/worker/jobs';
import Widget from './Widget';
import {
  type C,
  DEFAULTS,
  ETA_STEP,
  PHI_STEP,
  SHOT_OPTIONS,
  SWEEP_POINTS,
  TWO_PI,
  coherentProb,
  fmtProb,
  fractionDigits,
  fringeCurve,
  fringeProbs,
  incoherentProb,
  nearestSweepIndex,
  pathAmplitudes,
  pathOpacity,
  readState,
  shown,
  shownSample,
  stdErr,
  sumPaths,
  sweepJobs,
  sweepKey,
  sweepPhis,
  sweepZeros,
  visibility,
  weightedProb,
} from './logic';
import presets from './presets';

const rel = (got: number, want: number, tol = 1e-6): void => expect(Math.abs(got - want)).toBeLessThanOrEqual(tol * Math.abs(want));

/** Every position the two sliders can reach: φ = k·π/48 (k = 0 … 96), η = j·0.05 (j = 0 … 20). */
const GRID: Array<{ phi: number; eta: number }> = [];
for (let k = 0; k <= 96; k++) for (let j = 0; j <= 20; j++) GRID.push({ phi: Math.min(TWO_PI, k * PHI_STEP), eta: readState({ ...DEFAULTS, eta: j * ETA_STEP }).eta });
/** A printed probability back in thousandths (whole number). */
const milli = (text: string): number => Math.round(Number(text) * 1000);
/** The state the widget is in after a preset link is opened (the link is written and read by the platform). */
const afterPreset = (i: number): typeof DEFAULTS => readState(decodeState(`#${encodeState(presets[i]!.state)}`, DEFAULTS));
const page = (lang: 'zh' | 'en'): string => readFileSync(join(import.meta.dirname, `${lang}.mdx`), 'utf8');

describe('topic 2 · interference', () => {
  it('golden: H, Rz(π/3), H on |0⟩ gives P(0) = 0.75; p(π/3) gives the same (global phase)', () => {
    let s = applyGate(basisState(1), gates.H, [0]);
    s = applyGate(s, gates.rz(Math.PI / 3), [0]);
    s = applyGate(s, gates.H, [0]);
    rel(probabilities(s)[0]!, 0.75);
    rel(fringeProbs(Math.PI / 3, 0)[0], 0.75);
    rel(fringeProbs(Math.PI / 3, 0)[1], 0.25);
  });

  it('fringeProbs matches the closed form (1 + (1−η)cos φ)/2 of physics.md §2', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 200; i++) {
      const phi = rng.next() * 2 * Math.PI;
      const eta = i < 3 ? [0, 1, 0.5][i]! : rng.next();
      const [p0, p1] = fringeProbs(phi, eta);
      expect(p0).toBeCloseTo((1 + (1 - eta) * Math.cos(phi)) / 2, 12);
      expect(p0 + p1).toBeCloseTo(1, 12);
    }
    expect(fringeProbs(0, 0)[0]).toBeCloseTo(1, 12);
    expect(fringeProbs(Math.PI, 0)[0]).toBeCloseTo(0, 12);
  });

  it('control group: a full mid-circuit measurement gives 0.5 for every φ', () => {
    for (const phi of sweepPhis()) expect(fringeProbs(phi, 1)[0]).toBeCloseTo(0.5, 12);
  });

  it('path amplitudes: the sum equals the state-vector amplitude, |sum|² equals the core probability at η = 0', () => {
    for (const phi of [0, 0.3, Math.PI / 3, Math.PI / 2, Math.PI, 4.4, 2 * Math.PI]) {
      let s = applyGate(basisState(1), gates.H, [0]);
      s = applyGate(s, gates.phase(phi), [0]);
      s = applyGate(s, gates.H, [0]);
      const { out0, out1 } = pathAmplitudes(phi);
      expect(sumPaths(out0)[0]).toBeCloseTo(s.re[0]!, 12);
      expect(sumPaths(out0)[1]).toBeCloseTo(s.im[0]!, 12);
      expect(sumPaths(out1)[0]).toBeCloseTo(s.re[1]!, 12);
      expect(sumPaths(out1)[1]).toBeCloseTo(s.im[1]!, 12);
      const core = fringeProbs(phi, 0);
      expect(coherentProb(out0)).toBeCloseTo(core[0], 12);
      expect(coherentProb(out1)).toBeCloseTo(core[1], 12);
      expect(incoherentProb(out0)).toBeCloseTo(0.5, 12);
      expect(incoherentProb(out1)).toBeCloseTo(0.5, 12);
    }
  });

  it('phasor picture for any η: (1−η)|sum|² + η(¼+¼) equals the density-matrix probability', () => {
    const rng = makeRng(77);
    for (let i = 0; i < 200; i++) {
      const phi = rng.next() * 2 * Math.PI;
      const eta = rng.next();
      const { out0, out1 } = pathAmplitudes(phi);
      const core = fringeProbs(phi, eta);
      expect(weightedProb(out0, eta)).toBeCloseTo(core[0], 12);
      expect(weightedProb(out1, eta)).toBeCloseTo(core[1], 12);
    }
  });

  it('visibility is 1 − η', () => {
    for (const eta of [0, 0.25, 0.5, 0.8, 1]) expect(visibility(eta)).toBeCloseTo(1 - eta, 12);
  });

  it('measureAndForget(η) acts like phase damping with √(1−λ) = 1−η (physics.md §2)', () => {
    const eta = 0.35;
    const phi = 1.234;
    let d = densityFromState(basisState(1));
    d = applyUnitaryD(d, gates.H, [0]);
    d = applyUnitaryD(d, gates.phase(phi), [0]);
    d = applyChannel(d, phaseDamping(1 - (1 - eta) ** 2), [0]);
    d = applyUnitaryD(d, gates.H, [0]);
    expect(probabilitiesD(d)[0]!).toBeCloseTo(fringeProbs(phi, eta)[0], 12);
  });

  it('numbers quoted in the page text', () => {
    // Task 2: resultant lengths at φ = π/3
    const { out0, out1 } = pathAmplitudes(Math.PI / 3);
    expect(Math.hypot(...sumPaths(out0))).toBeCloseTo(0.866, 3);
    expect(Math.hypot(...sumPaths(out1))).toBeCloseTo(0.5, 12);
    // Task 4: η = 0.5 → fringe between 0.25 and 0.75; 0.625 at φ = π/3
    rel(fringeProbs(0, 0.5)[0], 0.75);
    rel(fringeProbs(Math.PI, 0.5)[0], 0.25);
    rel(fringeProbs(Math.PI / 3, 0.5)[0], 0.625);
    // Task 5: standard errors at φ = π/2
    rel(stdErr(fringeProbs(Math.PI / 2, 0)[0], 100), 0.05);
    rel(stdErr(fringeProbs(Math.PI / 2, 0)[0], 10000), 0.005);
    expect(stdErr(1, 100)).toBe(0);
    // Self-check 1: φ = π/2
    rel(fringeProbs(Math.PI / 2, 0)[0], 0.5);
    rel(Math.hypot(...sumPaths(pathAmplitudes(Math.PI / 2).out0)), Math.SQRT1_2);
    // Self-check 3: a fringe between 0.1 and 0.9 has V = 0.8, i.e. η = 0.2
    rel(fringeProbs(0, 0.2)[0], 0.9);
    rel(fringeProbs(Math.PI, 0.2)[0], 0.1);
    rel(visibility(0.2), 0.8);
    rel((0.9 - 0.1) / (0.9 + 0.1), 0.8);
  });

  it('curve and sweep helpers', () => {
    const curve = fringeCurve(0, 96);
    expect(curve).toHaveLength(97);
    expect(curve[0]![1]).toBeCloseTo(1, 12);
    expect(curve[48]![0]).toBeCloseTo(Math.PI, 12);
    expect(curve[48]![1]).toBeCloseTo(0, 12);
    const phis = sweepPhis();
    expect(phis).toHaveLength(25);
    expect(phis[4]!).toBeCloseTo(Math.PI / 3, 12);
    expect(phis[24]!).toBeCloseTo(2 * Math.PI, 12);
    expect(nearestSweepIndex(Math.PI / 3)).toBe(4);
    expect(nearestSweepIndex(Math.PI)).toBe(12);
    expect(nearestSweepIndex(0.1)).toBe(0);
    expect(nearestSweepIndex(2 * Math.PI)).toBe(24);
    expect(SWEEP_POINTS).toBe(25);
    // the φ slider reaches every sweep phase exactly (π/12 = 4 slider steps)
    phis.forEach((x, i) => expect(Math.abs(x - 4 * i * PHI_STEP)).toBeLessThan(1e-12));
  });

  it('sweep jobs are seeded, reproducible and consistent with the exact curve', () => {
    const a = sweepJobs(0, 10000, 3);
    const b = sweepJobs(0, 10000, 3);
    expect(a).toEqual(b);
    expect(new Set(a.map((j) => j.seed)).size).toBe(25);
    expect(sweepJobs(0, 10000, 4)[0]!.seed).not.toBe(a[0]!.seed);
    a.forEach((job, i) => {
      const counts = sampleCounts(job.probs, job.shots, makeRng(job.seed));
      const again = sampleCounts(b[i]!.probs, b[i]!.shots, makeRng(b[i]!.seed));
      expect(Array.from(counts)).toEqual(Array.from(again));
      const p = job.probs[0]!;
      expect(Math.abs(counts[0]! / job.shots - p)).toBeLessThanOrEqual(5 * stdErr(p, job.shots) + 1e-12);
    });
  });

  // ------------------------------------------------------------------ URL state

  it('readState: whatever a link carries becomes a usable state', () => {
    expect(readState(DEFAULTS)).toEqual(DEFAULTS);
    // φ is clamped to 0 … 2π
    expect(readState({ ...DEFAULTS, phi: -1 }).phi).toBe(0);
    expect(readState({ ...DEFAULTS, phi: 7 }).phi).toBe(TWO_PI);
    expect(readState({ ...DEFAULTS, phi: 1e300 }).phi).toBe(TWO_PI);
    expect(readState({ ...DEFAULTS, phi: 1 }).phi).toBe(1);
    expect(readState({ ...DEFAULTS, phi: Number.NaN }).phi).toBe(DEFAULTS.phi);
    // η is clamped to 0 … 1 and moved to the nearest slider position
    expect(readState({ ...DEFAULTS, eta: 7 }).eta).toBe(1);
    expect(readState({ ...DEFAULTS, eta: -2 }).eta).toBe(0);
    expect(readState({ ...DEFAULTS, eta: 0.123 }).eta).toBe(0.1);
    expect(readState({ ...DEFAULTS, eta: 0.15000000000000002 }).eta).toBe(0.15);
    expect(readState({ ...DEFAULTS, eta: Number.POSITIVE_INFINITY }).eta).toBe(DEFAULTS.eta);
    for (let j = 0; j <= 20; j++) expect(readState({ ...DEFAULTS, eta: j * ETA_STEP }).eta).toBe(Number((j / 20).toFixed(2)));
    // shots: only the offered values
    for (const n of SHOT_OPTIONS) expect(readState({ ...DEFAULTS, shots: n }).shots).toBe(n);
    for (const bad of [1e11, 0, -5, 99.5, 12345, Number.NaN, Number.POSITIVE_INFINITY]) expect(readState({ ...DEFAULTS, shots: bad }).shots).toBe(DEFAULTS.shots);
    expect(SHOT_OPTIONS).toContain(DEFAULTS.shots);
    // seed: a whole number in 0 … 2³² − 1
    expect(readState({ ...DEFAULTS, seed: -3.7 }).seed).toBe(0);
    expect(readState({ ...DEFAULTS, seed: 2.9 }).seed).toBe(2);
    expect(readState({ ...DEFAULTS, seed: 1e305 }).seed).toBe(SEED_MAX);
    expect(readState({ ...DEFAULTS, seed: Number.NaN }).seed).toBe(DEFAULTS.seed);
    expect(readState({ ...DEFAULTS, seed: 20261224 }).seed).toBe(20261224);
    // straight from a hand-typed link
    expect(readState(decodeState('#phi=99&eta=-4&shots=1e11&seed=-3.7', DEFAULTS))).toEqual({ phi: TWO_PI, eta: 0, shots: 100, seed: 0 });
  });

  it('a state from readState always gives sampling jobs the worker accepts, with one random stream per phase', () => {
    for (const raw of [DEFAULTS, { phi: 99, eta: 0.37, shots: 1e11, seed: 1e305 }, { phi: 0, eta: 1, shots: 10000, seed: SEED_MAX }, { phi: 0, eta: 0, shots: 10, seed: -1 }]) {
      const { eta, shots, seed } = readState(raw);
      const jobs = sweepJobs(eta, shots, seed);
      expect(jobs).toHaveLength(SWEEP_POINTS);
      for (const job of jobs) {
        expect(jobProblem(job)).toBeNull();
        expect(Number.isSafeInteger(job.seed)).toBe(true);
      }
      // makeRng reads the seed modulo 2³²: the 25 seeds must still differ after that
      expect(new Set(jobs.map((j) => j.seed % 2 ** 32)).size).toBe(SWEEP_POINTS);
      const answers: SampleResponse[] = [];
      handleRequest({ id: 1, jobs }, (m) => answers.push(m));
      const last = answers.at(-1)!;
      expect(last.kind).toBe('done');
      if (last.kind === 'done') expect(sweepZeros(last.counts, shots)).not.toBeNull();
    }
  });

  // ------------------------------------------------------------------ samples belong to their parameters

  it('sweepKey changes with every sampling parameter; sweepZeros refuses counts of another shot count', () => {
    const k = sweepKey(0.5, 100, 1);
    expect(sweepKey(0.5, 100, 1)).toBe(k);
    expect(sweepKey(0.55, 100, 1)).not.toBe(k);
    expect(sweepKey(0.5, 1000, 1)).not.toBe(k);
    expect(sweepKey(0.5, 100, 2)).not.toBe(k);

    const counts = sweepJobs(0, 100, 1).map(runJob);
    const zeros = sweepZeros(counts, 100)!;
    expect(zeros).toHaveLength(SWEEP_POINTS);
    zeros.forEach((n0, i) => expect(n0).toBe(counts[i]![0]));
    // counts of a 100-shot sweep must never be divided by another shot count
    expect(sweepZeros(counts, 10000)).toBeNull();
    expect(sweepZeros(counts, 10)).toBeNull();
    expect(sweepZeros(null, 100)).toBeNull();
    expect(sweepZeros(counts.slice(1), 100)).toBeNull();
    expect(sweepZeros([...counts.slice(1), [100]], 100)).toBeNull();
    expect(sweepZeros([...counts.slice(1), [50.5, 49.5]], 100)).toBeNull();
    expect(sweepZeros([...counts.slice(1), [-1, 101]], 100)).toBeNull();
  });

  // ------------------------------------------------------------------ printed numbers

  it('fmtProb: 3 decimals, a rounding tie goes up whichever side floating-point noise put it on', () => {
    expect(fmtProb(0.7374999999999999)).toBe('0.738');
    expect(fmtProb(0.7375000000000002)).toBe('0.738');
    expect(fmtProb(0.7374)).toBe('0.737');
    expect(fmtProb(0.7376)).toBe('0.738');
    expect(fmtProb(-1e-17)).toBe('0.000');
    expect(fmtProb(0)).toBe('0.000');
    expect(fmtProb(1)).toBe('1.000');
    expect(fmtProb(0.5)).toBe('0.500');
  });

  it('at the two rounding ties one P(0) is printed with one value, and P(0) + P(1) = 1.000', () => {
    // exact values 0.7375 / 0.2625 and 0.6875 / 0.3125
    expect(shown(Math.PI / 3, 0.05).p).toEqual(['0.738', '0.262']);
    expect(shown(Math.PI / 3, 0.25).p).toEqual(['0.688', '0.312']);
    expect(shown((2 * Math.PI) / 3, 0.05).p).toEqual(['0.263', '0.737']);
    // the two floating-point routes really do fall on different sides of the tie
    expect(fringeProbs(Math.PI / 3, 0.05)[0].toFixed(3)).not.toBe(weightedProb(pathAmplitudes(Math.PI / 3).out0, 0.05).toFixed(3));
  });

  it('over the whole slider grid every printed probability agrees with every other one', () => {
    expect(GRID).toHaveLength(97 * 21);
    let worstChain = 0;
    let worstSquare = 0;
    for (const { phi, eta } of GRID) {
      const s = shown(phi, eta);
      const exact = fringeProbs(phi, eta);
      const { out0, out1 } = pathAmplitudes(phi);
      const where = `φ = ${phi / Math.PI}π, η = ${eta}`;

      // P(0) and P(1) as printed add up to exactly 1.000, and each is the exact value rounded
      expect(milli(s.p[0]) + milli(s.p[1]), where).toBe(1000);
      expect(Math.abs(Number(s.p[0]) - exact[0]), where).toBeLessThanOrEqual(0.0005 + 1e-9);
      expect(Math.abs(Number(s.p[1]) - exact[1]), where).toBeLessThanOrEqual(0.0005 + 1e-9);

      // the phasor picture's own number, (1−η)|sum|² + η(¼+¼), prints as the same string
      expect(fmtProb(weightedProb(out0, eta)), where).toBe(s.p[0]);
      expect(Math.abs(Number(s.p[1]) - weightedProb(out1, eta)), where).toBeLessThanOrEqual(0.0005 + 1e-9);

      // |sum|² of the two outputs
      expect(milli(s.coherent[0]) + milli(s.coherent[1]), where).toBe(1000);
      expect(Math.abs(Number(s.coherent[0]) - coherentProb(out0)), where).toBeLessThanOrEqual(0.0005 + 1e-9);
      expect(Math.abs(Number(s.coherent[1]) - coherentProb(out1)), where).toBeLessThanOrEqual(0.0005 + 1e-9);
      expect(s.incoherent, where).toBe('0.500');
      if (eta === 0) expect(s.coherent, where).toEqual(s.p); // no mid measurement: P(k) is |sum|²
      if (eta === 1) expect(s.p, where).toEqual([s.incoherent, s.incoherent]); // always measured: P(k) is ¼ + ¼

      // weights, visibility and range
      expect(Number(s.wCoh), where).toBeCloseTo(1 - eta, 12);
      expect(Number(s.wInc), where).toBeCloseTo(eta, 12);
      expect(s.visibility, where).toBe(s.wCoh);
      expect(Number(s.lo), where).toBeCloseTo(eta / 2, 12);
      expect(milli(s.lo) + milli(s.hi), where).toBe(1000);
      expect(s.lo, where).toBe(shown(Math.PI, eta).p[0]);
      expect(s.hi, where).toBe(shown(0, eta).p[0]);

      // a copied link keeps 10 significant digits of φ: the reopened page prints the same numbers
      expect(shown(Number(phi.toPrecision(10)), eta), where).toEqual(s);
      // and so does a φ that differs by floating-point noise
      expect(shown(phi * (1 + 4e-16), eta), where).toEqual(s);

      // recomputing from the printed numbers (the widget says: at most 1 in the last digit)
      for (const k of [0, 1] as const) {
        const chain = Number(s.wCoh) * Number(s.coherent[k]) + Number(s.wInc) * Number(s.incoherent);
        worstChain = Math.max(worstChain, Math.abs(Math.round(chain * 1000 - 1e-6) - milli(s.p[k])), Math.abs(Math.round(chain * 1000 + 1e-6) - milli(s.p[k])));
        const square = Number(s.length[k]) ** 2;
        worstSquare = Math.max(worstSquare, Math.abs(Math.round(square * 1000 - 1e-6) - milli(s.coherent[k])), Math.abs(Math.round(square * 1000 + 1e-6) - milli(s.coherent[k])));
      }
    }
    expect(worstChain).toBeLessThanOrEqual(1);
    expect(worstSquare).toBeLessThanOrEqual(1);
  });

  it('the line about the nearest sampled point: exact fraction, exact P(0) as printed elsewhere, standard error', () => {
    expect(SHOT_OPTIONS.map(fractionDigits)).toEqual([3, 3, 3, 4]);
    // counts / shots is printed exactly for every offered shot count
    for (const shots of SHOT_OPTIONS) {
      for (const zeros of [0, 1, Math.floor(shots / 3), shots - 1, shots]) {
        const text = shownSample(zeros, shots, 1, 0.3).estimate;
        expect(Number(text) * shots).toBeCloseTo(zeros, 9);
      }
    }
    expect(shownSample(75, 100, Math.PI / 3, 0)).toEqual({ estimate: '0.750', exact: '0.750', stdErr: '0.043' });
    expect(shownSample(7512, 10000, Math.PI / 3, 0)).toEqual({ estimate: '0.7512', exact: '0.750', stdErr: '0.0043' });
    // the "exact" value in that line is the same string the big readout shows at that φ
    for (const { phi, eta } of GRID) expect(shownSample(1, 100, phi, eta).exact).toBe(shown(phi, eta).p[0]);
    const phis = sweepPhis();
    for (const eta of [0, 0.05, 0.25, 0.5, 1]) phis.forEach((x, i) => expect(shownSample(1, 100, x, eta).exact).toBe(shown(4 * i * PHI_STEP, eta).p[0]));
  });

  // ------------------------------------------------------------------ the page text, claim by claim

  it('Predict: H then H gives 0 with certainty; a measurement in between makes it 50%', () => {
    expect(fringeProbs(0, 0)).toEqual([1, 0]);
    expect(shown(0, 0).p).toEqual(['1.000', '0.000']);
    expect(shown(0, 1).p).toEqual(['0.500', '0.500']);
    // one H on |0⟩: 50% each
    const one = probabilities(applyGate(basisState(1), gates.H, [0]));
    expect(one[0]!).toBeCloseTo(0.5, 12);
    expect(one[1]!).toBeCloseTo(0.5, 12);
  });

  it('Predict / MathDetails: the path products built from the matrix elements of H and p(φ)', () => {
    const r = Math.SQRT1_2;
    // H: every element is 1/√2 except "1 → 1", which is −1/√2 (element [out][in] at index 2·out + in)
    expect(Array.from(gates.H.re)).toEqual([r, r, r, -r]);
    expect(Array.from(gates.H.im)).toEqual([0, 0, 0, 0]);
    const hEl = (out: number, inp: number): number => gates.H.re[2 * out + inp]!;
    for (const phi of [0, 0.7, Math.PI / 3, Math.PI, 5]) {
      const p = gates.phase(phi);
      expect([p.re[0], p.im[0], p.re[1], p.im[1], p.re[2], p.im[2]]).toEqual([1, 0, 0, 0, 0, 0]);
      const e: C = [p.re[3]!, p.im[3]!];
      expect(e[0]).toBeCloseTo(Math.cos(phi), 12);
      expect(e[1]).toBeCloseTo(Math.sin(phi), 12);
      const paths = pathAmplitudes(phi);
      ([0, 1] as const).forEach((out) => {
        const via0 = hEl(0, 0) * 1 * hEl(out, 0); // |0⟩ → |0⟩ → out
        const via1 = hEl(1, 0) * hEl(out, 1); // |0⟩ → |1⟩ → out, times e^{iφ}
        const got = out === 0 ? paths.out0 : paths.out1;
        expect(got[0][0]).toBeCloseTo(via0, 12);
        expect(got[0][1]).toBeCloseTo(0, 12);
        expect(got[1][0]).toBeCloseTo(via1 * e[0], 12);
        expect(got[1][1]).toBeCloseTo(via1 * e[1], 12);
      });
    }
    // φ = 0: the two paths into output 1 are +½ and −½, into output 0 both +½
    const at0 = pathAmplitudes(0);
    expect([at0.out0[0][0], at0.out0[1][0], at0.out1[0][0], at0.out1[1][0]]).toEqual([0.5, 0.5, 0.5, -0.5]);
    for (const path of [...at0.out0, ...at0.out1]) expect(Math.abs(path[1])).toBe(0);
  });

  it('Task 1: η = 0, φ from 0 to 2π', () => {
    expect(shown(0, 0)).toMatchObject({ p: ['1.000', '0.000'], length: ['1.000', '0.000'] });
    expect(shown(Math.PI, 0)).toMatchObject({ p: ['0.000', '1.000'], length: ['0.000', '1.000'] });
    expect(shown(TWO_PI, 0)).toMatchObject({ p: ['1.000', '0.000'], length: ['1.000', '0.000'] });
    expect(shown(96 * PHI_STEP, 0).p).toEqual(['1.000', '0.000']);
    expect(shown(48 * PHI_STEP, 0).p).toEqual(['0.000', '1.000']);
    // the curve is cos²(φ/2): falls monotonically to φ = π, then rises
    const curve = fringeCurve(0);
    curve.forEach(([phi, p]) => expect(p).toBeCloseTo(Math.cos(phi / 2) ** 2, 12));
    for (let i = 1; i <= 48; i++) expect(curve[i]![1]).toBeLessThan(curve[i - 1]![1]);
    for (let i = 49; i <= 96; i++) expect(curve[i]![1]).toBeGreaterThan(curve[i - 1]![1]);
  });

  it('Tasks 2–4: what each preset shows after its link is opened', () => {
    expect(presets.map((p) => p.label.zh)).toEqual(['φ = 0：建設性干涉', 'φ = π：破壞性干涉', 'φ = π/3 → P(0) = 0.75', '對照組：中間量測', '部分量測 η = 0.5']);
    expect([0, 1, 2, 3, 4].map((i) => shown(afterPreset(i).phi, afterPreset(i).eta).p)).toEqual([
      ['1.000', '0.000'],
      ['0.000', '1.000'],
      ['0.750', '0.250'],
      ['0.500', '0.500'],
      ['0.625', '0.375'],
    ]);
    // a preset link carries φ and η only: shots and seed go back to the defaults
    for (let i = 0; i < presets.length; i++) expect(afterPreset(i)).toMatchObject({ shots: DEFAULTS.shots, seed: DEFAULTS.seed });

    // Task 2
    const t2 = afterPreset(2);
    expect(t2.eta).toBe(0);
    expect(shown(t2.phi, t2.eta)).toMatchObject({ length: ['0.866', '0.500'], coherent: ['0.750', '0.250'], p: ['0.750', '0.250'] });
    for (const path of [...pathAmplitudes(t2.phi).out0, ...pathAmplitudes(t2.phi).out1]) expect(Math.hypot(...path)).toBeCloseTo(0.5, 12);

    // Task 3: control group, P(0) = 0.500 at every slider position; the bar is ¼ + ¼
    const t3 = afterPreset(3);
    expect(t3.eta).toBe(1);
    for (const { phi, eta } of GRID) if (eta === 1) expect(shown(phi, eta).p).toEqual(['0.500', '0.500']);
    for (const path of pathAmplitudes(1.234).out0) expect(path[0] ** 2 + path[1] ** 2).toBeCloseTo(0.25, 12);
    fringeCurve(1).forEach(([, p]) => expect(p).toBeCloseTo(0.5, 12));

    // Task 4: η = 0.5
    const t4 = afterPreset(4);
    expect(t4.eta).toBe(0.5);
    expect(shown(t4.phi, t4.eta)).toMatchObject({ p: ['0.625', '0.375'], wCoh: '0.50', wInc: '0.50', coherent: ['0.750', '0.250'], incoherent: '0.500', visibility: '0.50', lo: '0.250', hi: '0.750' });
    expect(0.5 * 0.75 + 0.5 * 0.5).toBe(0.625);
    const p4 = GRID.filter((g) => g.eta === 0.5).map((g) => fringeProbs(g.phi, g.eta)[0]);
    expect(Math.min(...p4)).toBeCloseTo(0.25, 12);
    expect(Math.max(...p4)).toBeCloseTo(0.75, 12);
  });

  it('Task 5: η = 0, φ = π/2; 100 shots with seed 1, then seed 2, then 10000 shots', () => {
    const phi = 24 * PHI_STEP; // the slider position that reads 0.500π
    expect((phi / Math.PI).toFixed(3)).toBe('0.500');
    const near = nearestSweepIndex(phi);
    expect(near).toBe(6);
    const at = sweepPhis()[near]!;
    expect(at).toBeCloseTo(Math.PI / 2, 12);
    expect((at / Math.PI).toFixed(3)).toBe('0.500');
    expect(shownSample(50, 100, at, 0)).toMatchObject({ exact: '0.500', stdErr: '0.050' });
    expect(shownSample(5000, 10000, at, 0)).toMatchObject({ exact: '0.500', stdErr: '0.0050' });
    rel(stdErr(0.5, 100) / stdErr(0.5, 10000), 10);

    // The reader gets here from the "Partial measurement" preset of Task 4: seed 1 and 100 shots are on screen.
    expect(afterPreset(4)).toMatchObject({ shots: 100, seed: 1 });

    for (const seed of [0, 1, 2, 3, 7, 42, 12345, 20261224, SEED_MAX]) {
      for (const shots of SHOT_OPTIONS) {
        const jobs = sweepJobs(0, shots, seed);
        // φ = 0 and φ = 2π: the probability is exactly 1, so every shot gives 0
        expect(jobs[0]!.probs).toEqual([1, 0]);
        expect(jobs[24]!.probs).toEqual([1, 0]);
        // φ = π: the probability is exactly 0, so no shot gives 0
        expect(sweepPhis()[12]).toBe(Math.PI);
        expect(jobs[12]!.probs).toEqual([0, 1]);
        const zeros = sweepZeros(jobs.map(runJob), shots)!;
        expect(zeros[0]).toBe(shots);
        expect(zeros[24]).toBe(shots);
        expect(zeros[12]).toBe(0);
        expect(sweepZeros(sweepJobs(0, shots, seed).map(runJob), shots)).toEqual(zeros); // same seed, same dots
        // the dots scatter around the exact curve: all within 5 standard errors
        sweepPhis().forEach((x, i) => {
          const p = fringeProbs(x, 0)[0];
          expect(Math.abs(zeros[i]! / shots - p)).toBeLessThanOrEqual(5 * stdErr(p, shots) + 1e-12);
        });
      }
    }

    // Seed 1 → seed 2 at 100 shots, as the task says: most of the 22 dots that can move do move.
    const dotsOf = (shots: number, seed: number): number[] => sweepZeros(sweepJobs(0, shots, seed).map(runJob), shots)!;
    const fixed = [0, 12, 24]; // φ = 0, π, 2π
    const movedBetween = (a: readonly number[], b: readonly number[]): number[] => a.map((_, i) => i).filter((i) => !fixed.includes(i) && a[i] !== b[i]);
    const a = dotsOf(100, 1);
    const b = dotsOf(100, 2);
    expect(a).not.toEqual(b);
    expect(a.map((_, i) => i).filter((i) => a[i] === b[i])).toEqual([0, 7, 11, 12, 16, 24]); // pinned: 3 of the 22 happen to coincide
    expect(movedBetween(a, b).length).toBe(19);
    // the line under the plot (nearest sampled point, φ = 0.500π) as quoted in the page text
    const line = (shots: number, seed: number): string => {
      const zeros = dotsOf(shots, seed)[near]!;
      return `${zeros} / ${shots} = ${shownSample(zeros, shots, at, 0).estimate}`;
    };
    expect(line(100, 1)).toBe('52 / 100 = 0.520');
    expect(line(100, 2)).toBe('47 / 100 = 0.470');
    expect(line(10000, 2)).toBe('5011 / 10000 = 0.5011'); // the last step of the task: 10000 shots, still seed 2
    for (const text of [page('zh'), page('en')]) {
      expect(text).toContain('52 / 100 = 0.520');
      expect(text).toContain('47 / 100 = 0.470');
    }
    expect(page('en')).toContain('change the seed from 1 to 2 and sample again; then change to "10000 shots"');
    expect(page('en')).toContain('The dots at φ = 0 and 2π sit exactly on 1 and the dot at φ = π exactly on 0');
    expect(page('en')).toContain('with another seed most of the other dots move');
    expect(page('zh')).toContain('把 seed 從 1 改成 2，再取樣一次；然後改成「10000 次」');
    expect(page('zh')).toContain('φ = 0 與 2π 的點一定剛好是 1，φ = π 的點一定剛好是 0');
    expect(page('zh')).toContain('換了 seed，其餘的圓點大多會移動');
    // "most" also holds for other choices of seed: any two neighbouring seeds out of 0 … 300 move more than half of the 22
    for (let seed = 0; seed < 300; seed++) expect(movedBetween(dotsOf(100, seed), dotsOf(100, seed + 1)).length, `seeds ${seed}, ${seed + 1}`).toBeGreaterThan(11);

    // more shots: closer to the line (root-mean-square distance over the sweep), for both seeds of the task
    const rms = (shots: number, seed: number): number => {
      const zeros = dotsOf(shots, seed);
      return Math.sqrt(sweepPhis().reduce((acc, x, i) => acc + (zeros[i]! / shots - fringeProbs(x, 0)[0]) ** 2, 0) / SWEEP_POINTS);
    };
    for (const seed of [1, 2]) expect(rms(10000, seed)).toBeLessThan(rms(100, seed));
  });

  it('Analogy: 0 to 4 times the output obtained with only one path connected', () => {
    const one: C[] = [[0.5, 0]]; // one path alone
    expect(coherentProb(one)).toBe(0.25);
    expect(coherentProb(pathAmplitudes(0).out0) / coherentProb(one)).toBeCloseTo(4, 12); // in phase
    expect(coherentProb(pathAmplitudes(Math.PI).out0) / coherentProb(one)).toBeCloseTo(0, 12); // opposite phase
    // whatever is missing at output 0 appears at output 1
    for (const phi of [0, 0.4, 2, Math.PI, 5.5]) {
      const { out0, out1 } = pathAmplitudes(phi);
      expect(coherentProb(out0) + coherentProb(out1)).toBeCloseTo(1, 12);
    }
  });

  it('both languages quote the preset names, the gate as lower-case p(φ), and the same numbers', () => {
    const zh = page('zh');
    const en = page('en');
    for (const i of [2, 3, 4]) {
      expect(zh).toContain(`「${presets[i]!.label.zh}」`);
      expect(en).toContain(`"${presets[i]!.label.en}"`);
    }
    for (const text of [zh, en]) {
      expect(text).toContain('p(φ)');
      expect(text).toContain('p(\\varphi)');
      expect(text).not.toContain('P(φ)');
      expect(text).not.toContain('P(\\varphi)');
      expect(text).not.toMatch(/N = \d/); // shot counts are written "100 次" / "100 shots", as on the badge
      for (const number of ['0.866', '0.750', '0.250', '0.500', '0.625', '0.50', '0.050', '0.0050', '0.707', '0.8', '0.2', '0.500π']) expect(text).toContain(number);
    }
    expect(en).toContain('0 to 4 times the output power obtained with only one path connected');
    expect(zh).toContain('「只接一條路徑時的輸出功率」的 0 到 4 倍');
  });

  it('the widget renders in both languages with the gate labelled p(φ) and the default numbers', () => {
    const zh = render(h(Widget, { lang: 'zh' }));
    const en = render(h(Widget, { lang: 'en' }));
    for (const html of [zh, en]) {
      expect(html).toContain('>p(φ)<');
      expect(html).not.toContain('P(φ)');
      expect(html).toContain('P(0) = 1.000');
      expect(html).toContain('P(1) = 0.000');
      expect(html).not.toMatch(/N = \d/);
      expect(html).not.toContain('NaN');
      expect(html).toContain('w-badge exact');
      expect(html).not.toContain('w-badge sampled'); // nothing sampled yet
    }
    expect(zh).toContain('100 次');
    expect(en).toContain('100 shots');
    expect(zh).toContain('在 25 個 φ 各取樣 100 次');
    expect(en).toContain('Sample 100 shots at 25 values of φ');
  });

  it('the fringe comes directly after the sliders, the big readout after the fringe', () => {
    for (const [lang, titles] of [['zh', ['參數', '條紋：P(0) 對 φ', '輸出機率']], ['en', ['Parameters', 'Fringe: P(0) versus φ', 'Output probabilities']]] as const) {
      const html = render(h(Widget, { lang }));
      const places = titles.map((title) => html.indexOf(`<h3>${title}`));
      expect(Math.min(...places)).toBeGreaterThan(0);
      expect(places).toEqual([...places].sort((a, b) => a - b));
    }
  });

  it('phasor diagrams: the tick labels are written after the circle and the arrows that cross them, on a plate; |sum|² is never faded', () => {
    const html = render(h(Widget, { lang: 'en' }));
    for (const piece of html.split('>Output ').slice(1, 3)) {
      const part = piece.split('</svg>')[0]!;
      const ticks = [...part.matchAll(/<rect[^>]*style="fill:var\(--surface\)"[^>]*><\/rect><text class="halo"[^>]*>(0\.5|1)<\/text>/g)];
      expect(ticks.map((m) => m[1])).toEqual(['0.5', '1']);
      expect(ticks[0]!.index).toBeGreaterThan(part.lastIndexOf('<circle'));
      expect(ticks[0]!.index).toBeGreaterThan(part.lastIndexOf('<polygon'));
      const sum = /<text([^>]*)>\|sum\|²/.exec(part);
      expect(sum).not.toBeNull();
      expect(sum![1]).not.toContain('opacity');
    }
  });

  it('the path arrows stay at 3:1 contrast or better when η = 1, in both themes (Task 3 is to watch one turn)', () => {
    const css = readFileSync(join(import.meta.dirname, '../../platform/styles/global.css'), 'utf8');
    const values = (name: string): string[] => [...css.matchAll(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'gi'))].map((m) => m[1]!);
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: readonly number[]): number =>
      c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const surfaces = values('surface');
    expect(new Set(surfaces).size).toBe(2); // light and dark
    expect(pathOpacity(0)).toBe(1);
    expect(pathOpacity(0.5)).toBeLessThan(1); // it does recede
    for (const name of ['c0', 'c1']) {
      const colours = values(name);
      expect(colours).toHaveLength(surfaces.length);
      colours.forEach((colour, i) => {
        const back = rgb(surfaces[i]!);
        const mixed = rgb(colour).map((v, k) => pathOpacity(1) * v + (1 - pathOpacity(1)) * back[k]!);
        const [a, b] = [lum(mixed), lum(back)];
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${name} ${colour} on ${surfaces[i]}`).toBeGreaterThanOrEqual(3);
      });
    }
  });
});
