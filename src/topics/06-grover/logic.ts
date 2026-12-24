/** Pure logic of the Grover widget (unit-tested in grover.test.ts). Physics: docs/physics.md §6. */
import { groverAmplitudes, groverOptimal, groverSuccess, groverTheta } from '../../core';

export const N_QUBITS_MIN = 2;
export const N_QUBITS_MAX = 10;
/** Up to this many items every amplitude gets its own bar; above it the chart shows a two-bar summary. */
export const FULL_BARS_MAX = 64;

/**
 * Largest iteration count offered by the slider: about two and a half periods of
 * P_k = sin²((2k+1)θ), whose period in k is π/(2θ); never fewer than 8.
 */
export function kMax(N: number, M: number): number {
  return Math.max(8, Math.ceil((1.25 * Math.PI) / groverTheta(N, M)));
}

/**
 * Sanitise URL values: n ∈ [2, 10] qubits, N = 2ⁿ, M ∈ [1, N/2], k ∈ [0, kMax].
 * `half` (the oracle of iteration k+1 has been applied, its diffusion step not yet) survives only
 * below kMax: there is no iteration kMax+1 to be halfway through.
 */
export function clampParams(
  n: number,
  M: number,
  k: number,
  half = false,
): { n: number; N: number; M: number; k: number; kmax: number; half: boolean } {
  const int = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Number.isFinite(v) ? Math.round(v) : lo));
  const nn = int(n, N_QUBITS_MIN, N_QUBITS_MAX);
  const N = 2 ** nn;
  const MM = int(M, 1, N / 2);
  const kmax = kMax(N, MM);
  const kk = int(k, 0, kmax);
  return { n: nn, N, M: MM, k: kk, kmax, half: half === true && kk < kmax };
}

/** Shot counts offered by the sampling panel. */
export const SHOT_OPTIONS: readonly number[] = [10, 100, 1000, 10000, 100000];
export const DEFAULT_SHOTS = 1000;
/** A shot count read from the URL: one of SHOT_OPTIONS, anything else falls back to the default. */
export function clampShotOption(v: number): number {
  return SHOT_OPTIONS.includes(v) ? v : DEFAULT_SHOTS;
}

/** Which items are marked in the picture: M indices spread evenly, floor((2i+1)N/(2M)) for i = 0…M−1. */
export function markedIndices(N: number, M: number): number[] {
  return Array.from({ length: M }, (_, i) => Math.floor(((2 * i + 1) * N) / (2 * M)));
}

export interface AmpStep {
  /** Amplitude of each marked item. */
  marked: number;
  /** Amplitude of each unmarked item. */
  unmarked: number;
  /** Mean of all N amplitudes — the diffusion step reflects every amplitude about this value. */
  mean: number;
}

/**
 * Amplitudes after k full iterations (half = false), or after k iterations plus the oracle of
 * iteration k+1 but before its diffusion step (half = true): the oracle flips the sign of the marked amplitudes.
 */
export function ampStep(N: number, M: number, k: number, half: boolean): AmpStep {
  const a = groverAmplitudes(N, M, k);
  const marked = half ? -a.marked : a.marked;
  return { marked, unmarked: a.unmarked, mean: ((N - M) * a.unmarked + M * marked) / N };
}

/** Inversion about the mean: a → 2·mean − a. Applied to a half-step it must give iteration k+1. */
export function diffuse(s: AmpStep): { marked: number; unmarked: number } {
  return { marked: 2 * s.mean - s.marked, unmarked: 2 * s.mean - s.unmarked };
}

/** All N amplitudes, with the marked items at `markedIndices`. */
export function fullAmplitudes(N: number, M: number, k: number, half: boolean): Float64Array {
  const s = ampStep(N, M, k, half);
  const out = new Float64Array(N).fill(s.unmarked);
  for (const i of markedIndices(N, M)) out[i] = s.marked;
  return out;
}

/**
 * Angle of the state from the |α⟩ axis in the (|α⟩, |β⟩) plane: (2k+1)θ after k iterations;
 * the oracle reflects about the |α⟩ axis, so the half step sits at −(2k+1)θ.
 */
export function stateAngle(N: number, M: number, k: number, half: boolean): number {
  const a = (2 * k + 1) * groverTheta(N, M);
  return half ? -a : a;
}

/** Reflection of the direction at angle `a` about the axis at angle `axis` (both in radians). */
export function reflectAngle(a: number, axis: number): number {
  return 2 * axis - a;
}

/** P_k for k = 0…kmax as chart points. */
export function successSeries(N: number, M: number, kmax: number): Array<[number, number]> {
  return Array.from({ length: kmax + 1 }, (_, k) => [k, groverSuccess(N, M, k)] as [number, number]);
}

/**
 * Classical random search without replacement: probability that at least one of the M marked
 * items is among k distinct queried items, 1 − C(N−M, k)/C(N, k).
 */
export function classicalFound(N: number, M: number, k: number): number {
  if (k >= N - M + 1) return 1;
  let miss = 1;
  for (let i = 0; i < k; i++) miss *= (N - M - i) / (N - i);
  return 1 - miss;
}

/**
 * Classical random search scored by the same rule as Grover's P_k: spend k queries, then hand in
 * ONE answer that is not checked any more. Grover hands in its measurement result; the classical
 * searcher hands in a marked item if one of its k distinct queries hit one, and otherwise a random
 * item among the N − k it has not queried. It fails only if all k queries AND the guess miss:
 *   C(N−M, k)/C(N, k) · (N−M−k)/(N−k) = C(N−M, k+1)/C(N, k+1),
 * so the success probability is classicalFound(N, M, k + 1). At k = 0 it is M/N, like Grover's P_0.
 */
export function classicalSuccess(N: number, M: number, k: number): number {
  return classicalFound(N, M, k + 1);
}

/** classicalSuccess for k = 0…kmax as chart points: same horizontal axis and same scoring rule as successSeries. */
export function classicalSeries(N: number, M: number, kmax: number): Array<[number, number]> {
  return Array.from({ length: kmax + 1 }, (_, k) => [k, classicalSuccess(N, M, k)] as [number, number]);
}

/**
 * Classical random search without replacement: mean number of queries until the first marked item
 * is found, (N+1)/(M+1). A number of queries, not a probability — a different notion from classicalSuccess.
 */
export function classicalMeanQueries(N: number, M: number): number {
  return (N + 1) / (M + 1);
}

/** Success probability at the optimal iteration count. */
export function peakSuccess(N: number, M: number): number {
  return groverSuccess(N, M, groverOptimal(N, M));
}

/** Two success probabilities closer than this count as equal (exact ties differ only by round-off, about 1e-15). */
export const P_TOL = 1e-9;

export type Change = 'up' | 'down' | 'same';
/**
 * Where k stands on the curve P_k = sin²((2k+1)θ):
 *   constant  θ = 45° (M = N/2): every iteration turns the state by 90° and P_k = 1/2 for all k
 *   before    k < k_opt, still on the way to the first peak
 *   peak      k = k_opt, the first peak
 *   past      k > k_opt: P_k keeps oscillating, so it may be falling, rising again or at a later peak
 */
export type Place = 'constant' | 'before' | 'peak' | 'past';
export interface KStatus {
  place: Place;
  /** What one more iteration does to the success probability: P_{k+1} compared with P_k. */
  next: Change;
  /** k is past the first peak AND its success probability is lower than at the first peak. */
  worseThanFirstPeak: boolean;
}

/** Classification of the iteration count k, used for the explanation text and the colour of the readout. */
export function kStatus(N: number, M: number, k: number): KStatus {
  const kopt = groverOptimal(N, M);
  const p = groverSuccess(N, M, k);
  const d = groverSuccess(N, M, k + 1) - p;
  const next: Change = d > P_TOL ? 'up' : d < -P_TOL ? 'down' : 'same';
  const place: Place = 2 * M === N ? 'constant' : k < kopt ? 'before' : k === kopt ? 'peak' : 'past';
  return { place, next, worseThanFirstPeak: k > kopt && p < peakSuccess(N, M) - P_TOL };
}

/**
 * What the oracle of iteration k+1 does to the mean of all N amplitudes. It flips the sign of the
 * marked amplitudes, so the mean changes by −2·M·(marked amplitude)/N: down when the marked
 * amplitude was positive, up when it was negative.
 */
export function oracleMeanMove(N: number, M: number, k: number): Change {
  const d = ampStep(N, M, k, true).mean - ampStep(N, M, k, false).mean;
  return d < 0 ? 'down' : d > 0 ? 'up' : 'same';
}

/**
 * Decimals for a "before → after" pair quoted in the half-step text: 4 as everywhere else, or 6
 * when four would print the same number twice (one marked item among many moves the mean very
 * little; a marked amplitude can be within 0.00005 of zero, where a and −a would both print 0.0000).
 */
export function distinctDecimals(before: number, after: number): number {
  return Number(before.toFixed(4)) === Number(after.toFixed(4)) ? 6 : 4;
}

/** Standard error of a sampled fraction whose exact probability is p: √(p(1−p)/shots). */
export function standardError(p: number, shots: number): number {
  return Math.sqrt((p * (1 - p)) / shots);
}

/** Decimals of a degree for θ and for the accumulated angle (2k+1)θ on screen (see grover.test.ts for why). */
export const THETA_DECIMALS = 6;
export const ANGLE_DECIMALS = 3;
export function degrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/* ── geometry panel: where the two angle labels go ── */

/** Geometry of the (|α⟩, |β⟩) plane, in viewBox units. The two text lines under the circle start at `footerY`. */
export const PLANE = { W: 460, H: 440, cx: 230, cy: 218, R: 168, thetaArc: 56, stepArc: 104, footerY: 401 } as const;
/** Rotation steps 2θ smaller than this (rad) are marked outside the circle: inside, the arrows leave no room. */
export const SMALL_STEP = 0.25;

/** A text box: centre and size, y downwards. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
interface Line {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** Half the stroke width. */
  readonly half: number;
}

/** The point at angle a (from |α⟩, counter-clockwise) and distance r from the centre of the plane. */
export function planePoint(a: number, r: number = PLANE.R): [number, number] {
  return [PLANE.cx + r * Math.cos(a), PLANE.cy - r * Math.sin(a)];
}

/** Length of the line inside the box, the box being enlarged by `gap` and by half the stroke width. */
export function lengthInBox(l: Line, b: Box, gap = 0): number {
  let from = 0;
  let to = 1;
  const dx = l.x2 - l.x1;
  const dy = l.y2 - l.y1;
  for (const [start, delta, mid, size] of [[l.x1, dx, b.x, b.w], [l.y1, dy, b.y, b.h]] as const) {
    const reach = size / 2 + l.half + gap;
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(start - mid) >= reach) return 0;
      continue;
    }
    const s = (mid - reach - start) / delta;
    const t = (mid + reach - start) / delta;
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return to > from ? (to - from) * Math.hypot(dx, dy) : 0;
}

export function boxOverlap(a: Box, b: Box, gap = 0): number {
  const dx = (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x);
  const dy = (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

/** What is drawn in the plane for a state, as far as a label could collide with it. */
export function planeObstacles(N: number, M: number, k: number, half: boolean): { arrows: Line[]; thin: Line[]; texts: Box[] } {
  const { cx, cy, R, W, H, footerY } = PLANE;
  const theta = groverTheta(N, M);
  const cur = stateAngle(N, M, k, half);
  const [tx, ty] = planePoint(cur);
  const ray = (a: number, w: number): Line => {
    const [x2, y2] = planePoint(a);
    return { x1: cx, y1: cy, x2, y2, half: w / 2 };
  };
  const arrows = [ray(cur, 3.5), { x1: cx, y1: cy, x2: cx, y2: ty, half: 3 }];
  const thin: Line[] = [ray(theta, 1.5), { x1: tx, y1: ty, x2: cx, y2: ty, half: 0.6 }, { x1: cx - R, y1: cy, x2: cx + R, y2: cy, half: 0.75 }];
  if (half) {
    const before = stateAngle(N, M, k, false);
    const after = reflectAngle(cur, theta);
    arrows.push(ray(before, 3), ray(after, 2));
    for (const [px, py] of [planePoint(before), planePoint(after)]) thin.push({ x1: px, y1: py, x2: tx, y2: ty, half: 0.75 });
  }
  const [sx, sy] = planePoint(theta, R + 16);
  const texts: Box[] = [
    { x: cx + R + 31, y: cy + 15, w: 26, h: 15 }, // |α⟩
    { x: cx, y: cy - R - 25, w: 26, h: 15 }, // |β⟩
    { x: sx + 12, y: sy - 11, w: 25, h: 14 }, // |s⟩
    { x: W / 2, y: (footerY + H) / 2, w: W, h: H - footerY },
  ];
  return { arrows, thin, texts };
}

/**
 * Boxes of the labels "θ" and "2θ". Each starts from its natural place (beside its arc, at the middle
 * of the angle) and moves the shortest way that keeps it clear of the thick arrows, the projection
 * bar and the other texts. Thin lines may pass behind a label if avoiding them would take it too far.
 */
export function planeLabels(N: number, M: number, k: number, half: boolean): { theta: Box; step: Box | null; stepOutside: boolean; leader: readonly [number, number, number, number] | null } {
  const { R, thetaArc, stepArc } = PLANE;
  const theta = groverTheta(N, M);
  const { arrows, thin, texts } = planeObstacles(N, M, k, half);
  const place = (w: number, h: number, a0: number, radii: readonly number[], spread: number, others: readonly Box[]): Box => {
    const [wantX, wantY] = planePoint(a0, radii[0]!);
    let best: Box = { x: wantX, y: wantY, w, h };
    let lowest = Number.POSITIVE_INFINITY;
    for (const r of radii)
      for (let d = 0; d <= spread; d += 2)
        for (const a of d === 0 ? [a0] : [a0 + d / r, a0 - d / r]) {
          const [x, y] = planePoint(a, r);
          const moved = Math.hypot(x - wantX, y - wantY);
          if (moved >= lowest) continue;
          const b: Box = { x, y, w, h };
          const cost =
            moved +
            0.7 * thin.reduce((s, l) => s + lengthInBox(l, b), 0) +
            1000 * arrows.reduce((s, l) => s + lengthInBox(l, b, 2), 0) +
            1000 * others.reduce((s, o) => s + boxOverlap(b, o, 2), 0);
          if (cost < lowest - 1e-9) {
            lowest = cost;
            best = b;
          }
        }
    return best;
  };
  const stepOutside = 2 * theta < SMALL_STEP;
  let step: Box | null = null;
  if (half || k >= 1) {
    const middle = 2 * (half ? k + 1 : k) * theta;
    const out = R + 12 + 9 * Math.abs(Math.cos(middle)) + 6.5 * Math.abs(Math.sin(middle)); // the box ends just beyond the arc at R + 6
    step = place(18, 13, middle, stepOutside ? [out, out + 8] : [stepArc + 16, stepArc + 26, stepArc - 16], 90, texts);
  }
  const label = place(9, 12, theta / 2, [thetaArc + 14, thetaArc + 24, thetaArc + 36], 70, step ? [...texts, step] : texts);
  // An arrow between the label and the wedge of θ: without a leader line the label would name the angle up to that arrow.
  const [ax, ay] = planePoint(theta / 2, thetaArc);
  const gone = Math.atan2(PLANE.cy - label.y, label.x - PLANE.cx);
  const between = (a: number): boolean => (gone > theta && a > theta + 1e-9 && a < gone) || (gone < 0 && a < -1e-9 && a > gone);
  const cur = stateAngle(N, M, k, half);
  const rays = half ? [cur, stateAngle(N, M, k, false), reflectAngle(cur, theta)] : [cur];
  let leader: readonly [number, number, number, number] | null = null;
  if (rays.some((a) => between(Math.atan2(Math.sin(a), Math.cos(a))))) {
    const d = Math.hypot(label.x - ax, label.y - ay);
    leader = [label.x + ((ax - label.x) * 8) / d, label.y + ((ay - label.y) * 8) / d, ax, ay];
  }
  return { theta: label, step, stepOutside, leader };
}

/** Geometry of the amplitude chart, in viewBox units. */
export const AMP_CHART = { W: 460, H: 288, padL: 46, padR: 10, padT: 14, padB: 58 } as const;
/** Baselines of the category label and of the "× M" line under it. */
export const AMP_CATEGORY_Y = AMP_CHART.H - AMP_CHART.padB + 32;
export const AMP_SUB_Y = AMP_CHART.H - AMP_CHART.padB + 48;
/** Font sizes used in the chart (value at the bar end, category label). */
export const AMP_VALUE_FONT = 12;
export const AMP_CATEGORY_FONT = 13;
/** Eight bars stand close together: at the full size "−0.3094−0.3094" would read as a subtraction. */
export const ampValueFont = (bars: number): number => (bars >= 8 ? 10.5 : AMP_VALUE_FONT);

/** y of amplitude v on an axis from +peak (top) to −peak (bottom); values off the scale are drawn at its end. */
export function ampY(v: number, peak: number): number {
  const c = Math.max(-peak, Math.min(peak, v));
  return AMP_CHART.padT + ((peak - c) / (2 * peak)) * (AMP_CHART.H - AMP_CHART.padT - AMP_CHART.padB);
}
/**
 * Baseline of the number written at the end of a bar: just above a positive bar, just below a
 * negative one. The band between the axis and the category labels is kept free for the latter.
 */
export function ampValueLabelY(v: number, peak: number): number {
  return v >= -1e-9 ? ampY(v, peak) - 5 : ampY(v, peak) + 14;
}

/** The box of a number written at font size `size` on this baseline: digits are about 0.72 em tall. */
export function ampValueBox(base: number, size: number): { top: number; bottom: number } {
  return { top: base - 0.8 * size, bottom: base + 0.1 * size };
}
/**
 * The baseline really used. At the end of the bar the number may meet the dashed mean line (whose
 * remains beside the digits read as minus signs, "-0.1768-") or the end of the outline drawn for the
 * next step (`ghost`), or stand beyond one of the two, where it would seem to be its value. It then
 * goes to the other side of the axis, under or over its own bar. That side is free: the mean and the
 * outline are on the bar's side.
 */
export function ampValueBaseline(v: number, peak: number, mean: number, size: number, ghost: number | null = null): number {
  const up = v >= -1e-9;
  const base = ampValueLabelY(v, peak);
  const { top, bottom } = ampValueBox(base, size);
  const crossed = (y: number): boolean => y >= top - 2 && y <= bottom + 2;
  const bar = ampY(v, peak);
  const end = ghost === null ? bar : ampY(ghost, peak);
  // 0.01: when all amplitudes are equal, the outline ends at the bar's own end up to rounding
  const beyond = up ? end < bar - 0.01 && base < end : end > bar + 0.01 && base > end;
  const line = ampY(mean, peak);
  const past = up ? line < bar - 1 && base < line : line > bar + 1 && base > line; // closer than 1, the line is on the bar's edge
  if (!crossed(line) && !past && !crossed(end) && !beyond) return base;
  return up ? ampY(0, peak) + 14 : ampY(0, peak) - 5;
}

/**
 * Key-search scaling for a b-bit key (one marked key, N = 2^b ≫ 1), as base-2 logarithms:
 * classical mean ≈ 2^(b−1) trials, Grover ≈ (π/4)·2^(b/2) sequential oracle calls.
 */
export function keyScaling(bits: number): { classicalLog2: number; groverLog2: number } {
  return { classicalLog2: bits - 1, groverLog2: bits / 2 + Math.log2(Math.PI / 4) };
}

export interface Step {
  k: number;
  half: boolean;
}
/** → : one half-step forward (oracle, then diffusion). Stops at k = kmax. */
export function stepNext(s: Step, kmax: number): Step {
  if (s.k >= kmax) return { k: kmax, half: false };
  return s.half ? { k: s.k + 1, half: false } : { k: s.k, half: true };
}
/** ← : one half-step back. Stops at k = 0. */
export function stepPrev(s: Step): Step {
  if (s.half) return { k: s.k, half: false };
  return s.k > 0 ? { k: s.k - 1, half: true } : { k: 0, half: false };
}
