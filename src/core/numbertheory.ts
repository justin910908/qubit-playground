/** Small-integer number theory used by the Shor walkthrough (safe-integer range only). */

function needInt(v: number, name: string): void {
  if (!Number.isSafeInteger(v)) throw new Error(`${name} must be an integer, got ${String(v)}`);
}

export function gcd(a: number, b: number): number {
  needInt(a, 'gcd: a');
  needInt(b, 'gcd: b');
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

/**
 * base^exp mod m for integers with exp ≥ 0 and 1 ≤ m ≤ 94906265 (so that m² fits in a safe integer).
 * Negative exponents (modular inverses) are not supported and throw.
 */
export function modPow(base: number, exp: number, m: number): number {
  needInt(base, 'modPow: base');
  needInt(m, 'modPow: modulus');
  if (!Number.isSafeInteger(exp) || exp < 0) throw new Error(`modPow: exponent must be a non-negative integer, got ${String(exp)}`);
  if (m < 1) throw new Error(`modPow: modulus must be ≥ 1, got ${m}`);
  if (m > 94906265) throw new Error('modPow: modulus too large for exact arithmetic');
  let result = 1 % m;
  let b = ((base % m) + m) % m;
  let e = exp;
  while (e > 0) {
    if (e & 1) result = (result * b) % m;
    b = (b * b) % m;
    e = Math.floor(e / 2);
  }
  return result;
}

/** Smallest r > 0 with a^r ≡ 1 (mod n); null when gcd(a, n) ≠ 1. Brute force (classical). */
export function multiplicativeOrder(a: number, n: number): number | null {
  needInt(a, 'multiplicativeOrder: a');
  needInt(n, 'multiplicativeOrder: n');
  if (n < 2 || n > 94906265) throw new Error(`multiplicativeOrder: modulus must be in 2..94906265, got ${n}`);
  if (gcd(a, n) !== 1) return null;
  const base = ((a % n) + n) % n;
  let v = base;
  for (let r = 1; r <= n; r++) {
    if (v === 1) return r;
    v = (v * base) % n;
  }
  return null;
}

export interface Convergent {
  /** Partial quotient that produced this convergent. */
  readonly a: number;
  readonly num: number;
  readonly den: number;
}

/** Continued-fraction convergents of the rational num/den (integers, num ≥ 0, den > 0). */
export function convergents(num: number, den: number): Convergent[] {
  needInt(num, 'convergents: numerator');
  needInt(den, 'convergents: denominator');
  if (num < 0 || den <= 0) throw new Error('convergents: need numerator ≥ 0 and denominator > 0');
  const out: Convergent[] = [];
  let [p0, p1] = [0, 1];
  let [q0, q1] = [1, 0];
  let n = num;
  let d = den;
  while (d !== 0) {
    const a = Math.floor(n / d);
    [p0, p1] = [p1, a * p1 + p0];
    [q0, q1] = [q1, a * q1 + q0];
    out.push({ a, num: p1, den: q1 });
    [n, d] = [d, n - a * d];
  }
  return out;
}
