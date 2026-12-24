/**
 * Convention tests: signs, qubit selection and index order that the other suites do not pin
 * (each `it` below fails if the named convention is flipped). Conventions: docs/physics.md §0, §8.
 * Expected values are written out from the definitions, not obtained from the code under test.
 */
import { describe, expect, it } from 'vitest';
import {
  type CMat,
  type GateOp,
  type Pauli,
  type State,
  PauliFrame,
  amplitudeDamping,
  applyChannel,
  applyGate,
  applyUnitaryD,
  basisState,
  blochFromDensity,
  blochState,
  dagger,
  densityFromState,
  depolarizing,
  depolarizingParamFromErrorProb,
  embed,
  errorProbFromDepolarizingParam,
  expectation,
  fromAmplitudes,
  gates,
  inner,
  kron,
  makeRng,
  marginal,
  maxAbsDiff,
  measureQubit,
  mul,
  partialTrace,
  probabilitiesD,
  projectQubit,
  reducedDensity,
  runCircuit,
  scale,
  trace,
  zeros,
} from '../src/core';

const EPS = 1e-12;

// Three different single-qubit states with complex amplitudes (Bloch angles θ, φ).
const ANGLES = [
  [0.7, 0.3],
  [1.9, 2.1],
  [2.6, -1.2],
] as const;
type C = readonly [number, number];
/** Amplitudes (c0, c1) of cos(θ/2)|0⟩ + e^{iφ} sin(θ/2)|1⟩, written out by hand. */
const amps = (theta: number, phi: number): [C, C] => [
  [Math.cos(theta / 2), 0],
  [Math.sin(theta / 2) * Math.cos(phi), Math.sin(theta / 2) * Math.sin(phi)],
];
const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const conj = (a: C): C => [a[0], -a[1]];
/** Single-qubit density matrix ρ_ab = c_a · c_b* as a 2×2 table of complex numbers. */
const rho1 = (k: number): C[][] => {
  const c = amps(ANGLES[k]![0], ANGLES[k]![1]);
  return [0, 1].map((a) => [0, 1].map((b) => cmul(c[a]!, conj(c[b]!))));
};
/** |ψ0⟩ ⊗ |ψ1⟩ ⊗ |ψ2⟩ with q0 the most significant index bit (docs/physics.md §0.2). */
const product3 = (): State => {
  const re: number[] = [];
  const im: number[] = [];
  for (let i = 0; i < 8; i++) {
    let v: C = [1, 0];
    for (let q = 0; q < 3; q++) v = cmul(v, amps(ANGLES[q]![0], ANGLES[q]![1])[(i >> (2 - q)) & 1]!);
    re.push(v[0]);
    im.push(v[1]);
  }
  return fromAmplitudes(re, im, false);
};
/** ρ_{k0} ⊗ ρ_{k1} ⊗ … in the listed order (first listed = most significant). */
const productRho = (keep: readonly number[]): CMat => {
  const d = 1 << keep.length;
  const out = zeros(d);
  for (let a = 0; a < d; a++)
    for (let b = 0; b < d; b++) {
      let v: C = [1, 0];
      keep.forEach((q, pos) => {
        const shift = keep.length - 1 - pos;
        v = cmul(v, rho1(q)[(a >> shift) & 1]![(b >> shift) & 1]!);
      });
      out.re[a * d + b] = v[0];
      out.im[a * d + b] = v[1];
    }
  return out;
};
const randomState = (n: number, seed: number): State => {
  const rng = makeRng(seed);
  const size = 1 << n;
  return fromAmplitudes(
    Array.from({ length: size }, () => rng.normal()),
    Array.from({ length: size }, () => rng.normal()),
  );
};

describe('density-matrix conventions', () => {
  it('densityFromState: ρ_ab = c_a·c_b*, so |+i⟩ has ρ_01 = −i/2 and Bloch vector (0, +1, 0)', () => {
    const d = densityFromState(blochState(Math.PI / 2, Math.PI / 2));
    expect(d.rho.re[1]).toBeCloseTo(0, 12);
    expect(d.rho.im[1]).toBeCloseTo(-0.5, 12);
    expect(d.rho.im[2]).toBeCloseTo(0.5, 12);
    const [x, y, z] = blochFromDensity(d.rho);
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(1, 12);
    expect(z).toBeCloseTo(0, 12);
    // and |−i⟩ points to −y
    expect(blochFromDensity(densityFromState(blochState(Math.PI / 2, -Math.PI / 2)).rho)[1]).toBeCloseTo(-1, 12);
  });

  it('reducedDensity and partialTrace of a product state give ρ of the kept qubits, in the listed order', () => {
    const s = product3();
    const d = densityFromState(s);
    for (const keep of [[0], [1], [2], [0, 1], [1, 0], [2, 0], [0, 2], [1, 2], [2, 1], [1, 2, 0], [0, 1, 2]]) {
      const want = productRho(keep);
      expect(maxAbsDiff(reducedDensity(s, keep), want)).toBeLessThan(EPS);
      const pt = partialTrace(d, keep);
      expect(pt.n).toBe(keep.length);
      expect(maxAbsDiff(pt.rho, want)).toBeLessThan(EPS);
    }
    // the three single-qubit states really are different, so a wrong qubit or order cannot pass by accident
    expect(maxAbsDiff(productRho([2, 0]), productRho([0, 2]))).toBeGreaterThan(0.1);
    expect(maxAbsDiff(productRho([2, 0]), dagger(productRho([2, 0])))).toBeLessThan(EPS); // Hermitian …
    const t = productRho([2, 0]);
    const transposed = zeros(4);
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      transposed.re[a * 4 + b] = t.re[b * 4 + a]!;
      transposed.im[a * 4 + b] = t.im[b * 4 + a]!;
    }
    expect(maxAbsDiff(t, transposed)).toBeGreaterThan(0.1); // … but not symmetric
  });

  it('marginal and expectation address qubits in the listed order', () => {
    const s = product3();
    const p = [0, 1, 2].map((q) => [rho1(q)[0]![0]![0], rho1(q)[1]![1]![0]]);
    const m = marginal(s, [2, 0]);
    for (let i2 = 0; i2 < 2; i2++) for (let i0 = 0; i0 < 2; i0++) expect(m[2 * i2 + i0]).toBeCloseTo(p[2]![i2]! * p[0]![i0]!, 12);
    // ⟨Z on q2 ⊗ Y on q0⟩ = cos θ2 · sin θ0 sin φ0 for a product state
    const want = Math.cos(ANGLES[2][0]) * Math.sin(ANGLES[0][0]) * Math.sin(ANGLES[0][1]);
    expect(expectation(s, kron(gates.Z, gates.Y), [2, 0])).toBeCloseTo(want, 12);
    expect(Math.abs(expectation(s, kron(gates.Z, gates.Y), [0, 2]) - want)).toBeGreaterThan(0.1);
  });

  it('on a random entangled 3-qubit state: partialTrace = reducedDensity and Tr(ρ·O) = ⟨ψ|O|ψ⟩', () => {
    const s = randomState(3, 314);
    const d = densityFromState(s);
    const o = kron(gates.Z, gates.Y);
    for (const keep of [[2, 0], [0, 2], [1, 2], [2, 1]]) {
      const red = reducedDensity(s, keep);
      expect(maxAbsDiff(partialTrace(d, keep).rho, red)).toBeLessThan(EPS);
      const tr = trace(mul(red, o));
      expect(tr[0]).toBeCloseTo(expectation(s, o, keep), 12);
      expect(tr[1]).toBeCloseTo(0, 12);
    }
  });

  it('applyChannel acts on the listed qubit only: amplitude damping on q1 of |01⟩ and on q0 of |10⟩', () => {
    const g = 0.3;
    const a = probabilitiesD(applyChannel(densityFromState(basisState(2, 1)), amplitudeDamping(g), [1]));
    expect(Array.from(a)).toEqual([g, 1 - g, 0, 0].map((v) => expect.closeTo(v, 12)));
    const b = probabilitiesD(applyChannel(densityFromState(basisState(2, 2)), amplitudeDamping(g), [0]));
    expect(Array.from(b)).toEqual([g, 0, 1 - g, 0].map((v) => expect.closeTo(v, 12)));
    // damping a qubit that is already in |0⟩ changes nothing
    const c = probabilitiesD(applyChannel(densityFromState(basisState(2, 1)), amplitudeDamping(g), [0]));
    expect(Array.from(c)).toEqual([0, 1, 0, 0].map((v) => expect.closeTo(v, 12)));
    // 3 qubits, middle qubit: the other two reduced states are untouched
    const s = product3();
    const out = applyChannel(densityFromState(s), amplitudeDamping(g), [1]);
    expect(maxAbsDiff(partialTrace(out, [0]).rho, productRho([0]))).toBeLessThan(EPS);
    expect(maxAbsDiff(partialTrace(out, [2]).rho, productRho([2]))).toBeLessThan(EPS);
    const r1 = rho1(1);
    const q1 = partialTrace(out, [1]).rho;
    expect(q1.re[3]).toBeCloseTo((1 - g) * r1[1]![1]![0], 12); // population of |1⟩ decays
    expect(q1.re[1]).toBeCloseTo(Math.sqrt(1 - g) * r1[0]![1]![0], 12);
    expect(q1.im[1]).toBeCloseTo(Math.sqrt(1 - g) * r1[0]![1]![1], 12);
  });

  it('applyUnitaryD follows the state vector for complex gates on reversed and non-adjacent qubits', () => {
    const ops: GateOp[] = [
      { name: 'h', qubits: [2] },
      { name: 'rx', qubits: [0], params: [0.7] },
      { name: 'cx', qubits: [2, 0] },
      { name: 's', qubits: [1] },
      { name: 'ry', qubits: [1], params: [-1.1] },
      { name: 'cp', qubits: [1, 2], params: [0.9] },
      { name: 't', qubits: [0] },
      { name: 'cx', qubits: [0, 1] },
    ];
    let d = densityFromState(basisState(3));
    for (const op of ops) d = applyUnitaryD(d, gates.gateMatrix(op.name, op.params), op.qubits);
    expect(maxAbsDiff(d.rho, densityFromState(runCircuit(3, ops)).rho)).toBeLessThan(EPS);
  });
});

describe('state-vector conventions', () => {
  it('inner(a, b) = ⟨a|b⟩ is conjugate-linear in the first argument', () => {
    const plus = blochState(Math.PI / 2, 0);
    const plusI = blochState(Math.PI / 2, Math.PI / 2);
    // ⟨+|+i⟩ = (1 + i)/2, ⟨+i|+⟩ = (1 − i)/2
    const ab = inner(plus, plusI);
    expect(ab[0]).toBeCloseTo(0.5, 12);
    expect(ab[1]).toBeCloseTo(0.5, 12);
    const ba = inner(plusI, plus);
    expect(ba[0]).toBeCloseTo(0.5, 12);
    expect(ba[1]).toBeCloseTo(-0.5, 12);
  });

  it('measureQubit returns 1 with probability P(1) (here 0.2, on qubit 1 of 2) and collapses the state', () => {
    const theta = 2 * Math.asin(Math.sqrt(0.2));
    const s = runCircuit(2, [{ name: 'ry', qubits: [1], params: [theta] }]);
    expect(marginal(s, [1])[1]).toBeCloseTo(0.2, 12);
    const rng = makeRng(2718);
    const shots = 10000;
    let ones = 0;
    for (let i = 0; i < shots; i++) {
      const m = measureQubit(s, 1, rng);
      ones += m.outcome;
      expect(m.prob).toBeCloseTo(m.outcome === 1 ? 0.2 : 0.8, 12);
      if (i < 20) expect(marginal(m.state, [1])[m.outcome]).toBeCloseTo(1, 12);
    }
    const sigma = Math.sqrt(shots * 0.2 * 0.8); // 40
    expect(Math.abs(ones - shots * 0.2)).toBeLessThan(5 * sigma);
    // qubit 0 is in |0⟩: always 0
    for (let i = 0; i < 50; i++) expect(measureQubit(s, 0, rng).outcome).toBe(0);
  });

  it('projectQubit keeps the other qubits of a product state and reports the Born probability', () => {
    const s = product3();
    const { prob, state } = projectQubit(s, 1, 1);
    expect(prob).toBeCloseTo(Math.sin(ANGLES[1][0] / 2) ** 2, 12);
    expect(maxAbsDiff(reducedDensity(state, [0]), productRho([0]))).toBeLessThan(EPS);
    expect(maxAbsDiff(reducedDensity(state, [2]), productRho([2]))).toBeLessThan(EPS);
    expect(marginal(state, [1])[1]).toBeCloseTo(1, 12);
  });
});

describe('Pauli frame conventions (docs/physics.md §8.2)', () => {
  const P1: Record<Pauli, CMat> = { I: gates.I2, X: gates.X, Y: gates.Y, Z: gates.Z };
  const NAMES: Pauli[] = ['I', 'X', 'Y', 'Z'];
  /** Pauli string on n qubits, first letter on q0. */
  const pauliMat = (p: readonly Pauli[]): CMat => p.map((c) => P1[c]).reduce((a, b) => kron(a, b));
  const strings = (n: number): Pauli[][] => {
    let out: Pauli[][] = [[]];
    for (let i = 0; i < n; i++) out = out.flatMap((s) => NAMES.map((c) => [...s, c]));
    return out;
  };
  /** The Pauli string Q with U·P·U† = (phase)·Q, found from |Tr(Q†·M)| = dim. */
  const conjugated = (u: CMat, p: readonly Pauli[]): Pauli[] => {
    const m = mul(mul(u, pauliMat(p)), dagger(u));
    const hits = strings(p.length).filter((q) => Math.abs(Math.hypot(...trace(mul(dagger(pauliMat(q)), m))) - m.dim) < 1e-9);
    expect(hits.length).toBe(1);
    return hits[0]!;
  };
  const frameOf = (p: readonly Pauli[]): PauliFrame => {
    const f = new PauliFrame(p.length);
    p.forEach((c, q) => f.apply(q, c));
    return f;
  };
  const read = (f: PauliFrame): Pauli[] =>
    Array.from({ length: f.n }, (_, q) => (f.x[q] ? (f.z[q] ? 'Y' : 'X') : f.z[q] ? 'Z' : 'I'));

  it('h and s propagate every single-qubit Pauli like U·P·U† (up to a phase)', () => {
    for (const p of strings(1)) {
      const fh = frameOf(p);
      fh.h(0);
      expect(read(fh)).toEqual(conjugated(gates.H, p));
      const fs = frameOf(p);
      fs.s(0);
      expect(read(fs)).toEqual(conjugated(gates.S, p));
    }
    // spelled out: H swaps X and Z; S turns X into Y and leaves Z alone
    expect(conjugated(gates.H, ['X'])).toEqual(['Z']);
    expect(conjugated(gates.S, ['X'])).toEqual(['Y']);
    expect(conjugated(gates.S, ['Z'])).toEqual(['Z']);
  });

  it('cx and cz propagate all 16 two-qubit Paulis like U·P·U†, for both qubit orders', () => {
    for (const p of strings(2)) {
      for (const [c, t] of [[0, 1], [1, 0]] as const) {
        const f = frameOf(p);
        f.cx(c, t);
        expect(read(f)).toEqual(conjugated(embed(gates.CX, [c, t], 2), p));
        const g = frameOf(p);
        g.cz(c, t);
        expect(read(g)).toEqual(conjugated(embed(gates.CZ, [c, t], 2), p));
      }
      for (const q of [0, 1]) {
        const f = frameOf(p);
        f.h(q);
        expect(read(f)).toEqual(conjugated(embed(gates.H, [q], 2), p));
        const g = frameOf(p);
        g.s(q);
        expect(read(g)).toEqual(conjugated(embed(gates.S, [q], 2), p));
      }
    }
    // spelled out: through CNOT an X on the control spreads to the target, a Z on the target spreads to the control
    expect(conjugated(gates.CX, ['X', 'I'])).toEqual(['X', 'X']);
    expect(conjugated(gates.CX, ['I', 'Z'])).toEqual(['Z', 'Z']);
    expect(conjugated(gates.CX, ['I', 'X'])).toEqual(['I', 'X']);
    expect(conjugated(gates.CZ, ['X', 'I'])).toEqual(['X', 'Z']);
  });

  it('cx on non-adjacent qubits of a 3-qubit frame matches the embedded matrix', () => {
    for (const p of strings(3)) {
      const f = frameOf(p);
      f.cx(2, 0);
      expect(read(f)).toEqual(conjugated(embed(gates.CX, [2, 0], 3), p));
    }
  });

  it('zParity reads X errors and xParity reads Z errors', () => {
    const f = new PauliFrame(3);
    f.apply(1, 'Z');
    expect([f.zParity([0, 1]), f.xParity([0, 1])]).toEqual([0, 1]);
    f.reset();
    f.apply(1, 'X');
    expect([f.zParity([0, 1]), f.xParity([0, 1])]).toEqual([1, 0]);
    f.reset();
    f.apply(1, 'Y');
    expect([f.zParity([0, 1]), f.xParity([0, 1])]).toEqual([1, 1]);
    // 3-qubit phase-flip code (X1X2, X2X3): Z on qubit 1, 2, 3 → syndrome 10, 11, 01
    const syndrome = (q: number): string => {
      const g = new PauliFrame(3);
      g.apply(q, 'Z');
      return `${g.xParity([0, 1])}${g.xParity([1, 2])}`;
    };
    expect([syndrome(0), syndrome(1), syndrome(2)]).toEqual(['10', '11', '01']);
  });

  it('bitFlipNoise flips only x bits, at rate p', () => {
    const n = 20000;
    const all = Array.from({ length: n }, (_, i) => i);
    const f = new PauliFrame(n);
    f.bitFlipNoise(all, 0.2, makeRng(11));
    const flips = f.x.reduce((a, b) => a + b, 0);
    expect(Math.abs(flips - n * 0.2)).toBeLessThan(5 * Math.sqrt(n * 0.2 * 0.8));
    expect(f.z.reduce((a, b) => a + b, 0)).toBe(0);
    const none = new PauliFrame(100);
    none.bitFlipNoise(all.slice(0, 100), 0, makeRng(1));
    expect(none.x.reduce((a, b) => a + b, 0)).toBe(0);
    const every = new PauliFrame(100);
    every.bitFlipNoise(all.slice(0, 100), 1, makeRng(1));
    expect(every.x.reduce((a, b) => a + b, 0)).toBe(100);
    // only the listed qubits are touched
    const some = new PauliFrame(4);
    some.bitFlipNoise([1, 3], 1, makeRng(1));
    expect(Array.from(some.x)).toEqual([0, 1, 0, 1]);
  });
});

describe('the two "depolarizing" parametrisations (docs/physics.md §8.1, §8.2)', () => {
  const P_ERR = 0.3;

  it('pauliDepolarizingNoise(pError): X, Y, Z each with probability pError/3', () => {
    const n = 60000;
    const all = Array.from({ length: n }, (_, i) => i);
    const f = new PauliFrame(n);
    f.pauliDepolarizingNoise(all, P_ERR, makeRng(5));
    const count = { I: 0, X: 0, Y: 0, Z: 0 };
    for (let q = 0; q < n; q++) count[f.x[q] ? (f.z[q] ? 'Y' : 'X') : f.z[q] ? 'Z' : 'I']++;
    const sigma = Math.sqrt(n * (P_ERR / 3) * (1 - P_ERR / 3));
    for (const k of ['X', 'Y', 'Z'] as const) expect(Math.abs(count[k] - (n * P_ERR) / 3)).toBeLessThan(5 * sigma);
    expect(Math.abs(count.I - n * (1 - P_ERR))).toBeLessThan(5 * Math.sqrt(n * P_ERR * (1 - P_ERR)));
    // Bloch-vector shrink factor implied by the sampled errors: a component flips sign under the
    // two Paulis that anticommute with it. Expected 1 − 4·pError/3 = 0.6, NOT 1 − pError = 0.7.
    const shrinkX = 1 - (2 * (count.Y + count.Z)) / n;
    const shrinkY = 1 - (2 * (count.X + count.Z)) / n;
    const shrinkZ = 1 - (2 * (count.X + count.Y)) / n;
    for (const v of [shrinkX, shrinkY, shrinkZ]) {
      expect(Math.abs(v - (1 - (4 * P_ERR) / 3))).toBeLessThan(0.02);
      expect(Math.abs(v - (1 - P_ERR))).toBeGreaterThan(0.08);
    }
  });

  it('there is no method with the ambiguous name depolarizingNoise; edge probabilities 0 and 1 behave', () => {
    expect('depolarizingNoise' in new PauliFrame(1)).toBe(false);
    const all = Array.from({ length: 300 }, (_, i) => i);
    const none = new PauliFrame(300);
    none.pauliDepolarizingNoise(all, 0, makeRng(9));
    expect(none.x.reduce((a, b) => a + b, 0) + none.z.reduce((a, b) => a + b, 0)).toBe(0);
    const every = new PauliFrame(300);
    every.pauliDepolarizingNoise(all, 1, makeRng(9));
    for (let q = 0; q < 300; q++) expect(every.x[q]! | every.z[q]!).toBe(1); // some Pauli error on every qubit
  });

  it('relation: the Pauli channel with X, Y, Z each pError/3 equals depolarizing(p) with p = 4·pError/3', () => {
    expect(depolarizingParamFromErrorProb(0.3)).toBeCloseTo(0.4, 15);
    expect(depolarizingParamFromErrorProb(0.75)).toBe(1);
    expect(errorProbFromDepolarizingParam(0.4)).toBeCloseTo(0.3, 15);
    expect(errorProbFromDepolarizingParam(1)).toBe(0.75);
    expect(() => depolarizingParamFromErrorProb(0.76)).toThrow();
    for (const pErr of [0, 0.03, 0.3, 0.6, 0.75]) {
      const a = Math.sqrt(pErr / 3);
      const pauliChannel = [scale(gates.I2, Math.sqrt(1 - pErr)), scale(gates.X, a), scale(gates.Y, a), scale(gates.Z, a)];
      for (const [theta, phi] of ANGLES) {
        const d = densityFromState(blochState(theta, phi));
        const viaPauli = applyChannel(d, pauliChannel, [0]);
        const viaDepol = applyChannel(d, depolarizing(depolarizingParamFromErrorProb(pErr)), [0]);
        expect(maxAbsDiff(viaPauli.rho, viaDepol.rho)).toBeLessThan(EPS);
        const before = blochFromDensity(d.rho);
        blochFromDensity(viaPauli.rho).forEach((v, i) => expect(v).toBeCloseTo((1 - (4 * pErr) / 3) * before[i]!, 12));
      }
    }
  });

  it('depolarizing(p) itself: Bloch vector × (1 − p), some Pauli error with probability 3p/4', () => {
    const p = 0.3;
    const k = depolarizing(p);
    // squared weights of the Kraus operators I, X, Y, Z (each is weight × a Pauli matrix)
    const w = k.map((m) => (trace(mul(dagger(m), m))[0] / 2));
    expect(w[0]).toBeCloseTo(1 - (3 * p) / 4, 12);
    for (const i of [1, 2, 3]) expect(w[i]).toBeCloseTo(p / 4, 12);
    expect(w[1]! + w[2]! + w[3]!).toBeCloseTo(errorProbFromDepolarizingParam(p), 12);
    const d = densityFromState(applyGate(basisState(1), gates.ry(0.9), [0]));
    const before = blochFromDensity(d.rho);
    blochFromDensity(applyChannel(d, k, [0]).rho).forEach((v, i) => expect(v).toBeCloseTo((1 - p) * before[i]!, 12));
  });
});
