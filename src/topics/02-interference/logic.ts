/** Pure logic of the interference widget (unit-tested in interference.test.ts). Physics: docs/physics.md §2. */
import { applyChannel, applyUnitaryD, basisState, densityFromState, gates, measureAndForget, probabilitiesD } from '../../core';
import { clampSeed } from '../../platform/ui/controls';
import { fx } from '../../platform/ui/format';
import type { SampleJob } from '../../platform/worker/jobs';

/** A complex number as [re, im]. */
export type C = readonly [number, number];

/** URL state of the widget. Every value read back from the URL goes through readState() first. */
export const DEFAULTS = { phi: 0, eta: 0, shots: 100, seed: 1 };
export type State = typeof DEFAULTS;

export const TWO_PI = 2 * Math.PI;
/** Slider steps: φ in 96 steps of π/48 over 0 … 2π, η in 20 steps of 0.05 over 0 … 1. */
export const PHI_STEP = Math.PI / 48;
export const ETA_STEP = 0.05;
/** The only shot counts the widget offers (shots per sweep phase). */
export const SHOT_OPTIONS: readonly number[] = [10, 100, 1000, 10000];
/** Number of phases in the sampled sweep (0 … 2π in steps of π/12). */
export const SWEEP_POINTS = 25;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Whatever the URL carried → a state the widget can use (a link can be typed by hand: #shots=1e11, #eta=7, #seed=-3.7).
 *   phi    clamped to 0 … 2π
 *   eta    clamped to 0 … 1 and moved to the nearest slider position (multiples of 0.05), so the two
 *          decimals printed for η and 1 − η are the exact values used in the computation
 *   shots  one of SHOT_OPTIONS, otherwise the default
 *   seed   a whole number in 0 … 2³² − 1 (clampSeed)
 * Anything that is not a finite number falls back to the default.
 */
export function readState(s: Readonly<State>): State {
  const phi = Number.isFinite(s.phi) ? Math.min(TWO_PI, Math.max(0, s.phi)) : DEFAULTS.phi;
  const eta = Number.isFinite(s.eta) ? clamp01(Math.round(s.eta / ETA_STEP) / Math.round(1 / ETA_STEP)) : DEFAULTS.eta;
  const shots = SHOT_OPTIONS.includes(s.shots) ? s.shots : DEFAULTS.shots;
  const seed = Number.isFinite(s.seed) ? clampSeed(s.seed) : DEFAULTS.seed;
  return { phi, eta, shots, seed };
}

/**
 * [P(0), P(1)] of the circuit |0⟩ → H → p(φ) → (with probability η: Z measurement, result discarded) → H → measure.
 * Computed with the core density-matrix simulator; this is the number every display uses.
 */
export function fringeProbs(phi: number, eta: number): [number, number] {
  let d = densityFromState(basisState(1));
  d = applyUnitaryD(d, gates.H, [0]);
  d = applyUnitaryD(d, gates.phase(phi), [0]);
  d = applyChannel(d, measureAndForget(clamp01(eta)), [0]);
  d = applyUnitaryD(d, gates.H, [0]);
  const p = probabilitiesD(d);
  return [clamp01(p[0]!), clamp01(p[1]!)];
}

/**
 * The two path contributions to each output amplitude.
 * Path "via |0⟩": (1/√2)(1)(1/√2) = ½ for both outputs.
 * Path "via |1⟩": (1/√2)(e^{iφ})(±1/√2) = ±½·e^{iφ} (+ for output 0, − for output 1).
 */
export function pathAmplitudes(phi: number): { out0: readonly [C, C]; out1: readonly [C, C] } {
  const c = Math.cos(phi) / 2;
  const s = Math.sin(phi) / 2;
  return {
    out0: [[0.5, 0], [c, s]],
    out1: [[0.5, 0], [-c, -s]],
  };
}

export function sumPaths(paths: readonly C[]): C {
  return [paths.reduce((a, p) => a + p[0], 0), paths.reduce((a, p) => a + p[1], 0)];
}

/** Paths indistinguishable: add amplitudes, then square (Born rule). */
export function coherentProb(paths: readonly C[]): number {
  const [re, im] = sumPaths(paths);
  return re * re + im * im;
}

/** Path known (measured in the middle): square each amplitude, then add. No cross term. */
export function incoherentProb(paths: readonly C[]): number {
  return paths.reduce((a, p) => a + p[0] * p[0] + p[1] * p[1], 0);
}

/** The phasor picture's number: (1−η)·|sum|² + η·Σ|path|². Must equal fringeProbs (tested). */
export function weightedProb(paths: readonly C[], eta: number): number {
  return (1 - eta) * coherentProb(paths) + eta * incoherentProb(paths);
}

/**
 * Opacity of the two path arrows: they fade as η grows (they can no longer be added), but stay at a
 * contrast of at least 3:1 against the panel in both colour themes (tested), because Task 3 is to watch them turn.
 */
export function pathOpacity(eta: number): number {
  return 1 - 0.3 * clamp01(eta);
}

/** Fringe visibility (Pmax − Pmin)/(Pmax + Pmin) of P(0) over φ, read off the simulated extremes. */
export function visibility(eta: number): number {
  const hi = fringeProbs(0, eta)[0];
  const lo = fringeProbs(Math.PI, eta)[0];
  return (hi - lo) / (hi + lo);
}

/** n+1 points (φ, P(0)) over 0..2π for the plot. */
export function fringeCurve(eta: number, n = 96): Array<[number, number]> {
  return Array.from({ length: n + 1 }, (_, i) => {
    const phi = (i / n) * 2 * Math.PI;
    return [phi, fringeProbs(phi, eta)[0]] as [number, number];
  });
}

/** k equally spaced phases from 0 to 2π inclusive (k = 25 → steps of π/12). */
export function sweepPhis(k = SWEEP_POINTS): number[] {
  return Array.from({ length: k }, (_, i) => (i / (k - 1)) * 2 * Math.PI);
}

/**
 * One sampling job per sweep phase; each phase gets its own reproducible seed, seed·1009 + i.
 * For a seed from readState() (0 … 2³² − 1) this stays far below 2⁵³, so the + i is never lost to
 * rounding, and the k seeds are consecutive whole numbers: k different random streams.
 */
export function sweepJobs(eta: number, shots: number, seed: number, k = SWEEP_POINTS): SampleJob[] {
  return sweepPhis(k).map((phi, i) => ({ probs: fringeProbs(phi, eta), shots, seed: seed * 1009 + i }));
}

/** Names the parameters a set of samples was drawn with. Samples are shown only while it still matches. */
export function sweepKey(eta: number, shots: number, seed: number): string {
  return `${eta}|${shots}|${seed}`;
}

/**
 * Number of 0 outcomes per sweep phase, or null when `counts` is not the answer to a sweep of `shots`
 * shots: there must be one [n0, n1] pair of whole numbers per phase, with n0 + n1 = shots.
 * (Old counts divided by a new shot count would be a wrong frequency.)
 */
export function sweepZeros(counts: ReadonlyArray<readonly number[]> | null, shots: number, k = SWEEP_POINTS): number[] | null {
  if (!counts || counts.length !== k) return null;
  const zeros: number[] = [];
  for (const row of counts) {
    if (row.length !== 2) return null;
    const [n0, n1] = row as readonly [number, number];
    if (!Number.isInteger(n0) || !Number.isInteger(n1) || n0 < 0 || n1 < 0 || n0 + n1 !== shots) return null;
    zeros.push(n0);
  }
  return zeros;
}

/** Index of the sweep phase closest to φ, for φ in 0 … 2π. */
export function nearestSweepIndex(phi: number, k = SWEEP_POINTS): number {
  const step = (2 * Math.PI) / (k - 1);
  return Math.min(k - 1, Math.max(0, Math.round(phi / step)));
}

/** Standard error of an estimated probability after `shots` independent shots (binomial): √(p(1−p)/shots). */
export function stdErr(p: number, shots: number): number {
  return Math.sqrt((p * (1 - p)) / shots);
}

// ---------------------------------------------------------------------------------------------
// The numbers as they are printed. The widget prints nothing about a probability that does not
// come from here, so one quantity can never appear with two different values on one screen.
// ---------------------------------------------------------------------------------------------

/**
 * A probability in thousandths, rounded half up. The 1e-6 makes a value that sits on a rounding tie
 * (0.7375 at φ = π/3, η = 0.05) round up whichever side floating-point noise, or the 10 digits of φ
 * kept in the URL, put it on: both shift the probability by less than 1e-9.
 */
function thousandths(p: number): number {
  return Math.round(p * 1000 + 1e-6);
}

/** A probability printed with 3 decimals. */
export function fmtProb(p: number): string {
  return fx(thousandths(p) / 1000, 3);
}

/** A pair of probabilities that add up to 1, printed so that the two printed numbers add up to exactly 1.000. */
function fmtPair(first: number): [string, string] {
  const k = Math.min(1000, Math.max(0, thousandths(first)));
  return [fx(k / 1000, 3), fx((1000 - k) / 1000, 3)];
}

export interface Shown {
  /** P(0) and P(1): the readout, both phasor panels, the explanation and the marker on the fringe. */
  p: [string, string];
  /** Length of the resultant arrow |sum| of output 0 and output 1. */
  length: [string, string];
  /** |sum|² of output 0 and output 1 (the two add up to 1.000). */
  coherent: [string, string];
  /** ¼ + ¼, the sum of the squared path amplitudes (the same for both outputs). */
  incoherent: string;
  /** The weights 1 − η and η. */
  wCoh: string;
  wInc: string;
  /** Fringe visibility and the lowest / highest P(0) over φ. */
  visibility: string;
  lo: string;
  hi: string;
}

/** Every number the widget prints for the state (φ, η). */
export function shown(phi: number, eta: number): Shown {
  const { out0, out1 } = pathAmplitudes(phi);
  const [lo, hi] = fmtPair(fringeProbs(Math.PI, eta)[0]);
  return {
    p: fmtPair(fringeProbs(phi, eta)[0]),
    length: [fx(Math.hypot(...sumPaths(out0)), 3), fx(Math.hypot(...sumPaths(out1)), 3)],
    coherent: fmtPair(coherentProb(out0)),
    incoherent: fmtProb(incoherentProb(out0)),
    wCoh: fx(1 - eta, 2),
    wInc: fx(eta, 2),
    visibility: fx(visibility(eta), 2),
    lo,
    hi,
  };
}

/** Decimals needed to print counts / shots exactly: 3, or 4 for 10000 shots. */
export function fractionDigits(shots: number): number {
  return Math.max(3, String(Math.round(shots)).length - 1);
}

export interface ShownSample {
  /** counts / shots, printed exactly (shots is a power of ten). */
  estimate: string;
  /** Exact P(0) at the sampled phase, printed like every other probability. */
  exact: string;
  /** √(p(1−p)/shots) from the exact p, with the same number of decimals as the estimate. */
  stdErr: string;
}

/** The text of the "sampled point nearest the current φ" line. */
export function shownSample(zeros: number, shots: number, phi: number, eta: number): ShownSample {
  const digits = fractionDigits(shots);
  return {
    estimate: fx(zeros / shots, digits),
    exact: shown(phi, eta).p[0],
    stdErr: fx(stdErr(fringeProbs(phi, eta)[0], shots), digits),
  };
}
