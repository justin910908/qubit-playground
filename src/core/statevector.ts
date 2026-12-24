/**
 * State-vector simulator. Pure functions; states are never mutated.
 * Qubit 0 is the top wire = leftmost ket bit = most significant index bit (docs/physics.md §0.2).
 */
import { type GateOp, gateMatrix } from './gates';
import { type CMat, checkQubits, qubitOffsets, zeros } from './matrix';
import { type Rng, sampleCounts } from './rng';

export interface State {
  readonly n: number;
  readonly re: Float64Array;
  readonly im: Float64Array;
}

export const MAX_QUBITS = 20;

export function basisState(n: number, index = 0): State {
  if (!Number.isInteger(n) || n < 1 || n > MAX_QUBITS) throw new Error(`n must be 1..${MAX_QUBITS}`);
  const size = 1 << n;
  if (!Number.isInteger(index) || index < 0 || index >= size) throw new Error(`basis index ${String(index)} is not an integer in 0..${size - 1}`);
  const re = new Float64Array(size);
  re[index] = 1;
  return { n, re, im: new Float64Array(size) };
}

/** Build a state from amplitudes; normalises unless told otherwise. */
export function fromAmplitudes(re: ArrayLike<number>, im?: ArrayLike<number>, normalise = true): State {
  const size = re.length;
  const n = Math.round(Math.log2(size));
  if (n < 1 || n > MAX_QUBITS || 1 << n !== size) throw new Error(`amplitude count must be 2^n with n = 1..${MAX_QUBITS}`);
  if (im && im.length !== size) throw new Error('fromAmplitudes: re and im must have the same length');
  const r = Float64Array.from(re);
  const i = im ? Float64Array.from(im) : new Float64Array(size);
  let norm = 0;
  for (let k = 0; k < size; k++) norm += r[k]! * r[k]! + i[k]! * i[k]!;
  norm = Math.sqrt(norm);
  if (!Number.isFinite(norm)) throw new Error('fromAmplitudes: amplitudes must be finite numbers');
  if (normalise) {
    if (norm === 0) throw new Error('cannot normalise the zero vector');
    for (let k = 0; k < size; k++) {
      r[k]! /= norm;
      i[k]! /= norm;
    }
  }
  return { n, re: r, im: i };
}

/** Apply a k-qubit operator; its basis order is |qubits[0] qubits[1] …⟩. */
export function applyGate(s: State, u: CMat, qubits: readonly number[]): State {
  const d = 1 << qubits.length;
  if (u.dim !== d) throw new Error('applyGate: operator size does not match qubit count');
  const size = s.re.length;
  const { offsets, mask } = qubitOffsets(s.n, qubits);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let base = 0; base < size; base++) {
    if (base & mask) continue;
    for (let a = 0; a < d; a++) {
      let sr = 0;
      let si = 0;
      for (let b = 0; b < d; b++) {
        const ur = u.re[a * d + b]!;
        const ui = u.im[a * d + b]!;
        if (ur === 0 && ui === 0) continue;
        const idx = base | offsets[b]!;
        sr += ur * s.re[idx]! - ui * s.im[idx]!;
        si += ur * s.im[idx]! + ui * s.re[idx]!;
      }
      re[base | offsets[a]!] = sr;
      im[base | offsets[a]!] = si;
    }
  }
  return { n: s.n, re, im };
}

export function applyOp(s: State, op: GateOp): State {
  return applyGate(s, gateMatrix(op.name, op.params), op.qubits);
}

/** Run `ops` on n qubits, starting from |0…0⟩ or from `initial` (which must then have exactly n qubits). */
export function runCircuit(n: number, ops: readonly GateOp[], initial?: State): State {
  if (initial && initial.n !== n) throw new Error(`runCircuit: n = ${n} but the initial state has ${initial.n} qubits`);
  let s = initial ?? basisState(n);
  for (const op of ops) s = applyOp(s, op);
  return s;
}

/** Apply a classical reversible map index → index (must be a permutation). */
export function applyPermutation(s: State, f: (index: number) => number): State {
  const size = s.re.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const hit = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const j = f(i);
    if (!Number.isInteger(j) || j < 0 || j >= size || hit[j]) throw new Error('applyPermutation: map is not a permutation');
    hit[j] = 1;
    re[j] = s.re[i]!;
    im[j] = s.im[i]!;
  }
  return { n: s.n, re, im };
}

/** Born rule: P(x) = |c_x|². */
export function probabilities(s: State): Float64Array {
  const p = new Float64Array(s.re.length);
  for (let i = 0; i < p.length; i++) p[i] = s.re[i]! * s.re[i]! + s.im[i]! * s.im[i]!;
  return p;
}

/** Joint distribution of a subset of qubits; outcome bits ordered as `qubits` (first = most significant). */
export function marginal(s: State, qubits: readonly number[]): Float64Array {
  checkQubits(s.n, qubits);
  const k = qubits.length;
  const out = new Float64Array(1 << k);
  const p = probabilities(s);
  for (let i = 0; i < p.length; i++) {
    let o = 0;
    for (let j = 0; j < k; j++) o = (o << 1) | ((i >> (s.n - 1 - qubits[j]!)) & 1);
    out[o]! += p[i]!;
  }
  return out;
}

/**
 * Project qubit q onto `outcome` and renormalise. Returns the outcome probability too.
 * If that probability is 0 the outcome cannot occur: `state` is then the zero vector, not a physical state.
 */
export function projectQubit(s: State, q: number, outcome: 0 | 1): { prob: number; state: State } {
  checkQubits(s.n, [q]);
  if (outcome !== 0 && outcome !== 1) throw new Error(`projectQubit: outcome must be 0 or 1, got ${String(outcome)}`);
  const bit = 1 << (s.n - 1 - q);
  const size = s.re.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let prob = 0;
  for (let i = 0; i < size; i++) {
    if (((i & bit) !== 0) === (outcome === 1)) {
      re[i] = s.re[i]!;
      im[i] = s.im[i]!;
      prob += re[i]! * re[i]! + im[i]! * im[i]!;
    }
  }
  if (prob > 0) {
    const norm = Math.sqrt(prob);
    for (let i = 0; i < size; i++) {
      re[i]! /= norm;
      im[i]! /= norm;
    }
  }
  return { prob, state: { n: s.n, re, im } };
}

/** Projective Z measurement of one qubit with collapse. */
export function measureQubit(s: State, q: number, rng: Rng): { outcome: 0 | 1; prob: number; state: State } {
  const p1 = marginal(s, [q])[1]!;
  const outcome: 0 | 1 = rng.next() < p1 ? 1 : 0;
  const { prob, state } = projectQubit(s, q, outcome);
  return { outcome, prob, state };
}

/** Sample `shots` full-register measurements (fresh copy of the state each shot). */
export function sample(s: State, shots: number, rng: Rng): Int32Array {
  return sampleCounts(probabilities(s), shots, rng);
}

/** Reduced density matrix of the qubits in `keep` (basis order as listed). */
export function reducedDensity(s: State, keep: readonly number[]): CMat {
  const k = keep.length;
  const d = 1 << k;
  const rho = zeros(d);
  const rest: number[] = [];
  for (let q = 0; q < s.n; q++) if (!keep.includes(q)) rest.push(q);
  const keepOff = qubitOffsets(s.n, keep).offsets;
  const restOff = qubitOffsets(s.n, rest).offsets;
  for (const e of restOff) {
    for (let a = 0; a < d; a++) {
      const ia = e | keepOff[a]!;
      for (let b = 0; b < d; b++) {
        const ib = e | keepOff[b]!;
        // ρ_ab += c_a c_b*
        rho.re[a * d + b]! += s.re[ia]! * s.re[ib]! + s.im[ia]! * s.im[ib]!;
        rho.im[a * d + b]! += s.im[ia]! * s.re[ib]! - s.re[ia]! * s.im[ib]!;
      }
    }
  }
  return rho;
}

/** Bloch vector of a 2×2 density matrix: ρ = (I + r·σ)/2. */
export function blochFromDensity(rho: CMat): [number, number, number] {
  if (rho.dim !== 2) throw new Error('Bloch vector is defined for a single qubit only');
  return [2 * rho.re[1]!, -2 * rho.im[1]!, rho.re[0]! - rho.re[3]!];
}

/** Bloch vector of qubit q (of its reduced state when the register has more qubits). */
export function blochVector(s: State, q = 0): [number, number, number] {
  return blochFromDensity(reducedDensity(s, [q]));
}

/** Tr ρ². */
export function purity(rho: CMat): number {
  let p = 0;
  for (let i = 0; i < rho.re.length; i++) p += rho.re[i]! * rho.re[i]! + rho.im[i]! * rho.im[i]!;
  return p;
}

/** ⟨a|b⟩. */
export function inner(a: State, b: State): [number, number] {
  if (a.re.length !== b.re.length) throw new Error('inner: the two states have different sizes');
  let re = 0;
  let im = 0;
  for (let i = 0; i < a.re.length; i++) {
    re += a.re[i]! * b.re[i]! + a.im[i]! * b.im[i]!;
    im += a.re[i]! * b.im[i]! - a.im[i]! * b.re[i]!;
  }
  return [re, im];
}

/** ⟨ψ|U|ψ⟩ for an operator on the listed qubits (real part; U is assumed Hermitian). */
export function expectation(s: State, u: CMat, qubits: readonly number[]): number {
  return inner(s, applyGate(s, u, qubits))[0];
}

/** Single-qubit pure state from Bloch angles, with an optional global phase γ. */
export function blochState(theta: number, phi: number, gamma = 0): State {
  const c = Math.cos(theta / 2);
  const sn = Math.sin(theta / 2);
  return {
    n: 1,
    re: Float64Array.of(c * Math.cos(gamma), sn * Math.cos(phi + gamma)),
    im: Float64Array.of(c * Math.sin(gamma), sn * Math.sin(phi + gamma)),
  };
}

/** Quantum Fourier transform on `qubits` (first listed = most significant bit). docs/physics.md §5.1. */
export function qftOps(qubits: readonly number[], inverse = false): GateOp[] {
  const t = qubits.length;
  const ops: GateOp[] = [];
  for (let k = 0; k < t; k++) {
    ops.push({ name: 'h', qubits: [qubits[k]!] });
    for (let m = k + 1; m < t; m++) {
      ops.push({ name: 'cp', qubits: [qubits[m]!, qubits[k]!], params: [Math.PI / 2 ** (m - k)] });
    }
  }
  for (let k = 0; k < t >> 1; k++) ops.push({ name: 'swap', qubits: [qubits[k]!, qubits[t - 1 - k]!] });
  if (!inverse) return ops;
  return ops
    .reverse()
    .map((op) => (op.params ? { ...op, params: op.params.map((v) => -v) } : op));
}
