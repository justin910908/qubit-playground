/**
 * Density-matrix simulator for a few qubits, plus common noise channels.
 * Channel definitions: docs/physics.md §8.1.
 */
import { I2, X, Y, Z } from './gates';
import { type CMat, add, dagger, embed, mat, mul, qubitOffsets, scale, zeros } from './matrix';
import type { State } from './statevector';

export interface Density {
  readonly n: number;
  readonly rho: CMat;
}

export function densityFromState(s: State): Density {
  const d = s.re.length;
  const rho = zeros(d);
  for (let a = 0; a < d; a++)
    for (let b = 0; b < d; b++) {
      rho.re[a * d + b] = s.re[a]! * s.re[b]! + s.im[a]! * s.im[b]!;
      rho.im[a * d + b] = s.im[a]! * s.re[b]! - s.re[a]! * s.im[b]!;
    }
  return { n: s.n, rho };
}

export function applyUnitaryD(d: Density, u: CMat, qubits: readonly number[]): Density {
  const full = embed(u, qubits, d.n);
  return { n: d.n, rho: mul(mul(full, d.rho), dagger(full)) };
}

/** ρ → Σ_k K_k ρ K_k†. */
export function applyChannel(d: Density, kraus: readonly CMat[], qubits: readonly number[]): Density {
  let out = zeros(d.rho.dim);
  for (const k of kraus) {
    const full = embed(k, qubits, d.n);
    out = add(out, mul(mul(full, d.rho), dagger(full)));
  }
  return { n: d.n, rho: out };
}

export function probabilitiesD(d: Density): Float64Array {
  const dim = d.rho.dim;
  const p = new Float64Array(dim);
  for (let i = 0; i < dim; i++) p[i] = d.rho.re[i * dim + i]!;
  return p;
}

/** Partial trace keeping the listed qubits (basis order as listed). */
export function partialTrace(d: Density, keep: readonly number[]): Density {
  const k = keep.length;
  const dk = 1 << k;
  const dim = d.rho.dim;
  const rest: number[] = [];
  for (let q = 0; q < d.n; q++) if (!keep.includes(q)) rest.push(q);
  const keepOff = qubitOffsets(d.n, keep).offsets;
  const restOff = qubitOffsets(d.n, rest).offsets;
  const out = zeros(dk);
  for (const e of restOff)
    for (let a = 0; a < dk; a++)
      for (let b = 0; b < dk; b++) {
        const idx = (e | keepOff[a]!) * dim + (e | keepOff[b]!);
        out.re[a * dk + b]! += d.rho.re[idx]!;
        out.im[a * dk + b]! += d.rho.im[idx]!;
      }
  return { n: k, rho: out };
}

/** Check Σ K†K = I; returns the largest deviation. */
export function krausCompleteness(kraus: readonly CMat[]): number {
  if (kraus.length === 0) throw new Error('krausCompleteness: the Kraus list is empty');
  const dim = kraus[0]!.dim;
  let sum = zeros(dim);
  for (const k of kraus) sum = add(sum, mul(dagger(k), k));
  let dev = 0;
  for (let i = 0; i < dim; i++)
    for (let j = 0; j < dim; j++) {
      const target = i === j ? 1 : 0;
      dev = Math.max(dev, Math.hypot(sum.re[i * dim + j]! - target, sum.im[i * dim + j]!));
    }
  return dev;
}

function checkProb(p: number, name: string): void {
  if (!(p >= 0 && p <= 1)) throw new Error(`${name}: parameter must be in [0, 1]`);
}

export function bitFlip(p: number): CMat[] {
  checkProb(p, 'bitFlip');
  return [scale(I2, Math.sqrt(1 - p)), scale(X, Math.sqrt(p))];
}
export function phaseFlip(p: number): CMat[] {
  checkProb(p, 'phaseFlip');
  return [scale(I2, Math.sqrt(1 - p)), scale(Z, Math.sqrt(p))];
}
export function bitPhaseFlip(p: number): CMat[] {
  checkProb(p, 'bitPhaseFlip');
  return [scale(I2, Math.sqrt(1 - p)), scale(Y, Math.sqrt(p))];
}
/**
 * ρ → (1−p)ρ + p·I/2: X, Y and Z each with probability p/4, so some Pauli error occurs with
 * probability 3p/4 (not p), and the Bloch vector shrinks by the factor 1 − p.
 * Do not confuse p with the error probability of `PauliFrame.pauliDepolarizingNoise`
 * (X, Y, Z each pError/3): the same channel has p = 4·pError/3. docs/physics.md §8.1, §8.2.
 */
export function depolarizing(p: number): CMat[] {
  checkProb(p, 'depolarizing');
  const a = Math.sqrt(p / 4);
  return [scale(I2, Math.sqrt(1 - (3 * p) / 4)), scale(X, a), scale(Y, a), scale(Z, a)];
}
/**
 * Parameter p of `depolarizing(p)` that gives the same channel as a Pauli error of total
 * probability pError (X, Y, Z each pError/3): p = 4·pError/3. Needs pError ≤ 3/4 so that p ≤ 1.
 */
export function depolarizingParamFromErrorProb(pError: number): number {
  if (!(pError >= 0 && pError <= 0.75)) throw new Error('depolarizingParamFromErrorProb: pError must be in [0, 3/4]');
  return (4 * pError) / 3;
}
/** Inverse of `depolarizingParamFromErrorProb`: total Pauli-error probability of depolarizing(p), 3p/4. */
export function errorProbFromDepolarizingParam(p: number): number {
  checkProb(p, 'errorProbFromDepolarizingParam');
  return (3 * p) / 4;
}
export function amplitudeDamping(gamma: number): CMat[] {
  checkProb(gamma, 'amplitudeDamping');
  return [
    mat([
      [1, 0],
      [0, Math.sqrt(1 - gamma)],
    ]),
    mat([
      [0, Math.sqrt(gamma)],
      [0, 0],
    ]),
  ];
}
export function phaseDamping(lambda: number): CMat[] {
  checkProb(lambda, 'phaseDamping');
  return [
    mat([
      [1, 0],
      [0, Math.sqrt(1 - lambda)],
    ]),
    mat([
      [0, 0],
      [0, Math.sqrt(lambda)],
    ]),
  ];
}
/** With probability eta, a projective Z measurement whose result is discarded. Off-diagonals × (1−eta). */
export function measureAndForget(eta: number): CMat[] {
  checkProb(eta, 'measureAndForget');
  return [
    scale(I2, Math.sqrt(1 - eta)),
    mat([
      [Math.sqrt(eta), 0],
      [0, 0],
    ]),
    mat([
      [0, 0],
      [0, Math.sqrt(eta)],
    ]),
  ];
}
