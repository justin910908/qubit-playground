/**
 * Pure logic of the QFT / Shor widget (unit-tested in shor.test.ts). Physics: docs/physics.md §5.
 * All number theory and both distributions come from src/core; this file only glues them together
 * and derives the quantities shown on screen.
 */
import {
  type CheckedOrderGuess,
  type OrderGuess,
  combCount,
  gcd,
  makeRng,
  modPow,
  multiplicativeOrder,
  orderFindingDistribution,
  orderFromMeasurement,
  qftCombDistribution,
  sampleCounts,
  shorClassical,
  type ShorVerdict,
} from '../../core';
import { clampSeed } from '../../platform/ui/controls';
import { fx, sci } from '../../platform/ui/format';

const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));

export type Mode = 'qft' | 'shor';

/** The two tabs of the widget; anything unknown in the URL falls back to the QFT explorer. */
export function normalizeMode(mode: string): Mode {
  return mode === 'shor' ? 'shor' : 'qft';
}

// ───────── (A) QFT of a periodic comb ─────────
export const QFT_T_MIN = 3;
export const QFT_T_MAX = 10;

/** Valid explorer parameters: 3 ≤ t ≤ 10, 1 ≤ r ≤ 2^(t−1), 0 ≤ x0 < r. */
export function clampQft(t: number, r: number, x0: number): { t: number; r: number; x0: number } {
  const tt = clampInt(t, QFT_T_MIN, QFT_T_MAX);
  const rr = clampInt(r, 1, 2 ** (tt - 1));
  return { t: tt, r: rr, x0: clampInt(x0, 0, rr - 1) };
}

/** Input probabilities |amplitude|² of the comb (1/√M) Σ_j |x0 + j·r⟩: 1/M on each tooth. */
export function combInput(t: number, r: number, x0: number): Float64Array {
  const Q = 2 ** t;
  const M = combCount(Q, r, x0);
  const p = new Float64Array(Q);
  for (let j = 0; j < M; j++) p[x0 + j * r] = 1 / M;
  return p;
}

/** Ideal (generally non-integer) peak positions k·Q/r, k = 0..r−1. */
export function idealPeaks(Q: number, r: number): number[] {
  return Array.from({ length: r }, (_, k) => (k * Q) / r);
}

/** Distance from the integer y to the nearest ideal position k·Q/r, on the circle of length Q. */
export function distanceToPeak(y: number, Q: number, r: number): number {
  const k = Math.round((y * r) / Q); // k = r is the wrap-around image of k = 0
  return Math.abs(y - (k * Q) / r);
}

/** Total probability of the outcomes y that lie within ±width of an ideal position k·Q/r. */
export function massNearPeaks(p: ArrayLike<number>, r: number, width = 1): number {
  const Q = p.length;
  let acc = 0;
  for (let y = 0; y < Q; y++) if (distanceToPeak(y, Q, r) <= width + 1e-9) acc += p[y]!;
  return acc;
}

export interface QftStats {
  readonly Q: number;
  /** Number of comb teeth. */
  readonly M: number;
  /** Q/r: spacing of the ideal peaks. */
  readonly spacing: number;
  readonly divides: boolean;
  /** Height of the tallest bar (always y = 0, where it equals M/Q). */
  readonly tallest: number;
  /** Height of the lowest of the r main peaks (best integer next to each k·Q/r). */
  readonly lowestPeak: number;
  readonly invR: number;
  /** Probability within ±1 of the nearest ideal position. */
  readonly nearMass: number;
}

export function qftStats(t: number, r: number, x0: number): QftStats {
  const Q = 2 ** t;
  const p = qftCombDistribution(t, r, x0);
  let tallest = 0;
  for (let y = 0; y < Q; y++) tallest = Math.max(tallest, p[y]!);
  let lowestPeak = Infinity;
  for (const pos of idealPeaks(Q, r)) {
    const here = Math.max(p[Math.floor(pos) % Q]!, p[Math.ceil(pos) % Q]!);
    lowestPeak = Math.min(lowestPeak, here);
  }
  return { Q, M: combCount(Q, r, x0), spacing: Q / r, divides: Q % r === 0, tallest, lowestPeak, invR: 1 / r, nearMass: massNearPeaks(p, r) };
}

// ───────── (B) Shor walkthrough ─────────
export const SHOR_T_MIN = 3;
export const SHOR_T_MAX = 11;
export const LAST_STEP = 5;

export function normalizeN(N: number): 15 | 21 {
  return N === 21 ? 21 : 15;
}

/** Selectable bases: 2..N−1 (N−1 is included because a ≡ −1 is the textbook failing choice). */
export function aChoices(N: number): number[] {
  return Array.from({ length: N - 2 }, (_, i) => i + 2);
}

export function normalizeA(N: number, a: number): number {
  return clampInt(a, 2, N - 1);
}

/** Default size of the phase-estimation register: t = 2⌈log₂N⌉, so that Q = 2^t ≥ N². */
export function defaultT(N: number): number {
  return 2 * Math.ceil(Math.log2(N));
}

/** Smallest register size with Q = 2^t ≥ N², the condition under which the continued-fraction rule is guaranteed. */
export function guaranteedT(N: number): number {
  let t = 1;
  while (2 ** t < N * N) t++;
  return t;
}

/** URL value 0 (or anything out of range) means "use the default". */
export function effectiveT(N: number, tp: number): number {
  return Number.isInteger(tp) && tp >= SHOR_T_MIN && tp <= SHOR_T_MAX ? tp : defaultT(N);
}

/** Largest measurement counter kept in the URL (the `draw`-th press of "Measure once"). */
export const DRAW_MAX = 999_999;

export interface ShorParams {
  readonly N: 15 | 21;
  readonly a: number;
  /** Order of a modulo N, or 0 when gcd(a, N) > 1 (the walkthrough then ends at step 0). */
  readonly r: number;
  /** Register size actually used (the URL value 0 means the default). */
  readonly t: number;
  readonly Q: number;
  readonly lastStep: number;
  readonly step: number;
  /** Selected outcome, −1 when there is none. */
  readonly y: number;
  readonly seed: number;
  readonly draw: number;
}

/**
 * Everything the Shor walkthrough reads from the URL, made valid: the URL is user input, so each
 * value is clamped to its allowed range or replaced by the default before anything is computed.
 */
export function shorParams(raw: { N: number; a: number; tp: number; y: number; step: number; seed: number; draw: number }): ShorParams {
  const N = normalizeN(raw.N);
  const a = normalizeA(N, raw.a);
  const r = multiplicativeOrder(a, N) ?? 0;
  const t = effectiveT(N, raw.tp);
  const Q = 2 ** t;
  const lastStep = maxStep(N, a);
  return {
    N,
    a,
    r,
    t,
    Q,
    lastStep,
    step: clampInt(raw.step, 0, lastStep),
    y: r > 0 && Number.isInteger(raw.y) && raw.y >= 0 && raw.y < Q ? raw.y : -1,
    seed: clampSeed(raw.seed),
    draw: clampInt(raw.draw, 0, DRAW_MAX),
  };
}

/** Text typed into the y field → an outcome in 0..Q−1, or −1 (no outcome) when the field is empty or not a number. */
export function parseOutcome(text: string, Q: number): number {
  if (text.trim() === '') return -1;
  const v = Number(text);
  return Number.isFinite(v) ? clampInt(v, 0, Q - 1) : -1;
}

/**
 * What → / the Next button does: at the measurement step and at the continued-fraction step there
 * is nothing to show without an outcome, so the key measures first; otherwise it moves on.
 */
export function nextAction(step: number, hasOutcome: boolean, lastStep: number): 'measure' | 'advance' | 'none' {
  if ((step === 3 || step === 4) && lastStep >= step && !hasOutcome) return 'measure';
  return step < lastStep ? 'advance' : 'none';
}

/** How many points of f(x) = a^x mod N to draw: 3 periods when short, otherwise 2 (plus x = 0's repeat). */
export function fCount(r: number): number {
  return (r <= 4 ? 3 : 2) * r + 1;
}

/** f(x) = a^x mod N for x = 0..count−1, computed classically. */
export function fValues(a: number, N: number, count: number): number[] {
  return Array.from({ length: count }, (_, x) => modPow(a, x, N));
}

export interface OverviewRow {
  readonly a: number;
  readonly verdict: ShorVerdict;
}

/** Verdict of every selectable a for this N. */
export function overview(N: number): OverviewRow[] {
  return aChoices(N).map((a) => ({ a, verdict: shorClassical(N, a) }));
}

export function verdictCounts(N: number): Record<ShorVerdict['kind'], number> {
  const out: Record<ShorVerdict['kind'], number> = { 'gcd-shortcut': 0, 'odd-order': 0, 'minus-one': 0, success: 0 };
  for (const row of overview(N)) out[row.verdict.kind]++;
  return out;
}

/** The walkthrough ends at step 0 when gcd(a, N) already gives a factor. */
export function maxStep(N: number, a: number): number {
  return shorClassical(N, a).kind === 'gcd-shortcut' ? 0 : LAST_STEP;
}

/**
 * What one measurement outcome gives after the continued-fraction step:
 * zero — y = 0, no information; exact — r′ = r; multiple — a^{r′} ≡ 1 but r′ is a proper multiple of r;
 * divisor — r′ is a proper divisor of r (a^{r′} ≢ 1); unrelated — anything else (a^{r′} ≢ 1).
 */
export type GuessKind = 'zero' | 'exact' | 'multiple' | 'divisor' | 'unrelated';

export function classifyGuess(g: OrderGuess, r: number): GuessKind {
  if (g.y === 0) return 'zero';
  if (g.rGuess === r) return 'exact';
  if (g.valid) return 'multiple';
  return r % g.rGuess === 0 ? 'divisor' : 'unrelated';
}

/** Probability, over the measurement outcome y of one run, of each kind of result. */
export function runOutcomeProbabilities(t: number, a: number, N: number): Record<GuessKind, number> {
  const r = multiplicativeOrder(a, N);
  if (r === null) throw new Error('order finding needs gcd(a, N) = 1');
  const p = orderFindingDistribution(t, r);
  const out: Record<GuessKind, number> = { zero: 0, exact: 0, multiple: 0, divisor: 0, unrelated: 0 };
  for (let y = 0; y < p.length; y++) out[classifyGuess(orderFromMeasurement(y, t, a, N), r)] += p[y]!;
  return out;
}

export interface Peak {
  /** Index of the peak, 0 ≤ s < r. */
  readonly s: number;
  /** Ideal position s·Q/r (Q for the wrap-around image of s = 0). */
  readonly pos: number;
  /** s/r in lowest terms. */
  readonly num: number;
  readonly den: number;
}

/** The ideal peak s·Q/r closest to y, and s/r in lowest terms. */
export function nearestPeak(y: number, Q: number, r: number): Peak {
  const k = Math.round((y * r) / Q);
  const s = k % r;
  const g = gcd(s, r);
  return { s, pos: (k * Q) / r, num: s / g, den: r / g };
}

/** Is y the integer nearest to an ideal position s·Q/r, i.e. |y − s·Q/r| ≤ 1/2? (Integer arithmetic, no rounding.) */
export function isOnPeak(y: number, Q: number, r: number): boolean {
  const k = Math.round((y * r) / Q);
  return k < r && 2 * Math.abs(y * r - k * Q) <= r;
}

/** Can y occur at all? When r divides Q only the multiples of Q/r have non-zero probability; otherwise every y does. */
export function isPossibleOutcome(y: number, Q: number, r: number): boolean {
  return Q % r !== 0 || (y * r) % Q === 0;
}

/**
 * What happens if a proper multiple r′ = m·r of the order is used in the classical finish:
 * odd-guess — r′ is odd (then r is odd too), a^(r′/2) is not defined;
 * even-ratio — m is even: a^(r′/2) ≡ 1, so the gcds are N and gcd(2, N);
 * odd-ratio — m is odd and r is even: a^(r′/2) ≡ a^(r/2), the same result as with r itself.
 */
export type MultipleUse =
  | { readonly kind: 'odd-guess'; readonly m: number }
  | { readonly kind: 'even-ratio' | 'odd-ratio'; readonly m: number; readonly half: number; readonly gcds: readonly [number, number] };

/**
 * Which explanation the continued-fraction step shows for the outcome y:
 * zero — y = 0;
 * exact — r′ = r;
 * multiple — the check passes but r′ is a proper multiple of r;
 * shared — y is the integer nearest to a peak and the chosen convergent is that peak's s/r in
 *          lowest terms, whose denominator is a proper divisor of r (s and r share a factor);
 * coarse — y is the integer nearest to a peak, but the chosen convergent is not that peak's s/r
 *          (this needs Q < N²);
 * off — y is not the integer nearest to any peak and r′ fails the check.
 */
export type OutcomeKind = 'zero' | 'exact' | 'multiple' | 'shared' | 'coarse' | 'off';

export interface OutcomeReport {
  readonly kind: OutcomeKind;
  readonly guess: CheckedOrderGuess;
  /** a^{r′} mod N: the check passes when this is 1. */
  readonly check: number;
  /** Row of the convergent table that was chosen (the last one with denominator < N). */
  readonly chosenRow: number;
  /** The ideal peak nearest to y. */
  readonly peak: Peak;
  readonly onPeak: boolean;
  /** Row of the table that holds the nearest peak's s/r in lowest terms, −1 when it is not a convergent. */
  readonly peakRow: number;
  /** False when y has probability 0 (it can then only have been typed in). */
  readonly possible: boolean;
  /** Only for kind 'multiple'. */
  readonly multiple: MultipleUse | null;
}

/** A probability as shown next to an outcome: four decimals, or m×10ⁿ below 0.0001, or a plain 0 when the outcome cannot occur. */
export function probabilityText(p: number, possible: boolean): string {
  if (!possible) return '0';
  return p >= 1e-4 ? fx(p, 4) : sci(p, 2);
}

/** Everything the continued-fraction step says about one outcome y of the t-qubit register (needs gcd(a, N) = 1). */
export function explainOutcome(y: number, t: number, a: number, N: number): OutcomeReport {
  const r = multiplicativeOrder(a, N);
  if (r === null) throw new Error('order finding needs gcd(a, N) = 1');
  const Q = 2 ** t;
  const guess = orderFromMeasurement(y, t, a, N);
  const rg = guess.rGuess;
  const check = modPow(a, rg, N);
  const peak = nearestPeak(y, Q, r);
  const onPeak = isOnPeak(y, Q, r);
  const relation = classifyGuess(guess, r);
  const pickedPeak = onPeak && guess.s === peak.num && rg === peak.den;
  const kind: OutcomeKind =
    relation === 'zero' || relation === 'exact' || relation === 'multiple' ? relation : pickedPeak ? 'shared' : onPeak ? 'coarse' : 'off';

  let multiple: MultipleUse | null = null;
  if (kind === 'multiple') {
    const m = rg / r;
    if (rg % 2 === 1) multiple = { kind: 'odd-guess', m };
    else {
      const half = modPow(a, rg / 2, N);
      multiple = { kind: m % 2 === 0 ? 'even-ratio' : 'odd-ratio', m, half, gcds: [gcd(half - 1, N), gcd(half + 1, N)] };
    }
  }
  return {
    kind,
    guess,
    check,
    chosenRow: guess.convergents.reduce((best, c, i) => (c.den < N ? i : best), -1),
    peak,
    onPeak,
    peakRow: guess.convergents.findIndex((c) => c.num === peak.num && c.den === peak.den),
    possible: isPossibleOutcome(y, Q, r),
    multiple,
  };
}

export type Finish =
  | { kind: 'gcd-shortcut'; factor: number; cofactor: number }
  | { kind: 'odd-order'; r: number }
  /** power = a^{r/2} as an integer, half = power mod N, gcds = [gcd(half−1, N), gcd(half+1, N)]. */
  | { kind: 'minus-one' | 'success'; r: number; power: number; half: number; gcds: [number, number] };

/** Classical last step, with the intermediate numbers needed to write the arithmetic out. */
export function finish(N: number, a: number): Finish {
  const v = shorClassical(N, a);
  if (v.kind === 'gcd-shortcut') return { kind: v.kind, factor: v.factor, cofactor: N / v.factor };
  if (v.kind === 'odd-order') return v;
  const power = a ** (v.r / 2);
  if (!Number.isSafeInteger(power)) throw new Error('a^(r/2) too large to display exactly');
  if (v.kind === 'minus-one') return { kind: v.kind, r: v.r, power, half: N - 1, gcds: [gcd(N - 2, N), N] };
  return { kind: v.kind, r: v.r, power, half: v.half, gcds: v.factors };
}

/**
 * One measurement of the register: the `draw`-th outcome for this seed (deterministic).
 * `seed` is a whole number in 0..2³²−1 and `draw` at most DRAW_MAX, so seed·7919 + draw is exact.
 */
export function drawOutcome(probs: ArrayLike<number>, seed: number, draw: number): number {
  const counts = sampleCounts(probs, 1, makeRng(seed * 7919 + draw));
  return counts.indexOf(1);
}

/** Is y the outcome that the `draw`-th measurement with this seed produced (and not one that was typed or clicked)? */
export function isDrawnOutcome(probs: ArrayLike<number>, seed: number, draw: number, y: number): boolean {
  return draw >= 1 && y >= 0 && drawOutcome(probs, seed, draw) === y;
}

/** The `count` most probable outcomes, tallest first (ties: smaller y first); outcomes of probability 0 are left out. Used for the charts' text alternative. */
export function tallestBars(probs: ArrayLike<number>, count: number): Array<{ y: number; p: number }> {
  const bars: Array<{ y: number; p: number }> = [];
  for (let y = 0; y < probs.length; y++) if (probs[y]! > 1e-12) bars.push({ y, p: probs[y]! });
  bars.sort((u, v) => v.p - u.p || u.y - v.y);
  return bars.slice(0, count);
}

/** Index of the most probable outcome within ±window of i (a click on a thin bar snaps to the peak). */
export function snapToPeak(probs: ArrayLike<number>, i: number, window: number): number {
  let best = Math.min(probs.length - 1, Math.max(0, i));
  for (let j = Math.max(0, i - window); j <= Math.min(probs.length - 1, i + window); j++) if (probs[j]! > probs[best]!) best = j;
  return best;
}
