/**
 * Independent brute-force routes, used ONLY by the tests of this topic (shor.test.ts, render.test.ts).
 * Nothing here imports src/core or logic.ts: every fact is recomputed from its definition, by a
 * different method than the code under test (repeated multiplication instead of square-and-multiply,
 * divisor search instead of Euclid, continued fractions evaluated from the back instead of the
 * forward recurrence, a direct Fourier sum of the two-register state instead of the closed form).
 */

/** a^x mod N by repeated multiplication. */
export function powMod(a: number, x: number, N: number): number {
  let v = 1 % N;
  for (let i = 0; i < x; i++) v = (v * a) % N;
  return v;
}

/** Greatest common divisor by searching the divisors downwards (gcd(0, n) = n). */
export function gcdOf(a: number, b: number): number {
  if (a === 0) return b;
  if (b === 0) return a;
  for (let d = Math.min(a, b); d > 1; d--) if (a % d === 0 && b % d === 0) return d;
  return 1;
}

/** Smallest r ≥ 1 with a^r ≡ 1 (mod N) by direct search; null when there is none (gcd(a, N) ≠ 1). */
export function orderOf(a: number, N: number): number | null {
  for (let r = 1; r <= N; r++) if (powMod(a, r, N) === 1) return r;
  return null;
}

/**
 * Measurement distribution of the first register of (1/√Q) Σ_x |x⟩|a^x mod N⟩ after a Fourier
 * transform of that register: for every value v of the second register, the Fourier sum over the
 * x with a^x mod N = v, squared, and added up (Born rule; the second register is not looked at).
 */
export function bruteOrderFinding(t: number, a: number, N: number): number[] {
  const Q = 2 ** t;
  const groups = new Map<number, number[]>();
  let v = 1 % N;
  for (let x = 0; x < Q; x++) {
    const xs = groups.get(v);
    if (xs) xs.push(x);
    else groups.set(v, [x]);
    v = (v * a) % N;
  }
  const cos = Array.from({ length: Q }, (_, k) => Math.cos((2 * Math.PI * k) / Q));
  const sin = Array.from({ length: Q }, (_, k) => Math.sin((2 * Math.PI * k) / Q));
  const p = new Array<number>(Q).fill(0);
  for (const xs of groups.values())
    for (let y = 0; y < Q; y++) {
      let re = 0;
      let im = 0;
      for (const x of xs) {
        const k = (x * y) % Q;
        re += cos[k]!;
        im += sin[k]!;
      }
      p[y] = p[y]! + (re * re + im * im) / (Q * Q);
    }
  return p;
}

/** |Fourier sum|² of the comb with amplitude 1/√M on x0, x0 + r, … (below Q). */
export function bruteComb(t: number, r: number, x0: number): number[] {
  const Q = 2 ** t;
  const teeth: number[] = [];
  for (let x = x0; x < Q; x += r) teeth.push(x);
  return Array.from({ length: Q }, (_, y) => {
    let re = 0;
    let im = 0;
    for (const x of teeth) {
      const phase = (2 * Math.PI * ((x * y) % Q)) / Q;
      re += Math.cos(phase);
      im += Math.sin(phase);
    }
    return (re * re + im * im) / (Q * teeth.length);
  });
}

export interface Fraction {
  readonly num: number;
  readonly den: number;
}

/** Convergents of num/den: the partial quotients, then each finite continued fraction evaluated from its last term backwards. */
export function bruteConvergents(num: number, den: number): Fraction[] {
  const quotients: number[] = [];
  let n = num;
  let d = den;
  while (d !== 0) {
    const q = Math.floor(n / d);
    quotients.push(q);
    [n, d] = [d, n - q * d];
  }
  return quotients.map((_, k) => {
    let top = quotients[k]!;
    let bottom = 1;
    for (let i = k - 1; i >= 0; i--) [top, bottom] = [quotients[i]! * top + bottom, top];
    return { num: top, den: bottom };
  });
}

/** r′ compared with the true order r. */
export type Relation = 'exact' | 'multiple' | 'divisor' | 'unrelated';

export interface Facts {
  readonly Q: number;
  /** True order of a modulo N. */
  readonly r: number;
  readonly table: Fraction[];
  /** Row of the last convergent with denominator < N, and that convergent s′/r′. */
  readonly row: number;
  readonly chosen: Fraction;
  /** a^{r′} mod N. */
  readonly check: number;
  readonly relation: Relation;
  /** The peak index s (0 ≤ s < r) whose ideal position s·Q/r is within 1/2 of y, or null. */
  readonly peak: number | null;
  /** s/r of that peak in lowest terms, and its row in the table (−1: not a convergent). */
  readonly reduced: Fraction | null;
  readonly reducedRow: number;
}

/** Everything the continued-fraction step can say about the outcome y, straight from the definitions. */
export function bruteFacts(y: number, t: number, a: number, N: number): Facts {
  const Q = 2 ** t;
  const r = orderOf(a, N);
  if (r === null) throw new Error('no order');
  const table = bruteConvergents(y, Q);
  let row = -1;
  table.forEach((c, i) => {
    if (c.den < N) row = i;
  });
  const chosen = table[row]!;
  const rg = chosen.den;
  const relation: Relation = rg === r ? 'exact' : rg % r === 0 ? 'multiple' : r % rg === 0 ? 'divisor' : 'unrelated';
  let peak: number | null = null;
  for (let s = 0; s < r; s++) if (2 * Math.abs(y * r - s * Q) <= r) peak = s;
  let reduced: Fraction | null = null;
  if (peak !== null) {
    const g = gcdOf(peak, r);
    reduced = { num: peak / g, den: r / g };
  }
  const reducedRow = reduced === null ? -1 : table.findIndex((c) => c.num === reduced.num && c.den === reduced.den);
  return { Q, r, table, row, chosen, check: powMod(a, rg, N), relation, peak, reduced, reducedRow };
}
