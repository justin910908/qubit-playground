/** Compare the TypeScript core against reference data generated with Qiskit (tools/gen_reference.py). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type GateOp, eigHermitian, runCircuit } from '../src/core';

interface Ref {
  qiskit: string;
  circuits: { id: number; n: number; ops: GateOp[]; re: number[]; im: number[] }[];
  hermitian: { dim: number; re: number[][]; im: number[][]; eigenvalues: number[] }[];
}
const ref = JSON.parse(readFileSync(new URL('./fixtures/qiskit_reference.json', import.meta.url), 'utf8')) as Ref;

describe(`Qiskit ${ref.qiskit} reference`, () => {
  it('has the expected number of cases', () => {
    expect(ref.circuits.length).toBeGreaterThanOrEqual(35);
  });
  for (const c of ref.circuits) {
    it(`random circuit #${c.id} (${c.n} qubits, ${c.ops.length} gates): amplitudes agree to 1e-9`, () => {
      const s = runCircuit(c.n, c.ops);
      let worst = 0;
      for (let i = 0; i < s.re.length; i++) worst = Math.max(worst, Math.hypot(s.re[i]! - c.re[i]!, s.im[i]! - c.im[i]!));
      expect(worst).toBeLessThan(1e-9);
    });
  }
  for (const h of ref.hermitian) {
    it(`Hermitian ${h.dim}×${h.dim}: eigenvalues agree with numpy to 1e-9`, () => {
      const { values } = eigHermitian({ dim: h.dim, re: Float64Array.from(h.re.flat()), im: Float64Array.from(h.im.flat()) });
      h.eigenvalues.forEach((v, i) => expect(Math.abs(values[i]! - v)).toBeLessThan(1e-9));
    });
  }
});
