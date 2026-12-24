/** Unit and cross-check tests of the simulation core (closed forms vs. brute-force simulation). */
import { describe, expect, it } from 'vitest';
import {
  type CMat,
  type GateOp,
  type State,
  Tableau,
  amplitudeDamping,
  applyChannel,
  applyGate,
  applyPermutation,
  applyUnitaryD,
  basisState,
  bitFlip,
  bitPhaseFlip,
  blochFromDensity,
  blochState,
  blochVector,
  characteristicTemperature,
  convergents,
  correlationXZ,
  dagger,
  densityFromState,
  depolarizing,
  eigHermitian,
  expectation,
  fromAmplitudes,
  gates,
  gcd,
  groverAmplitudes,
  groverOptimal,
  groverSuccess,
  identity,
  inner,
  krausCompleteness,
  kron,
  makeRng,
  marginal,
  mat,
  maxAbsDiff,
  measureAndForget,
  measureQubit,
  modPow,
  mul,
  multiplicativeOrder,
  orderFindingDistribution,
  orderFromMeasurement,
  partialTrace,
  phaseDamping,
  phaseFlip,
  photonEnergyRatio,
  probabilities,
  probabilitiesD,
  purity,
  qftCombDistribution,
  qftOps,
  runCircuit,
  sampleCounts,
  thermalExcited,
  thermalPhotons,
  zeros,
} from '../src/core';

const EPS = 1e-10;

describe('gates', () => {
  const all: CMat[] = [
    gates.X, gates.Y, gates.Z, gates.H, gates.S, gates.Sdg, gates.T, gates.Tdg,
    gates.rx(0.7), gates.ry(-1.3), gates.rz(2.9), gates.phase(0.4),
    gates.CX, gates.CZ, gates.SWAP, gates.cphase(1.1), gates.rotation([1, 2, -0.5], 0.9),
  ];
  it('are unitary', () => {
    for (const g of all) expect(maxAbsDiff(mul(dagger(g), g), identity(g.dim))).toBeLessThan(EPS);
  });
  it('rotation() reproduces rx, ry, rz', () => {
    expect(maxAbsDiff(gates.rotation([1, 0, 0], 0.83), gates.rx(0.83))).toBeLessThan(EPS);
    expect(maxAbsDiff(gates.rotation([0, 1, 0], 0.83), gates.ry(0.83))).toBeLessThan(EPS);
    expect(maxAbsDiff(gates.rotation([0, 0, 1], 0.83), gates.rz(0.83))).toBeLessThan(EPS);
  });
  it('p(λ) = e^{iλ/2} rz(λ); H = i·R_(x+z)/√2(π)', () => {
    const l = 1.234;
    const ph = mat([[[Math.cos(l / 2), Math.sin(l / 2)], 0], [0, [Math.cos(l / 2), Math.sin(l / 2)]]]);
    expect(maxAbsDiff(gates.phase(l), mul(ph, gates.rz(l)))).toBeLessThan(EPS);
    const i = mat([[[0, 1], 0], [0, [0, 1]]]);
    expect(maxAbsDiff(gates.H, mul(i, gates.rotation([1, 0, 1], Math.PI)))).toBeLessThan(EPS);
  });
  it('rotation by α about n rotates the Bloch vector by the right-hand rule', () => {
    // Rz(π/2) takes +x to +y; Ry(π/2) takes +z to +x; Rx(π/2) takes +y to +z.
    const plus = blochState(Math.PI / 2, 0);
    const b1 = blochVector(applyGate(plus, gates.rz(Math.PI / 2), [0]));
    expect(b1[1]).toBeCloseTo(1, 12);
    const b2 = blochVector(applyGate(basisState(1), gates.ry(Math.PI / 2), [0]));
    expect(b2[0]).toBeCloseTo(1, 12);
    const b3 = blochVector(applyGate(blochState(Math.PI / 2, Math.PI / 2), gates.rx(Math.PI / 2), [0]));
    expect(b3[2]).toBeCloseTo(1, 12);
  });
});

describe('state vector', () => {
  it('uses N&C ordering: cx(0,1) on |10⟩ gives |11⟩; cx(1,0) on |01⟩ gives |11⟩', () => {
    expect(runCircuit(2, [{ name: 'x', qubits: [0] }, { name: 'cx', qubits: [0, 1] }]).re[3]).toBe(1);
    expect(runCircuit(2, [{ name: 'x', qubits: [1] }, { name: 'cx', qubits: [1, 0] }]).re[3]).toBe(1);
    expect(runCircuit(3, [{ name: 'x', qubits: [2] }]).re[1]).toBe(1);
  });
  it('blochState gives (sinθcosφ, sinθsinφ, cosθ) and ignores the global phase', () => {
    const th = 1.1;
    const ph = 2.3;
    for (const g of [0, 0.9, -2]) {
      const [x, y, z] = blochVector(blochState(th, ph, g));
      expect(x).toBeCloseTo(Math.sin(th) * Math.cos(ph), 12);
      expect(y).toBeCloseTo(Math.sin(th) * Math.sin(ph), 12);
      expect(z).toBeCloseTo(Math.cos(th), 12);
    }
  });
  it('antipodal Bloch points are orthogonal states', () => {
    const a = blochState(0.7, 1.9);
    const b = blochState(Math.PI - 0.7, 1.9 + Math.PI);
    expect(Math.hypot(...inner(a, b))).toBeLessThan(EPS);
  });
  it('handles 12 qubits and keeps the norm', () => {
    const rng = makeRng(1);
    const ops: GateOp[] = [];
    for (let i = 0; i < 200; i++) {
      const q = rng.int(12);
      const q2 = (q + 1 + rng.int(11)) % 12;
      ops.push(i % 3 === 0 ? { name: 'cx', qubits: [q, q2] } : { name: 'ry', qubits: [q], params: [rng.next() * 6] });
    }
    const p = probabilities(runCircuit(12, ops));
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
  it('measurement collapses and is reproducible for a fixed seed', () => {
    const bell = runCircuit(2, [{ name: 'h', qubits: [0] }, { name: 'cx', qubits: [0, 1] }]);
    const m1 = measureQubit(bell, 0, makeRng(5));
    const m2 = measureQubit(bell, 0, makeRng(5));
    expect(m1.outcome).toBe(m2.outcome);
    expect(m1.prob).toBeCloseTo(0.5, 12);
    expect(marginal(m1.state, [1])[m1.outcome]).toBeCloseTo(1, 12);
  });
  it('sampling is reproducible and statistically consistent', () => {
    const p = [0.1, 0.2, 0.3, 0.4];
    const c1 = sampleCounts(p, 100000, makeRng(42));
    const c2 = sampleCounts(p, 100000, makeRng(42));
    expect(Array.from(c1)).toEqual(Array.from(c2));
    p.forEach((pi, i) => {
      const sigma = Math.sqrt(pi * (1 - pi) / 100000);
      expect(Math.abs(c1[i]! / 100000 - pi)).toBeLessThan(5 * sigma);
    });
    expect(Array.from(sampleCounts(p, 1000, makeRng(43)))).not.toEqual(Array.from(sampleCounts(p, 1000, makeRng(42))));
  });
});

describe('QFT and order finding', () => {
  const dft = (s: State, sign: 1 | -1): State => {
    const Q = s.re.length;
    const re = new Float64Array(Q);
    const im = new Float64Array(Q);
    for (let k = 0; k < Q; k++)
      for (let j = 0; j < Q; j++) {
        const ang = (sign * 2 * Math.PI * j * k) / Q;
        re[k]! += (s.re[j]! * Math.cos(ang) - s.im[j]! * Math.sin(ang)) / Math.sqrt(Q);
        im[k]! += (s.re[j]! * Math.sin(ang) + s.im[j]! * Math.cos(ang)) / Math.sqrt(Q);
      }
    return { n: s.n, re, im };
  };
  const dist = (a: State, b: State): number => {
    let m = 0;
    for (let i = 0; i < a.re.length; i++) m = Math.max(m, Math.hypot(a.re[i]! - b.re[i]!, a.im[i]! - b.im[i]!));
    return m;
  };

  it('the QFT circuit equals the defining DFT (and its inverse)', () => {
    const rng = makeRng(3);
    for (const t of [1, 2, 3, 5]) {
      const amps = Array.from({ length: 1 << t }, () => rng.normal());
      const amps2 = Array.from({ length: 1 << t }, () => rng.normal());
      const s = fromAmplitudes(amps, amps2);
      const q = Array.from({ length: t }, (_, i) => i);
      expect(dist(runCircuit(t, qftOps(q), s), dft(s, 1))).toBeLessThan(EPS);
      expect(dist(runCircuit(t, qftOps(q, true), s), dft(s, -1))).toBeLessThan(EPS);
    }
  });

  it('closed-form comb spectrum matches the simulated QFT', () => {
    for (const [t, r, x0] of [[5, 4, 1], [6, 5, 3], [7, 12, 0], [4, 16, 7], [6, 1, 0]] as const) {
      const Q = 1 << t;
      const amps = Array.from({ length: Q }, (_, x) => (x % r === x0 ? 1 : 0));
      const s = runCircuit(t, qftOps(Array.from({ length: t }, (_, i) => i)), fromAmplitudes(amps));
      const p = probabilities(s);
      const c = qftCombDistribution(t, r, x0);
      for (let y = 0; y < Q; y++) expect(Math.abs(p[y]! - c[y]!)).toBeLessThan(EPS);
    }
  });

  it('order-finding distribution matches a full state-vector run (N = 15 and 21)', () => {
    for (const [N, a, t, L] of [[15, 7, 6, 4], [15, 2, 5, 4], [21, 2, 6, 5], [21, 5, 5, 5]] as const) {
      const r = multiplicativeOrder(a, N)!;
      const n = t + L;
      const first = Array.from({ length: t }, (_, i) => i);
      let s = runCircuit(n, first.map((q) => ({ name: 'h', qubits: [q] }) as GateOp));
      // |x⟩|0⟩ → |x⟩|a^x mod N⟩ as a permutation: XOR is valid because the second register starts at 0.
      s = applyPermutation(s, (i) => i ^ modPow(a, i >> L, N));
      s = runCircuit(n, qftOps(first, true), s);
      const p = marginal(s, first);
      const c = orderFindingDistribution(t, r);
      for (let y = 0; y < 1 << t; y++) expect(Math.abs(p[y]! - c[y]!)).toBeLessThan(EPS);
      expect(c.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 10);
    }
  });

  it('continued fractions recover r from good outcomes', () => {
    expect(convergents(171, 1024).map((c) => [c.num, c.den])).toEqual([[0, 1], [1, 5], [1, 6], [85, 509], [171, 1024]]);
    const g = orderFromMeasurement(171, 10, 2, 21);
    expect([g.s, g.rGuess, g.valid]).toEqual([1, 6, true]);
    const bad = orderFromMeasurement(512, 10, 2, 21); // s/r = 3/6 = 1/2 → r′ = 2, a divisor of r
    expect([bad.rGuess, bad.valid]).toEqual([2, false]);
    expect(orderFromMeasurement(0, 10, 2, 21).valid).toBe(false);
    expect(orderFromMeasurement(192, 8, 7, 15).rGuess).toBe(4);
  });

  it('number theory helpers', () => {
    expect(gcd(48, 18)).toBe(6);
    expect(modPow(7, 4, 15)).toBe(1);
    expect(modPow(2, 62, 1000003)).toBe(Number(2n ** 62n % 1000003n));
    expect(multiplicativeOrder(7, 15)).toBe(4);
    expect(multiplicativeOrder(6, 15)).toBeNull();
    expect(multiplicativeOrder(2, 21)).toBe(6);
  });
});

describe('Grover', () => {
  const simulate = (n: number, marked: number[], k: number): Float64Array => {
    const N = 1 << n;
    let re = new Float64Array(N).fill(1 / Math.sqrt(N));
    for (let it = 0; it < k; it++) {
      for (const m of marked) re[m] = -re[m]!;
      const mean = re.reduce((a, b) => a + b, 0) / N;
      re = re.map((v) => 2 * mean - v);
    }
    return re;
  };
  it('closed form matches an explicit oracle + diffusion simulation', () => {
    for (const [n, marked] of [[2, [3]], [3, [5]], [5, [1, 7, 30]], [8, [0, 100]]] as const) {
      const N = 1 << n;
      const M = marked.length;
      for (let k = 0; k <= 12; k++) {
        const amp = simulate(n, [...marked], k);
        const a = groverAmplitudes(N, M, k);
        expect(Math.abs(amp[marked[0]]! - a.marked)).toBeLessThan(EPS);
        const un = [...Array(N).keys()].find((i) => !(marked as readonly number[]).includes(i))!;
        expect(Math.abs(amp[un]! - a.unmarked)).toBeLessThan(EPS);
        const pSuccess = [...marked].reduce<number>((acc, m) => acc + amp[m]! ** 2, 0);
        expect(Math.abs(pSuccess - groverSuccess(N, M, k))).toBeLessThan(EPS);
      }
    }
  });
  it('groverOptimal is the first maximum of the success probability', () => {
    for (const [N, M] of [[4, 1], [8, 1], [16, 1], [64, 3], [1024, 1], [1024, 4], [256, 17]] as const) {
      const k = groverOptimal(N, M);
      const p = groverSuccess(N, M, k);
      expect(p).toBeGreaterThanOrEqual(groverSuccess(N, M, k + 1) - 1e-12);
      if (k > 0) expect(p).toBeGreaterThanOrEqual(groverSuccess(N, M, k - 1) - 1e-12);
      for (let j = 0; j < k; j++) expect(groverSuccess(N, M, j)).toBeLessThanOrEqual(p + 1e-12);
    }
  });
});

describe('CHSH closed form', () => {
  it('correlationXZ matches the state vector for partially entangled states', () => {
    const rng = makeRng(11);
    const A = (a: number): CMat => mat([[Math.cos(a), Math.sin(a)], [Math.sin(a), -Math.cos(a)]]);
    for (let i = 0; i < 20; i++) {
      const alpha = rng.next() * Math.PI;
      const a = rng.next() * 7 - 3;
      const b = rng.next() * 7 - 3;
      const s = runCircuit(2, [{ name: 'ry', qubits: [0], params: [alpha] }, { name: 'cx', qubits: [0, 1] }]);
      expect(expectation(s, kron(A(a), A(b)), [0, 1])).toBeCloseTo(correlationXZ(alpha, a, b), 12);
      // measuring A(a) = rotate by ry(−a), then measure Z
      let m = applyGate(s, gates.ry(-a), [0]);
      m = applyGate(m, gates.ry(-b), [1]);
      const p = probabilities(m);
      expect(p[0]! + p[3]! - p[1]! - p[2]!).toBeCloseTo(correlationXZ(alpha, a, b), 12);
      expect(blochVector(s, 0)[2]).toBeCloseTo(Math.cos(alpha), 12);
      expect(blochVector(s, 1)[2]).toBeCloseTo(Math.cos(alpha), 12);
    }
  });
});

describe('density matrix and channels', () => {
  const plus = densityFromState(runCircuit(1, [{ name: 'h', qubits: [0] }]));
  it('Kraus sets are complete', () => {
    for (const k of [bitFlip(0.3), phaseFlip(0.2), bitPhaseFlip(0.9), depolarizing(0.4), amplitudeDamping(0.6), phaseDamping(0.1), measureAndForget(0.7)])
      expect(krausCompleteness(k)).toBeLessThan(EPS);
  });
  it('depolarizing(p) shrinks the Bloch vector by 1 − p', () => {
    const s = densityFromState(blochState(0.9, 0.4));
    const before = blochFromDensity(s.rho);
    const after = blochFromDensity(applyChannel(s, depolarizing(0.3), [0]).rho);
    before.forEach((v, i) => expect(after[i]).toBeCloseTo(0.7 * v, 12));
  });
  it('amplitude damping moves |1⟩ toward |0⟩; phase damping scales coherence by √(1−λ)', () => {
    const one = densityFromState(basisState(1, 1));
    expect(probabilitiesD(applyChannel(one, amplitudeDamping(0.25), [0]))[0]).toBeCloseTo(0.25, 12);
    expect(blochFromDensity(applyChannel(plus, phaseDamping(0.36), [0]).rho)[0]).toBeCloseTo(0.8, 12);
    expect(blochFromDensity(applyChannel(plus, phaseFlip(0.1), [0]).rho)[0]).toBeCloseTo(0.8, 12);
  });
  it('interference with a partial mid-circuit measurement: P(0) = (1 + (1−η)cos φ)/2', () => {
    for (const [eta, phi] of [[0, 1.1], [1, 0.4], [0.35, 2.2], [0.8, Math.PI / 3]] as const) {
      let d = applyUnitaryD(densityFromState(basisState(1)), gates.H, [0]);
      d = applyUnitaryD(d, gates.phase(phi), [0]);
      d = applyChannel(d, measureAndForget(eta), [0]);
      d = applyUnitaryD(d, gates.H, [0]);
      expect(probabilitiesD(d)[0]).toBeCloseTo((1 + (1 - eta) * Math.cos(phi)) / 2, 12);
    }
  });
  it('two-qubit density matrix agrees with the state vector; partial trace of a Bell pair is I/2', () => {
    const ops: GateOp[] = [{ name: 'h', qubits: [0] }, { name: 'cx', qubits: [0, 1] }];
    let d = densityFromState(basisState(2));
    d = applyUnitaryD(d, gates.H, [0]);
    d = applyUnitaryD(d, gates.CX, [0, 1]);
    expect(maxAbsDiff(d.rho, densityFromState(runCircuit(2, ops)).rho)).toBeLessThan(EPS);
    const red = partialTrace(d, [1]);
    expect(purity(red.rho)).toBeCloseTo(0.5, 12);
    const noisy = applyChannel(d, depolarizing(1), [0]);
    expect(purity(noisy.rho)).toBeCloseTo(0.25, 12);
  });
});

describe('stabilizer tableau', () => {
  it('agrees with the state vector on random Clifford circuits', () => {
    const rng = makeRng(99);
    for (let trial = 0; trial < 40; trial++) {
      const n = 2 + rng.int(4);
      const tab = new Tableau(n);
      const ops: GateOp[] = [];
      for (let g = 0; g < 30; g++) {
        const q = rng.int(n);
        const kind = rng.int(7);
        if (kind === 0) { tab.h(q); ops.push({ name: 'h', qubits: [q] }); }
        else if (kind === 1) { tab.s(q); ops.push({ name: 's', qubits: [q] }); }
        else if (kind === 2) { tab.x_(q); ops.push({ name: 'x', qubits: [q] }); }
        else if (kind === 3) { tab.y_(q); ops.push({ name: 'y', qubits: [q] }); }
        else if (kind === 4) { tab.z_(q); ops.push({ name: 'z', qubits: [q] }); }
        else {
          const q2 = (q + 1 + rng.int(n - 1)) % n;
          if (kind === 5) { tab.cx(q, q2); ops.push({ name: 'cx', qubits: [q, q2] }); }
          else { tab.cz(q, q2); ops.push({ name: 'cz', qubits: [q, q2] }); }
        }
      }
      let s = runCircuit(n, ops);
      // Measure every qubit in turn; force the state vector to follow the tableau's outcomes.
      for (let q = 0; q < n; q++) {
        const p1 = marginal(s, [q])[1]!;
        const det = tab.isDeterministic(q);
        const out = tab.measure(q, rng);
        if (det) expect(p1).toBeCloseTo(out, 10);
        else expect(p1).toBeCloseTo(0.5, 10);
        const bit = 1 << (n - 1 - q);
        const re = s.re.map((v, i) => (((i & bit) !== 0) === (out === 1) ? v : 0));
        const im = s.im.map((v, i) => (((i & bit) !== 0) === (out === 1) ? v : 0));
        s = fromAmplitudes(re, im);
      }
    }
  });
});

describe('Hermitian eigensolver', () => {
  it('diagonalises Pauli matrices and a known 3×3', () => {
    expect(Array.from(eigHermitian(gates.Y).values)).toEqual([-1, 1].map((v) => expect.closeTo(v, 12)));
    const m = mat([[2, 0, 0], [0, 3, 4], [0, 4, 9]]);
    expect(Array.from(eigHermitian(m).values)).toEqual([1, 2, 11].map((v) => expect.closeTo(v, 12)));
  });
  it('reconstructs random Hermitian matrices: H v = λ v, vectors orthonormal', () => {
    const rng = makeRng(2024);
    for (const n of [2, 5, 12, 30]) {
      const h = zeros(n);
      for (let i = 0; i < n; i++)
        for (let j = i; j < n; j++) {
          const re = rng.normal();
          const im = i === j ? 0 : rng.normal();
          h.re[i * n + j] = re; h.im[i * n + j] = im;
          h.re[j * n + i] = re; h.im[j * n + i] = -im;
        }
      const { values, vectors } = eigHermitian(h);
      for (let k = 0; k < n; k++) {
        const v = vectors[k]!;
        for (let i = 0; i < n; i++) {
          let re = 0;
          let im = 0;
          for (let j = 0; j < n; j++) {
            re += h.re[i * n + j]! * v.re[j]! - h.im[i * n + j]! * v.im[j]!;
            im += h.re[i * n + j]! * v.im[j]! + h.im[i * n + j]! * v.re[j]!;
          }
          expect(Math.hypot(re - values[k]! * v.re[i]!, im - values[k]! * v.im[i]!)).toBeLessThan(1e-9);
        }
        for (let l = 0; l <= k; l++) {
          const w = vectors[l]!;
          let re = 0;
          let im = 0;
          for (let j = 0; j < n; j++) {
            re += w.re[j]! * v.re[j]! + w.im[j]! * v.im[j]!;
            im += w.re[j]! * v.im[j]! - w.im[j]! * v.re[j]!;
          }
          expect(Math.hypot(re - (k === l ? 1 : 0), im)).toBeLessThan(1e-9);
        }
        if (k > 0) expect(values[k]!).toBeGreaterThanOrEqual(values[k - 1]!);
      }
    }
  });
});

describe('thermal', () => {
  it('limits: n̄ ≈ kT/hf − 1/2 when hot, ≈ e^{−hf/kT} when cold; P_e = n̄/(2n̄+1)', () => {
    const hot = thermalPhotons(1e9, 300);
    const x = (6.62607015e-34 * 1e9) / (1.380649e-23 * 300);
    expect(hot).toBeCloseTo(1 / x - 0.5, 3);
    const cold = thermalPhotons(5e9, 0.01);
    const xc = (6.62607015e-34 * 5e9) / (1.380649e-23 * 0.01);
    expect(cold / Math.exp(-xc)).toBeCloseTo(1, 6);
    const n = thermalPhotons(5e9, 0.3);
    expect(thermalExcited(5e9, 0.3)).toBeCloseTo(n / (2 * n + 1), 12);
  });

  it('validity ranges of the two approximations as quoted in docs/physics.md §7', () => {
    // x = hf/k_BT. Exact n̄ = 1/(e^x − 1), written out here.
    const exact = (x: number): number => 1 / Math.expm1(x);
    const highErr = (x: number): number => Math.abs(1 / x - 0.5 - exact(x)) / exact(x);
    const lowErr = (x: number): number => Math.abs(Math.exp(-x) - exact(x)) / exact(x);
    // high-temperature form: below 1 % for every x ≤ 0.3; 0.87 % at 0.3; reaches 1 % near x ≈ 0.319
    for (let x = 1e-4; x <= 0.3; x *= 1.05) expect(highErr(x)).toBeLessThan(0.01);
    expect((100 * highErr(0.3)).toFixed(2)).toBe('0.87');
    expect(highErr(0.319)).toBeLessThan(0.01);
    expect(highErr(0.32)).toBeGreaterThan(0.01);
    // low-temperature form: the relative error is exactly e^{−x}, so it is 1 % at x = ln 100 ≈ 4.61
    for (const x of [1, 2, 4.61, 7, 12]) expect(lowErr(x)).toBeCloseTo(Math.exp(-x), 12);
    expect(Math.log(100).toFixed(2)).toBe('4.61');
    expect(lowErr(Math.log(100))).toBeCloseTo(0.01, 12);
    // the core functions use the same x
    expect(thermalPhotons(5e9, 0.02)).toBeCloseTo(exact(photonEnergyRatio(5e9, 0.02)), 18);
    // T* = hf/k_B for 5 GHz ≈ 0.240 K
    expect(characteristicTemperature(5e9).toFixed(3)).toBe('0.240');
    expect(photonEnergyRatio(5e9, characteristicTemperature(5e9))).toBeCloseTo(1, 12);
  });
});
