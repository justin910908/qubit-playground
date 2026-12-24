/**
 * Pure logic of the Bloch widget: everything the component computes, without any DOM access
 * (unit-tested in bloch.test.ts). Physics: docs/physics.md §0.3–0.5 and §1.
 */
import { type CMat, type State, applyGate, blochState, gates, makeRng } from '../../core';
import { clampSeed } from '../../platform/ui/controls';

export type Vec3 = readonly [number, number, number];
export type GateId = 'X' | 'Y' | 'Z' | 'H' | 'S' | 'T' | 'Rx' | 'Ry' | 'Rz';
export type Basis = 'z' | 'x' | 'y';

/** (θ, φ, γ) with |ψ⟩ = e^{iγ}(cos(θ/2)|0⟩ + e^{iφ} sin(θ/2)|1⟩); all in radians. */
export interface Angles {
  th: number;
  ph: number;
  g: number;
}

/**
 * Widget state as it is stored in the URL hash (the object passed to useUrlState).
 *   th, ph, g  state angles θ, φ, γ in radians      ang    angle α of the Rx / Ry / Rz buttons (radians)
 *   basis      measurement basis 'z' | 'x' | 'y'    shots  number of samples per run
 *   seed       seed of the random generator         anti   also draw the orthogonal state
 */
export const DEFAULTS = { th: 0, ph: 0, g: 0, ang: Math.PI / 2, basis: 'z' as string, shots: 100, seed: 1, anti: false };

export const BASES: readonly Basis[] = ['z', 'x', 'y'];
/** The shot counts offered in the menu; any other value in the URL falls back to the default. */
export const SHOT_OPTIONS: readonly number[] = [10, 100, 1000, 10000, 100000];

const R = Math.SQRT1_2;
const TWO_PI = 2 * Math.PI;

/**
 * Angle tolerance (radians) below which a state counts as sitting ON a pole, and an angle as
 * equal to 0 (mod 2π).
 *
 * Why it is needed: at a pole φ is undefined, and one step away from it φ is decided by rounding
 * noise. A state that came through the URL is rounded to 10 significant digits (an angle is then
 * off by up to 5·10⁻¹⁰ rad), so a gate that should land exactly on a pole lands about 10⁻⁹ rad
 * beside it, and without snapping the widget would show a meaningless φ and γ.
 * 10⁻⁶ rad covers that with a factor 1000 to spare, still catches angles that were copied with
 * only 7 significant digits (worst case 7.1·10⁻⁷ rad after one gate), and is far below anything
 * the widget displays (0.1° = 1.7·10⁻³ rad; the probability changes by less than 10⁻¹²).
 */
export const ANGLE_EPS = 1e-6;

/**
 * Angle reduced to [0, 2π); values within ANGLE_EPS of 0 or 2π become exactly 0.
 * Any other value that is already in range is returned unchanged, bit for bit.
 */
export function wrapAngle(a: number): number {
  let w = a % TWO_PI; // same sign as a, |w| < 2π; exact when a is already in range
  if (w < 0) w += TWO_PI;
  return w < ANGLE_EPS || TWO_PI - w < ANGLE_EPS ? 0 : w;
}

/**
 * The sliders work in degrees so that every stop is an exact decimal number: 90° gives exactly
 * π/2 (P(0) = 0.5 on the equator), 180° exactly π and 360° exactly 2π. (A step written in radians
 * cannot do that: no decimal step divides π.)
 */
export function degToRad(d: number): number {
  return (d / 180) * Math.PI;
}
export function radToDeg(rad: number): number {
  return (rad / Math.PI) * 180;
}
/** Slider ranges in degrees. */
export const THETA_SLIDER = { min: 0, max: 180, step: 0.5 } as const;
export const PHASE_SLIDER = { min: 0, max: 360, step: 0.5 } as const;
export const ALPHA_SLIDER = { min: -180, max: 180, step: 2.5 } as const;

/** Widget state with every value inside its legal range. */
export interface Params extends Angles {
  ang: number;
  basis: Basis;
  shots: number;
  seed: number;
  anti: boolean;
}

const finiteOr = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
/** Slider angles may sit on 2π (the right end of the slider); anything outside [0, 2π] is wrapped. */
const phaseInRange = (v: number): number => (v >= 0 && v <= TWO_PI ? v : wrapAngle(v));

/**
 * Values read from the URL can be anything of the right type (hand-edited links). This returns a
 * state the widget can use: θ clamped to [0, π], φ and γ brought into [0, 2π], α clamped to
 * [−π, π], an unknown basis or shot count replaced by the default, the seed made a whole number
 * in [0, 2³²−1]. Applying it twice changes nothing.
 */
export function sanitize(raw: Readonly<typeof DEFAULTS>): Params {
  const basis = BASES.find((b) => b === raw.basis) ?? (DEFAULTS.basis as Basis);
  return {
    th: Math.min(Math.PI, Math.max(0, finiteOr(raw.th, DEFAULTS.th))),
    ph: phaseInRange(finiteOr(raw.ph, DEFAULTS.ph)),
    g: phaseInRange(finiteOr(raw.g, DEFAULTS.g)),
    ang: Math.min(Math.PI, Math.max(-Math.PI, finiteOr(raw.ang, DEFAULTS.ang))),
    basis,
    shots: SHOT_OPTIONS.includes(raw.shots) ? raw.shots : DEFAULTS.shots,
    seed: clampSeed(finiteOr(raw.seed, DEFAULTS.seed)),
    anti: raw.anti === true,
  };
}

/**
 * Each gate as a rotation of the Bloch sphere (docs/physics.md §0.3): axis and angle,
 * plus the exact matrix that is applied to the amplitudes.
 */
export function gateSpec(id: GateId, angle: number): { axis: Vec3; angle: number; matrix: CMat } {
  switch (id) {
    case 'X': return { axis: [1, 0, 0], angle: Math.PI, matrix: gates.X };
    case 'Y': return { axis: [0, 1, 0], angle: Math.PI, matrix: gates.Y };
    case 'Z': return { axis: [0, 0, 1], angle: Math.PI, matrix: gates.Z };
    case 'H': return { axis: [R, 0, R], angle: Math.PI, matrix: gates.H };
    case 'S': return { axis: [0, 0, 1], angle: Math.PI / 2, matrix: gates.S };
    case 'T': return { axis: [0, 0, 1], angle: Math.PI / 4, matrix: gates.T };
    case 'Rx': return { axis: [1, 0, 0], angle, matrix: gates.rx(angle) };
    case 'Ry': return { axis: [0, 1, 0], angle, matrix: gates.ry(angle) };
    case 'Rz': return { axis: [0, 0, 1], angle, matrix: gates.rz(angle) };
  }
}

/** Rodrigues rotation of v about the unit axis n by angle a (right-hand rule). */
export function rotateVec(v: Vec3, n: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
  return [
    v[0] * c + (n[1] * v[2] - n[2] * v[1]) * s + n[0] * d * (1 - c),
    v[1] * c + (n[2] * v[0] - n[0] * v[2]) * s + n[1] * d * (1 - c),
    v[2] * c + (n[0] * v[1] - n[1] * v[0]) * s + n[2] * d * (1 - c),
  ];
}

/**
 * (θ, φ, γ) of a single-qubit state. Within ANGLE_EPS of a pole the result is the pole itself:
 * θ exactly 0 or π, φ = 0 (it has no meaning there), and γ is the phase of the amplitude that is left.
 */
export function anglesFromState(s: State): Angles {
  const m0 = Math.hypot(s.re[0]!, s.im[0]!);
  const m1 = Math.hypot(s.re[1]!, s.im[1]!);
  const a0 = Math.atan2(s.im[0]!, s.re[0]!);
  const a1 = Math.atan2(s.im[1]!, s.re[1]!);
  const th = 2 * Math.atan2(m1, m0);
  if (th < ANGLE_EPS) return { th: 0, ph: 0, g: wrapAngle(a0) };
  if (Math.PI - th < ANGLE_EPS) return { th: Math.PI, ph: 0, g: wrapAngle(a1) };
  return { th, ph: wrapAngle(a1 - a0), g: wrapAngle(a0) };
}

/**
 * (θ, φ) of the direction of v (its length does not matter). Within ANGLE_EPS of a pole: θ exactly
 * 0 or π and φ = 0. The zero vector has no direction and is reported as the north pole.
 */
export function anglesFromVec(v: Vec3): { th: number; ph: number } {
  const th = Math.atan2(Math.hypot(v[0], v[1]), v[2]);
  if (th < ANGLE_EPS) return { th: 0, ph: 0 };
  if (Math.PI - th < ANGLE_EPS) return { th: Math.PI, ph: 0 };
  return { th, ph: wrapAngle(Math.atan2(v[1], v[0])) };
}

export function vecFromAngles(th: number, ph: number): Vec3 {
  return [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
}

/** Do two states have the same (θ, φ, γ)? */
export function sameAngles(a: Angles, b: Angles): boolean {
  return a.th === b.th && a.ph === b.ph && a.g === b.g;
}

/**
 * The rotation drawn for the last gate. The gate is already applied to the state when this is
 * created; `progress` (0 … 1) only moves the DRAWN arrow from `start` to the new state.
 * `target` is the state the gate produced.
 */
export interface GateOverlay {
  id: GateId;
  start: Vec3;
  axis: Vec3;
  angle: number;
  progress: number;
  target: Angles;
}

/**
 * A gate button is pressed while the widget is in state `a`: returns the new state, to be
 * committed at once, and the rotation to animate (progress 0).
 * The new angles come from the gate MATRIX acting on the amplitudes; the animation uses the
 * (axis, angle) picture. The two routes agree (tested): rotating `start` about `axis` by `angle`
 * ends at the new (θ, φ).
 */
export function pressGate(a: Angles, id: GateId, alpha: number): { next: Angles; overlay: GateOverlay } {
  const spec = gateSpec(id, alpha);
  const next = anglesFromState(applyGate(blochState(a.th, a.ph, a.g), spec.matrix, [0]));
  return { next, overlay: { id, start: vecFromAngles(a.th, a.ph), axis: spec.axis, angle: spec.angle, progress: 0, target: next } };
}

/**
 * An overlay (the last gate's rotation, the "this shot gave …" note) belongs to the state it was
 * made for. It is returned only while the widget is still in exactly that state, and dropped (null)
 * as soon as the state is anything else: slider, drag, measurement, another gate, preset, Reset.
 * So what is drawn can never disagree with the numbers next to it.
 */
export function liveOverlay<O extends { target: Angles }>(overlay: O | null, now: Angles): O | null {
  return overlay && sameAngles(overlay.target, now) ? overlay : null;
}

/**
 * The arrow to draw: on its way from `start` while the animation of a live overlay is running,
 * otherwise exactly the Bloch vector of the current state.
 */
export function drawnVector(overlay: GateOverlay | null, now: Angles): Vec3 {
  const live = liveOverlay(overlay, now);
  return live && live.progress < 1 ? rotateVec(live.start, live.axis, live.angle * Math.max(0, live.progress)) : vecFromAngles(now.th, now.ph);
}

/** Largest angle between two neighbouring points of a drawn arc. */
const ARC_STEP = Math.PI / 60;

/**
 * Points of the arc that `start` traces when it is rotated about `axis`, from 0 up to
 * `progress` (0 … 1) of the full `angle`. First point = start, last point = the rotated vector.
 */
export function arcPoints(start: Vec3, axis: Vec3, angle: number, progress: number): Vec3[] {
  const total = angle * Math.min(1, Math.max(0, progress));
  const n = Math.max(1, Math.ceil(Math.abs(total) / ARC_STEP));
  // The last point uses `total` itself, so the arc ends exactly on the arrow that is drawn.
  return Array.from({ length: n + 1 }, (_, k) => rotateVec(start, axis, k === n ? total : (total * k) / n));
}

/** The path already travelled by the drawn arrow, or undefined when no overlay is live. */
export function drawnTrail(overlay: GateOverlay | null, now: Angles): Vec3[] | undefined {
  const live = liveOverlay(overlay, now);
  return live ? arcPoints(live.start, live.axis, live.angle, live.progress) : undefined;
}

export const BASIS_AXIS: Record<Basis, Vec3> = { z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] };
export const BASIS_LABELS: Record<Basis, readonly [string, string]> = { z: ['|0⟩', '|1⟩'], x: ['|+⟩', '|−⟩'], y: ['|+i⟩', '|−i⟩'] };

/** Born rule along a Bloch axis: P(+) = (1 + r·m)/2. Returns [P(+), P(−)]. */
export function measureProbs(r: Vec3, basis: Basis): [number, number] {
  const m = BASIS_AXIS[basis];
  const p = (1 + r[0] * m[0] + r[1] * m[1] + r[2] * m[2]) / 2;
  return [Math.min(1, Math.max(0, p)), Math.min(1, Math.max(0, 1 - p))];
}

/**
 * Standard error of a relative frequency after `shots` independent measurements of an event of
 * probability p: √(p(1−p)/shots) (docs/physics.md §0.4).
 */
export function stdError(p: number, shots: number): number {
  if (!(p >= 0 && p <= 1)) throw new RangeError(`stdError: p must be a probability, got ${String(p)}`);
  if (!Number.isInteger(shots) || shots < 1) throw new RangeError(`stdError: shots must be a whole number ≥ 1, got ${String(shots)}`);
  return Math.sqrt((p * (1 - p)) / shots);
}

/**
 * What a set of samples belongs to: the state on the sphere, the basis, the shot count and the seed.
 * Samples are shown only while this key is unchanged; γ, α and the "orthogonal state" tick do not
 * affect any measured probability and are not part of it.
 */
export function sampleKey(p: Params): string {
  return [p.th, p.ph, p.basis, p.shots, p.seed].join('|');
}

/** State right after a projective measurement along `basis`: the + or − end of that axis, global phase 0. */
const COLLAPSED: Record<Basis, readonly [Angles, Angles]> = {
  z: [{ th: 0, ph: 0, g: 0 }, { th: Math.PI, ph: 0, g: 0 }],
  x: [{ th: Math.PI / 2, ph: 0, g: 0 }, { th: Math.PI / 2, ph: Math.PI, g: 0 }],
  y: [{ th: Math.PI / 2, ph: Math.PI / 2, g: 0 }, { th: Math.PI / 2, ph: 1.5 * Math.PI, g: 0 }],
};
export function collapsedAngles(basis: Basis, plus: boolean): Angles {
  return { ...COLLAPSED[basis][plus ? 0 : 1] };
}

/**
 * One simulated measurement: true = the + outcome (first label of the basis), which has
 * probability `probPlus`. The k-th press of the button with a given seed always gives the same answer.
 */
export function singleShot(probPlus: number, seed: number, shotIndex: number): boolean {
  if (!(probPlus >= 0 && probPlus <= 1)) throw new RangeError(`singleShot: probPlus must be a probability, got ${String(probPlus)}`);
  if (!Number.isInteger(shotIndex) || shotIndex < 0) throw new RangeError(`singleShot: shotIndex must be a whole number ≥ 0, got ${String(shotIndex)}`);
  return makeRng(clampSeed(seed) * 7919 + shotIndex).next() < probPlus;
}

/** "This shot gave …": the outcome label and the collapsed state it left behind. */
export interface ShotNote {
  label: string;
  target: Angles;
}

/**
 * "Measure once" pressed in state `a`: draws the outcome with the Born-rule probability along the
 * basis axis and returns the collapsed state (to be committed at once) with the note to show.
 */
export function pressMeasure(a: Angles, basis: Basis, seed: number, shotIndex: number): { next: Angles; note: ShotNote } {
  const plus = singleShot(measureProbs(vecFromAngles(a.th, a.ph), basis)[0], seed, shotIndex);
  const next = collapsedAngles(basis, plus);
  return { next, note: { label: BASIS_LABELS[basis][plus ? 0 : 1], target: next } };
}
