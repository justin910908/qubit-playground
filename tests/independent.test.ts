/**
 * Compare the core with numbers recomputed by an independently written program. That program was
 * produced by an automated process that was given only docs/physics.md and the inputs
 * (tests/fixtures/independent_cases.json), never this code. It is a program-against-program
 * cross-check, not a human review.
 * How tests/fixtures/independent_results.json was produced: VERIFICATION.md, the section that
 * follows its introduction.
 * Tolerance: 1e-9 * max(1, |value|); the thermal cases use a relative error of 1e-9; integers are exact.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type GateOp,
  applyChannel,
  applyGate,
  applyUnitaryD,
  basisState,
  blochState,
  blochVector,
  chshS,
  correlationXZ,
  densityFromState,
  gates,
  groverAmplitudes,
  groverOptimal,
  groverSuccess,
  marginal,
  measureAndForget,
  multiplicativeOrder,
  orderFindingDistribution,
  orderFromMeasurement,
  probabilities,
  probabilitiesD,
  purity,
  qftCombDistribution,
  reducedDensity,
  runCircuit,
  shorClassical,
  thermalExcited,
  thermalPhotons,
} from '../src/core';

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const cases = load('independent_cases.json');
const res = load('independent_results.json');
const near = (a: number, b: number, tol = 1e-9): void => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

describe('independent re-derivation', () => {
  it('random circuits', () => {
    cases.circuits.forEach((c: { n: number; ops: GateOp[] }, i: number) => {
      const s = runCircuit(c.n, c.ops);
      s.re.forEach((v, k) => near(v, res.circuits[i].re[k]));
      s.im.forEach((v, k) => near(v, res.circuits[i].im[k]));
    });
  });

  it('Bloch vectors before and after a gate', () => {
    cases.bloch.forEach((c: { theta: number; phi: number; gate: gates.GateName; angle: number }, i: number) => {
      const s0 = blochState(c.theta, c.phi);
      const s1 = applyGate(s0, gates.gateMatrix(c.gate, [c.angle]), [0]);
      blochVector(s0).forEach((v, k) => near(v, res.bloch[i].before[k]));
      blochVector(s1).forEach((v, k) => near(v, res.bloch[i].after[k]));
      near(probabilities(s1)[0]!, res.bloch[i].p0_after);
      near((1 + blochVector(s1)[0]) / 2, res.bloch[i].pplus_after);
    });
  });

  it('interference with partial mid-circuit measurement', () => {
    cases.interference.forEach((c: { phi: number; eta: number }, i: number) => {
      let d = applyUnitaryD(densityFromState(basisState(1)), gates.H, [0]);
      d = applyUnitaryD(d, gates.phase(c.phi), [0]);
      d = applyChannel(d, measureAndForget(c.eta), [0]);
      d = applyUnitaryD(d, gates.H, [0]);
      near(probabilitiesD(d)[0]!, res.interference[i]);
    });
  });

  it('CHSH correlations, S, reduced states', () => {
    cases.chsh.forEach((c: { alpha: number; a: number; a2: number; b: number; b2: number }, i: number) => {
      const E = (a: number, b: number): number => correlationXZ(c.alpha, a, b);
      const r = res.chsh[i];
      near(E(c.a, c.b), r.E_ab);
      near(E(c.a, c.b2), r.E_ab2);
      near(E(c.a2, c.b), r.E_a2b);
      near(E(c.a2, c.b2), r.E_a2b2);
      near(chshS(E, c.a, c.a2, c.b, c.b2), r.S);
      const s = runCircuit(2, [{ name: 'ry', qubits: [0], params: [c.alpha] }, { name: 'cx', qubits: [0, 1] }]);
      blochVector(s, 0).forEach((v, k) => near(v, r.reduced_bloch_q0[k]));
      blochVector(s, 1).forEach((v, k) => near(v, r.reduced_bloch_q1[k]));
      near(purity(reducedDensity(s, [0])), r.purity_q0);
    });
  });

  it('Deutsch', () => {
    const oracle: Record<string, GateOp[]> = {
      zero: [],
      one: [{ name: 'x', qubits: [1] }],
      id: [{ name: 'cx', qubits: [0, 1] }],
      not: [{ name: 'cx', qubits: [0, 1] }, { name: 'x', qubits: [1] }],
    };
    cases.deutsch.forEach((name: string, i: number) => {
      const p = marginal(
        runCircuit(2, [{ name: 'x', qubits: [1] }, { name: 'h', qubits: [0] }, { name: 'h', qubits: [1] }, ...oracle[name]!, { name: 'h', qubits: [0] }]),
        [0],
      );
      near(p[0]!, res.deutsch[i].p0);
      near(p[1]!, res.deutsch[i].p1);
    });
  });

  it('QFT of a comb', () => {
    cases.qft_comb.forEach((c: { t: number; r: number; x0: number }, i: number) => {
      qftCombDistribution(c.t, c.r, c.x0).forEach((v, y) => near(v, res.qft_comb[i][y]));
    });
  });

  it('order finding distribution', () => {
    cases.order_finding.forEach((c: { N: number; a: number; t: number }, i: number) => {
      const r = multiplicativeOrder(c.a, c.N)!;
      expect(r).toBe(res.order_finding[i].r);
      orderFindingDistribution(c.t, r).forEach((v, y) => near(v, res.order_finding[i].P[y]));
    });
  });

  it('Shor classical bookkeeping for every a (N = 15, 21)', () => {
    cases.shor_classical.forEach((c: { N: number; a: number }, i: number) => {
      const v = shorClassical(c.N, c.a);
      const r = res.shor_classical[i];
      expect(v.kind).toBe(r.kind);
      if (v.kind === 'gcd-shortcut') expect(v.factor).toBe(r.factor);
      else expect(v.r).toBe(r.r);
      if (v.kind === 'success') expect(v.factors).toEqual(r.factors);
    });
  });

  it('continued fractions', () => {
    cases.continued_fraction.forEach((c: { y: number; t: number; a: number; N: number }, i: number) => {
      const g = orderFromMeasurement(c.y, c.t, c.a, c.N);
      expect([g.s, g.rGuess, g.valid]).toEqual([res.continued_fraction[i].s, res.continued_fraction[i].rGuess, res.continued_fraction[i].valid]);
    });
  });

  it('Grover', () => {
    cases.grover.forEach((c: { N: number; M: number; k: number }, i: number) => {
      near(groverSuccess(c.N, c.M, c.k), res.grover[i].P);
      const a = groverAmplitudes(c.N, c.M, c.k);
      near(a.marked, res.grover[i].marked_amp);
      near(a.unmarked, res.grover[i].unmarked_amp);
    });
    cases.grover_optimal.forEach((c: { N: number; M: number }, i: number) => expect(groverOptimal(c.N, c.M)).toBe(res.grover_optimal[i]));
  });

  it('thermal photons', () => {
    cases.thermal.forEach((c: { f: number; T: number }, i: number) => {
      const r = res.thermal[i];
      expect(Math.abs(thermalPhotons(c.f, c.T) / r.nbar - 1)).toBeLessThan(1e-9);
      expect(Math.abs(thermalExcited(c.f, c.T) / r.pe - 1)).toBeLessThan(1e-9);
    });
  });
});
