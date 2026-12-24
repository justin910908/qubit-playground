/**
 * Closed-form physics used by the topic pages. Every formula is stated in docs/physics.md
 * and cross-checked against the state-vector simulator in the tests.
 */
import { convergents, type Convergent, gcd, modPow, multiplicativeOrder } from './numbertheory';

// ───────── Constants (SI 2019, exact) ─────────
export const PLANCK_H = 6.62607015e-34; // J·s
export const BOLTZMANN_K = 1.380649e-23; // J/K
export const ELEMENTARY_CHARGE = 1.602176634e-19; // C

// ───────── Topic 3: CHSH ─────────
/** S = E(a,b) + E(a,b′) + E(a′,b) − E(a′,b′). */
export function chshS(E: (a: number, b: number) => number, a: number, a2: number, b: number, b2: number): number {
  return E(a, b) + E(a, b2) + E(a2, b) - E(a2, b2);
}
export const CHSH_CLASSICAL_BOUND = 2;
export const CHSH_QUANTUM_BOUND = 2 * Math.SQRT2;

/** E(a,b) for cos(α/2)|00⟩ + sin(α/2)|11⟩ measured in the x–z plane. α = π/2 is |Φ+⟩. */
export function correlationXZ(alpha: number, a: number, b: number): number {
  return Math.cos(a) * Math.cos(b) + Math.sin(alpha) * Math.sin(a) * Math.sin(b);
}

// ───────── Topic 5: QFT of a periodic comb, Shor ─────────
/**
 * sin²(πMry/Q) / sin²(πry/Q), with the limit M² when Q divides r·y. The angles are reduced modulo Q
 * (and folded to at most π/2) in integers first, so that the zeros are exact.
 */
function dirichletSq(M: number, r: number, y: number, Q: number): number {
  const sinSq = (k: number): number => Math.sin((Math.PI * Math.min(k, Q - k)) / Q) ** 2;
  const k = ((r % Q) * y) % Q;
  return k === 0 ? M * M : sinSq((M * k) % Q) / sinSq(k);
}

/** Number of comb teeth x0, x0+r, … below Q (0 when x0 ≥ Q). */
export function combCount(Q: number, r: number, x0: number): number {
  return Math.max(0, Math.ceil((Q - x0) / r));
}

/** Largest register size for which the closed-form distributions are tabulated (2^20 outcomes). */
const MAX_T = 20;
function checkT(t: number, where: string): void {
  if (!Number.isInteger(t) || t < 1 || t > MAX_T) throw new Error(`${where}: t must be an integer in 1..${MAX_T}, got ${String(t)}`);
}

/**
 * Output distribution of the QFT acting on the comb (1/√M) Σ_j |x0 + j·r⟩ on t qubits.
 * P(y) = sin²(πMry/Q) / (Q·M·sin²(πry/Q)).
 */
export function qftCombDistribution(t: number, r: number, x0 = 0): Float64Array {
  checkT(t, 'qftCombDistribution');
  const Q = 2 ** t;
  if (!Number.isInteger(r) || !Number.isInteger(x0) || !(r >= 1 && r <= Q) || !(x0 >= 0 && x0 < r))
    throw new Error('qftCombDistribution: need integers with 1 ≤ r ≤ 2^t and 0 ≤ x0 < r');
  const M = combCount(Q, r, x0);
  const p = new Float64Array(Q);
  for (let y = 0; y < Q; y++) p[y] = dirichletSq(M, r, y, Q) / (Q * M);
  return p;
}

/**
 * Distribution of the phase-estimation register in order finding (ideal modular exponentiation,
 * second register traced out). The register is a mixture of the combs with offsets x0 = 0..r−1,
 * comb x0 having weight M_x0/Q (M_x0 = combCount(Q, r, x0) teeth). The weights are equal (1/r)
 * only when r divides Q. Summing weight × comb spectrum gives
 * P(y) = (1/Q²) Σ_x0 sin²(π·M_x0·r·y/Q) / sin²(π·r·y/Q)   (docs/physics.md §5.2).
 * r is the order (a positive integer); r > Q is allowed and gives the uniform distribution.
 */
export function orderFindingDistribution(t: number, r: number): Float64Array {
  checkT(t, 'orderFindingDistribution');
  if (!Number.isInteger(r) || r < 1) throw new Error(`orderFindingDistribution: r must be a positive integer, got ${String(r)}`);
  const Q = 2 ** t;
  const p = new Float64Array(Q);
  for (let y = 0; y < Q; y++) {
    let acc = 0;
    for (let x0 = 0; x0 < r; x0++) acc += dirichletSq(combCount(Q, r, x0), r, y, Q);
    p[y] = acc / (Q * Q);
  }
  return p;
}

export type ShorVerdict =
  | { kind: 'gcd-shortcut'; factor: number }
  | { kind: 'odd-order'; r: number }
  | { kind: 'minus-one'; r: number }
  | { kind: 'success'; r: number; half: number; factors: [number, number] };

/** Classical bookkeeping of Shor's reduction for integers N ≥ 3 and 1 < a < N (uses the true order r). */
export function shorClassical(N: number, a: number): ShorVerdict {
  if (!Number.isInteger(N) || !Number.isInteger(a) || N < 3 || !(a > 1 && a < N))
    throw new Error(`shorClassical: need integers with N ≥ 3 and 1 < a < N, got N = ${String(N)}, a = ${String(a)}`);
  const g = gcd(a, N);
  if (g !== 1) return { kind: 'gcd-shortcut', factor: g };
  const r = multiplicativeOrder(a, N);
  if (r === null) throw new Error('unreachable: order exists when gcd = 1');
  if (r % 2 === 1) return { kind: 'odd-order', r };
  const half = modPow(a, r / 2, N);
  if (half === N - 1) return { kind: 'minus-one', r };
  return { kind: 'success', r, half, factors: [gcd(half - 1, N), gcd(half + 1, N)] };
}

export interface OrderGuess {
  readonly y: number;
  readonly Q: number;
  readonly convergents: readonly Convergent[];
  /** Chosen convergent s′/r′: the last one with denominator < N. */
  readonly s: number;
  readonly rGuess: number;
  /**
   * The check a^rGuess ≡ 1 (mod N) passes (and y ≠ 0).
   * This only proves that the true order r DIVIDES rGuess: `valid` is also true when rGuess is a
   * proper multiple of r (docs/physics.md §5.2, case (v)). Use `isOrder` (CheckedOrderGuess) to know whether rGuess = r.
   */
  readonly valid: boolean;
}

/** What orderFromMeasurement returns: an OrderGuess plus the stricter check. */
export interface CheckedOrderGuess extends OrderGuess {
  /**
   * rGuess is exactly the order of a modulo N: `valid`, and a^(rGuess/p) ≢ 1 for every prime p
   * dividing rGuess. A purely classical check that needs no prior knowledge of the order.
   */
  readonly isOrder: boolean;
}

/** Distinct prime factors of n ≥ 1 by trial division. */
function primeFactors(n: number): number[] {
  const out: number[] = [];
  let m = n;
  for (let p = 2; p * p <= m; p++) {
    if (m % p !== 0) continue;
    out.push(p);
    while (m % p === 0) m /= p;
  }
  if (m > 1) out.push(m);
  return out;
}

/**
 * Continued-fraction post-processing of one measurement outcome y (integer, 0 ≤ y < 2^t) of the
 * t-qubit register, for the base a and the number N being factored (integers, N ≥ 2).
 */
export function orderFromMeasurement(y: number, t: number, a: number, N: number): CheckedOrderGuess {
  if (!Number.isInteger(t) || t < 1 || t > 30) throw new Error(`orderFromMeasurement: t must be an integer in 1..30, got ${String(t)}`);
  const Q = 2 ** t;
  if (!Number.isInteger(y) || y < 0 || y >= Q) throw new Error(`orderFromMeasurement: y must be an integer in 0..${Q - 1}, got ${String(y)}`);
  if (!Number.isInteger(a) || !Number.isInteger(N) || N < 2) throw new Error('orderFromMeasurement: a and N must be integers with N ≥ 2');
  const cs = convergents(y, Q);
  let chosen: Convergent = { a: 0, num: 0, den: 1 };
  for (const c of cs) if (c.den < N) chosen = c;
  const rGuess = chosen.den;
  const valid = y !== 0 && modPow(a, rGuess, N) === 1;
  const isOrder = valid && primeFactors(rGuess).every((p) => modPow(a, rGuess / p, N) !== 1);
  return { y, Q, convergents: cs, s: chosen.num, rGuess, valid, isOrder };
}

// ───────── Topic 6: Grover ─────────
/** θ with sin θ = √(M/N). */
export function groverTheta(N: number, M: number): number {
  if (!(M > 0 && M < N)) throw new Error('need 0 < M < N');
  return Math.asin(Math.sqrt(M / N));
}
/** Success probability after k iterations: sin²((2k+1)θ). */
export function groverSuccess(N: number, M: number, k: number): number {
  return Math.sin((2 * k + 1) * groverTheta(N, M)) ** 2;
}
/** Amplitude of each marked / each unmarked item after k iterations. */
export function groverAmplitudes(N: number, M: number, k: number): { marked: number; unmarked: number } {
  const ang = (2 * k + 1) * groverTheta(N, M);
  return { marked: Math.sin(ang) / Math.sqrt(M), unmarked: Math.cos(ang) / Math.sqrt(N - M) };
}
/** Iteration count at the first maximum: round(π/(4θ) − 1/2), ties toward the smaller count. */
export function groverOptimal(N: number, M: number): number {
  const x = Math.PI / (4 * groverTheta(N, M)) - 0.5;
  const k = Math.ceil(x - 0.5 - 1e-12);
  return Math.max(0, k);
}

// ───────── Topic 7: thermal photons ─────────
/** hf / k_B T (dimensionless). f in Hz, T in K. */
export function photonEnergyRatio(fHz: number, tK: number): number {
  return (PLANCK_H * fHz) / (BOLTZMANN_K * tK);
}
/** Bose–Einstein mean photon number 1/(e^{hf/kT} − 1). */
export function thermalPhotons(fHz: number, tK: number): number {
  return 1 / Math.expm1(photonEnergyRatio(fHz, tK));
}
/** Thermal excited-state population of a two-level system: 1/(1 + e^{hf/kT}). */
export function thermalExcited(fHz: number, tK: number): number {
  return 1 / (1 + Math.exp(photonEnergyRatio(fHz, tK)));
}
/** T* = hf/k_B in kelvin. */
export function characteristicTemperature(fHz: number): number {
  return (PLANCK_H * fHz) / BOLTZMANN_K;
}

// ───────── Classical repetition code (core capability only, not used by a page yet) ─────────
/** Majority-vote failure probability of an n-bit repetition code (n odd, so there are no ties) at bit-flip rate p. */
export function repetitionLogicalError(n: number, p: number): number {
  if (!Number.isInteger(n) || n < 1 || n % 2 === 0) throw new Error(`repetitionLogicalError: n must be a positive odd integer, got ${String(n)}`);
  if (!(p >= 0 && p <= 1)) throw new Error(`repetitionLogicalError: p must be in [0, 1], got ${String(p)}`);
  if (p === 0 || p === 1) return p;
  // Work with the logarithm of each term C(n,k) p^k (1−p)^(n−k): for large n the binomial overflows and p^k underflows.
  const m = (n + 1) / 2;
  let log = m * Math.log(p) + (n - m) * Math.log1p(-p);
  for (let i = 0; i < m; i++) log += Math.log((n - i) / (i + 1));
  let total = 0;
  for (let k = m; k <= n; k++) {
    total += Math.exp(log);
    log += Math.log(((n - k) / (k + 1)) * (p / (1 - p)));
  }
  return Math.min(1, total);
}
