/**
 * Dense complex square matrices, row-major, stored as two Float64Arrays.
 * Conventions: docs/physics.md §0.
 */
export interface CMat {
  readonly dim: number;
  readonly re: Float64Array;
  readonly im: Float64Array;
}

export type Complex = readonly [re: number, im: number];

export function zeros(dim: number): CMat {
  return { dim, re: new Float64Array(dim * dim), im: new Float64Array(dim * dim) };
}

export function identity(dim: number): CMat {
  const m = zeros(dim);
  for (let i = 0; i < dim; i++) m.re[i * dim + i] = 1;
  return m;
}

/** Build a matrix from rows of [re, im] pairs or plain real numbers. */
export function mat(rows: ReadonlyArray<ReadonlyArray<number | Complex>>): CMat {
  const dim = rows.length;
  const m = zeros(dim);
  rows.forEach((row, i) => {
    if (row.length !== dim) throw new Error('mat: matrix must be square');
    row.forEach((v, j) => {
      if (typeof v === 'number') m.re[i * dim + j] = v;
      else {
        m.re[i * dim + j] = v[0];
        m.im[i * dim + j] = v[1];
      }
    });
  });
  return m;
}

export function mul(a: CMat, b: CMat): CMat {
  if (a.dim !== b.dim) throw new Error('mul: dimension mismatch');
  const d = a.dim;
  const out = zeros(d);
  for (let i = 0; i < d; i++) {
    for (let k = 0; k < d; k++) {
      const ar = a.re[i * d + k]!;
      const ai = a.im[i * d + k]!;
      if (ar === 0 && ai === 0) continue;
      for (let j = 0; j < d; j++) {
        const br = b.re[k * d + j]!;
        const bi = b.im[k * d + j]!;
        out.re[i * d + j]! += ar * br - ai * bi;
        out.im[i * d + j]! += ar * bi + ai * br;
      }
    }
  }
  return out;
}

export function dagger(a: CMat): CMat {
  const d = a.dim;
  const out = zeros(d);
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++) {
      out.re[j * d + i] = a.re[i * d + j]!;
      out.im[j * d + i] = -a.im[i * d + j]!;
    }
  return out;
}

export function add(a: CMat, b: CMat): CMat {
  if (a.dim !== b.dim) throw new Error('add: dimension mismatch');
  const out = zeros(a.dim);
  for (let i = 0; i < out.re.length; i++) {
    out.re[i] = a.re[i]! + b.re[i]!;
    out.im[i] = a.im[i]! + b.im[i]!;
  }
  return out;
}

export function scale(a: CMat, s: number): CMat {
  const out = zeros(a.dim);
  for (let i = 0; i < out.re.length; i++) {
    out.re[i] = a.re[i]! * s;
    out.im[i] = a.im[i]! * s;
  }
  return out;
}

/** Kronecker product a ⊗ b (a acts on the more significant qubits). */
export function kron(a: CMat, b: CMat): CMat {
  const d = a.dim * b.dim;
  const out = zeros(d);
  for (let i = 0; i < a.dim; i++)
    for (let j = 0; j < a.dim; j++) {
      const ar = a.re[i * a.dim + j]!;
      const ai = a.im[i * a.dim + j]!;
      for (let k = 0; k < b.dim; k++)
        for (let l = 0; l < b.dim; l++) {
          const br = b.re[k * b.dim + l]!;
          const bi = b.im[k * b.dim + l]!;
          const idx = (i * b.dim + k) * d + (j * b.dim + l);
          out.re[idx] = ar * br - ai * bi;
          out.im[idx] = ar * bi + ai * br;
        }
    }
  return out;
}

export function trace(a: CMat): Complex {
  let re = 0;
  let im = 0;
  for (let i = 0; i < a.dim; i++) {
    re += a.re[i * a.dim + i]!;
    im += a.im[i * a.dim + i]!;
  }
  return [re, im];
}

/** Largest |a_ij - b_ij|. */
export function maxAbsDiff(a: CMat, b: CMat): number {
  if (a.dim !== b.dim) throw new Error('maxAbsDiff: dimension mismatch');
  let m = 0;
  for (let i = 0; i < a.re.length; i++) {
    m = Math.max(m, Math.hypot(a.re[i]! - b.re[i]!, a.im[i]! - b.im[i]!));
  }
  return m;
}

/** Throws unless every entry of `qubits` is a distinct integer in 0..n−1. */
export function checkQubits(n: number, qubits: readonly number[]): void {
  const seen = new Set<number>();
  for (const q of qubits) {
    if (!Number.isInteger(q) || q < 0 || q >= n) throw new Error(`qubit index ${q} out of range for n=${n}`);
    if (seen.has(q)) throw new Error(`duplicate qubit index ${q}`);
    seen.add(q);
  }
}

/**
 * Offsets used to address the 2^k amplitudes touched by a k-qubit operator
 * inside an n-qubit register. Qubit 0 is the most significant bit (N&C order).
 */
export function qubitOffsets(n: number, qubits: readonly number[]): { offsets: Int32Array; mask: number } {
  const k = qubits.length;
  checkQubits(n, qubits);
  const offsets = new Int32Array(1 << k);
  let mask = 0;
  for (let i = 0; i < k; i++) mask |= 1 << (n - 1 - qubits[i]!);
  for (let j = 0; j < 1 << k; j++) {
    let off = 0;
    for (let i = 0; i < k; i++) if ((j >> (k - 1 - i)) & 1) off |= 1 << (n - 1 - qubits[i]!);
    offsets[j] = off;
  }
  return { offsets, mask };
}

/** Embed a k-qubit operator acting on `qubits` into the full 2^n space. */
export function embed(u: CMat, qubits: readonly number[], n: number): CMat {
  const d = 1 << qubits.length;
  if (u.dim !== d) throw new Error('embed: operator size does not match qubit count');
  const size = 1 << n;
  const out = zeros(size);
  const { offsets, mask } = qubitOffsets(n, qubits);
  for (let base = 0; base < size; base++) {
    if (base & mask) continue;
    for (let a = 0; a < d; a++)
      for (let b = 0; b < d; b++) {
        const idx = (base | offsets[a]!) * size + (base | offsets[b]!);
        out.re[idx] = u.re[a * d + b]!;
        out.im[idx] = u.im[a * d + b]!;
      }
  }
  return out;
}
