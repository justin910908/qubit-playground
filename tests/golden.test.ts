/**
 * Acceptance golden cases. The numbers are a fixed list, set before the code was written.
 * Do NOT edit expected values or loosen tolerances to make a test pass;
 * if a value looks wrong, write it up in NEEDS_REVIEW.md with a derivation.
 */
import { describe, expect, it } from 'vitest';
import {
  type State,
  applyGate,
  basisState,
  blochVector,
  chshS,
  expectation,
  gates,
  groverOptimal,
  groverSuccess,
  kron,
  makeRng,
  marginal,
  orderFindingDistribution,
  PauliFrame,
  probabilities,
  purity,
  reducedDensity,
  repetitionLogicalError,
  runCircuit,
  sample,
  shorClassical,
  thermalPhotons,
} from '../src/core';

const REL = 1e-6;
const close = (actual: number, expected: number): void => {
  const tol = REL * Math.max(1, Math.abs(expected));
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tol);
};

describe('golden: single qubit', () => {
  it('H|0⟩ has both amplitudes 1/√2', () => {
    const s = runCircuit(1, [{ name: 'h', qubits: [0] }]);
    close(s.re[0]!, Math.SQRT1_2);
    close(s.re[1]!, Math.SQRT1_2);
    close(s.im[0]!, 0);
    close(s.im[1]!, 0);
  });

  it('Rx(π/2)|0⟩ has Bloch vector (0, −1, 0)', () => {
    const [x, y, z] = blochVector(runCircuit(1, [{ name: 'rx', qubits: [0], params: [Math.PI / 2] }]));
    close(x, 0);
    close(y, -1);
    close(z, 0);
  });

  it('H · Rz(π/3) · H on |0⟩ gives P(0) = 0.75', () => {
    const s = runCircuit(1, [
      { name: 'h', qubits: [0] },
      { name: 'rz', qubits: [0], params: [Math.PI / 3] },
      { name: 'h', qubits: [0] },
    ]);
    close(probabilities(s)[0]!, 0.75);
  });
});

describe('golden: entanglement and CHSH', () => {
  const bell = runCircuit(2, [
    { name: 'h', qubits: [0] },
    { name: 'cx', qubits: [0, 1] },
  ]);

  it('H + CNOT gives (|00⟩ + |11⟩)/√2', () => {
    close(bell.re[0]!, Math.SQRT1_2);
    close(bell.re[3]!, Math.SQRT1_2);
    close(bell.re[1]!, 0);
    close(bell.re[2]!, 0);
    for (const v of bell.im) close(v, 0);
  });

  it('each reduced state is I/2 with purity 0.5', () => {
    for (const q of [0, 1]) {
      const rho = reducedDensity(bell, [q]);
      close(rho.re[0]!, 0.5);
      close(rho.re[3]!, 0.5);
      close(Math.hypot(rho.re[1]!, rho.im[1]!), 0);
      close(purity(rho), 0.5);
      for (const c of blochVector(bell, q)) close(c, 0);
    }
  });

  const A = (a: number) => {
    // cos a · Z + sin a · X
    return {
      dim: 2,
      re: Float64Array.of(Math.cos(a), Math.sin(a), Math.sin(a), -Math.cos(a)),
      im: new Float64Array(4),
    };
  };
  const E = (a: number, b: number): number => expectation(bell, kron(A(a), A(b)), [0, 1]);

  it('E(a, b) = cos(a − b) on |Φ+⟩ in the x–z plane', () => {
    const rng = makeRng(7);
    for (let i = 0; i < 20; i++) {
      const a = (rng.next() - 0.5) * 4 * Math.PI;
      const b = (rng.next() - 0.5) * 4 * Math.PI;
      close(E(a, b), Math.cos(a - b));
    }
  });

  it('a = 0, a′ = π/2, b = π/4, b′ = −π/4 gives S = 2√2', () => {
    close(chshS(E, 0, Math.PI / 2, Math.PI / 4, -Math.PI / 4), 2 * Math.SQRT2);
  });

  it('sampled S (seed 2027, 20000 shots per setting) is within 4σ of 2√2', () => {
    const rng = makeRng(2027);
    const shots = 20000;
    const est = (a: number, b: number): number => {
      let s: State = applyGate(bell, gates.ry(-a), [0]);
      s = applyGate(s, gates.ry(-b), [1]);
      const c = sample(s, shots, rng);
      return (c[0]! + c[3]! - c[1]! - c[2]!) / shots;
    };
    const S = chshS(est, 0, Math.PI / 2, Math.PI / 4, -Math.PI / 4);
    const sigma = Math.sqrt((4 * (1 - 0.5)) / shots);
    expect(Math.abs(S - 2 * Math.SQRT2)).toBeLessThan(4 * sigma);
    expect(S).toBeGreaterThan(2);
  });
});

describe('golden: Deutsch', () => {
  const oracle: Record<string, Parameters<typeof runCircuit>[1]> = {
    zero: [],
    one: [{ name: 'x', qubits: [1] }],
    id: [{ name: 'cx', qubits: [0, 1] }],
    not: [
      { name: 'cx', qubits: [0, 1] },
      { name: 'x', qubits: [1] },
    ],
  };
  const run = (name: string): Float64Array =>
    marginal(
      runCircuit(2, [
        { name: 'x', qubits: [1] },
        { name: 'h', qubits: [0] },
        { name: 'h', qubits: [1] },
        ...oracle[name]!,
        { name: 'h', qubits: [0] },
      ]),
      [0],
    );

  it('constant functions → measure 0 with probability 1', () => {
    close(run('zero')[0]!, 1);
    close(run('one')[0]!, 1);
  });
  it('balanced functions → measure 1 with probability 1', () => {
    close(run('id')[1]!, 1);
    close(run('not')[1]!, 1);
  });
});

describe('golden: Grover', () => {
  it('N = 4, 1 iteration → success probability 1', () => close(groverSuccess(4, 1, 1), 1));
  it('N = 8, 2 iterations → 121/128', () => close(groverSuccess(8, 1, 2), 0.9453125));
  it('N = 1024 → optimal iteration count 25', () => expect(groverOptimal(1024, 1)).toBe(25));
});

describe('golden: Shor', () => {
  it('N = 15, a = 7 → r = 4, factors 3 and 5', () => {
    const v = shorClassical(15, 7);
    expect(v.kind).toBe('success');
    if (v.kind !== 'success') return;
    expect(v.r).toBe(4);
    expect([...v.factors].sort((x, y) => x - y)).toEqual([3, 5]);
  });
  it('N = 15, a = 7 → phase estimates 0, 1/4, 1/2, 3/4 each with probability 1/4', () => {
    for (const t of [2, 4, 8, 10]) {
      const p = orderFindingDistribution(t, 4);
      const Q = 2 ** t;
      for (let y = 0; y < Q; y++) close(p[y]!, y % (Q / 4) === 0 ? 0.25 : 0);
    }
  });
  it('N = 15, a = 14 → r = 2 but fails because 14 ≡ −1', () => {
    expect(shorClassical(15, 14)).toEqual({ kind: 'minus-one', r: 2 });
  });
  it('N = 21, a = 2 → r = 6, factors 7 and 3', () => {
    const v = shorClassical(21, 2);
    expect(v.kind).toBe('success');
    if (v.kind !== 'success') return;
    expect(v.r).toBe(6);
    expect(v.factors).toEqual([7, 3]);
  });
});

describe('golden: thermal photons', () => {
  // The list gives these to two / three significant figures ("about"), so compare after rounding.
  it('5 GHz at 20 mK → about 6.2e-6', () => {
    expect(Number(thermalPhotons(5e9, 0.02).toPrecision(2))).toBe(6.2e-6);
  });
  it('5 GHz at 4 K → about 16.2', () => {
    expect(Number(thermalPhotons(5e9, 4).toPrecision(3))).toBe(16.2);
  });
});

describe('golden (core capabilities not used by a page yet)', () => {
  it('3-bit repetition code at p = 0.1 → 0.028; 5-bit → 0.00856', () => {
    close(repetitionLogicalError(3, 0.1), 0.028);
    close(repetitionLogicalError(5, 0.1), 0.00856);
  });
  it('3-qubit bit-flip code (Z1Z2, Z2Z3): X on qubit 1, 2, 3 → syndrome 10, 11, 01', () => {
    const syndrome = (q: number): string => {
      const f = new PauliFrame(3);
      f.apply(q, 'X');
      return `${f.zParity([0, 1])}${f.zParity([1, 2])}`;
    };
    expect([syndrome(0), syndrome(1), syndrome(2)]).toEqual(['10', '11', '01']);
  });
  it('basis state sanity: |10⟩ has index 2 (N&C ordering)', () => {
    const s = applyGate(basisState(2), gates.X, [0]);
    expect(s.re[2]).toBe(1);
  });
});
