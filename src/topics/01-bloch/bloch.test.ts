import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CMat, type State, applyGate, blochState, blochVector, fromAmplitudes, gates, inner, makeRng, probabilities } from '../../core';
import { SEED_MAX } from '../../platform/ui/controls';
import { fx } from '../../platform/ui/format';
import { decodeState, encodeState } from '../../platform/urlstate';
import { runJob } from '../../platform/worker/jobs';
import {
  ALPHA_SLIDER, ANGLE_EPS, type Angles, BASES, BASIS_AXIS, BASIS_LABELS, DEFAULTS, type GateId, PHASE_SLIDER, SHOT_OPTIONS, THETA_SLIDER, type Vec3,
  anglesFromState, anglesFromVec, arcPoints, collapsedAngles, degToRad, drawnTrail, drawnVector, gateSpec, liveOverlay, measureProbs, pressGate, pressMeasure,
  radToDeg, rotateVec, sameAngles, sampleKey, sanitize, singleShot, stdError, vecFromAngles, wrapAngle,
} from './logic';
import presets from './presets';

const PI = Math.PI;
const ZERO: Angles = { th: 0, ph: 0, g: 0 };
const PLUS: Angles = { th: PI / 2, ph: 0, g: 0 };
const ids: GateId[] = ['X', 'Y', 'Z', 'H', 'S', 'T', 'Rx', 'Ry', 'Rz'];

/** Gates pressed one after the other, each acting on the state the previous one committed. */
const chain = (gateIds: readonly GateId[], from: Angles = ZERO, alpha = PI / 2): Angles => gateIds.reduce((a, id) => pressGate(a, id, alpha).next, from);
const stateOf = (a: Angles): State => blochState(a.th, a.ph, a.g);
const vecOf = (a: { th: number; ph: number }): Vec3 => vecFromAngles(a.th, a.ph);
const neg = (v: Vec3): Vec3 => [-v[0], -v[1], -v[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Difference of two angles on the circle, in [0, π]. */
const circDist = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const stops = (sl: { min: number; max: number; step: number }): number[] => Array.from({ length: Math.round((sl.max - sl.min) / sl.step) + 1 }, (_, k) => sl.min + k * sl.step);
/** A preset exactly as the widget receives it: encoded into the link, decoded from the hash, range-checked. */
const viaUrl = (state: Readonly<Record<string, string | number | boolean>>): ReturnType<typeof sanitize> => sanitize(decodeState(`#${encodeState(state)}`, DEFAULTS));
/** An angle as it looks after being copied with `digits` significant digits. */
const rounded = (a: Angles, digits: number): Angles => ({ th: Number(a.th.toPrecision(digits)), ph: Number(a.ph.toPrecision(digits)), g: Number(a.g.toPrecision(digits)) });
const preset = (en: string): (typeof presets)[number] => {
  const found = presets.find((p) => p.label.en === en);
  if (!found) throw new Error(`no preset called ${en}`);
  return found;
};

describe('topic 1 · gates as rotations', () => {
  it('the animated rotation (axis, angle) lands exactly where the gate matrix sends the state', () => {
    const rng = makeRng(31);
    for (const id of ids)
      for (let i = 0; i < 10; i++) {
        const th = rng.next() * PI;
        const ph = rng.next() * 2 * PI;
        const ang = (rng.next() - 0.5) * 4 * PI;
        const spec = gateSpec(id, ang);
        const viaMatrix = blochVector(applyGate(blochState(th, ph), spec.matrix, [0]));
        const viaRotation = rotateVec(vecFromAngles(th, ph), spec.axis, spec.angle);
        viaMatrix.forEach((v, k) => expect(v).toBeCloseTo(viaRotation[k]!, 10));
      }
  });

  it('each gate matrix is its rotation times a global phase (the list in "Math details")', () => {
    // X = i·Rx(π), Y = i·Ry(π), Z = i·Rz(π), H = i·R_(x+z)/√2(π), S = e^{iπ/4}·Rz(π/2), T = e^{iπ/8}·Rz(π/4)
    const phaseOf: Record<GateId, number> = { X: PI / 2, Y: PI / 2, Z: PI / 2, H: PI / 2, S: PI / 4, T: PI / 8, Rx: 0, Ry: 0, Rz: 0 };
    const timesPhase = (m: CMat, k: number): CMat => ({
      dim: m.dim,
      re: m.re.map((re, i) => re * Math.cos(k) - m.im[i]! * Math.sin(k)),
      im: m.im.map((im, i) => im * Math.cos(k) + m.re[i]! * Math.sin(k)),
    });
    for (const id of ids)
      for (const alpha of [0.7, -2.1, PI / 2]) {
        const spec = gateSpec(id, alpha);
        const expected = timesPhase(gates.rotation(spec.axis, spec.angle), phaseOf[id]);
        for (let i = 0; i < 4; i++) {
          expect(spec.matrix.re[i]!, `${id} re[${i}]`).toBeCloseTo(expected.re[i]!, 12);
          expect(spec.matrix.im[i]!, `${id} im[${i}]`).toBeCloseTo(expected.im[i]!, 12);
        }
      }
  });

  it('golden cases of docs/physics.md §1', () => {
    // H|0⟩ = (1, 1)/√2
    const h = applyGate(blochState(0, 0), gateSpec('H', 0).matrix, [0]);
    expect(h.re[0]!).toBeCloseTo(Math.SQRT1_2, 12);
    expect(h.re[1]!).toBeCloseTo(Math.SQRT1_2, 12);
    expect(Math.hypot(h.im[0]!, h.im[1]!)).toBeLessThan(1e-12);
    // rx(π/2)|0⟩ has Bloch vector (0, −1, 0), by the matrix and by the rotation picture
    const viaMatrix = blochVector(applyGate(blochState(0, 0), gateSpec('Rx', PI / 2).matrix, [0]));
    const viaWidget = vecOf(pressGate(ZERO, 'Rx', PI / 2).next);
    [0, -1, 0].forEach((v, k) => {
      expect(viaMatrix[k]!).toBeCloseTo(v, 12);
      expect(viaWidget[k]!).toBeCloseTo(v, 12);
    });
  });

  it('rotateVec follows the right-hand rule and keeps the length', () => {
    const close = (a: Vec3, b: Vec3): void => a.forEach((v, k) => expect(v).toBeCloseTo(b[k]!, 12));
    close(rotateVec([1, 0, 0], [0, 0, 1], PI / 2), [0, 1, 0]); // x → y about z
    close(rotateVec([0, 1, 0], [1, 0, 0], PI / 2), [0, 0, 1]); // y → z about x
    close(rotateVec([0, 0, 1], [0, 1, 0], PI / 2), [1, 0, 0]); // z → x about y
    close(rotateVec([0.3, -0.5, 0.2], [0, 0, 1], 0), [0.3, -0.5, 0.2]);
    const v = rotateVec([0.6, 0, 0.8], [Math.SQRT1_2, 0, Math.SQRT1_2], 1.234);
    expect(Math.hypot(...v)).toBeCloseTo(1, 12);
  });

  it('pressGate: the state built from the new angles equals the matrix result, global phase included', () => {
    const rng = makeRng(77);
    for (const id of ids)
      for (let i = 0; i < 20; i++) {
        const a: Angles = { th: 0.05 + rng.next() * (PI - 0.1), ph: rng.next() * 2 * PI, g: rng.next() * 2 * PI };
        const alpha = (rng.next() - 0.5) * 2 * PI;
        const { next, overlay } = pressGate(a, id, alpha);
        const exact = applyGate(stateOf(a), gateSpec(id, alpha).matrix, [0]);
        const rebuilt = stateOf(next);
        for (let k = 0; k < 2; k++) {
          expect(rebuilt.re[k]!).toBeCloseTo(exact.re[k]!, 5); // 1e-6: a result may be snapped onto a pole
          expect(rebuilt.im[k]!).toBeCloseTo(exact.im[k]!, 5);
        }
        expect(next.th).toBeGreaterThanOrEqual(0);
        expect(next.th).toBeLessThanOrEqual(PI);
        for (const angle of [next.ph, next.g]) {
          expect(angle).toBeGreaterThanOrEqual(0);
          expect(angle).toBeLessThan(2 * PI);
        }
        // the overlay describes the same step
        expect(overlay.id).toBe(id);
        expect(overlay.progress).toBe(0);
        expect(overlay.target).toBe(next);
        expect(overlay.start).toEqual(vecOf(a));
        const end = rotateVec(overlay.start, overlay.axis, overlay.angle);
        vecOf(next).forEach((v, k) => expect(v).toBeCloseTo(end[k]!, 5));
        // the result is a legal widget state: range-checking it changes nothing
        expect(sanitize({ ...DEFAULTS, ...next })).toMatchObject(next);
      }
  });
});

describe('topic 1 · angles of a state', () => {
  it('angles ↔ state round-trips, including the global phase', () => {
    const rng = makeRng(8);
    for (let i = 0; i < 50; i++) {
      const th = 0.01 + rng.next() * (PI - 0.02);
      const ph = rng.next() * 2 * PI;
      const g = rng.next() * 2 * PI;
      const a = anglesFromState(blochState(th, ph, g));
      expect(a.th).toBeCloseTo(th, 10);
      expect(circDist(a.ph, ph)).toBeLessThan(1e-10);
      expect(circDist(a.g, g)).toBeLessThan(1e-10);
      const b = anglesFromVec(vecFromAngles(th, ph));
      expect(b.th).toBeCloseTo(th, 10);
      expect(circDist(b.ph, ph)).toBeLessThan(1e-10);
    }
  });

  it('wrapAngle reduces to [0, 2π) and snaps what is within ANGLE_EPS of a full turn to exactly 0', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(2 * PI)).toBe(0);
    expect(wrapAngle(-PI / 2)).toBeCloseTo(1.5 * PI, 12);
    expect(wrapAngle(7)).toBeCloseTo(7 - 2 * PI, 12);
    expect(wrapAngle(-1e-17)).toBe(0);
    expect(wrapAngle(2 * PI - ANGLE_EPS / 2)).toBe(0);
    expect(wrapAngle(ANGLE_EPS / 2)).toBe(0);
    expect(wrapAngle(-ANGLE_EPS / 2)).toBe(0);
    expect(wrapAngle(2 * ANGLE_EPS)).toBe(2 * ANGLE_EPS); // outside the tolerance: untouched
    expect(wrapAngle(2 * PI - 2 * ANGLE_EPS)).toBe(2 * PI - 2 * ANGLE_EPS);
    expect(wrapAngle(PI)).toBe(PI);
    // a value that is already in range comes back bit for bit
    const rng = makeRng(12);
    for (let i = 0; i < 200; i++) {
      const a = ANGLE_EPS + rng.next() * (2 * PI - 2 * ANGLE_EPS);
      expect(wrapAngle(a)).toBe(a);
      expect(wrapAngle(a + 2 * PI)).toBeCloseTo(a, 12);
      expect(wrapAngle(a - 4 * PI)).toBeCloseTo(a, 12);
    }
  });

  it('exactly at a pole: θ is exactly 0 or π, φ = 0, γ = phase of the remaining amplitude', () => {
    expect(anglesFromState(blochState(0, 0, 0))).toEqual({ th: 0, ph: 0, g: 0 });
    expect(anglesFromState(blochState(0, 2.5, 0))).toEqual({ th: 0, ph: 0, g: 0 }); // φ has no meaning at the pole
    expect(chain(['X'])).toEqual({ th: PI, ph: 0, g: 0 }); // X|0⟩ = |1⟩
    expect(chain(['Y'])).toEqual({ th: PI, ph: 0, g: PI / 2 }); // Y|0⟩ = i|1⟩
    expect(chain(['Z'])).toEqual({ th: 0, ph: 0, g: 0 }); // Z|0⟩ = |0⟩
    expect(chain(['X', 'Z'])).toEqual({ th: PI, ph: 0, g: PI }); // ZX|0⟩ = −|1⟩
    const minusOne = anglesFromState(fromAmplitudes([0, -1], [0, 0]));
    expect(minusOne).toEqual({ th: PI, ph: 0, g: PI });
    const iZero = anglesFromState(fromAmplitudes([0, 0], [1, 0]));
    expect(iZero).toEqual({ th: 0, ph: 0, g: PI / 2 });
  });

  it('pole snapping uses ANGLE_EPS on θ: inside it is the pole, outside it is left alone', () => {
    for (const pole of [0, PI]) {
      const sign = pole === 0 ? 1 : -1;
      const inside = anglesFromState(blochState(pole + (sign * ANGLE_EPS) / 2, 1, 0.3));
      expect(inside.th).toBe(pole);
      expect(inside.ph).toBe(0);
      const outside = anglesFromState(blochState(pole + sign * 2 * ANGLE_EPS, 1, 0.3));
      expect(Math.abs(outside.th - pole)).toBeCloseTo(2 * ANGLE_EPS, 9);
      expect(outside.ph).toBeCloseTo(1, 6);
      expect(outside.g).toBeCloseTo(0.3, 9);

      const vIn = anglesFromVec(vecFromAngles(pole + (sign * ANGLE_EPS) / 2, 1));
      expect(vIn).toEqual({ th: pole, ph: 0 });
      const vOut = anglesFromVec(vecFromAngles(pole + sign * 2 * ANGLE_EPS, 1));
      expect(Math.abs(vOut.th - pole)).toBeCloseTo(2 * ANGLE_EPS, 9);
      expect(vOut.ph).toBeCloseTo(1, 6);
    }
    // the tolerance is invisible: it moves a probability by less than 1e-12 (4 decimals are shown)
    expect(probabilities(blochState(ANGLE_EPS, 0))[1]!).toBeLessThan(1e-12);
  });

  it('a gate that should land on a pole does so for states that came through the URL (10 digits) or were copied with 7 digits', () => {
    // the six axis states, and gates that send them to a pole in exact arithmetic
    const axisStates: Angles[] = [
      { th: PI / 2, ph: 0, g: 0 }, { th: PI / 2, ph: PI, g: 0 }, { th: PI / 2, ph: PI / 2, g: 0 }, { th: PI / 2, ph: 1.5 * PI, g: 0 },
      { th: PI, ph: 0, g: 0 }, { th: PI / 2, ph: PI, g: 2.5 },
    ];
    let checked = 0;
    for (const exact of axisStates)
      for (const [id, alpha] of [['H', 0], ['X', 0], ['Y', 0], ['Rx', PI / 2], ['Rx', -PI / 2], ['Ry', PI / 2], ['Ry', -PI / 2]] as const) {
        const want = pressGate(exact, id, alpha).next;
        if (want.th !== 0 && want.th !== PI) continue; // this gate does not send this state to a pole
        for (const digits of [10, 7]) {
          const got = pressGate(rounded(exact, digits), id, alpha).next;
          expect(got.th, `${id} on ${JSON.stringify(exact)} at ${digits} digits`).toBe(want.th);
          expect(got.ph).toBe(0);
          expect(circDist(got.g, want.g)).toBeLessThan(digits === 10 ? 1e-9 : 1e-6);
          checked++;
        }
      }
    expect(checked).toBeGreaterThanOrEqual(20);

    // preset "|−⟩, measure X" arrives rounded, H must give exactly |1⟩ with no stray phase
    const minus = viaUrl(preset('|−⟩, measure X (relative phase)').state);
    expect(minus.th).not.toBe(PI / 2); // it really is rounded
    expect(pressGate(minus, 'H', 0).next).toEqual({ th: PI, ph: 0, g: 0 });
    expect(pressGate({ th: 1.570796, ph: 3.141593, g: 0 }, 'H', 0).next).toEqual({ th: PI, ph: 0, g: 0 });
    // and Z on it brings φ back to exactly 0, not to 2π − 4e-10
    expect(pressGate(minus, 'Z', 0).next.ph).toBe(0);
  });

  it('ANGLE_EPS is consistent with the URL precision and with what is displayed (numbers quoted in logic.ts)', () => {
    // A gate turns the sphere rigidly, so a state that is off by some angle before the gate is off
    // by the same angle after it. How far does rounding θ and φ move a point on the sphere?
    const rng = makeRng(2024);
    const worst = { 10: 0, 7: 0 };
    for (let i = 0; i < 4000; i++) {
      const exact = { th: rng.next() * PI, ph: rng.next() * 2 * PI, g: 0 };
      const a = vecOf(exact);
      for (const digits of [10, 7] as const) {
        const b = vecOf(rounded(exact, digits));
        worst[digits] = Math.max(worst[digits], Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); // chord = angle for tiny angles
      }
    }
    // each angle is off by at most half a unit of its last digit: 5e-10 (10 digits), 5e-7 (7 digits); both together √2 of that
    expect(worst[10]).toBeLessThanOrEqual(Math.SQRT2 * 5e-10 * 1.001);
    expect(worst[7]).toBeLessThanOrEqual(Math.SQRT2 * 5e-7 * 1.001);
    expect(worst[10]).toBeGreaterThan(1e-10); // the bound is not vacuous
    expect(worst[7]).toBeGreaterThan(1e-7);
    expect(Math.SQRT2 * 5e-7).toBeLessThan(7.1e-7);
    expect(ANGLE_EPS).toBeGreaterThan(Math.SQRT2 * 5e-7); // covers links copied with 7 digits …
    expect(ANGLE_EPS / (Math.SQRT2 * 5e-10)).toBeGreaterThan(1000); // … and the site's own 10-digit links with a factor > 1000
    // the URL really writes 10 significant digits
    expect(encodeState({ th: PI / 2 })).toBe('th=1.570796327');
    expect(Math.abs(Number('1.570796327') - PI / 2)).toBeLessThan(5e-10);
    // far below the display: angles are shown to 0.1°, probabilities to 4 decimals
    expect(degToRad(0.1)).toBeGreaterThan(1.7e-3);
    expect(degToRad(0.1) / ANGLE_EPS).toBeGreaterThan(1000);
    expect(Math.sin(ANGLE_EPS / 2) ** 2).toBeLessThan(1e-12);
    // and far below one slider step (0.5°), so a slider stop next to a pole is never swallowed
    expect(degToRad(THETA_SLIDER.step) / ANGLE_EPS).toBeGreaterThan(1000);
    expect(anglesFromState(blochState(degToRad(0.5), 1, 0)).th).toBeCloseTo(degToRad(0.5), 12);
    expect(anglesFromState(blochState(degToRad(179.5), 1, 0)).ph).toBeCloseTo(1, 9);
  });

  it('anglesFromVec: poles (also with signed zeros) give φ = 0; axis points give exact angles', () => {
    expect(anglesFromVec([0, 0, 1])).toEqual({ th: 0, ph: 0 });
    expect(anglesFromVec([-0, -0, -1])).toEqual({ th: PI, ph: 0 }); // atan2(−0, −0) = −π must not leak into φ
    expect(anglesFromVec([0, -0, -1])).toEqual({ th: PI, ph: 0 });
    expect(anglesFromVec([1, 0, 0])).toEqual({ th: PI / 2, ph: 0 });
    expect(anglesFromVec([-1, 0, 0])).toEqual({ th: PI / 2, ph: PI });
    expect(anglesFromVec([0, 1, 0])).toEqual({ th: PI / 2, ph: PI / 2 });
    expect(anglesFromVec([0, -1, 0])).toEqual({ th: PI / 2, ph: 1.5 * PI });
    expect(anglesFromVec([0, 0, 0])).toEqual({ th: 0, ph: 0 });
    // only the direction matters
    const a = anglesFromVec([0.3, 0.4, 0.5]);
    const b = anglesFromVec([3, 4, 5]);
    expect(b.th).toBeCloseTo(a.th, 12);
    expect(b.ph).toBeCloseTo(a.ph, 12);
  });

  it('gate sequences that return to φ = 0 show exactly 0, not 2π', () => {
    // T⁸ = S⁴ = Z² = 1: back to |+⟩. θ may carry round-off of a few 1e-16; φ and γ must be exactly 0
    // (a φ of 2π − 1e-15 would be shown as "2.000π = 360.0°" with the slider at its far end).
    for (const back of [chain(Array<GateId>(8).fill('T'), PLUS), chain(Array<GateId>(4).fill('S'), PLUS), chain(['Z', 'Z'], PLUS)]) {
      expect(back.th).toBeCloseTo(PI / 2, 14);
      expect(back.ph).toBe(0);
      expect(back.g).toBe(0);
    }
    const rz = chain(Array<GateId>(4).fill('Rz'), PLUS, PI / 2); // Rz(2π) = −1: back to |+⟩ with global phase π
    expect(rz.th).toBeCloseTo(PI / 2, 14);
    expect(rz.ph).toBe(0);
    expect(rz.g).toBeCloseTo(PI, 12);
    // the intermediate stops of the T chain are the multiples of 45°
    let a: Angles = PLUS;
    for (let k = 1; k <= 8; k++) {
      a = pressGate(a, 'T', 0).next;
      expect(circDist(a.ph, (k * PI) / 4)).toBeLessThan(1e-12);
    }
  });
});

describe('topic 1 · measurement', () => {
  it('measurement probabilities equal the Born rule in the rotated basis', () => {
    const s = blochState(1.1, 0.7, 2.0);
    const r = blochVector(s);
    expect(measureProbs(r, 'z')[0]).toBeCloseTo(probabilities(s)[0]!, 12);
    expect(measureProbs(r, 'x')[0]).toBeCloseTo(probabilities(applyGate(s, gates.H, [0]))[0]!, 12);
    // Y basis: S† then H maps |+i⟩ → |0⟩
    const y = applyGate(applyGate(s, gates.Sdg, [0]), gates.H, [0]);
    expect(measureProbs(r, 'y')[0]).toBeCloseTo(probabilities(y)[0]!, 12);
    for (const b of BASES) {
      const [plus, minus] = measureProbs(r, b);
      expect(plus + minus).toBeCloseTo(1, 12);
    }
  });

  it('closed forms quoted in "Math details": P(0), P(+), P(+i)', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 30; i++) {
      const th = rng.next() * PI;
      const ph = rng.next() * 2 * PI;
      const r = vecFromAngles(th, ph);
      expect(measureProbs(r, 'z')[0]).toBeCloseTo(Math.cos(th / 2) ** 2, 12);
      expect(measureProbs(r, 'x')[0]).toBeCloseTo((1 + Math.sin(th) * Math.cos(ph)) / 2, 12);
      expect(measureProbs(r, 'y')[0]).toBeCloseTo((1 + Math.sin(th) * Math.sin(ph)) / 2, 12);
      // the readout "P(0) = |c₀|²" is computed from the amplitudes: same number
      expect(probabilities(blochState(th, ph, 1.3))[0]!).toBeCloseTo(measureProbs(r, 'z')[0], 12);
      // overlap of two pure states = (1 + r₁·r₂)/2
      const th2 = rng.next() * PI;
      const ph2 = rng.next() * 2 * PI;
      const [re, im] = inner(blochState(th, ph), blochState(th2, ph2));
      expect(re * re + im * im).toBeCloseTo((1 + dot(r, vecFromAngles(th2, ph2))) / 2, 12);
    }
  });

  it('the global phase changes both amplitudes but no measurable probability', () => {
    const [th, ph] = [0.9, 2.2];
    const a = blochState(th, ph, 0);
    const b = blochState(th, ph, 1.7);
    // the amplitudes really differ …
    expect(Math.hypot(a.re[0]! - b.re[0]!, a.im[0]! - b.im[0]!)).toBeGreaterThan(0.5);
    expect(Math.hypot(a.re[1]! - b.re[1]!, a.im[1]! - b.im[1]!)).toBeGreaterThan(0.3);
    // … both by the same phase factor e^{i·1.7} …
    for (let k = 0; k < 2; k++) expect(circDist(Math.atan2(b.im[k]!, b.re[k]!) - Math.atan2(a.im[k]!, a.re[k]!), 1.7)).toBeLessThan(1e-12);
    // … which the widget reads back as γ, with θ and φ unchanged …
    const back = anglesFromState(b);
    expect(back.th).toBeCloseTo(th, 12);
    expect(back.ph).toBeCloseTo(ph, 12);
    expect(back.g).toBeCloseTo(1.7, 12);
    // … and the point on the sphere and the probabilities in all three bases stay the same.
    const ra = blochVector(a);
    const rb = blochVector(b);
    ra.forEach((v, k) => expect(v).toBeCloseTo(rb[k]!, 12));
    for (const basis of BASES) expect(measureProbs(vecOf(back), basis)[0]).toBeCloseTo(measureProbs(vecFromAngles(th, ph), basis)[0], 12);
  });

  it('stdError = √(p(1−p)/shots), with the numbers quoted on the page', () => {
    expect(stdError(0.5, 100)).toBeCloseTo(0.05, 15);
    expect(stdError(0.5, 10000)).toBeCloseTo(0.005, 15);
    expect(stdError(0.5, 2500)).toBeCloseTo(0.01, 15);
    expect(stdError(0.5, 250000)).toBeCloseTo(0.001, 15);
    expect(stdError(0.2, 400)).toBeCloseTo(0.02, 15);
    expect(stdError(0, 100)).toBe(0);
    expect(stdError(1, 100)).toBe(0);
    for (const bad of [0, -5, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => stdError(0.5, bad)).toThrow(RangeError);
    for (const bad of [-0.1, 1.1, Number.NaN]) expect(() => stdError(bad, 100)).toThrow(RangeError);
  });

  it('collapsedAngles: the ± end of the measured axis, with exact angles and no stray phase', () => {
    for (const basis of BASES)
      for (const plus of [true, false]) {
        const a = collapsedAngles(basis, plus);
        const m = BASIS_AXIS[basis];
        const want = plus ? m : neg(m);
        vecOf(a).forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 12));
        expect(a.g).toBe(0);
        expect(anglesFromVec(want)).toEqual({ th: a.th, ph: a.ph }); // same convention as dragging onto that point
        // measuring again in the same basis repeats the outcome with certainty
        expect(measureProbs(vecOf(a), basis)[plus ? 0 : 1]).toBeCloseTo(1, 12);
      }
    expect(collapsedAngles('z', false)).toEqual({ th: PI, ph: 0, g: 0 }); // |1⟩, not −|1⟩ with φ = π
    const copy = collapsedAngles('x', true);
    copy.th = 99;
    expect(collapsedAngles('x', true).th).toBe(PI / 2); // callers get their own object
  });

  it('singleShot: reproducible, follows the probability, and certain outcomes are certain', () => {
    const run = (p: number, seed: number): string => Array.from({ length: 40 }, (_, k) => (singleShot(p, seed, k + 1) ? '+' : '−')).join('');
    expect(run(0.5, 1)).toBe(run(0.5, 1));
    expect(run(0.5, 1)).not.toBe(run(0.5, 2));
    expect(run(1, 3)).toBe('+'.repeat(40));
    expect(run(0, 3)).toBe('−'.repeat(40));
    let plus = 0;
    const shots = 20000;
    for (let k = 1; k <= shots; k++) if (singleShot(0.3, 7, k)) plus++;
    expect(Math.abs(plus / shots - 0.3)).toBeLessThan(4 * stdError(0.3, shots));
    // seeds from a hand-edited link cannot break it
    for (const seed of [-3.7, 1e305, SEED_MAX, 2.5]) expect(typeof singleShot(0.5, seed, 1)).toBe('boolean');
    expect(() => singleShot(1.5, 1, 1)).toThrow(RangeError);
    expect(() => singleShot(0.5, 1, -1)).toThrow(RangeError);
  });

  it('pressMeasure: outcome by the Born rule along the chosen axis, state collapses onto that end', () => {
    // certain outcomes
    expect(pressMeasure(ZERO, 'z', 1, 1)).toEqual({ next: { th: 0, ph: 0, g: 0 }, note: { label: '|0⟩', target: { th: 0, ph: 0, g: 0 } } });
    expect(pressMeasure({ th: PI, ph: 0, g: 1 }, 'z', 1, 1).note.label).toBe('|1⟩');
    expect(pressMeasure(PLUS, 'x', 5, 9).note.label).toBe('|+⟩');
    expect(pressMeasure({ th: PI / 2, ph: PI, g: 0 }, 'x', 5, 9).note.label).toBe('|−⟩');
    expect(pressMeasure({ th: PI / 2, ph: PI / 2, g: 0 }, 'y', 5, 9).note.label).toBe('|+i⟩');
    // 50/50 case: both outcomes occur, each collapses onto its own end, and the note belongs to that state
    const seen = new Set<string>();
    for (let k = 1; k <= 40; k++) {
      const { next, note } = pressMeasure(PLUS, 'z', 1, k);
      seen.add(note.label);
      expect(note.target).toBe(next);
      expect(next).toEqual(note.label === '|0⟩' ? { th: 0, ph: 0, g: 0 } : { th: PI, ph: 0, g: 0 });
    }
    expect([...seen].sort()).toEqual(['|0⟩', '|1⟩']);
    for (const b of BASES) expect(BASIS_LABELS[b]).toHaveLength(2);
  });
});

describe('topic 1 · the state on screen is the URL state (overlays never disagree with it)', () => {
  it('gates pressed back-to-back each act on the state the previous one committed', () => {
    // No animation frame runs between the presses: pressGate returns the committed state at once.
    const afterH = pressGate(ZERO, 'H', 0);
    expect(afterH.next).toEqual({ th: PI / 2, ph: 0, g: 0 });
    expect(afterH.overlay.progress).toBe(0); // its animation has not even started
    expect(pressGate(afterH.next, 'H', 0).next).toEqual(ZERO); // H, H → |0⟩
    expect(chain(['X', 'X'])).toEqual(ZERO);
    expect(chain(['H', 'Z'])).toEqual({ th: PI / 2, ph: PI, g: 0 }); // |−⟩
    expect(chain(['H', 'Z', 'H'])).toEqual({ th: PI, ph: 0, g: 0 }); // H, Z, H → |1⟩ (= X)
    expect(chain(['H', 'S', 'S', 'H'])).toEqual({ th: PI, ph: 0, g: 0 });
  });

  it('while its animation runs the arrow is on the way; at the end it is exactly the state vector', () => {
    const { next, overlay } = pressGate(ZERO, 'H', 0);
    expect(drawnVector(overlay, next)).toEqual([0, 0, 1]); // first paint: still at the start
    const half = drawnVector({ ...overlay, progress: 0.5 }, next);
    const want = rotateVec([0, 0, 1], [Math.SQRT1_2, 0, Math.SQRT1_2], PI / 2);
    half.forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 12));
    expect(drawnVector({ ...overlay, progress: 1 }, next)).toEqual(vecOf(next));
    expect(drawnTrail({ ...overlay, progress: 0.5 }, next)!.at(-1)).toEqual(half);
    expect(drawnTrail({ ...overlay, progress: 1 }, next)!.at(0)).toEqual([0, 0, 1]);
  });

  it('gate then preset / Reset / slider / measurement: the old rotation is dropped, the arrow is the new state', () => {
    // Task 4 ends with H, Z, H (arrow on the south pole); Task 5 starts with the preset "|+⟩, measure Z".
    let state: Angles = ZERO;
    let overlay = pressGate(state, 'H', 0).overlay;
    for (const id of ['H', 'Z', 'H'] as const) ({ next: state, overlay } = pressGate(state, id, 0));
    const finished = { ...overlay, progress: 1 };
    expect(liveOverlay(finished, state)).toBe(finished);
    expect(vecOf(state)[2]).toBeCloseTo(-1, 12);

    const plusPreset = viaUrl(preset('|+⟩, measure Z').state);
    for (const o of [finished, { ...overlay, progress: 0.4 }]) {
      expect(liveOverlay(o, plusPreset)).toBeNull();
      expect(drawnTrail(o, plusPreset)).toBeUndefined();
      expect(drawnVector(o, plusPreset)).toEqual(vecOf(plusPreset)); // also for a frame of the old animation
    }
    drawnVector(finished, plusPreset).forEach((v, k) => expect(v).toBeCloseTo([1, 0, 0][k]!, 9));

    // Reset (all defaults), a slider step, a drag, a measurement, a change of γ: all drop it
    for (const other of [ZERO, { ...state, th: degToRad(179.5) }, { ...state, ...anglesFromVec([0.1, 0.2, -0.97]) }, collapsedAngles('x', false), { ...state, g: 0.1 }]) {
      expect(liveOverlay(finished, other)).toBeNull();
      expect(drawnVector(finished, other)).toEqual(vecOf(other));
    }
    // the "this shot gave …" note follows the same rule
    const { next: collapsed, note } = pressMeasure(PLUS, 'z', 1, 1);
    expect(liveOverlay(note, collapsed)).toBe(note);
    expect(liveOverlay(note, plusPreset)).toBeNull();
    expect(liveOverlay(null, ZERO)).toBeNull();
    expect(sameAngles(ZERO, { th: 0, ph: 0, g: 0 })).toBe(true);
  });

  it('arcPoints: from the start along a circle about the axis to the rotated vector', () => {
    const start: Vec3 = [0.6, 0, 0.8];
    const axis: Vec3 = [0, 0, 1];
    for (const [angle, progress] of [[PI, 1], [PI, 0.3], [-PI / 2, 1], [PI / 4, 0.5], [2, 0]] as const) {
      const pts = arcPoints(start, axis, angle, progress);
      expect(pts.length).toBeGreaterThanOrEqual(2);
      expect(pts[0]).toEqual(rotateVec(start, axis, 0));
      const end = rotateVec(start, axis, angle * progress);
      pts.at(-1)!.forEach((v, k) => expect(v).toBeCloseTo(end[k]!, 12));
      for (const pt of pts) {
        expect(Math.hypot(...pt)).toBeCloseTo(1, 12);
        expect(dot(pt, axis)).toBeCloseTo(dot(start, axis), 12); // stays on the circle about the axis
      }
      // neighbouring points are at most 3° apart, so the drawn arc looks round
      for (let k = 1; k < pts.length; k++) expect(Math.acos(Math.min(1, dot(pts[k]!, pts[k - 1]!)))).toBeLessThanOrEqual(PI / 60 + 1e-9);
    }
    expect(arcPoints(start, axis, PI, 5).at(-1)).toEqual(arcPoints(start, axis, PI, 1).at(-1)); // progress is clamped
    expect(arcPoints(start, axis, PI, -1)).toEqual(arcPoints(start, axis, PI, 0));
  });
});

describe('topic 1 · URL state and sliders', () => {
  it('sanitize leaves legal states alone and is idempotent', () => {
    expect(sanitize(DEFAULTS)).toEqual(DEFAULTS);
    for (const p of presets) {
      const s = viaUrl(p.state);
      expect(sanitize({ ...DEFAULTS, ...s })).toEqual(s);
      for (const [k, v] of Object.entries(p.state)) {
        if (typeof v === 'number') expect(Math.abs((s as unknown as Record<string, number>)[k]! - v)).toBeLessThan(5e-10); // only the 10-digit rounding
        else expect((s as unknown as Record<string, unknown>)[k]).toBe(v);
      }
    }
    const rng = makeRng(3);
    for (let i = 0; i < 200; i++) {
      const wild = { th: (rng.next() - 0.5) * 20, ph: (rng.next() - 0.5) * 50, g: (rng.next() - 0.5) * 1e6, ang: (rng.next() - 0.5) * 20, basis: 'zxyq'[rng.int(4)]!, shots: rng.int(5) * 37, seed: (rng.next() - 0.5) * 1e11, anti: rng.next() < 0.5 };
      const once = sanitize(wild);
      expect(sanitize({ ...DEFAULTS, ...once })).toEqual(once);
    }
  });

  it('sanitize brings every hand-edited value into range', () => {
    const fix = (patch: Partial<typeof DEFAULTS>): ReturnType<typeof sanitize> => sanitize({ ...DEFAULTS, ...patch });
    expect(fix({ th: -1 }).th).toBe(0);
    expect(fix({ th: 10 }).th).toBe(PI);
    expect(fix({ th: 3.141592654 }).th).toBe(PI); // π written with 10 digits is a hair above π
    expect(fix({ ph: -PI / 2 }).ph).toBeCloseTo(1.5 * PI, 12); // −90° is the same direction as 270°
    expect(fix({ ph: 7 }).ph).toBeCloseTo(7 - 2 * PI, 12);
    expect(fix({ ph: 2 * PI }).ph).toBe(2 * PI); // the right end of the slider is allowed
    expect(fix({ g: -1e-9 }).g).toBe(0);
    expect(fix({ g: 100 }).g).toBeCloseTo(100 - 30 * PI, 9);
    expect(fix({ ang: 10 }).ang).toBe(PI);
    expect(fix({ ang: -10 }).ang).toBe(-PI);
    expect(fix({ ang: -1 }).ang).toBe(-1);
    for (const basis of ['q', 'X', '', 'zz']) expect(fix({ basis }).basis).toBe('z');
    for (const basis of BASES) expect(fix({ basis }).basis).toBe(basis);
    for (const shots of [0, -5, 2.5, 1e9, 1e12, 50, 99]) expect(fix({ shots }).shots).toBe(100);
    for (const shots of SHOT_OPTIONS) expect(fix({ shots }).shots).toBe(shots);
    expect(SHOT_OPTIONS).toContain(DEFAULTS.shots);
    expect(fix({ seed: -3.7 }).seed).toBe(0);
    expect(fix({ seed: 2.9 }).seed).toBe(2);
    expect(fix({ seed: 1e305 }).seed).toBe(SEED_MAX);
    expect(fix({ seed: 123456 }).seed).toBe(123456);
    // values that are not finite numbers (cannot come from decodeState, but the function is total)
    const broken = sanitize({ th: Number.NaN, ph: Number.POSITIVE_INFINITY, g: Number.NaN, ang: Number.NEGATIVE_INFINITY, basis: 'z', shots: Number.NaN, seed: Number.NaN, anti: false });
    expect(broken).toEqual(DEFAULTS);
  });

  it('a hostile link gives a state every formula of the widget accepts', () => {
    const s = sanitize(decodeState('#th=9&ph=-1&g=1e9&ang=-99&basis=w&shots=1e12&seed=-3.7&anti=1', DEFAULTS));
    expect(s).toMatchObject({ th: PI, ang: -PI, basis: 'z', shots: 100, seed: 0, anti: true });
    const probs = measureProbs(vecOf(s), s.basis);
    expect(probs[0] + probs[1]).toBeCloseTo(1, 12);
    expect(Number.isFinite(stdError(probs[0], s.shots))).toBe(true);
    const counts = runJob({ probs: [probs[0], probs[1]], shots: s.shots, seed: s.seed });
    expect(counts[0]! + counts[1]!).toBe(s.shots); // the divisor on screen is the number of samples drawn
    for (const shots of [0, -5, 2.5, 1e9]) {
      const t = sanitize(decodeState(`#shots=${shots}`, DEFAULTS));
      expect(runJob({ probs: [0.5, 0.5], shots: t.shots, seed: t.seed }).reduce((a, b) => a + b, 0)).toBe(t.shots);
    }
  });

  it('sampleKey: samples belong to (state on the sphere, basis, shots, seed) and to nothing else', () => {
    const base = sanitize({ ...DEFAULTS, th: 1, ph: 2 });
    const key = sampleKey(base);
    for (const change of [{ th: 1.5 }, { ph: 2.5 }, { basis: 'x' as const }, { shots: 1000 }, { seed: 2 }]) expect(sampleKey({ ...base, ...change }), JSON.stringify(change)).not.toBe(key);
    // γ, α and the "orthogonal state" tick change no measured probability: samples stay valid
    for (const same of [{ g: 1 }, { ang: 0.3 }, { anti: true }]) expect(sampleKey({ ...base, ...same }), JSON.stringify(same)).toBe(key);
    // every gate that moves the point, and every measurement that collapses it, invalidates them
    expect(sampleKey({ ...base, ...pressGate(base, 'H', 0).next })).not.toBe(key);
    expect(sampleKey({ ...base, ...collapsedAngles('z', true) })).not.toBe(key);
  });

  it('degree sliders stop exactly on the equator, the poles and the full turn', () => {
    expect(degToRad(90)).toBe(PI / 2);
    expect(degToRad(180)).toBe(PI);
    expect(degToRad(270)).toBe(1.5 * PI);
    expect(degToRad(360)).toBe(2 * PI);
    expect(degToRad(0)).toBe(0);
    expect(degToRad(-180)).toBe(-PI);
    expect(radToDeg(PI / 2)).toBe(90);
    expect(radToDeg(PI)).toBe(180);
    expect(radToDeg(2 * PI)).toBe(360);

    // every stop is a multiple of the step counted from the minimum, written with at most one decimal
    for (const sl of [THETA_SLIDER, PHASE_SLIDER, ALPHA_SLIDER]) {
      const all = stops(sl);
      expect(all[0]).toBe(sl.min);
      expect(all.at(-1)).toBe(sl.max); // the last stop IS the end of the range
      for (const d of all) {
        expect(Number(d.toFixed(1))).toBe(d);
        expect(Math.abs(radToDeg(degToRad(d)) - d)).toBeLessThan(1e-12);
      }
    }
    for (const d of [0, 90, 180]) expect(stops(THETA_SLIDER)).toContain(d);
    for (const d of [0, 90, 180, 270, 360]) expect(stops(PHASE_SLIDER)).toContain(d);
    for (const d of [-180, -90, -45, -22.5, 0, 22.5, 30, 45, 60, 90, 180]) expect(stops(ALPHA_SLIDER)).toContain(d);
    expect(stops(ALPHA_SLIDER)).toContain(radToDeg(DEFAULTS.ang)); // the default α is a stop

    // a slider value is a legal state as it is: range-checking does not move it
    for (const d of stops(THETA_SLIDER)) expect(sanitize({ ...DEFAULTS, th: degToRad(d) }).th).toBe(degToRad(d));
    for (const d of stops(PHASE_SLIDER)) {
      expect(sanitize({ ...DEFAULTS, ph: degToRad(d) }).ph).toBe(degToRad(d));
      expect(sanitize({ ...DEFAULTS, g: degToRad(d) }).g).toBe(degToRad(d));
    }
    for (const d of stops(ALPHA_SLIDER)) expect(sanitize({ ...DEFAULTS, ang: degToRad(d) }).ang).toBe(degToRad(d));
  });
});

/**
 * Every number and qualitative claim in zh.mdx / en.mdx (Predict, the five tasks, myths, self-check),
 * recomputed from the widget's own logic, following the tasks in order from the state the previous
 * one leaves. The on-screen formats are: P(0), P(1) with 4 decimals, bar values with 3 decimals.
 */
describe('topic 1 · what the page text promises', () => {
  const shown4 = (a: Angles): string => fx(probabilities(stateOf(a))[0]!, 4); // readout "P(0) = |c₀|²"
  const bars3 = (a: Angles, basis: 'z' | 'x' | 'y'): string[] => measureProbs(vecOf(a), basis).map((v) => fx(v, 3));

  it('Predict: on the equator the Z basis stays 50/50 for every φ; in X, P(+) goes from 100 % at φ = 0 to 0 % at φ = 180°', () => {
    const th = degToRad(90);
    for (const d of stops(PHASE_SLIDER)) {
      const a = { th, ph: degToRad(d), g: 0 };
      expect(measureProbs(vecOf(a), 'z')).toEqual([0.5, 0.5]);
      expect(shown4(a)).toBe('0.5000');
      expect(measureProbs(vecOf(a), 'x')[0]).toBeCloseTo((1 + Math.cos(degToRad(d))) / 2, 12);
    }
    expect(measureProbs(vecFromAngles(th, degToRad(0)), 'x')).toEqual([1, 0]);
    expect(measureProbs(vecFromAngles(th, degToRad(180)), 'x')).toEqual([0, 1]);
    // γ changes no probability in any basis
    for (const basis of BASES) for (const g of [0.4, 2, 5]) expect(measureProbs(vecOf(anglesFromState(blochState(1.1, 0.7, g))), basis)[0]).toBeCloseTo(measureProbs(vecFromAngles(1.1, 0.7), basis)[0], 12);
  });

  it('Task 1: θ from 0 to π takes P(0) smoothly from 1 to 0, exactly 0.5 on the equator; the orthogonal state is the opposite point', () => {
    const start = viaUrl({}); // the page as it loads
    expect(start).toMatchObject(ZERO);
    let last = 2;
    for (const d of stops(THETA_SLIDER)) {
      const a = { ...start, th: degToRad(d) };
      const p0 = probabilities(stateOf(a))[0]!;
      expect(p0).toBeLessThan(last); // strictly falling
      last = p0;
      // the opposite point of the sphere is the orthogonal state: zero overlap
      const r = vecOf(a);
      const opposite = anglesFromVec(neg(r));
      const [re, im] = inner(stateOf(a), blochState(opposite.th, opposite.ph));
      expect(Math.hypot(re, im)).toBeLessThan(1e-12);
      expect(dot(r, neg(r))).toBeCloseTo(-1, 12); // 180° apart: cos = −1
    }
    expect(shown4({ ...start, th: degToRad(0) })).toBe('1.0000');
    expect(shown4({ ...start, th: degToRad(90) })).toBe('0.5000');
    expect(shown4({ ...start, th: degToRad(180) })).toBe('0.0000');
    expect(vecFromAngles(degToRad(0), 0)[2]).toBe(1); // north pole |0⟩
    expect(vecFromAngles(degToRad(180), 0)[2]).toBe(-1); // south pole |1⟩
    // the neighbours of the equator stop are visibly not 0.5, so "exactly" is a statement about that stop
    expect(shown4({ ...start, th: degToRad(89.5) })).not.toBe('0.5000');
    expect(shown4({ ...start, th: degToRad(90.5) })).not.toBe('0.5000');
  });

  it('Task 2: preset |−⟩; dragging φ from π to 0 leaves Z at 0.5/0.5 and takes P(+) in X from 0 to 1 along (1+cos φ)/2', () => {
    const a = viaUrl(preset('|−⟩, measure X (relative phase)').state);
    expect(a.basis).toBe('x');
    expect(bars3(a, 'x')).toEqual(['0.000', '1.000']);
    expect(bars3(a, 'z')).toEqual(['0.500', '0.500']);
    expect(shown4(a)).toBe('0.5000');
    let last = -1;
    for (const d of stops(PHASE_SLIDER).filter((x) => x <= 180).reverse()) {
      const b = { ...a, ph: degToRad(d) };
      expect(bars3(b, 'z')).toEqual(['0.500', '0.500']);
      const pPlus = measureProbs(vecOf(b), 'x')[0];
      expect(pPlus).toBeGreaterThan(last); // strictly rising
      last = pPlus;
      expect(pPlus).toBeCloseTo((1 + Math.cos(degToRad(d))) / 2, 9);
    }
    expect(bars3({ ...a, ph: 0 }, 'x')).toEqual(['1.000', '0.000']);
  });

  it('Task 3: γ turns both amplitude needles by the same angle; the point and all probabilities stay', () => {
    const a = { ...viaUrl(preset('|−⟩, measure X (relative phase)').state), ph: 0 }; // where Task 2 ends
    const base = stateOf(a);
    for (const d of stops(PHASE_SLIDER)) {
      const g = degToRad(d);
      const s = stateOf({ ...a, g });
      for (let k = 0; k < 2; k++) {
        expect(Math.hypot(s.re[k]!, s.im[k]!)).toBeGreaterThan(0.7); // both needles exist
        expect(circDist(Math.atan2(s.im[k]!, s.re[k]!) - Math.atan2(base.im[k]!, base.re[k]!), g)).toBeLessThan(1e-9);
      }
      const turned: Angles = { ...a, g };
      expect(vecOf(turned)).toEqual(vecOf(a)); // the arrow is computed from θ, φ only
      const r = blochVector(s); // and the amplitudes agree
      vecOf(a).forEach((v, k) => expect(r[k]!).toBeCloseTo(v, 9));
      expect(probabilities(s)[0]!).toBeCloseTo(probabilities(base)[0]!, 12);
    }
  });

  it('Task 4: H, H returns to |0⟩; H, Z, H ends at |1⟩ although Z changed no Z-basis probability', () => {
    const start = viaUrl(preset('|0⟩').state);
    expect(start).toMatchObject(ZERO);
    expect(start.basis).toBe('z');
    const h = gateSpec('H', 0);
    h.axis.forEach((v, k) => expect(v).toBeCloseTo([1, 0, 1][k]! / Math.SQRT2, 12)); // the diagonal axis (x+z)/√2
    expect(h.angle).toBe(PI); // 180°
    expect(chain(['H', 'H'], start)).toEqual(ZERO);
    const afterH = chain(['H'], start);
    const afterHZ = chain(['H', 'Z'], start);
    expect(afterHZ.th).toBe(afterH.th);
    expect(circDist(afterHZ.ph, afterH.ph)).toBeCloseTo(PI, 12); // half a turn around the equator
    expect(bars3(afterH, 'z')).toEqual(bars3(afterHZ, 'z')); // Z basis sees no difference at that moment
    expect(bars3(afterHZ, 'z')).toEqual(['0.500', '0.500']);
    const end = chain(['H', 'Z', 'H'], start);
    expect(end).toEqual({ th: PI, ph: 0, g: 0 });
    expect(bars3(end, 'z')).toEqual(['0.000', '1.000']); // |1⟩ with certainty
  });

  it('Task 5: preset |+⟩ measured in Z; scatter about ±5 points at 100 shots, ±0.5 at 10000; same seed, same result', () => {
    const a = viaUrl(preset('|+⟩, measure Z').state);
    expect(a.basis).toBe('z');
    expect(a.shots).toBe(100); // the preset leaves the default shot count
    const probs = measureProbs(vecOf(a), a.basis);
    expect(bars3(a, 'z')).toEqual(['0.500', '0.500']);
    expect(fx(stdError(probs[0], 100) * 100, 2)).toBe('5.00'); // "standard error 5.00 percentage points"
    expect(fx(stdError(probs[0], 10000) * 100, 2)).toBe('0.50');
    expect(SHOT_OPTIONS).toContain(100);
    expect(SHOT_OPTIONS).toContain(10000);
    for (const shots of [100, 10000]) {
      const se = stdError(probs[0], shots);
      const devs = Array.from({ length: 40 }, (_, seed) => runJob({ probs: [probs[0], probs[1]], shots, seed })[0]! / shots - 0.5);
      const rms = Math.sqrt(devs.reduce((acc, d) => acc + d * d, 0) / devs.length);
      expect(rms).toBeGreaterThan(0.7 * se); // the typical deviation is about one standard error …
      expect(rms).toBeLessThan(1.3 * se);
      expect(Math.max(...devs.map(Math.abs))).toBeLessThan(3.5 * se); // … and never far beyond it
      expect(devs.some((d) => d > 0) && devs.some((d) => d < 0)).toBe(true); // on both sides of 50 %
      expect(runJob({ probs: [probs[0], probs[1]], shots, seed: 1 })).toEqual(runJob({ probs: [probs[0], probs[1]], shots, seed: 1 }));
      expect(runJob({ probs: [probs[0], probs[1]], shots, seed: 1 })).not.toEqual(runJob({ probs: [probs[0], probs[1]], shots, seed: 2 }));
    }
    expect(stdError(0.5, 100) / stdError(0.5, 10000)).toBeCloseTo(10, 12); // 100× the shots, 10× less scatter
  });

  it('the three hand-check cases of VERIFICATION.md §1 can be reproduced with the widget controls', () => {
    // 1-1: preset |0⟩, press H → amplitudes (0.7071, 0.7071), Bloch vector (1, 0, 0), P(0) = 0.5
    const start = viaUrl(preset('|0⟩').state);
    const h = pressGate(start, 'H', start.ang).next;
    const amp = stateOf(h);
    expect([fx(amp.re[0]!, 4), fx(amp.re[1]!, 4), fx(amp.im[0]!, 4), fx(amp.im[1]!, 4)]).toEqual(['0.7071', '0.7071', '0.0000', '0.0000']);
    expect(vecOf(h).map((v) => fx(v, 3))).toEqual(['1.000', '0.000', '0.000']);
    expect(shown4(h)).toBe('0.5000');
    // 1-2: preset |0⟩, α = 90° (the default, and a slider stop), press Rx → Bloch vector (0, −1, 0), φ = −π/2 ≡ 270°
    expect(radToDeg(start.ang)).toBe(90);
    const rx = pressGate(start, 'Rx', start.ang).next;
    expect(vecOf(rx).map((v) => fx(v, 3))).toEqual(['0.000', '-1.000', '0.000']);
    expect(rx.ph).toBeCloseTo(1.5 * PI, 12);
    expect(circDist(rx.ph, -PI / 2)).toBeLessThan(1e-12);
    // 1-3: θ = 90°, φ = 60° (both slider stops), X basis → P(0) = 0.5, P(+) = 0.75; standard error at 10000 shots = 0.00433
    expect(stops(THETA_SLIDER)).toContain(90);
    expect(stops(PHASE_SLIDER)).toContain(60);
    const c = { th: degToRad(90), ph: degToRad(60), g: 0 };
    expect(shown4(c)).toBe('0.5000');
    expect(bars3(c, 'x')).toEqual(['0.750', '0.250']);
    expect(measureProbs(vecOf(c), 'x')[0]).toBeCloseTo(0.75, 12);
    for (const [n, se] of [[100, '0.0433'], [1000, '0.0137'], [10000, '0.0043']] as const) {
      expect(SHOT_OPTIONS).toContain(n);
      expect(fx(stdError(0.75, n), 4)).toBe(se);
    }
    const se = stdError(0.75, 10000);
    expect(fx(se, 5)).toBe('0.00433');
    expect(fx(se * 100, 2)).toBe('0.43'); // percentage points
    expect(fx(2 * se, 4)).toBe('0.0087');
    expect([Math.round(10000 * (0.75 - 2 * se)), Math.round(10000 * (0.75 + 2 * se))]).toEqual([7413, 7587]);
  });

  it('Myths: orthogonal states are opposite points; states 90° apart overlap with probability 1/2', () => {
    const overlap = (a: State, b: State): number => {
      const [re, im] = inner(a, b);
      return re * re + im * im;
    };
    const zero = blochState(0, 0);
    const one = blochState(PI, 0);
    const plus = blochState(PI / 2, 0);
    const minus = blochState(PI / 2, PI);
    expect(overlap(zero, one)).toBeLessThan(1e-24);
    expect(overlap(plus, minus)).toBeLessThan(1e-24);
    expect(overlap(zero, plus)).toBeCloseTo(0.5, 12);
    expect(dot(blochVector(zero), blochVector(plus))).toBeCloseTo(0, 12); // 90° apart on the sphere
    expect(dot(blochVector(plus), blochVector(minus))).toBeCloseTo(-1, 12); // opposite points
    // the names used in the text are the points the widget labels: |+⟩ = (|0⟩+|1⟩)/√2 at +x, |+i⟩ at +y …
    const named: Array<[State, Vec3]> = [
      [fromAmplitudes([1, 1]), [1, 0, 0]], [fromAmplitudes([1, -1]), [-1, 0, 0]],
      [fromAmplitudes([1, 0], [0, 1]), [0, 1, 0]], [fromAmplitudes([1, 0], [0, -1]), [0, -1, 0]],
      [fromAmplitudes([1, 0]), [0, 0, 1]], [fromAmplitudes([0, 1]), [0, 0, -1]],
    ];
    for (const [s, want] of named) blochVector(s).forEach((v, k) => expect(v).toBeCloseTo(want[k]!, 12));
    expect(BASIS_LABELS).toEqual({ z: ['|0⟩', '|1⟩'], x: ['|+⟩', '|−⟩'], y: ['|+i⟩', '|−i⟩'] });
    expect(BASIS_AXIS).toEqual({ z: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] });
    // the relative phase decides the X and Y statistics (myth 2)
    expect(measureProbs(vecFromAngles(PI / 2, 0), 'x')[0]).toBeCloseTo(1, 12);
    expect(measureProbs(vecFromAngles(PI / 2, PI / 2), 'x')[0]).toBeCloseTo(0.5, 12);
    expect(measureProbs(vecFromAngles(PI / 2, PI / 2), 'y')[0]).toBeCloseTo(1, 12);
  });

  it('Self-check 1: (|0⟩−|1⟩)/√2 and (|1⟩−|0⟩)/√2 are the same point |−⟩, differing by the global phase π', () => {
    const a = anglesFromState(fromAmplitudes([1, -1]));
    const b = anglesFromState(fromAmplitudes([-1, 1]));
    expect(a.th).toBeCloseTo(PI / 2, 12);
    expect(a.ph).toBeCloseTo(PI, 12);
    expect(b.th).toBeCloseTo(a.th, 12);
    expect(b.ph).toBeCloseTo(a.ph, 12);
    expect(circDist(b.g, a.g)).toBeCloseTo(PI, 12);
    vecOf(a).forEach((v, k) => expect(v).toBeCloseTo([-1, 0, 0][k]!, 12));
    for (const basis of BASES) expect(measureProbs(vecOf(a), basis)[0]).toBeCloseTo(measureProbs(vecOf(b), basis)[0], 12);
  });

  it('Self-check 2: X separates |+⟩ (always +) from |+i⟩ (50/50), Y does the reverse; a − result is conclusive, a + result is not', () => {
    const plus = vecFromAngles(PI / 2, 0);
    const plusI = vecFromAngles(PI / 2, PI / 2);
    expect(measureProbs(plus, 'z')[0]).toBeCloseTo(0.5, 12);
    expect(measureProbs(plusI, 'z')[0]).toBeCloseTo(0.5, 12);
    expect(measureProbs(plus, 'x')[0]).toBeCloseTo(1, 12);
    expect(measureProbs(plus, 'x')[1]).toBeLessThan(1e-12); // |+⟩ never gives −: a − result proves |+i⟩
    expect(measureProbs(plusI, 'x')[0]).toBeCloseTo(0.5, 12); // but |+i⟩ gives + half of the time
    expect(measureProbs(plusI, 'y')[0]).toBeCloseTo(1, 12);
    expect(measureProbs(plus, 'y')[0]).toBeCloseTo(0.5, 12);
    expect(Math.acos(dot(plus, plusI))).toBeCloseTo(PI / 2, 12); // 90° apart
    expect((1 + dot(plus, plusI)) / 2).toBeCloseTo(0.5, 12); // overlap 1/2
  });

  it('Self-check 3: ±1 percentage point at p = 0.5 needs 2500 repetitions, ±0.1 point needs 250000', () => {
    expect(stdError(0.5, 2500)).toBeCloseTo(0.01, 15);
    expect(stdError(0.5, 250000)).toBeCloseTo(0.001, 15);
    expect(stdError(0.5, 2499)).toBeGreaterThan(0.01);
  });

  it('the page quotes preset names and the default state exactly as the widget has them', () => {
    const dir = import.meta.dirname;
    for (const lang of ['zh', 'en'] as const) {
      const text = readFileSync(join(dir, `${lang}.mdx`), 'utf8');
      const quote = (label: string): string => (lang === 'zh' ? `「${label}」` : `"${label}"`);
      for (const en of ['|0⟩', '|+⟩, measure Z', '|−⟩, measure X (relative phase)']) expect(text, `${lang}: preset ${en}`).toContain(quote(preset(en).label[lang]));
      expect(text).not.toMatch(/N = 1/); // shot counts are written "100 shots", never "N = 100"
      expect(text).toContain('2500');
    }
  });
});
