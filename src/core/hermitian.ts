/**
 * Eigen-decomposition of small dense Hermitian matrices by the cyclic complex Jacobi method.
 * Intended for dim ≲ 100 (transmon / double-dot level diagrams). docs/physics.md §8.3.
 */
import type { CMat } from './matrix';

export interface Eigen {
  /** Eigenvalues, ascending. */
  readonly values: Float64Array;
  /** vectors[k] is the unit eigenvector of values[k], as (re, im) arrays. */
  readonly vectors: ReadonlyArray<{ re: Float64Array; im: Float64Array }>;
  /** Number of Jacobi sweeps that were needed. */
  readonly sweeps: number;
}

/** Largest |a_ij − conj(a_ji)| accepted as round-off, relative to the largest |a_ij| of the matrix. */
export const HERMITIAN_TOL = 1e-9;
/** In units of the largest entry: off-diagonal elements below this are exact zeros for all purposes. */
const TINY = 1e-300;

/**
 * Eigenvalues and eigenvectors of a Hermitian matrix.
 *
 * Input checks (all throw): every entry must be finite, and the matrix must be Hermitian to within
 * HERMITIAN_TOL × (largest |a_ij|). The test is relative to the matrix's own scale, so it works the
 * same for energies in joules (~1e-24) and in hertz (~1e9). The accepted round-off is removed by
 * averaging a_ij with conj(a_ji).
 *
 * Stopping rule: an off-diagonal element a_pq is left alone only when |a_pq| ≤ tol·√(|a_pp|·|a_qq|),
 * i.e. when it is negligible against BOTH levels it couples, and the whole off-diagonal part is
 * below tol × (Frobenius norm). Two nearly degenerate small levels are therefore still resolved when
 * the matrix also contains a much larger level. Throws if this is not reached within maxSweeps sweeps.
 *
 * Accuracy: the residual ‖H·v − λ·v‖ is of order dim × 1e-15 × (largest |H_ij|), the usual limit of
 * double precision. An eigenvalue much smaller than the largest entry is therefore accurate in
 * absolute terms, and in relative terms only as far as the entries of H determine it.
 */
export function eigHermitian(h: CMat, tol = 1e-14, maxSweeps = 100): Eigen {
  const n = h.dim;
  if (!Number.isInteger(n) || n < 1 || h.re.length !== n * n || h.im.length !== n * n) throw new Error('eigHermitian: malformed matrix');
  if (!(tol > 0) || !Number.isInteger(maxSweeps) || maxSweeps < 1) throw new Error('eigHermitian: need tol > 0 and maxSweeps ≥ 1');

  let maxAbs = 0;
  for (let i = 0; i < n * n; i++) {
    const m = Math.hypot(h.re[i]!, h.im[i]!);
    if (!Number.isFinite(m)) throw new Error('eigHermitian: matrix has a non-finite entry');
    if (m > maxAbs) maxAbs = m;
  }
  // Work on H/scale with scale a power of two (exact), so that every threshold below is relative
  // to the matrix's own size and squares can neither underflow nor overflow.
  const scale = maxAbs > 0 ? 2 ** Math.floor(Math.log2(maxAbs)) : 1;

  const ar = new Float64Array(n * n);
  const ai = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      const ij = i * n + j;
      const ji = j * n + i;
      if (Math.hypot(h.re[ij]! - h.re[ji]!, h.im[ij]! + h.im[ji]!) > HERMITIAN_TOL * maxAbs)
        throw new Error('eigHermitian: matrix is not Hermitian');
      const re = (h.re[ij]! / scale + h.re[ji]! / scale) / 2;
      const im = i === j ? 0 : (h.im[ij]! / scale - h.im[ji]! / scale) / 2;
      ar[ij] = re;
      ai[ij] = im;
      ar[ji] = re;
      ai[ji] = -im;
    }
  const vr = new Float64Array(n * n);
  const vi = new Float64Array(n * n);
  for (let i = 0; i < n; i++) vr[i * n + i] = 1;

  let norm = 0;
  for (let i = 0; i < n * n; i++) norm += ar[i]! * ar[i]! + ai[i]! * ai[i]!;
  norm = Math.sqrt(norm);

  let sweeps = 0;
  let converged = false;
  for (; ; sweeps++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) off += ar[p * n + q]! ** 2 + ai[p * n + q]! ** 2;
    // While the off-diagonal part as a whole is not yet small, rotate every pair.
    const rotateAll = Math.sqrt(2 * off) > tol * norm;
    const needsRotation = (p: number, q: number): boolean => {
      const mag = Math.hypot(ar[p * n + q]!, ai[p * n + q]!);
      if (mag < TINY) return false;
      return rotateAll || mag > tol * Math.sqrt(Math.abs(ar[p * n + p]!) * Math.abs(ar[q * n + q]!));
    };
    let pending = false;
    for (let p = 0; p < n && !pending; p++)
      for (let q = p + 1; q < n; q++)
        if (needsRotation(p, q)) {
          pending = true;
          break;
        }
    if (!pending) {
      converged = true;
      break;
    }
    if (sweeps === maxSweeps) break;

    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (!needsRotation(p, q)) continue;
        const xr = ar[p * n + q]!;
        const xi = ai[p * n + q]!;
        const mag = Math.hypot(xr, xi);
        // a_pq = mag·e^{iφ}. Rotation J = diag-phase × real Jacobi rotation.
        const er = xr / mag;
        const ei = xi / mag;
        const theta = (ar[q * n + q]! - ar[p * n + p]!) / (2 * mag);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        // J_pp = c, J_pq = s, J_qp = −s·e^{−iφ}, J_qq = c·e^{−iφ}
        const jqpR = -s * er;
        const jqpI = s * ei;
        const jqqR = c * er;
        const jqqI = -c * ei;
        // A ← A·J (columns p, q)
        for (let k = 0; k < n; k++) {
          const apR = ar[k * n + p]!;
          const apI = ai[k * n + p]!;
          const aqR = ar[k * n + q]!;
          const aqI = ai[k * n + q]!;
          ar[k * n + p] = apR * c + (aqR * jqpR - aqI * jqpI);
          ai[k * n + p] = apI * c + (aqR * jqpI + aqI * jqpR);
          ar[k * n + q] = apR * s + (aqR * jqqR - aqI * jqqI);
          ai[k * n + q] = apI * s + (aqR * jqqI + aqI * jqqR);
        }
        // A ← J†·A (rows p, q): row_p' = c·row_p + conj(J_qp)·row_q ; row_q' = s·row_p + conj(J_qq)·row_q
        for (let k = 0; k < n; k++) {
          const apR = ar[p * n + k]!;
          const apI = ai[p * n + k]!;
          const aqR = ar[q * n + k]!;
          const aqI = ai[q * n + k]!;
          ar[p * n + k] = c * apR + (jqpR * aqR + jqpI * aqI);
          ai[p * n + k] = c * apI + (jqpR * aqI - jqpI * aqR);
          ar[q * n + k] = s * apR + (jqqR * aqR + jqqI * aqI);
          ai[q * n + k] = s * apI + (jqqR * aqI - jqqI * aqR);
        }
        // The rotation was built to annihilate a_pq and to keep the diagonal real: store that
        // exactly instead of the round-off left by the two updates above.
        ar[p * n + q] = 0;
        ai[p * n + q] = 0;
        ar[q * n + p] = 0;
        ai[q * n + p] = 0;
        ai[p * n + p] = 0;
        ai[q * n + q] = 0;
        // V ← V·J
        for (let k = 0; k < n; k++) {
          const vpR = vr[k * n + p]!;
          const vpI = vi[k * n + p]!;
          const vqR = vr[k * n + q]!;
          const vqI = vi[k * n + q]!;
          vr[k * n + p] = vpR * c + (vqR * jqpR - vqI * jqpI);
          vi[k * n + p] = vpI * c + (vqR * jqpI + vqI * jqpR);
          vr[k * n + q] = vpR * s + (vqR * jqqR - vqI * jqqI);
          vi[k * n + q] = vpI * s + (vqR * jqqI + vqI * jqqR);
        }
      }
  }
  if (!converged) throw new Error(`eigHermitian: no convergence after ${maxSweeps} sweeps`);

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => ar[a * n + a]! - ar[b * n + b]!);
  const values = Float64Array.from(order.map((i) => ar[i * n + i]! * scale));
  const vectors = order.map((col) => {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      re[k] = vr[k * n + col]!;
      im[k] = vi[k * n + col]!;
    }
    return { re, im };
  });
  return { values, vectors, sweeps };
}
