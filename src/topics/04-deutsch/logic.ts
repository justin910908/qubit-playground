/** Pure logic of the Deutsch widget (unit-tested in deutsch.test.ts). Physics: docs/physics.md §4. */
import { type GateOp, type State, marginal, runCircuit } from '../../core';

export type OracleId = 'zero' | 'one' | 'id' | 'not';
export type Bit = 0 | 1;

export const ORACLES: readonly OracleId[] = ['zero', 'one', 'id', 'not'];
/** Steps 0..LAST_STEP: |00⟩, X on q1, H⊗H, U_f, H on q0, measure q0. */
export const LAST_STEP = 5;

export function parseOracle(v: string): OracleId {
  return (ORACLES as readonly string[]).includes(v) ? (v as OracleId) : 'zero';
}

export function clampStep(v: number): number {
  return Number.isFinite(v) ? Math.min(LAST_STEP, Math.max(0, Math.round(v))) : 0;
}

/** The classical truth table f(x). */
export function fValue(f: OracleId, x: Bit): Bit {
  switch (f) {
    case 'zero': return 0;
    case 'one': return 1;
    case 'id': return x;
    case 'not': return x === 0 ? 1 : 0;
  }
}

export function isConstant(f: OracleId): boolean {
  return fValue(f, 0) === fValue(f, 1);
}

/** The overall sign (−1)^f(0) of the state after the last H: (−1)^f(0) |f(0) ⊕ f(1)⟩ ⊗ |−⟩. A global phase. */
export function leadingSign(f: OracleId): 1 | -1 {
  return fValue(f, 0) === 1 ? -1 : 1;
}

/** Gates that implement U_f|x⟩|y⟩ = |x⟩|y ⊕ f(x)⟩ with x on q0 and y on q1. */
export function oracleOps(f: OracleId): GateOp[] {
  switch (f) {
    case 'zero': return [];
    case 'one': return [{ name: 'x', qubits: [1] }];
    case 'id': return [{ name: 'cx', qubits: [0, 1] }];
    case 'not': return [{ name: 'cx', qubits: [0, 1] }, { name: 'x', qubits: [1] }];
  }
}

/** Gates applied by step k (the measurement of step 5 adds no gate). */
export function stepOps(f: OracleId, step: number): GateOp[] {
  switch (step) {
    case 1: return [{ name: 'x', qubits: [1] }];
    case 2: return [{ name: 'h', qubits: [0] }, { name: 'h', qubits: [1] }];
    case 3: return oracleOps(f);
    case 4: return [{ name: 'h', qubits: [0] }];
    default: return [];
  }
}

/**
 * State of |q0 q1⟩ after `step` steps. At step 5 the measurement outcome is certain,
 * so the post-measurement state equals the state of step 4.
 */
export function stateAt(f: OracleId, step: number): State {
  const ops: GateOp[] = [];
  for (let k = 1; k <= clampStep(step); k++) ops.push(...stepOps(f, k));
  return runCircuit(2, ops);
}

/** Born-rule probabilities [P(q0 = 0), P(q0 = 1)]. */
export function q0Probs(s: State): [number, number] {
  const m = marginal(s, [0]);
  return [m[0]!, m[1]!];
}

export interface Amp2 {
  readonly re: readonly [number, number];
  readonly im: readonly [number, number];
}

export interface Factorisation {
  /** True when the two-qubit state is a product |a⟩⊗|b⟩ (within 1e-9). */
  readonly isProduct: boolean;
  /** Largest deviation |c_xy − a_x b_y| over the four amplitudes. */
  readonly residual: number;
  /** q0 factor. All of the phase is put here. */
  readonly q0: Amp2;
  /** q1 factor, normalised, with its first non-zero amplitude real and positive. */
  readonly q1: Amp2;
}

/**
 * Factorise a two-qubit state c_xy (x = q0, y = q1) as a_x · b_y.
 * b is the normalised row of largest norm with its phase fixed so that the first non-zero
 * component is real positive (so |−⟩ is always (|0⟩ − |1⟩)/√2 and any sign lands on a);
 * a_x = Σ_y b_y* c_xy. The residual tells whether the state really is a product.
 */
export function factorise(s: State): Factorisation {
  if (s.n !== 2) throw new Error('factorise expects two qubits');
  const c = (x: number, y: number): [number, number] => [s.re[2 * x + y]!, s.im[2 * x + y]!];
  const rowNorm = (x: number): number => Math.hypot(...c(x, 0), ...c(x, 1));
  const x0 = rowNorm(0) >= rowNorm(1) ? 0 : 1;
  const norm = rowNorm(x0) || 1;
  let b: [number, number][] = [0, 1].map((y) => {
    const [re, im] = c(x0, y);
    return [re / norm, im / norm];
  });
  const lead = b.find(([re, im]) => Math.hypot(re, im) > 1e-9) ?? [1, 0];
  const lm = Math.hypot(lead[0], lead[1]);
  // multiply b by conj(lead)/|lead|
  b = b.map(([re, im]) => [(re * lead[0] + im * lead[1]) / lm, (im * lead[0] - re * lead[1]) / lm]);
  const a: [number, number][] = [0, 1].map((x) => {
    let re = 0;
    let im = 0;
    for (let y = 0; y < 2; y++) {
      const [cr, ci] = c(x, y);
      const [br, bi] = b[y]!;
      re += br * cr + bi * ci;
      im += br * ci - bi * cr;
    }
    return [re, im];
  });
  let residual = 0;
  for (let x = 0; x < 2; x++)
    for (let y = 0; y < 2; y++) {
      const [cr, ci] = c(x, y);
      const [ar, ai] = a[x]!;
      const [br, bi] = b[y]!;
      residual = Math.max(residual, Math.hypot(cr - (ar * br - ai * bi), ci - (ar * bi + ai * br)));
    }
  return {
    isProduct: residual < 1e-9,
    residual,
    q0: { re: [a[0]![0], a[1]![0]], im: [a[0]![1], a[1]![1]] },
    q1: { re: [b[0]![0], b[1]![0]], im: [b[0]![1], b[1]![1]] },
  };
}

export type Sign = 1 | -1;
export type QubitShape =
  /** sign · |bit⟩ */
  | { readonly kind: 'basis'; readonly bit: Bit; readonly sign: Sign }
  /** (s0 |0⟩ + s1 |1⟩)/√2 */
  | { readonly kind: 'super'; readonly s0: Sign; readonly s1: Sign };

/** Recognise ±|0⟩, ±|1⟩ and (±|0⟩ ± |1⟩)/√2; null for anything else (e.g. complex phases). */
export function describeQubit(a: Amp2, tol = 1e-9): QubitShape | null {
  if (Math.abs(a.im[0]) > tol || Math.abs(a.im[1]) > tol) return null;
  const [r0, r1] = a.re;
  const sgn = (v: number): Sign => (v < 0 ? -1 : 1);
  if (Math.abs(Math.abs(r0) - 1) < tol && Math.abs(r1) < tol) return { kind: 'basis', bit: 0, sign: sgn(r0) };
  if (Math.abs(Math.abs(r1) - 1) < tol && Math.abs(r0) < tol) return { kind: 'basis', bit: 1, sign: sgn(r1) };
  if (Math.abs(Math.abs(r0) - Math.SQRT1_2) < tol && Math.abs(Math.abs(r1) - Math.SQRT1_2) < tol) return { kind: 'super', s0: sgn(r0), s1: sgn(r1) };
  return null;
}

/**
 * The two branch signs (s0, s1) read off the simulated state: non-null only when the state is
 * (s0|0⟩ + s1|1⟩)/√2 ⊗ |q1⟩. After the oracle these are the kicked-back signs (−1)^{f(x)}.
 */
export function branchSigns(s: State): readonly [Sign, Sign] | null {
  const fac = factorise(s);
  if (!fac.isProduct) return null;
  const shape = describeQubit(fac.q0);
  return shape?.kind === 'super' ? [shape.s0, shape.s1] : null;
}

/** Classical side: which of the four functions agree with the values revealed so far. */
export function candidates(seen: readonly [Bit | null, Bit | null]): OracleId[] {
  return ORACLES.filter((f) => ([0, 1] as const).every((x) => seen[x] === null || seen[x] === fValue(f, x)));
}

/** Can the constant/balanced question be decided from the revealed values? */
export function classicalVerdict(seen: readonly [Bit | null, Bit | null]): Verdict | null {
  const kinds = new Set(candidates(seen).map(isConstant));
  return kinds.size === 1 ? (kinds.has(true) ? 'constant' : 'balanced') : null;
}

/* ── measurement panel: what can be said about q0 at each step ── */

/**
 * Which note the measurement panel shows.
 *   basis    steps 0–1: q0 is |0⟩, the box has not been called
 *   noInfo   step 2: q0 is 50/50, the box has still not been called, so the state holds nothing about f
 *   hidden   step 3: q0 is 50/50; f now sits in the branch signs, which this measurement cannot see
 *   certain  steps 4–5: the outcome has probability exactly 0 or 1
 */
export type MeasureNote = 'basis' | 'noInfo' | 'hidden' | 'certain';

export function measureNote(step: number): MeasureNote {
  const k = clampStep(step);
  if (k < 2) return 'basis';
  if (k === 2) return 'noInfo';
  return k === 3 ? 'hidden' : 'certain';
}

/** The bit a measurement is sure to give, or null while both outcomes are possible. */
export function certainOutcome(probs: readonly [number, number], tol = 1e-9): Bit | null {
  if (Math.abs(probs[0] - 1) <= tol) return 0;
  if (Math.abs(probs[1] - 1) <= tol) return 1;
  return null;
}

export type Verdict = 'constant' | 'balanced';

/** What the measured bit f(0) ⊕ f(1) says about f: equal values (0) = constant, different values (1) = balanced. */
export function verdictOf(outcome: Bit): Verdict {
  return outcome === 0 ? 'constant' : 'balanced';
}

/* ── classical cards ── */

export type Seen = readonly [Bit | null, Bit | null];
export const FACE_DOWN: Seen = [null, null];

/** Revealed values together with the function they were read from. */
export interface Cards {
  readonly f: OracleId;
  readonly seen: Seen;
}

/** Both cards face-down. (Which function it names does not matter while nothing is revealed.) */
export const NO_CARDS: Cards = { f: 'zero', seen: FACE_DOWN };

/** The cards to show for function f: values revealed for another function count as face-down. */
export function cardsFor(cards: Cards, f: OracleId): Seen {
  return cards.f === f ? cards.seen : FACE_DOWN;
}

/** Turn card x of function f (one classical query). */
export function turnCard(cards: Cards, f: OracleId, x: Bit): Cards {
  const seen = cardsFor(cards, f);
  return { f, seen: x === 0 ? [fValue(f, 0), seen[1]] : [seen[0], fValue(f, 1)] };
}

/** What the classical panel can say after 0, 1 or 2 queries. */
export type ClassicalSummary =
  | { readonly queries: 0 }
  /** One value known: exactly one constant and one balanced function still fit. */
  | { readonly queries: 1; readonly x: Bit; readonly value: Bit; readonly constant: OracleId; readonly balanced: OracleId }
  | { readonly queries: 2; readonly f: OracleId; readonly constant: boolean };

export function classicalSummary(seen: Seen): ClassicalSummary {
  const fits = candidates(seen);
  if (seen[0] !== null && seen[1] !== null) {
    const f = fits[0]!; // two values name exactly one of the four functions
    return { queries: 2, f, constant: isConstant(f) };
  }
  if (seen[0] === null && seen[1] === null) return { queries: 0 };
  const x: Bit = seen[0] !== null ? 0 : 1;
  return { queries: 1, x, value: seen[x]!, constant: fits.find(isConstant)!, balanced: fits.find((c) => !isConstant(c))! };
}

/* ── circuit drawing: geometry in viewBox units, and the click targets ── */

export const VIEW_W = 720;
export const VIEW_H = 214;
/** Wire heights of q0 and q1. */
export const WIRE_Y = [62, 132] as const;
/** x of the gate centres; the oracle box spans box0..box1. */
export const GATE_X = { x: 138, h: 236, box0: 318, box1: 452, h2: 524, m: 618 } as const;
/** Half the side of a single-qubit gate box. */
export const GATE_HALF = 18;
/** x of the cursor line after step k; the numbered marker k sits under it. */
export const CURSOR_X = [92, 188, 284, 482, 572, 672] as const;
/** Gate segment of step k is SEGMENT_EDGE[k] … SEGMENT_EDGE[k + 1]. */
export const SEGMENT_EDGE = [50, 104, 188, 284, 482, 572, 706] as const;
export const MARKER_R = 13;
export const MARKER_CY = VIEW_H - 17;
/** The marker row is the strip below this height; above it are the gates. */
export const MARKER_ROW_TOP = VIEW_H - 34;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * x-boundaries of the marker row: halfway between neighbouring markers, so that every numbered
 * marker lies in the middle of its own target (the gate segments end exactly ON the markers 1–4).
 */
export function markerEdges(): number[] {
  const mids = CURSOR_X.slice(1).map((x, k) => (CURSOR_X[k]! + x) / 2);
  return [SEGMENT_EDGE[0], ...mids, SEGMENT_EDGE[LAST_STEP + 1]!];
}

/**
 * Click targets of step k: [its gate segment (above the marker row), its numbered marker (in the row)].
 * The twelve rectangles tile the drawing without overlap.
 */
export function stepHitRects(k: number): readonly [Rect, Rect] {
  if (!Number.isInteger(k) || k < 0 || k > LAST_STEP) throw new RangeError(`no step ${k}`);
  const m = markerEdges();
  return [
    { x: SEGMENT_EDGE[k]!, y: 0, width: SEGMENT_EDGE[k + 1]! - SEGMENT_EDGE[k]!, height: MARKER_ROW_TOP },
    { x: m[k]!, y: MARKER_ROW_TOP, width: m[k + 1]! - m[k]!, height: VIEW_H - MARKER_ROW_TOP },
  ];
}

/** The step a click at (x, y) jumps to; null outside every target. A shared edge belongs to the later step. */
export function stepAtPoint(x: number, y: number): number | null {
  let hit: number | null = null;
  for (let k = 0; k <= LAST_STEP; k++)
    for (const r of stepHitRects(k)) if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) hit = k;
  return hit;
}

/** Keys that press a custom `role="button"` element: Enter and Space. */
export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Spacebar';
}

/**
 * Colour of the + / − glyphs in the kickback table. The phase colour itself (cyan for −1) is too
 * pale to read as text in the light theme, so the glyph is drawn in the ink colour and the phase
 * colour is shown as a filled dot beside it (contrast ratios are checked in deutsch.test.ts).
 */
export const SIGN_GLYPH_COLOR = 'var(--ink)';
