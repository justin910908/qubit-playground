/** Gate matrices. Definitions: docs/physics.md §0.3. */
import { type CMat, identity, mat, zeros } from './matrix';

const R = Math.SQRT1_2;

export const I2: CMat = identity(2);
export const X: CMat = mat([
  [0, 1],
  [1, 0],
]);
export const Y: CMat = mat([
  [0, [0, -1]],
  [[0, 1], 0],
]);
export const Z: CMat = mat([
  [1, 0],
  [0, -1],
]);
export const H: CMat = mat([
  [R, R],
  [R, -R],
]);

/** Phase gate p(λ) = diag(1, e^{iλ}). */
export function phase(lambda: number): CMat {
  return mat([
    [1, 0],
    [0, [Math.cos(lambda), Math.sin(lambda)]],
  ]);
}

export const S: CMat = mat([
  [1, 0],
  [0, [0, 1]],
]);
export const Sdg: CMat = mat([
  [1, 0],
  [0, [0, -1]],
]);
export const T: CMat = phase(Math.PI / 4);
export const Tdg: CMat = phase(-Math.PI / 4);

/** rx(θ) = exp(−iθX/2). */
export function rx(theta: number): CMat {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return mat([
    [c, [0, -s]],
    [[0, -s], c],
  ]);
}

/** ry(θ) = exp(−iθY/2). */
export function ry(theta: number): CMat {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return mat([
    [c, -s],
    [s, c],
  ]);
}

/** rz(θ) = exp(−iθZ/2). */
export function rz(theta: number): CMat {
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  return mat([
    [[c, -s], 0],
    [0, [c, s]],
  ]);
}

/** Rotation by `alpha` about the axis (nx, ny, nz): exp(−iα n·σ/2). The axis is normalised here; it must not be the zero vector. */
export function rotation(axis: readonly [number, number, number], alpha: number): CMat {
  const norm = Math.hypot(axis[0], axis[1], axis[2]);
  if (!(norm > 0) || !Number.isFinite(norm)) throw new Error('rotation: the axis must be a finite, non-zero vector');
  if (!Number.isFinite(alpha)) throw new Error('rotation: the angle must be a finite number');
  const nx = axis[0] / norm;
  const ny = axis[1] / norm;
  const nz = axis[2] / norm;
  const c = Math.cos(alpha / 2);
  const s = Math.sin(alpha / 2);
  return mat([
    [
      [c, -s * nz],
      [-s * ny, -s * nx],
    ],
    [
      [s * ny, -s * nx],
      [c, s * nz],
    ],
  ]);
}

/** Controlled-U with the control as the first (most significant) qubit. */
export function controlled(u: CMat): CMat {
  const d = u.dim;
  const out = zeros(2 * d);
  for (let i = 0; i < d; i++) out.re[i * 2 * d + i] = 1;
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++) {
      const idx = (d + i) * 2 * d + (d + j);
      out.re[idx] = u.re[i * d + j]!;
      out.im[idx] = u.im[i * d + j]!;
    }
  return out;
}

export const CX: CMat = controlled(X);
export const CZ: CMat = controlled(Z);
export function cphase(lambda: number): CMat {
  return controlled(phase(lambda));
}
export const SWAP: CMat = mat([
  [1, 0, 0, 0],
  [0, 0, 1, 0],
  [0, 1, 0, 0],
  [0, 0, 0, 1],
]);

/** Names used by the circuit runner and by the reference-data files. */
export type GateName =
  | 'x' | 'y' | 'z' | 'h' | 's' | 'sdg' | 't' | 'tdg'
  | 'rx' | 'ry' | 'rz' | 'p'
  | 'cx' | 'cz' | 'cp' | 'swap';

export interface GateOp {
  readonly name: GateName;
  readonly qubits: readonly number[];
  readonly params?: readonly number[];
}

export function gateMatrix(name: GateName, params: readonly number[] = []): CMat {
  const p = (): number => {
    const v = params[0];
    if (v === undefined) throw new Error(`gate ${name} needs one parameter`);
    return v;
  };
  switch (name) {
    case 'x': return X;
    case 'y': return Y;
    case 'z': return Z;
    case 'h': return H;
    case 's': return S;
    case 'sdg': return Sdg;
    case 't': return T;
    case 'tdg': return Tdg;
    case 'rx': return rx(p());
    case 'ry': return ry(p());
    case 'rz': return rz(p());
    case 'p': return phase(p());
    case 'cx': return CX;
    case 'cz': return CZ;
    case 'cp': return cphase(p());
    case 'swap': return SWAP;
  }
}
