/**
 * Seedable pseudo-random generator: sfc32 state expanded from the seed with splitmix32.
 * Same seed → same sequence, in every browser. Not cryptographically secure.
 */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform integer in [0, n); n must be a positive safe integer. */
  int(n: number): number;
  /** Standard normal (Box–Muller). */
  normal(): number;
}

/**
 * The seed is meant to be an integer in 0 … 2³²−1; each of those gives a different stream.
 * Any other finite number is first reduced to that range: the fraction is dropped (toward zero)
 * and the result is taken modulo 2³². So 0.5 behaves as 0, −1 as 2³²−1, and 2³²+1 as 1.
 * Callers that want distinct streams must therefore pass distinct integers in range.
 * A seed that is not a finite number (NaN, ±Infinity, undefined) is an error.
 */
export function makeRng(seed: number): Rng {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) throw new Error(`makeRng: seed must be a finite number, got ${String(seed)}`);
  let s = seed >>> 0;
  const split = (): number => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
  let a = split();
  let b = split();
  let c = split();
  let d = 1;
  const u32 = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 12; i++) u32();
  const next = (): number => (u32() * 2 ** 21 + (u32() >>> 11)) / 2 ** 53;
  return {
    next,
    int: (n) => {
      if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Rng.int: n must be a positive integer, got ${String(n)}`);
      return Math.floor(next() * n);
    },
    normal: () => {
      let u = 0;
      while (u === 0) u = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
    },
  };
}

/** Largest |Σp − 1| that sampleCounts accepts (covers floating-point round-off of exact distributions only). */
export const NORMALISATION_TOL = 1e-9;
/** Entries down to −NEGATIVE_TOL are treated as round-off and counted as 0; anything more negative is an error. */
export const NEGATIVE_TOL = 1e-12;

/**
 * Draw `shots` samples from a discrete probability distribution; returns counts per outcome.
 *
 * The input must already be a probability distribution (Born rule): every entry finite and ≥ 0
 * (up to round-off), and the sum equal to 1 within NORMALISATION_TOL. It is NOT renormalised:
 * anything else throws, so that a wrong distribution can never be shown as a "sampled" result.
 * `shots` must be an integer in 0 … 2³¹−1.
 */
export function sampleCounts(probs: ArrayLike<number>, shots: number, rng: Rng): Int32Array {
  const n = probs.length;
  if (!(n >= 1)) throw new Error('sampleCounts: the distribution is empty');
  if (!Number.isInteger(shots) || shots < 0 || shots > 0x7fffffff)
    throw new Error(`sampleCounts: shots must be an integer in 0..2^31-1, got ${String(shots)}`);
  const cdf = new Float64Array(n);
  let acc = 0;
  let last = 0; // last outcome with a positive probability
  for (let i = 0; i < n; i++) {
    const p = probs[i]!;
    if (typeof p !== 'number' || !Number.isFinite(p)) throw new Error(`sampleCounts: probability ${i} is not a finite number (${String(p)})`);
    if (p < -NEGATIVE_TOL) throw new Error(`sampleCounts: probability ${i} is negative (${p})`);
    if (p > 0) {
      acc += p;
      last = i;
    }
    cdf[i] = acc;
  }
  if (Math.abs(acc - 1) > NORMALISATION_TOL)
    throw new Error(`sampleCounts: probabilities sum to ${acc}, not 1 (the input is not renormalised)`);
  const counts = new Int32Array(n);
  for (let s = 0; s < shots; s++) {
    // Outcome = first index whose cumulative probability exceeds u. Searching only up to `last`
    // means an outcome of probability 0 can never be returned, even if u rounds up to the total.
    const u = rng.next() * acc;
    let lo = 0;
    let hi = last;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (u < cdf[mid]!) hi = mid;
      else lo = mid + 1;
    }
    counts[lo]!++;
  }
  return counts;
}
