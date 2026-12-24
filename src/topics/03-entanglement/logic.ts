/** Pure logic of the entanglement / CHSH widget (unit-tested in entanglement.test.ts). Physics: docs/physics.md §3. */
import {
  CHSH_CLASSICAL_BOUND, type GateOp, type State, applyGate, blochVector, gates, marginal, probabilities, purity, reducedDensity, runCircuit,
} from '../../core';
import { fx } from '../../platform/ui/format';

export type Step = 0 | 1 | 2;
export type Vec3 = readonly [number, number, number];
/** Joint probabilities of the ±1 outcomes, ordered (++, +−, −+, −−); the first sign belongs to q0. */
export type Joint = readonly [number, number, number, number];

export function clampStep(v: number): Step {
  return v >= 2 ? 2 : v >= 1 ? 1 : 0;
}

// ───────── URL state: defaults and validation ─────────

/** Grid of the angle sliders. */
export const ANGLE_STEP = Math.PI / 48;
/** The shot counts offered in the menu (per setting pair). */
export const SHOT_OPTIONS = [10, 100, 1000, 10000, 100000] as const;
/**
 * Largest seed this widget accepts. The four setting pairs use the generator seeds 4s+1 … 4s+4,
 * and the generator tells seeds apart modulo 2³², so s must stay below 2³⁰ for every user seed to
 * give its own four streams.
 */
export const PAIR_SEED_MAX = 2 ** 30 - 1;

/** URL state of the widget (useUrlState). Angles in radians. */
export const DEFAULTS = { step: 0, alpha: Math.PI / 2, a: 0, a2: Math.PI / 2, b: 0, b2: Math.PI / 2, shots: 100, seed: 1 };
export type WidgetState = Omit<typeof DEFAULTS, 'step'> & { step: Step };

/**
 * An angle that is within 1e-6 rad of a slider position is put exactly on it. A link stores angles
 * as rounded decimals, so π would otherwise come back as 3.141592654 and leave a "−0.000 |00⟩" term.
 * Angles that are really off the grid (the best angles of a partly entangled state) are kept.
 */
export function snapAngle(v: number): number {
  const onGrid = Math.round(v / ANGLE_STEP) * ANGLE_STEP;
  return (Math.abs(v - onGrid) < 1e-6 ? onGrid : v) + 0; // "+ 0" turns −0 into 0
}

/** Angle from the URL → a finite angle inside [lo, hi]; anything unreadable becomes `fallback`. */
export function clampAngle(v: number, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, snapAngle(v)));
}

/** Seed from the URL or the input box → a whole number in [0, PAIR_SEED_MAX]. */
export function clampPairSeed(v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULTS.seed;
  return Math.min(PAIR_SEED_MAX, Math.max(0, Math.floor(v)));
}

/** Only the menu's shot counts are accepted; anything else falls back to the default. */
export function clampShotOption(v: number): number {
  return (SHOT_OPTIONS as readonly number[]).includes(v) ? v : DEFAULTS.shots;
}

/**
 * Values read from the URL can be anything of the right type (a link can be edited by hand).
 * Everything the widget computes and shows goes through this first.
 */
export function sanitizeState(raw: Readonly<typeof DEFAULTS>): WidgetState {
  const PI = Math.PI;
  return {
    step: clampStep(raw.step),
    alpha: clampAngle(raw.alpha, 0, PI, DEFAULTS.alpha),
    a: clampAngle(raw.a, -PI, PI, DEFAULTS.a),
    a2: clampAngle(raw.a2, -PI, PI, DEFAULTS.a2),
    b: clampAngle(raw.b, -PI, PI, DEFAULTS.b),
    b2: clampAngle(raw.b2, -PI, PI, DEFAULTS.b2),
    shots: clampShotOption(raw.shots),
    seed: clampPairSeed(raw.seed),
  };
}

/** One string per distinct setting: a sample belongs to the settings it was drawn with. */
export function settingsKey(s: WidgetState): string {
  return [s.step, s.alpha, s.a, s.a2, s.b, s.b2, s.shots, s.seed].join(',');
}

// ───────── state preparation ─────────

/** Gates applied up to a stage: 0 = nothing, 1 = ry(α) on q0, 2 = ry(α) on q0 then cx(q0, q1). */
export function prepOps(step: Step, alpha: number): GateOp[] {
  const ops: GateOp[] = [];
  if (step >= 1) ops.push({ name: 'ry', qubits: [0], params: [alpha] });
  if (step >= 2) ops.push({ name: 'cx', qubits: [0, 1] });
  return ops;
}

/** The two-qubit state at a stage. α = π/2 and step 2 is |Φ+⟩ = (|00⟩ + |11⟩)/√2. */
export function prepare(step: Step, alpha: number): State {
  return runCircuit(2, prepOps(step, alpha));
}

/**
 * Measure A(a) = cos a·Z + sin a·X on q0 and A(b) on q1: rotate by ry(−a), ry(−b), then read Z.
 * Z outcome 0 is the eigenvalue +1. Born rule on the rotated state.
 */
export function jointPM(state: State, a: number, b: number): Joint {
  const rotated = applyGate(applyGate(state, gates.ry(-a), [0]), gates.ry(-b), [1]);
  const p = probabilities(rotated);
  return [p[0]!, p[1]!, p[2]!, p[3]!];
}

/** E = P(++) + P(−−) − P(+−) − P(−+). Works for probabilities and for raw counts alike. */
export function correlationOf(p: ArrayLike<number>): number {
  return p[0]! + p[3]! - p[1]! - p[2]!;
}

export function correlation(state: State, a: number, b: number): number {
  return correlationOf(jointPM(state, a, b));
}

export type PairId = 'ab' | 'ab2' | 'a2b' | 'a2b2';
export interface PairRow {
  readonly id: PairId;
  /** Angle used on q0 (left) and on q1 (right). */
  readonly left: number;
  readonly right: number;
  /** Sign with which this correlation enters S. */
  readonly sign: 1 | -1;
  readonly probs: Joint;
  readonly E: number;
}

/** The four setting pairs of a CHSH test, in the order E(a,b), E(a,b′), E(a′,b), E(a′,b′). */
export function chshRows(state: State, a: number, a2: number, b: number, b2: number): PairRow[] {
  const mk = (id: PairId, left: number, right: number, sign: 1 | -1): PairRow => {
    const probs = jointPM(state, left, right);
    return { id, left, right, sign, probs, E: correlationOf(probs) };
  };
  return [mk('ab', a, b, 1), mk('ab2', a, b2, 1), mk('a2b', a2, b, 1), mk('a2b2', a2, b2, -1)];
}

/** S = E(a,b) + E(a,b′) + E(a′,b) − E(a′,b′) from the four correlations in chshRows order. */
export function chshFromE(E: ArrayLike<number>): number {
  return E[0]! + E[1]! + E[2]! - E[3]!;
}

/** Ê = (N_same − N_diff)/N from the counts of (++, +−, −+, −−). */
export function estimateE(counts: ArrayLike<number>): number {
  const n = counts[0]! + counts[1]! + counts[2]! + counts[3]!;
  return n > 0 ? correlationOf(counts) / n : 0;
}

/** Standard error of Ê after N shots: each shot is ±1 with mean E, so the variance is (1 − E²)/N. */
export function stdErrE(E: number, shots: number): number {
  return Math.sqrt(Math.max(0, 1 - E * E) / shots);
}

/** Standard error of Ŝ: the four estimates are independent, so their variances add. */
export function stdErrS(E: ArrayLike<number>, shots: number): number {
  let v = 0;
  for (let i = 0; i < 4; i++) v += Math.max(0, 1 - E[i]! * E[i]!) / shots;
  return Math.sqrt(v);
}

/** How many standard errors |Ŝ| lies above the classical bound 2 (negative: below it). */
export function sigmasAboveClassical(sHat: number, sigma: number): number {
  const d = Math.abs(sHat) - CHSH_CLASSICAL_BOUND;
  if (sigma > 0) return d / sigma;
  return d > 0 ? Infinity : d < 0 ? -Infinity : 0;
}

/** |S| > 2, with a margin for floating-point round-off (a product state at exactly 2 does not count). */
export function exceedsClassical(S: number): boolean {
  return Math.abs(S) > CHSH_CLASSICAL_BOUND + 1e-9;
}

/**
 * This page's teaching threshold: a sample is said to show a violation when |Ŝ| is at least this
 * many standard errors above 2. It is a choice made for teaching, not a standard of proof: even when
 * the exact |S| is not above 2, chance alone can pass a 2-standard-error threshold.
 *  - Where the normal approximation holds (many shots): in at most P(Z ≥ 2) = 2.3 % of runs, reached
 *    when the exact |S| is exactly 2.
 *  - With few shots and correlations close to ±1 the counts are not normal and the rate can be
 *    several times higher. Example: Bell state, a = b = b′ = 0, a′ = one slider step (π/48), 100 shots.
 *    E = (1, 1, 0.998, 0.998), exact S = 2, σ_S = 0.00925. The first two pairs never disagree; in the
 *    other two the number of disagreeing outcomes is k₃, k₄ ~ Binomial(100, 0.00107), and
 *    Ŝ − 2 = 2(k₄ − k₃)/100. A single extra disagreement (0.02 = 2.16 σ_S) is already a false
 *    alarm: P(k₄ > k₃) = 9.2 %, four times the normal value. At 10000 shots it is back to 2.0 %.
 * Both regimes are pinned in entanglement.test.ts, with the widget's own sampler.
 */
export const CLAIM_SIGMAS = 2;
/** Round-off allowed when a computed number is compared with 2 (an exact 2 may come out as 1.9999999999999996). */
const ROUND_OFF = 1e-9;

/**
 * What a sampled Ŝ allows one to say. The page also knows the exact S of the state (a real
 * experiment does not), so an excess over 2 that the state cannot really have is called what it is.
 *   otherPlacement  the exact |S| ≤ 2, but with the minus sign on another term the same correlations
 *                exceed 2 (the widget then offers the swap button): Ŝ alone decides nothing, whatever its value
 *   notAbove     |Ŝ| ≤ 2: this Ŝ shows no violation
 *   notEnough    above 2 by less than CLAIM_SIGMAS standard errors, exact |S| > 2: more shots would help
 *   scatter      above 2 by less than CLAIM_SIGMAS standard errors, no placement exceeds 2: chance, more shots will not help
 *   claim        at least CLAIM_SIGMAS standard errors above 2, and the exact |S| is above 2
 *   fluctuation  at least CLAIM_SIGMAS standard errors above 2 although no placement exceeds 2: a false alarm
 */
export type SampleVerdictKind = 'otherPlacement' | 'notAbove' | 'notEnough' | 'scatter' | 'claim' | 'fluctuation';
export interface SampleVerdict {
  readonly kind: SampleVerdictKind;
  /** (|Ŝ| − 2)/σ, see sigmasAboveClassical. */
  readonly sigmas: number;
  /** Is the exact |S| of the state above 2? */
  readonly exactViolates: boolean;
}

/** `local`: do all four placements of the exact correlations stay within 2 (localModelExists)? */
export function sampleVerdict(sHat: number, sigma: number, exactS: number, local = !exceedsClassical(exactS)): SampleVerdict {
  const exactViolates = exceedsClassical(exactS);
  const sigmas = sigmasAboveClassical(sHat, sigma);
  if (!exactViolates && !local) return { kind: 'otherPlacement', sigmas, exactViolates };
  if (!exceedsClassical(sHat)) return { kind: 'notAbove', sigmas, exactViolates };
  if (sigmas >= CLAIM_SIGMAS - ROUND_OFF) return { kind: exactViolates ? 'claim' : 'fluctuation', sigmas, exactViolates };
  return { kind: exactViolates ? 'notEnough' : 'scatter', sigmas, exactViolates };
}

/**
 * `v` rounded to `digits` decimals; if v lies on the given side of `limit` but the rounded text does
 * not, decimals are added until it does. So the screen never says "2.000 > 2". Values within 1e-9
 * of the limit count as equal to it.
 */
export function fxBeside(v: number, limit: number, digits: number, side: 'above' | 'below'): string {
  const beyond = (x: number): boolean => (side === 'above' ? x > limit : x < limit);
  let d = digits;
  if (Math.abs(v - limit) > ROUND_OFF) while (beyond(v) && !beyond(Number(v.toFixed(d))) && d < 12) d++;
  return fx(v, d);
}

/** S or Ŝ as printed: 3 decimals, more when |v| > 2 would otherwise print as 2.000 (2.000226 → "2.0002"). */
export function sText(v: number): string {
  const body = fxBeside(Math.abs(v), CHSH_CLASSICAL_BOUND, 3, 'above');
  return v < 0 && Number(body) !== 0 ? `-${body}` : body;
}

/** The number of standard errors as printed: 1 decimal, but 1.96 stays "1.96" because "2.0" would be the threshold. */
export function sigmasText(k: number): string {
  return Number.isFinite(k) ? fxBeside(k, CLAIM_SIGMAS, 1, 'below') : '∞';
}

/** A standard error as printed: 3 decimals, or 2 significant digits when a real error would print as 0.000. */
export function errorText(sigma: number): string {
  const text = fx(sigma, 3);
  return Number(text) > 0 || sigma < 1e-6 ? text : fx(sigma, Math.ceil(-Math.log10(sigma)) + 1);
}

// ───────── the four places the minus sign can sit ─────────

export type Placement = 0 | 1 | 2 | 3;

/**
 * The same four correlations combined with the minus sign on each term in turn (chshRows order):
 * entry k has the minus sign on term k. Entry 3 is the S of this page, chshFromE.
 * A local hidden-variable model has to keep all four within ±2 (the ±2 argument works for each
 * of them after relabelling a ↔ a′ or b ↔ b′).
 */
export function chshPlacements(E: ArrayLike<number>): [number, number, number, number] {
  const [e0, e1, e2, e3] = [E[0]!, E[1]!, E[2]!, E[3]!];
  return [-e0 + e1 + e2 + e3, e0 - e1 + e2 + e3, e0 + e1 - e2 + e3, e0 + e1 + e2 - e3];
}

/** The placement with the largest |S|; a tie goes to the one shown on the page (index 3). */
export function strongestPlacement(E: ArrayLike<number>): { index: Placement; S: number } {
  const all = chshPlacements(E);
  let index: Placement = 3;
  for (const k of [2, 1, 0] as const) if (Math.abs(all[k]) > Math.abs(all[index]) + 1e-12) index = k;
  return { index, S: all[index] };
}

/**
 * Can shared random numbers prepared in advance (a mixture of the 16 deterministic answer tables)
 * reproduce the four outcome tables? For two settings and two outcomes per side, and marginals that
 * do not depend on the other side's setting (always true for a quantum state), that is the case
 * exactly when none of the four placements exceeds 2. Checked against a brute-force search over
 * mixtures of the 16 tables in the tests.
 */
export function localModelExists(E: ArrayLike<number>): boolean {
  return !exceedsClassical(strongestPlacement(E).S);
}

export interface Angles {
  readonly a: number;
  readonly a2: number;
  readonly b: number;
  readonly b2: number;
}

/** Which labels to exchange so that the page's S becomes placement k: 0 → both sides, 1 → a ↔ a′, 2 → b ↔ b′, 3 → nothing. */
export function swapForPlacement(k: Placement): { left: boolean; right: boolean } {
  return { left: k === 0 || k === 1, right: k === 0 || k === 2 };
}

/** The angles after exchanging a ↔ a′ (left) and/or b ↔ b′ (right). */
export function swapAngles(ang: Angles, swap: { left: boolean; right: boolean }): Angles {
  return {
    a: swap.left ? ang.a2 : ang.a,
    a2: swap.left ? ang.a : ang.a2,
    b: swap.right ? ang.b2 : ang.b,
    b2: swap.right ? ang.b : ang.b2,
  };
}

/**
 * Largest S this state can give when all four angles are free (measurements in the x–z plane).
 * E(a,b) = â·T·b̂ with â = (sin a, cos a) and T the 2×2 correlation matrix in the (x, z) basis.
 * Writing b̂ + b̂′ = 2cos θ·ĉ and b̂ − b̂′ = 2sin θ·ĉ′ (ĉ ⟂ ĉ′) and choosing â ∥ Tĉ, â′ ∥ Tĉ′:
 * S_max = max_θ 2(cos θ|Tĉ| + sin θ|Tĉ′|) = 2√(|Tĉ|² + |Tĉ′|²) = 2‖T‖_F.
 */
export function maxChshInPlane(state: State): number {
  const h = Math.PI / 2;
  const t = [correlation(state, h, h), correlation(state, h, 0), correlation(state, 0, h), correlation(state, 0, 0)];
  return 2 * Math.hypot(t[0]!, t[1]!, t[2]!, t[3]!);
}

/**
 * Four angles that reach maxChshInPlane for this state (one choice among many).
 * With ĉ = ẑ and ĉ′ = x̂ in the derivation above: b = θ, b′ = −θ with tan θ = |Tx̂|/|Tẑ|,
 * a along Tẑ and a′ along Tx̂. For |Φ+⟩ this is OPTIMAL (0, π/2, π/4, −π/4); for
 * cos(α/2)|00⟩ + sin(α/2)|11⟩ it is a = 0, a′ = π/2, b = −b′ = arctan(sin α).
 * When Tx̂ = 0 (product states of this page) a′ does not matter and is set to π/2.
 */
export function optimalAngles(state: State): Angles {
  const h = Math.PI / 2;
  const txx = correlation(state, h, h);
  const txz = correlation(state, h, 0);
  const tzx = correlation(state, 0, h);
  const tzz = correlation(state, 0, 0);
  const nz = Math.hypot(txz, tzz); // |Tẑ|
  const nx = Math.hypot(txx, tzx); // |Tx̂|
  const EPS = 1e-12;
  const theta = Math.atan2(nx > EPS ? nx : 0, nz > EPS ? nz : 0);
  return {
    a: snapAngle(nz > EPS ? Math.atan2(txz, tzz) : 0),
    a2: snapAngle(nx > EPS ? Math.atan2(txx, tzx) : h),
    b: snapAngle(theta),
    b2: snapAngle(-theta),
  };
}

/** Reduced state of one qubit: Bloch vector, its length, and the purity Tr ρ². */
export function reducedInfo(state: State, q: 0 | 1): { r: Vec3; len: number; purity: number } {
  const r = blochVector(state, q);
  return { r, len: Math.hypot(r[0], r[1], r[2]), purity: purity(reducedDensity(state, [q])) };
}

/** A pure two-qubit state is entangled exactly when its reduced state is mixed (purity < 1). */
export function isEntangled(state: State): boolean {
  return reducedInfo(state, 0).purity < 1 - 1e-9;
}

/** Joint Z-measurement table: p[q0][q1], with the marginals of q0 (rows) and q1 (columns). */
export function jointZ(state: State): { p: readonly [readonly [number, number], readonly [number, number]]; q0: readonly [number, number]; q1: readonly [number, number] } {
  const p = probabilities(state);
  const m0 = marginal(state, [0]);
  const m1 = marginal(state, [1]);
  return {
    p: [
      [p[0]!, p[1]!],
      [p[2]!, p[3]!],
    ],
    q0: [m0[0]!, m0[1]!],
    q1: [m1[0]!, m1[1]!],
  };
}

/**
 * The amplitudes that do not print as 0 at `digits` decimals, with their basis index.
 * (The states of this page have real amplitudes: only ry and cx act on |00⟩.)
 */
export function visibleTerms(re: ArrayLike<number>, digits = 3): Array<{ index: number; value: number }> {
  const cut = 0.5 * 10 ** -digits;
  const out: Array<{ index: number; value: number }> = [];
  for (let i = 0; i < re.length; i++) if (Math.abs(re[i]!) >= cut) out.push({ index: i, value: re[i]! });
  return out;
}

/**
 * Counts that can be shown as the sample of the four setting pairs: four lists of four whole,
 * non-negative counts, each adding up to `shots` (the number the frequencies are divided by).
 * Anything else (no result, a result of another run) gives null.
 */
export function checkedCounts(counts: readonly (readonly number[])[] | null, shots: number): readonly (readonly number[])[] | null {
  if (!counts || counts.length !== 4) return null;
  for (const c of counts) {
    if (c.length !== 4) return null;
    let n = 0;
    for (const v of c) {
      if (!Number.isInteger(v) || v < 0) return null;
      n += v;
    }
    if (n !== shots) return null;
  }
  return counts;
}

/** Marginals of a ± joint table: P(left = +) and P(right = +). */
export function marginalsPM(p: Joint): { left: number; right: number } {
  return { left: p[0] + p[1], right: p[0] + p[2] };
}

/** Unit vector (x, z) of the measurement axis at angle `a`: measured from +z towards +x. */
export function direction(a: number): readonly [number, number] {
  return [Math.sin(a), Math.cos(a)];
}

/**
 * Where the names of the arrows go: the angle of each arrow, moved as little as possible (least
 * squares) so that any two are at least `gap` radians apart. Order of the input; needs
 * angles.length · gap < 2π.
 */
export function spreadAngles(angles: readonly number[], gap: number): number[] {
  const TURN = 2 * Math.PI;
  const n = angles.length;
  const sorted = angles.map((v, i) => ({ i, v: ((v % TURN) + TURN) % TURN })).sort((p, q) => p.v - q.v || p.i - q.i);
  // open the circle at its widest empty arc, so that the names can be treated as points on a line
  let start = 0;
  let widest = -1;
  sorted.forEach((p, k) => {
    const before = k > 0 ? sorted[k - 1]!.v : sorted[n - 1]!.v - TURN;
    if (p.v - before > widest + ROUND_OFF) [widest, start] = [p.v - before, k];
  });
  const line = sorted.map((_, k) => ({ i: sorted[(start + k) % n]!.i, v: sorted[(start + k) % n]!.v + (start + k >= n ? TURN : 0) }));
  // pool neighbours that are too close: each group keeps its mean, its members stand `gap` apart
  const groups: Array<{ sum: number; count: number }> = [];
  line.forEach((p, k) => {
    let g = { sum: p.v - k * gap, count: 1 };
    for (let last = groups.at(-1); last && last.sum / last.count > g.sum / g.count; last = groups.at(-1)) {
      g = { sum: g.sum + last.sum, count: g.count + last.count };
      groups.pop();
    }
    groups.push(g);
  });
  const out: number[] = [...angles];
  let k = 0;
  for (const g of groups) for (let j = 0; j < g.count; j++, k++) out[line[k]!.i] = g.sum / g.count + k * gap;
  return out;
}

/**
 * Four distinct RNG seeds, one per setting pair, derived from the user's seed (first made a whole
 * number in [0, PAIR_SEED_MAX], so that different user seeds never share a stream).
 */
export function pairSeeds(seed: number): [number, number, number, number] {
  const s = clampPairSeed(seed);
  return [4 * s + 1, 4 * s + 2, 4 * s + 3, 4 * s + 4];
}

/** The best angles for the Bell state |Φ+⟩ (S = 2√2). For other states see optimalAngles. */
export const OPTIMAL = { a: 0, a2: Math.PI / 2, b: Math.PI / 4, b2: -Math.PI / 4 } as const;
