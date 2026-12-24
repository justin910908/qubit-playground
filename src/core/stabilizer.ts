/**
 * Stabilizer tableau (CHP algorithm of Aaronson & Gottesman, Phys. Rev. A 70, 052328)
 * and a Pauli-frame tracker for error-correction Monte Carlo. docs/physics.md §8.2.
 * These classes are mutable on purpose: QEC sampling runs millions of updates.
 */
import type { Rng } from './rng';

/** One unsigned compare per index: cheap enough for the Monte Carlo hot path. */
function checkIndex(q: number, n: number): void {
  if (q >>> 0 !== q || q >= n) throw new RangeError(`qubit index ${String(q)} out of range for n=${n}`);
}
function checkPair(a: number, b: number, n: number): void {
  checkIndex(a, n);
  checkIndex(b, n);
  if (a === b) throw new RangeError(`a two-qubit gate needs two different qubits, got ${a} twice`);
}
function checkCount(n: number): void {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`the number of qubits must be a positive integer, got ${String(n)}`);
}
function checkProbability(p: number, name: string): void {
  if (!(p >= 0 && p <= 1)) throw new RangeError(`${name}: probability must be in [0, 1], got ${String(p)}`);
}

export class Tableau {
  readonly n: number;
  /** Rows 0..n−1: destabilizers; n..2n−1: stabilizers; row 2n: scratch. */
  private readonly x: Uint8Array;
  private readonly z: Uint8Array;
  private readonly r: Uint8Array;

  constructor(n: number) {
    checkCount(n);
    this.n = n;
    const rows = 2 * n + 1;
    this.x = new Uint8Array(rows * n);
    this.z = new Uint8Array(rows * n);
    this.r = new Uint8Array(rows);
    for (let i = 0; i < n; i++) {
      this.x[i * n + i] = 1;
      this.z[(n + i) * n + i] = 1;
    }
  }

  h(a: number): void {
    const n = this.n;
    checkIndex(a, n);
    for (let i = 0; i < 2 * n; i++) {
      const xi = this.x[i * n + a]!;
      const zi = this.z[i * n + a]!;
      this.r[i]! ^= xi & zi;
      this.x[i * n + a] = zi;
      this.z[i * n + a] = xi;
    }
  }

  s(a: number): void {
    const n = this.n;
    checkIndex(a, n);
    for (let i = 0; i < 2 * n; i++) {
      const xi = this.x[i * n + a]!;
      this.r[i]! ^= xi & this.z[i * n + a]!;
      this.z[i * n + a]! ^= xi;
    }
  }

  /** CNOT with control a and target b. */
  cx(a: number, b: number): void {
    const n = this.n;
    checkPair(a, b, n);
    for (let i = 0; i < 2 * n; i++) {
      const xa = this.x[i * n + a]!;
      const zb = this.z[i * n + b]!;
      this.r[i]! ^= xa & zb & (this.x[i * n + b]! ^ this.z[i * n + a]! ^ 1);
      this.x[i * n + b]! ^= xa;
      this.z[i * n + a]! ^= zb;
    }
  }

  z_(a: number): void {
    checkIndex(a, this.n);
    for (let i = 0; i < 2 * this.n; i++) this.r[i]! ^= this.x[i * this.n + a]!;
  }
  x_(a: number): void {
    checkIndex(a, this.n);
    for (let i = 0; i < 2 * this.n; i++) this.r[i]! ^= this.z[i * this.n + a]!;
  }
  y_(a: number): void {
    checkIndex(a, this.n);
    for (let i = 0; i < 2 * this.n; i++) this.r[i]! ^= this.x[i * this.n + a]! ^ this.z[i * this.n + a]!;
  }
  cz(a: number, b: number): void {
    checkPair(a, b, this.n);
    this.h(b);
    this.cx(a, b);
    this.h(b);
  }

  private rowsum(h: number, i: number): void {
    const n = this.n;
    let sum = 2 * this.r[h]! + 2 * this.r[i]!;
    for (let j = 0; j < n; j++) {
      const x1 = this.x[i * n + j]!;
      const z1 = this.z[i * n + j]!;
      const x2 = this.x[h * n + j]!;
      const z2 = this.z[h * n + j]!;
      if (x1 === 1 && z1 === 1) sum += z2 - x2;
      else if (x1 === 1) sum += z2 * (2 * x2 - 1);
      else if (z1 === 1) sum += x2 * (1 - 2 * z2);
      this.x[h * n + j] = x1 ^ x2;
      this.z[h * n + j] = z1 ^ z2;
    }
    this.r[h] = (((sum % 4) + 4) % 4) === 2 ? 1 : 0;
  }

  /** Is a Z measurement of qubit a deterministic? */
  isDeterministic(a: number): boolean {
    const n = this.n;
    checkIndex(a, n);
    for (let p = n; p < 2 * n; p++) if (this.x[p * n + a]) return false;
    return true;
  }

  /** Z-basis measurement of qubit a (collapses the state). */
  measure(a: number, rng: Rng): 0 | 1 {
    const n = this.n;
    checkIndex(a, n);
    let p = -1;
    for (let i = n; i < 2 * n; i++)
      if (this.x[i * n + a]) {
        p = i;
        break;
      }
    if (p >= 0) {
      for (let i = 0; i < 2 * n; i++) if (i !== p && this.x[i * n + a]) this.rowsum(i, p);
      for (let j = 0; j < n; j++) {
        this.x[(p - n) * n + j] = this.x[p * n + j]!;
        this.z[(p - n) * n + j] = this.z[p * n + j]!;
        this.x[p * n + j] = 0;
        this.z[p * n + j] = 0;
      }
      this.r[p - n] = this.r[p]!;
      this.z[p * n + a] = 1;
      const out = rng.next() < 0.5 ? 0 : 1;
      this.r[p] = out;
      return out;
    }
    const scratch = 2 * n;
    for (let j = 0; j < n; j++) {
      this.x[scratch * n + j] = 0;
      this.z[scratch * n + j] = 0;
    }
    this.r[scratch] = 0;
    for (let i = 0; i < n; i++) if (this.x[i * n + a]) this.rowsum(scratch, i + n);
    return this.r[scratch] === 1 ? 1 : 0;
  }
}

export type Pauli = 'I' | 'X' | 'Y' | 'Z';

/**
 * Pauli frame: per qubit, bits (x, z) record an accumulated error X^x Z^z (phase ignored).
 * Enough to compute syndromes and logical flips of a stabilizer code without amplitudes.
 */
export class PauliFrame {
  readonly n: number;
  readonly x: Uint8Array;
  readonly z: Uint8Array;

  constructor(n: number) {
    checkCount(n);
    this.n = n;
    this.x = new Uint8Array(n);
    this.z = new Uint8Array(n);
  }

  reset(): void {
    this.x.fill(0);
    this.z.fill(0);
  }

  /** Multiply the frame on qubit q by the Pauli p. */
  apply(q: number, p: Pauli): void {
    checkIndex(q, this.n);
    switch (p) {
      case 'I':
        return;
      case 'X':
        this.x[q]! ^= 1;
        return;
      case 'Z':
        this.z[q]! ^= 1;
        return;
      case 'Y':
        this.x[q]! ^= 1;
        this.z[q]! ^= 1;
        return;
      default:
        throw new RangeError(`unknown Pauli ${String(p)}`);
    }
  }

  /** Propagation through H: X ↔ Z. */
  h(q: number): void {
    checkIndex(q, this.n);
    const t = this.x[q]!;
    this.x[q] = this.z[q]!;
    this.z[q] = t;
  }
  /** Propagation through S: X → Y (an X error gains a Z part), Z → Z. */
  s(q: number): void {
    checkIndex(q, this.n);
    this.z[q]! ^= this.x[q]!;
  }
  /** Propagation through CNOT(control c, target t): X spreads c → t, Z spreads t → c. */
  cx(c: number, t: number): void {
    checkPair(c, t, this.n);
    this.x[t]! ^= this.x[c]!;
    this.z[c]! ^= this.z[t]!;
  }
  /** Propagation through CZ: an X on one qubit adds a Z on the other. */
  cz(a: number, b: number): void {
    checkPair(a, b, this.n);
    this.z[a]! ^= this.x[b]!;
    this.z[b]! ^= this.x[a]!;
  }

  /** Independent X error with probability p on each listed qubit. */
  bitFlipNoise(qubits: readonly number[], p: number, rng: Rng): void {
    checkProbability(p, 'bitFlipNoise');
    for (const q of qubits) {
      checkIndex(q, this.n);
      if (rng.next() < p) this.x[q]! ^= 1;
    }
  }

  /**
   * Independent Pauli error on each listed qubit: with probability `pError` an error happens,
   * and it is X, Y or Z with probability pError/3 each (so no error with probability 1 − pError).
   * This is the "error-probability" form of depolarizing noise used for code thresholds.
   *
   * It is NOT the parameter of `depolarizing(p)` in density.ts (ρ → (1−p)ρ + p·I/2, i.e. X, Y, Z
   * with probability p/4 each). The two describe the same channel when p = 4·pError/3
   * (see `depolarizingParamFromErrorProb`; docs/physics.md §8.2).
   * The two methods have different names so that the two meanings of "p" cannot be mixed up.
   */
  pauliDepolarizingNoise(qubits: readonly number[], pError: number, rng: Rng): void {
    checkProbability(pError, 'pauliDepolarizingNoise');
    for (const q of qubits) {
      checkIndex(q, this.n);
      const u = rng.next();
      if (u < pError) this.apply(q, u < pError / 3 ? 'X' : u < (2 * pError) / 3 ? 'Y' : 'Z');
    }
  }

  /** Syndrome bit of a Z-type stabilizer (product of Z on `qubits`): flips iff an odd number of X errors. */
  zParity(qubits: readonly number[]): 0 | 1 {
    let b = 0;
    for (const q of qubits) {
      checkIndex(q, this.n);
      b ^= this.x[q]!;
    }
    return b as 0 | 1;
  }
  /** Syndrome bit of an X-type stabilizer (product of X on `qubits`): flips iff an odd number of Z errors. */
  xParity(qubits: readonly number[]): 0 | 1 {
    let b = 0;
    for (const q of qubits) {
      checkIndex(q, this.n);
      b ^= this.z[q]!;
    }
    return b as 0 | 1;
  }
}
