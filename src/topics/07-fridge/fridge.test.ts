import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { characteristicTemperature, photonEnergyRatio, thermalExcited, thermalPhotons } from '../../core';
import { sci } from '../../platform/ui/format';
import { decodeState, encodeState } from '../../platform/urlstate';
import {
  DEFAULTS,
  F_MAX_GHZ,
  F_MIN_GHZ,
  GHZ,
  HIGH_T_LIMIT_TEXT,
  HIGH_T_MAX_X,
  HIGH_T_RANGE_LABEL,
  LOG_STEP,
  LOW_T_LIMIT_TEXT,
  LOW_T_MIN_X,
  LOW_T_RANGE_LABEL,
  RELEASE_EVENTS,
  type ReleaseTarget,
  STAGES,
  T_MAX_K,
  T_MIN_K,
  UNDERFLOW_TEXT,
  approximations,
  clampState,
  createPressTracker,
  curvePoints,
  fmtFreq,
  fmtPhotons,
  fmtRelError,
  fmtSigned,
  fmtTemp,
  freqForPhotons,
  highTApprox,
  keyStep,
  logClip,
  lowTApprox,
  photonsEquation,
  regime,
  relError,
  sliderHome,
  sliderValue,
  snap3,
  stageAt,
  step3,
  tempForPhotons,
  thermalFrequency,
} from './logic';
import presets from './presets';
import { T } from './Widget';

// SI 2019 exact values (docs/physics.md §0.6), written out again so the tests are an independent route.
const H = 6.62607015e-34;
const KB = 1.380649e-23;
const direct = (fHz: number, tK: number): number => 1 / (Math.exp((H * fHz) / (KB * tK)) - 1);
const rel = (a: number, b: number): number => Math.abs(a - b) / Math.abs(b);

describe('topic 7 · golden cases', () => {
  it('5 GHz at 20 mK → n̄ ≈ 6.2e-6 (formula value 6.1559e-6)', () => {
    const n = thermalPhotons(5 * GHZ, 0.02);
    expect(rel(n, direct(5e9, 0.02))).toBeLessThan(1e-6);
    expect(n.toPrecision(5)).toBe('0.0000061559');
    expect(n.toPrecision(2)).toBe('0.0000062');
  });
  it('5 GHz at 4 K → n̄ ≈ 16.2 (formula value 16.174)', () => {
    const n = thermalPhotons(5 * GHZ, 4);
    expect(rel(n, direct(5e9, 4))).toBeLessThan(1e-6);
    expect(n.toPrecision(5)).toBe('16.174');
    expect(n.toPrecision(3)).toBe('16.2');
  });
  it('characteristic temperature of 5 GHz is 0.240 K, and x = T*/T', () => {
    expect(characteristicTemperature(5e9).toPrecision(3)).toBe('0.240');
    expect(rel(photonEnergyRatio(5e9, 0.02), characteristicTemperature(5e9) / 0.02)).toBeLessThan(1e-12);
  });
  it('six orders of magnitude between 4 K and 20 mK', () => {
    const ratio = thermalPhotons(5e9, 4) / thermalPhotons(5e9, 0.02);
    expect(Math.log10(ratio)).toBeGreaterThan(6);
    expect(Math.log10(ratio)).toBeLessThan(7);
  });
});

describe('topic 7 · approximations and their stated validity ranges', () => {
  it('low-T form e^{-x}: relative error is exactly e^{-x}, so < 1 % precisely when x > ln 100', () => {
    for (const x of [0.5, 1, 3, LOW_T_MIN_X, 5, 12, 40, 300]) {
      const exact = 1 / Math.expm1(x);
      expect(relError(lowTApprox(x), exact)).toBeCloseTo(Math.exp(-x), 12);
    }
    for (const x of [4.61, 4.7, 6, 12, 50]) expect(relError(lowTApprox(x), 1 / Math.expm1(x))).toBeLessThan(0.01);
    for (const x of [4.6, 4, 2, 0.5]) expect(relError(lowTApprox(x), 1 / Math.expm1(x))).toBeGreaterThan(0.01);
  });
  const highTError = (x: number): number => relError(highTApprox(x), 1 / Math.expm1(x));
  it('high-T form 1/x − 1/2: the 1 % boundary is the numerical root x = 0.319416…', () => {
    // Independent route: bisection on error(x) = 1 % (the error rises monotonically, checked below).
    let lo = 0.1;
    let hi = 1;
    expect(highTError(lo)).toBeLessThan(0.01);
    expect(highTError(hi)).toBeGreaterThan(0.01);
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (highTError(mid) < 0.01) lo = mid;
      else hi = mid;
    }
    expect(Math.abs(lo - HIGH_T_MAX_X)).toBeLessThan(1e-12);
    expect(HIGH_T_MAX_X.toPrecision(6)).toBe('0.319416');
    expect(highTError(HIGH_T_MAX_X - 1e-6)).toBeLessThan(0.01);
    expect(highTError(HIGH_T_MAX_X + 1e-6)).toBeGreaterThan(0.01);
    // monotonic, so "error < 1 %" is the same statement as "x < root"
    let prev = 0;
    for (let x = 0.01; x < 3; x += 0.001) {
      const e = highTError(x);
      expect(e).toBeGreaterThan(prev);
      prev = e;
    }
    for (let x = 1e-4; x < HIGH_T_MAX_X; x *= 1.07) expect(highTError(x)).toBeLessThan(0.01);
    // the numbers quoted in the text and in docs/physics.md §7
    expect((highTError(0.3) * 100).toFixed(2)).toBe('0.87');
    expect(highTError(0.35)).toBeGreaterThan(0.01);
  });
  it('the limits printed on screen are the true boundaries to 4 digits', () => {
    expect(LOW_T_MIN_X).toBe(Math.log(100));
    expect(LOW_T_MIN_X.toPrecision(4)).toBe(LOW_T_LIMIT_TEXT);
    expect(LOW_T_RANGE_LABEL).toBe('x > ln 100 ≈ 4.605');
    // 0.3194 is the root rounded DOWN, so "x < 0.3194" is a true statement about the error
    expect((Math.floor(HIGH_T_MAX_X * 1e4) / 1e4).toFixed(4)).toBe(HIGH_T_LIMIT_TEXT);
    expect(Number(HIGH_T_LIMIT_TEXT)).toBeLessThan(HIGH_T_MAX_X);
    expect(HIGH_T_RANGE_LABEL).toBe('x < 0.3194');
    expect(highTError(Number(HIGH_T_LIMIT_TEXT))).toBeLessThan(0.01);
  });
  it('a row is flagged valid exactly when its error is below 1 % (every slider value at 5 GHz and at 20 mK)', () => {
    const check = (fHz: number, tK: number): void => {
      const a = approximations(fHz, tK);
      if (!(a.exact > 0)) return;
      expect(a.highT.valid, `high-T at x = ${a.x}`).toBe(a.highT.relError < 0.01);
      expect(a.lowT.valid, `low-T at x = ${a.x}`).toBe(a.lowT.relError < 0.01);
      // the regime text agrees with the two flags
      expect(regime(a.x)).toBe(a.lowT.valid ? 'quantum' : a.highT.valid ? 'classical' : 'crossover');
      // and the printed error never reads "1.00%" (or more) beside "valid"
      if (a.highT.valid) expect(Number.parseFloat(fmtRelError(a.highT.relError).replace('<\u00a0', ''))).toBeLessThan(1);
      if (a.lowT.valid) expect(Number.parseFloat(fmtRelError(a.lowT.relError).replace('<\u00a0', ''))).toBeLessThan(1);
    };
    for (let t = T_MIN_K; t < T_MAX_K; t = step3(t, 1)) check(5 * GHZ, t);
    for (let f = F_MIN_GHZ; f < F_MAX_GHZ; f = step3(f, 1)) check(f * GHZ, 0.02);
    // the edge of the range: 0.30 < x < 0.3194 has an error below 1 % and is flagged valid
    const band = approximations(5e9, 0.774);
    expect(band.x.toPrecision(3)).toBe('0.310');
    expect(fmtRelError(band.highT.relError)).toBe('0.94%');
    expect(band.highT.valid).toBe(true);
    expect(regime(band.x)).toBe('classical');
    // one slider step on either side of the boundary (5 GHz: 752 mK ↔ 751 mK)
    const inside = approximations(5e9, 0.752);
    const outside = approximations(5e9, 0.751);
    expect(inside.highT.valid).toBe(true);
    expect(fmtRelError(inside.highT.relError)).toBe('0.998%');
    expect(outside.highT.valid).toBe(false);
    expect(fmtRelError(outside.highT.relError)).toBe('1.00%');
  });
  it('approximations() agrees with core and flags validity', () => {
    const cold = approximations(5e9, 0.02);
    expect(cold.exact).toBe(thermalPhotons(5e9, 0.02));
    expect(cold.x).toBe(photonEnergyRatio(5e9, 0.02));
    expect(cold.lowT.valid).toBe(true);
    expect(cold.highT.valid).toBe(false);
    expect(cold.lowT.relError).toBeLessThan(1e-5);
    expect(cold.highT.value).toBeLessThan(0); // the classical expression is not even positive here
    expect(cold.highT.value.toPrecision(5)).toBe('-0.41665');
    const warm = approximations(5e9, 4);
    expect(warm.highT.valid).toBe(true);
    expect(warm.lowT.valid).toBe(false);
    expect(warm.highT.value.toPrecision(5)).toBe('16.169');
    expect(warm.highT.relError).toBeLessThan(1e-3);
    expect(warm.lowT.value.toPrecision(4)).toBe('0.9418');
    const mid = approximations(5e9, 0.1);
    expect(mid.lowT.valid || mid.highT.valid).toBe(false);
  });
  it('relError is NaN when the exact value underflows', () => {
    expect(thermalPhotons(1e15, 1e-3)).toBe(0);
    expect(approximations(1e15, 1e-3).lowT.relError).toBeNaN();
  });
  it('regime boundaries match the validity limits', () => {
    expect(regime(12)).toBe('quantum');
    expect(regime(LOW_T_MIN_X)).toBe('crossover');
    expect(regime(1)).toBe('crossover');
    expect(regime(HIGH_T_MAX_X)).toBe('crossover');
    expect(regime(0.3194)).toBe('classical');
    expect(regime(0.001)).toBe('classical');
    expect(regime(photonEnergyRatio(5e9, 0.02))).toBe('quantum');
    expect(regime(photonEnergyRatio(5e9, 4))).toBe('classical');
    expect(regime(photonEnergyRatio(5e9, 0.1))).toBe('crossover');
  });
  it('the classical k_BT/hf always overestimates the exact occupation, by between 0 and 1/2 photon', () => {
    for (let lf = -1; lf <= 6; lf += 0.25)
      for (let lt = -3; lt <= 2.4; lt += 0.2) {
        const f = 10 ** lf * GHZ;
        const t = 10 ** lt;
        const classical = 1 / photonEnergyRatio(f, t);
        const n = thermalPhotons(f, t);
        expect(n).toBeLessThan(classical);
        expect(classical - n).toBeLessThanOrEqual(0.5);
      }
  });
});

describe('topic 7 · inverse relations used in the tasks', () => {
  it('n̄ = 1 for 5 GHz at T = hf/(k_B ln 2) = 0.346 K', () => {
    const t = tempForPhotons(5e9, 1);
    expect(rel(t, (H * 5e9) / (KB * Math.LN2))).toBeLessThan(1e-12);
    expect(t.toPrecision(3)).toBe('0.346');
    expect(thermalPhotons(5e9, t)).toBeCloseTo(1, 10);
    expect(Math.abs(thermalPhotons(5e9, 0.346) - 1)).toBeLessThan(2e-3); // what the slider shows
    // Task 2: the two slider settings around n̄ = 1, as displayed
    expect((t * 1000).toFixed(1)).toBe('346.2');
    expect(photonsEquation(thermalPhotons(5e9, 0.346))).toBe('n̄ = 0.999');
    expect(photonsEquation(thermalPhotons(5e9, 0.347))).toBe('n̄ = 1');
    expect(thermalPhotons(5e9, 0.347).toFixed(3)).toBe('1.003');
    expect(sci(photonEnergyRatio(5e9, 0.346))).toBe('0.694');
    expect(Math.LN2.toFixed(3)).toBe('0.693');
    expect(regime(photonEnergyRatio(5e9, 0.346))).toBe('crossover');
    expect(regime(photonEnergyRatio(5e9, 0.347))).toBe('crossover');
  });
  it('n̄ = 1 % at 20 mK for f = k_B T ln 101 / h ≈ 1.92 GHz', () => {
    const f = freqForPhotons(0.02, 0.01);
    expect(rel(f, (KB * 0.02 * Math.log(101)) / H)).toBeLessThan(1e-12);
    expect((f / GHZ).toPrecision(3)).toBe('1.92');
    expect(thermalPhotons(f, 0.02)).toBeCloseTo(0.01, 12);
    expect(thermalPhotons(1.92 * GHZ, 0.02)).toBeGreaterThan(0.0099);
    expect(thermalPhotons(1.92 * GHZ, 0.02)).toBeLessThan(0.0102);
    // Task 3: the two slider settings around 1 %, as displayed
    expect((f / GHZ).toPrecision(4)).toBe('1.923');
    expect(Math.log(101).toFixed(3)).toBe('4.615');
    expect(fmtPhotons(thermalPhotons(1.93 * GHZ, 0.02))).toBe('0.00984');
    expect(fmtPhotons(thermalPhotons(1.92 * GHZ, 0.02))).toBe('0.0101');
    expect(sci(photonEnergyRatio(1.92 * GHZ, 0.02))).toBe('4.61');
    expect(fmtPhotons(thermalPhotons(1 * GHZ, 0.02))).toBe('0.0998');
    expect((thermalPhotons(1e9, 0.02) / thermalPhotons(5e9, 0.02)).toPrecision(2)).toBe('1.6e+4');
    // at 1.92 GHz the low-T form is inside its range, and its error is not printed as "1.00%"
    const a = approximations(1.92 * GHZ, 0.02);
    expect(a.lowT.valid).toBe(true);
    expect(regime(a.x)).toBe('quantum');
    expect(fmtRelError(a.lowT.relError)).toBe('0.998%');
  });
  it('tempForPhotons and freqForPhotons invert thermalPhotons', () => {
    for (const n of [1e-9, 1e-3, 0.5, 1, 20, 3000]) {
      expect(rel(thermalPhotons(7.3e9, tempForPhotons(7.3e9, n)), n)).toBeLessThan(1e-9);
      expect(rel(thermalPhotons(freqForPhotons(0.05, n), 0.05), n)).toBeLessThan(1e-9);
    }
  });
  it('k_B T / h: 20 mK ↔ 0.417 GHz, and it is the frequency whose T* equals T', () => {
    expect((thermalFrequency(0.02) / GHZ).toPrecision(3)).toBe('0.417');
    expect((thermalFrequency(4) / GHZ).toPrecision(3)).toBe('83.3');
    expect(rel(characteristicTemperature(thermalFrequency(1.7)), 1.7)).toBeLessThan(1e-12);
  });
});

describe('topic 7 · numbers quoted in zh.mdx / en.mdx', () => {
  const n5 = (t: number): string => thermalPhotons(5e9, t).toPrecision(3);
  it('5 GHz at each example stage temperature', () => {
    expect(STAGES.map((s) => s.tK)).toEqual([300, 35, 2.85, 0.882, 0.082, 0.006]);
    expect(n5(300)).toBe('1.25e+3');
    expect(n5(35)).toBe('145');
    expect(n5(2.85)).toBe('11.4');
    expect(n5(0.882)).toBe('3.20');
    expect(n5(0.082)).toBe('0.0566');
    expect(n5(0.006)).toBe('4.28e-18');
  });
  it('presets and self-check values', () => {
    expect(thermalPhotons(1e9, 0.1).toPrecision(3)).toBe('1.62');
    expect(thermalPhotons(1e9, 0.02).toPrecision(2)).toBe('0.10');
    expect(thermalPhotons(3e14, 300).toPrecision(2)).toBe('1.4e-21');
    expect(photonEnergyRatio(3e14, 300).toPrecision(2)).toBe('48');
    expect(photonEnergyRatio(5e9, 0.02).toPrecision(3)).toBe('12.0');
    expect(photonEnergyRatio(5e9, 4).toPrecision(2)).toBe('0.060');
    expect(photonEnergyRatio(5e9, 300).toPrecision(2)).toBe('0.00080');
    expect(thermalPhotons(6e9, 0.05).toPrecision(2)).toBe('0.0032');
    expect(photonEnergyRatio(6e9, 0.05).toPrecision(3)).toBe('5.76');
    // Self-check 3: T < hf / (k_B ln 1001) = 34.7 mK; 35 mK is already above 10⁻³
    expect(tempForPhotons(5e9, 1e-3).toPrecision(3)).toBe('0.0347');
    expect(Math.log(1001).toFixed(2)).toBe('6.91');
    expect((240 / 6.91).toFixed(1)).toBe('34.7');
    expect(fmtPhotons(thermalPhotons(5e9, 0.0347))).toBe('9.93×10⁻⁴');
    expect(fmtPhotons(thermalPhotons(5e9, 0.035))).toBe('0.00105');
    expect(thermalPhotons(5e9, 0.0347)).toBeLessThan(1e-3);
    expect(thermalPhotons(5e9, 0.035)).toBeGreaterThan(1e-3);
    // Self-check 2: scaling f and T together changes nothing
    expect(fmtPhotons(thermalPhotons(50e9, 0.2))).toBe(fmtPhotons(thermalPhotons(5e9, 0.02)));
    // Self-check 1
    expect((characteristicTemperature(6e9) * 1000).toFixed(0)).toBe('288');
    expect(Math.exp(-5.76).toPrecision(2)).toBe('0.0032');
    // Predict: 4 K is 75 times colder than 300 K; k_BT is 17 times hf
    expect(300 / 4).toBe(75);
    expect((1 / photonEnergyRatio(5e9, 4)).toFixed(0)).toBe('17');
    expect((thermalPhotons(5e9, 0.02) * 1e6).toFixed(0)).toBe('6');
    // Task 5: frequency ratio
    expect(3e14 / 5e9).toBe(60000);
  });
  it('on-screen strings quoted in the tasks (shared formatters)', () => {
    // Task 1: the six stages at 5 GHz
    expect(STAGES.map((s) => fmtPhotons(thermalPhotons(5e9, s.tK)))).toEqual(['1250', '145', '11.4', '3.2', '0.0566', '4.28×10⁻¹⁸']);
    expect(fmtTemp(characteristicTemperature(5e9))).toBe('240 mK');
    // Task 4 at 4 K
    const warm = approximations(5e9, 4);
    expect(sci(warm.x)).toBe('0.06');
    expect(fmtPhotons(warm.exact)).toBe('16.2');
    expect(fmtSigned(warm.highT.value)).toBe('16.2');
    expect(fmtRelError(warm.highT.relError)).toBe('0.03%');
    expect(fmtPhotons(warm.lowT.value)).toBe('0.942');
    expect(fmtRelError(warm.lowT.relError)).toBe('94.18%');
    // Task 4 at 20 mK
    const cold = approximations(5e9, 0.02);
    expect(sci(cold.x)).toBe('12');
    expect(photonsEquation(cold.exact)).toBe('n̄ = 6.16×10⁻⁶');
    expect(fmtPhotons(cold.lowT.value)).toBe('6.16×10⁻⁶');
    expect(fmtRelError(cold.lowT.relError)).toBe('<\u00a00.01%');
    expect(fmtSigned(cold.highT.value)).toBe('−0.417');
    expect(sci(1 / cold.x)).toBe('0.0833');
    expect((1 / cold.x / cold.exact).toPrecision(3)).toBe('1.35e+4');
    expect(sci(cold.exact * 1e6)).toBe('6.16'); // "≈ 6.16 per million"
    // Task 5
    expect(sci(photonEnergyRatio(5e9, 300))).toBe('8.00×10⁻⁴');
    expect(fmtPhotons(thermalPhotons(5e9, 300))).toBe('1250');
    expect(sci(photonEnergyRatio(3e14, 300))).toBe('48');
    expect(fmtPhotons(thermalPhotons(3e14, 300))).toBe('1.44×10⁻²¹');
    // constants line in the math details
    expect((characteristicTemperature(1e9) * 1000).toFixed(1)).toBe('48.0');
  });
  it('two-level population: ≈ n̄ when cold, → 1/2 when hot, and always P_e = n̄/(1 + 2n̄)', () => {
    expect(thermalExcited(5e9, 0.02).toPrecision(3)).toBe('0.00000616');
    expect(thermalExcited(5e9, 4).toPrecision(3)).toBe('0.485');
    expect(thermalExcited(5e9, 300)).toBeLessThan(0.5);
    for (const t of [0.01, 0.1, 1, 30]) {
      const n = thermalPhotons(5e9, t);
      expect(rel(thermalExcited(5e9, t), n / (1 + 2 * n))).toBeLessThan(1e-12);
    }
  });
});

describe('topic 7 · helpers', () => {
  it('stage list is ordered warm → cold and inside the slider range', () => {
    for (let i = 1; i < STAGES.length; i++) expect(STAGES[i]!.tK).toBeLessThan(STAGES[i - 1]!.tK);
    for (const s of STAGES) {
      expect(s.tK).toBeGreaterThanOrEqual(T_MIN_K);
      expect(s.tK).toBeLessThanOrEqual(T_MAX_K);
      expect(snap3(s.tK, T_MIN_K, T_MAX_K)).toBe(s.tK);
    }
    expect(STAGES.filter((s) => s.fromSource).map((s) => s.id)).toEqual(['50k', '4k', 'still', 'cp', 'mxc']);
  });
  it('stageAt finds a stage only at its example temperature', () => {
    expect(stageAt(2.85)?.id).toBe('4k');
    expect(stageAt(0.006)?.id).toBe('mxc');
    expect(stageAt(4)).toBeUndefined();
    expect(stageAt(0.02)).toBeUndefined();
  });
  it('stage names that look like temperatures are quoted and say "stage"', () => {
    const named = STAGES.filter((s) => /\d/.test(s.name.en + s.name.zh + s.short.en + s.short.zh));
    expect(named.map((s) => s.id)).toEqual(['50k', '4k']);
    for (const s of named) {
      expect(s.name.en).toMatch(/^"\d+ K" stage$/);
      expect(s.short.en).toMatch(/^"\d+ K" stage$/);
      expect(s.name.zh).toMatch(/^「\d+ K」級$/);
      expect(s.short.zh).toMatch(/^「\d+ K」級$/);
      // and the name is NOT the example temperature shown beside it
      expect(s.name.en).not.toContain(fmtTemp(s.tK));
    }
    expect(fmtTemp(STAGES[1]!.tK)).toBe('35 K');
    expect(fmtTemp(STAGES[2]!.tK)).toBe('2.85 K');
  });
  it('snap3 clamps and keeps three significant digits', () => {
    expect(snap3(10 ** 0.7, F_MIN_GHZ, F_MAX_GHZ)).toBe(5.01);
    expect(snap3(1e9, F_MIN_GHZ, F_MAX_GHZ)).toBe(F_MAX_GHZ);
    expect(snap3(1e-9, T_MIN_K, T_MAX_K)).toBe(T_MIN_K);
    expect(snap3(0.0200049, T_MIN_K, T_MAX_K)).toBe(0.02);
  });
  it('formats frequency and temperature with sensible units', () => {
    expect(fmtFreq(5)).toBe('5 GHz');
    expect(fmtFreq(0.5)).toBe('500 MHz');
    expect(fmtFreq(1.92)).toBe('1.92 GHz');
    expect(fmtFreq(300000)).toBe('300 THz');
    expect(fmtTemp(0.02)).toBe('20 mK');
    expect(fmtTemp(0.346)).toBe('346 mK');
    expect(fmtTemp(2.85)).toBe('2.85 K');
    expect(fmtTemp(300)).toBe('300 K');
  });
  it('logClip and curvePoints: the plotted curve is the core formula in log–log form', () => {
    expect(logClip(100, -12)).toBeCloseTo(2, 12);
    expect(logClip(1e-20, -12)).toBe(-12);
    expect(logClip(0, -12)).toBe(-12);
    const pts = curvePoints(5e9, -12, 80);
    expect(pts).toHaveLength(81);
    expect(pts[0]![0]).toBeCloseTo(-3, 12);
    expect(pts[80]![0]).toBeCloseTo(Math.log10(300), 12);
    for (const [lt, ln] of pts) {
      expect(ln).toBeCloseTo(logClip(direct(5e9, 10 ** lt), -12), 9);
      expect(ln).toBeGreaterThanOrEqual(-12);
    }
    for (let i = 1; i < pts.length; i++) expect(pts[i]![1]).toBeGreaterThanOrEqual(pts[i - 1]![1]); // monotonic in T
  });
  it('preset states use the widget keys, survive the URL round trip and need no clamping', () => {
    expect(DEFAULTS).toEqual({ f: 5, T: 0.02 });
    expect(clampState(DEFAULTS)).toEqual(DEFAULTS);
    for (const p of presets) {
      expect(Object.keys(p.state).every((k) => k in DEFAULTS)).toBe(true);
      const back = decodeState(encodeState(p.state, DEFAULTS), DEFAULTS);
      expect(back).toEqual({ ...DEFAULTS, ...p.state });
      expect(clampState(back)).toEqual(back);
    }
    for (const s of STAGES) expect(clampState({ f: 5, T: s.tK }).T).toBe(s.tK);
  });
  it('fmtPhotons / photonsEquation: an underflowed value reads "< 10⁻³⁰⁰", never "= <"', () => {
    expect(thermalPhotons(20e9, 1e-3)).toBe(0); // x ≈ 960 > 709.78
    expect(fmtPhotons(0)).toBe(UNDERFLOW_TEXT);
    expect(photonsEquation(0)).toBe('n̄ < 10⁻³⁰⁰');
    expect(photonsEquation(thermalPhotons(20e9, 1e-3))).not.toContain('=');
    expect(photonsEquation(6.1559e-6)).toBe('n̄ = 6.16×10⁻⁶');
    expect(fmtPhotons(1249.7)).toBe('1250');
    // the bound is true: the last non-zero value is far below 10⁻³⁰⁰
    expect(1 / Math.expm1(709.7)).toBeGreaterThan(0);
    expect(1 / Math.expm1(709.7)).toBeLessThan(1e-300);
    expect(1 / Math.expm1(709.8)).toBe(0);
  });
  it('fmtSigned uses a real minus sign', () => {
    expect(fmtSigned(-0.41665)).toBe('−0.417');
    expect(fmtSigned(16.169)).toBe('16.2');
  });
  it('fmtRelError: two decimals, more just below 1 %, a factor above 1000 %', () => {
    expect(fmtRelError(Number.NaN)).toBe('—');
    expect(fmtRelError(6e-6)).toBe('<\u00a00.01%');
    expect(fmtRelError(0.000309)).toBe('0.03%');
    expect(fmtRelError(0.00937)).toBe('0.94%');
    expect(fmtRelError(0.00994)).toBe('0.99%');
    expect(fmtRelError(0.009978)).toBe('0.998%');
    expect(fmtRelError(0.0099996)).toBe('0.99996%');
    expect(fmtRelError(0.01)).toBe('1.00%');
    expect(fmtRelError(0.010004)).toBe('1.00%');
    expect(fmtRelError(0.941773)).toBe('94.18%');
    expect(fmtRelError(9.5)).toBe('950.00%');
    expect(fmtRelError(67684.7)).toBe('67700\u00a0×'); // the high-T form at 5 GHz, 20 mK: off by 67700 times the true value
    expect(fmtRelError(approximations(5e9, 0.02).highT.relError)).toBe('67700\u00a0×');
    expect(fmtRelError(1e6)).toBe('1.00×10⁶\u00a0×');
    for (let e = 1e-4; e < 0.01; e *= 1.003) expect(fmtRelError(e).startsWith('1.')).toBe(false);
  });
});

describe('topic 7 · URL state and the log sliders', () => {
  it('clampState: bad values fall back to the defaults, the rest is clamped and rounded to 3 digits', () => {
    expect(clampState({ f: 5, T: 0.02 })).toEqual({ f: 5, T: 0.02 });
    expect(clampState({ f: 0, T: -4 })).toEqual(DEFAULTS);
    expect(clampState({ f: Number.NaN, T: Number.POSITIVE_INFINITY })).toEqual(DEFAULTS);
    expect(clampState({ f: 1e12, T: 1e9 })).toEqual({ f: F_MAX_GHZ, T: T_MAX_K });
    expect(clampState({ f: 1e-9, T: 1e-9 })).toEqual({ f: F_MIN_GHZ, T: T_MIN_K });
    expect(clampState({ f: 5.123456, T: 0.0199987 })).toEqual({ f: 5.12, T: 0.02 });
    expect(clampState({ f: 0.09996, T: 299.9 })).toEqual({ f: 0.1, T: 300 });
    // whatever a hand-edited link carries, the result is a displayable value inside both ranges
    for (const raw of ['#f=1e400&T=abc', '#f=-1&T=0', '#f=7.77777&T=3e-4', '#T=1e5', '#f=&T=', '#zzz=1']) {
      const c = clampState(decodeState(raw, DEFAULTS));
      expect(c.f).toBeGreaterThanOrEqual(F_MIN_GHZ);
      expect(c.f).toBeLessThanOrEqual(F_MAX_GHZ);
      expect(c.T).toBeGreaterThanOrEqual(T_MIN_K);
      expect(c.T).toBeLessThanOrEqual(T_MAX_K);
      expect(snap3(c.f, F_MIN_GHZ, F_MAX_GHZ)).toBe(c.f);
      expect(snap3(c.T, T_MIN_K, T_MAX_K)).toBe(c.T);
      expect(thermalPhotons(c.f * GHZ, c.T)).toBeGreaterThanOrEqual(0);
    }
    expect(clampState(decodeState('#f=7.77777&T=3e-4', DEFAULTS))).toEqual({ f: 7.78, T: 0.001 });
  });

  /** Every 3-digit value of a range, in order. */
  const allValues = (lo: number, hi: number): number[] => {
    const out = [lo];
    while (out[out.length - 1]! < hi) out.push(step3(out[out.length - 1]!, 1));
    return out;
  };
  const RANGES = [
    { name: 'frequency', lo: F_MIN_GHZ, hi: F_MAX_GHZ, count: 6301 },
    { name: 'temperature', lo: T_MIN_K, hi: T_MAX_K, count: 4701 },
  ] as const;

  it('step3 walks the 3-significant-digit values one at a time, in both directions', () => {
    expect(step3(0.02, 1)).toBe(0.0201);
    expect(step3(0.02, -1)).toBe(0.0199);
    expect(step3(1, -1)).toBe(0.999); // not 0.99: below a power of ten the grid is ten times finer
    expect(step3(1, 1)).toBe(1.01);
    expect(step3(9.99, 1)).toBe(10);
    expect(step3(10, -1)).toBe(9.99);
    expect(step3(999000, 1)).toBe(1e6);
    expect(step3(0.001, 1)).toBe(0.00101);
    expect(step3(4.35, 1)).toBe(4.36);
    for (const r of RANGES) {
      const vs = allValues(r.lo, r.hi);
      expect(vs).toHaveLength(r.count);
      expect(vs[vs.length - 1]).toBe(r.hi);
      for (let i = 0; i < vs.length; i++) {
        const v = vs[i]!;
        expect(snap3(v, r.lo, r.hi)).toBe(v); // a displayable value, exactly
        expect(Number(v.toPrecision(3))).toBe(v);
        if (i > 0) expect(step3(v, -1)).toBe(vs[i - 1]);
      }
    }
  });

  it('keyStep: every arrow press changes the value, except at the two ends of the range', () => {
    expect(keyStep('ArrowRight', 0.02, T_MIN_K, T_MAX_K)).toBe(0.0201);
    expect(keyStep('ArrowUp', 0.02, T_MIN_K, T_MAX_K)).toBe(0.0201);
    expect(keyStep('ArrowLeft', 0.02, T_MIN_K, T_MAX_K)).toBe(0.0199);
    expect(keyStep('ArrowDown', 0.02, T_MIN_K, T_MAX_K)).toBe(0.0199);
    for (const key of ['PageUp', 'PageDown', 'Home', 'End', 'Tab', 'a', ' ', 'Enter']) expect(keyStep(key, 0.02, T_MIN_K, T_MAX_K)).toBeNull();
    for (const r of RANGES) {
      for (const v of allValues(r.lo, r.hi)) {
        const up = keyStep('ArrowRight', v, r.lo, r.hi)!;
        const down = keyStep('ArrowLeft', v, r.lo, r.hi)!;
        if (v < r.hi) expect(up).toBeGreaterThan(v);
        else expect(up).toBe(r.hi);
        if (v > r.lo) expect(down).toBeLessThan(v);
        else expect(down).toBe(r.lo);
        expect(snap3(up, r.lo, r.hi)).toBe(up);
        expect(snap3(down, r.lo, r.hi)).toBe(down);
      }
    }
  });

  it('keyStep reaches the values the tasks ask for, from the state the task starts in', () => {
    const walk = (from: number, key: string, to: number, lo: number, hi: number): number => {
      let v = from;
      let presses = 0;
      while (v !== to && presses < 10000) {
        v = keyStep(key, v, lo, hi)!;
        presses++;
      }
      expect(v).toBe(to);
      return presses;
    };
    // Task 2: from the 6 mK stage up to 346 mK and 347 mK
    walk(0.006, 'ArrowRight', 0.346, T_MIN_K, T_MAX_K);
    expect(keyStep('ArrowRight', 0.346, T_MIN_K, T_MAX_K)).toBe(0.347);
    // Task 3: from 5 GHz down to 1.93, 1.92 and 1 GHz
    expect(walk(5, 'ArrowLeft', 1.93, F_MIN_GHZ, F_MAX_GHZ)).toBe(307);
    expect(keyStep('ArrowLeft', 1.93, F_MIN_GHZ, F_MAX_GHZ)).toBe(1.92);
    walk(1.92, 'ArrowLeft', 1, F_MIN_GHZ, F_MAX_GHZ);
    // Self-check 3: 35 mK → 34.7 mK
    walk(0.035, 'ArrowLeft', 0.0347, T_MIN_K, T_MAX_K);
  });

  /** The positions a range input with step LOG_STEP can take, as an index from its minimum. */
  const gridIndex = (pos: number, lo: number): number => Math.round((pos - Math.log10(lo)) / LOG_STEP);

  it('sliderHome: where the browser puts the thumb (nearest step, never beyond the last one)', () => {
    expect(sliderHome(0.02, T_MIN_K, T_MAX_K)).toBeCloseTo(-1.699, 9);
    expect(sliderHome(T_MIN_K, T_MIN_K, T_MAX_K)).toBeCloseTo(-3, 12);
    expect(sliderHome(T_MAX_K, T_MIN_K, T_MAX_K)).toBeCloseTo(2.477, 9); // log10(300) = 2.47712 is not on the grid
    expect(sliderHome(F_MAX_GHZ, F_MIN_GHZ, F_MAX_GHZ)).toBeCloseTo(6, 9);
    expect(sliderHome(5, F_MIN_GHZ, F_MAX_GHZ)).toBeCloseTo(0.699, 9);
    // a range whose top lies more than half a step above the last grid position: the thumb stops at that position
    expect(sliderHome(3.999, 1, 3.999)).toBeCloseTo(0.601, 9); // log10(3.999) = 0.60195 would round to 0.602 > max
    expect(sliderHome(0.5, 1, 3.999)).toBeCloseTo(0, 12); // below the range: the first position
    for (const r of RANGES)
      for (const v of allValues(r.lo, r.hi)) {
        const home = sliderHome(v, r.lo, r.hi);
        expect(home).toBeGreaterThanOrEqual(Math.log10(r.lo) - 1e-9);
        expect(home).toBeLessThanOrEqual(Math.log10(r.hi) + 1e-9);
        expect(Math.abs(home - Math.log10(v))).toBeLessThanOrEqual(LOG_STEP / 2 + 1e-9 + (v === r.hi ? LOG_STEP : 0));
      }
  });

  it('sliderValue: a thumb that moved one step always changes the value, in the direction of the move', () => {
    // at the default 20 mK one step up or down rounds back to 20 mK
    expect(snap3(10 ** -1.698, T_MIN_K, T_MAX_K)).toBe(0.02);
    expect(snap3(10 ** -1.7, T_MIN_K, T_MAX_K)).toBe(0.02);
    expect(sliderValue(-1.698, 0.02, T_MIN_K, T_MAX_K)).toBe(0.0201);
    expect(sliderValue(-1.7, 0.02, T_MIN_K, T_MAX_K)).toBe(0.0199);
    expect(sliderValue(-1.699, 0.02, T_MIN_K, T_MAX_K)).toBe(0.02); // the thumb did not move
    // while a pointer drags the thumb the value is plain rounding (no nudge, so a slow drag cannot flicker)
    expect(sliderValue(-1.698, 0.02, T_MIN_K, T_MAX_K, true)).toBe(0.02);
    expect(sliderValue(-1.7, 0.02, T_MIN_K, T_MAX_K, true)).toBe(0.02);
    expect(sliderValue(-1.69, 0.02, T_MIN_K, T_MAX_K, true)).toBe(0.0204);
    for (const r of RANGES) {
      const last = gridIndex(sliderHome(r.hi, r.lo, r.hi), r.lo);
      let wouldBeStuckUp = 0;
      let wouldBeStuckDown = 0;
      for (const v of allValues(r.lo, r.hi)) {
        const home = sliderHome(v, r.lo, r.hi);
        const k = gridIndex(home, r.lo);
        if (k < last) {
          const pos = Math.log10(r.lo) + (k + 1) * LOG_STEP;
          if (snap3(10 ** pos, r.lo, r.hi) === v) wouldBeStuckUp++;
          expect(sliderValue(pos, v, r.lo, r.hi), `${r.name} ${v} up`).toBeGreaterThan(v);
        }
        if (k > 0) {
          const pos = Math.log10(r.lo) + (k - 1) * LOG_STEP;
          if (snap3(10 ** pos, r.lo, r.hi) === v) wouldBeStuckDown++;
          expect(sliderValue(pos, v, r.lo, r.hi), `${r.name} ${v} down`).toBeLessThan(v);
        }
      }
      // rounding alone (the old rule) left hundreds of values stuck: the test really exercises the fix
      expect(wouldBeStuckUp).toBeGreaterThan(500);
      expect(wouldBeStuckDown).toBeGreaterThan(500);
    }
  });

  it('sliderValue: dragging far gives 10^position rounded to 3 digits, clamped to the range', () => {
    expect(sliderValue(0.7, 5, F_MIN_GHZ, F_MAX_GHZ)).toBe(5.01);
    expect(sliderValue(Math.log10(1.92), 5, F_MIN_GHZ, F_MAX_GHZ)).toBe(1.92);
    expect(sliderValue(6, 5, F_MIN_GHZ, F_MAX_GHZ)).toBe(F_MAX_GHZ);
    expect(sliderValue(-1, 5, F_MIN_GHZ, F_MAX_GHZ)).toBe(F_MIN_GHZ);
    expect(sliderValue(2.477, 0.02, T_MIN_K, T_MAX_K)).toBe(T_MAX_K);
    expect(sliderValue(2.477, T_MAX_K, T_MIN_K, T_MAX_K)).toBe(T_MAX_K); // already at the end: stays
    expect(sliderValue(-3, T_MIN_K, T_MIN_K, T_MAX_K)).toBe(T_MIN_K);
    expect(sliderValue(9, 0.02, T_MIN_K, T_MAX_K)).toBe(T_MAX_K);
    for (const r of RANGES) {
      const last = gridIndex(sliderHome(r.hi, r.lo, r.hi), r.lo);
      for (let k = 0; k <= last; k += 7) {
        const pos = Math.log10(r.lo) + k * LOG_STEP;
        const v = sliderValue(pos, DEFAULTS.f, r.lo, r.hi, true);
        expect(v).toBe(snap3(10 ** pos, r.lo, r.hi));
        expect(v).toBeGreaterThanOrEqual(r.lo);
        expect(v).toBeLessThanOrEqual(r.hi);
        // not dragging: the same value, unless the position rounds back to the value on screen
        const stepped = sliderValue(pos, DEFAULTS.f, r.lo, r.hi);
        if (v !== DEFAULTS.f) expect(stepped).toBe(v);
      }
    }
  });
});

describe('topic 7 · a slider press leaves no listener behind on the window', () => {
  /**
   * A stand-in for `window`: a real EventTarget (so adding the same listener twice, removing and
   * dispatching behave as in a browser) that also keeps count of the listeners currently attached.
   */
  function fakeWindow(): ReleaseTarget & { live(type?: string): number; fire(type: string): void; added: number; removed: number } {
    const real = new EventTarget();
    const live = new Map<string, Set<() => void>>();
    const of = (type: string): Set<() => void> => live.get(type) ?? live.set(type, new Set()).get(type)!;
    const w = {
      added: 0,
      removed: 0,
      addEventListener(type: string, listener: () => void): void {
        w.added++;
        of(type).add(listener);
        real.addEventListener(type, listener);
      },
      removeEventListener(type: string, listener: () => void): void {
        w.removed++;
        of(type).delete(listener);
        real.removeEventListener(type, listener);
      },
      live: (type?: string): number => (type ? of(type).size : [...live.values()].reduce((n, set) => n + set.size, 0)),
      fire: (type: string): void => void real.dispatchEvent(new Event(type)),
    };
    return w;
  }

  it('the two release events are pointerup and pointercancel', () => {
    expect([...RELEASE_EVENTS]).toEqual(['pointerup', 'pointercancel']);
  });

  it('25 presses ended by pointerup, then 25 ended by pointercancel: nothing is left, nothing piles up', () => {
    for (const [end, other] of [['pointerup', 'pointercancel'], ['pointercancel', 'pointerup']] as const) {
      const w = fakeWindow();
      const t = createPressTracker(() => w);
      expect(w.live()).toBe(0);
      expect(t.isDown()).toBe(false);
      for (let i = 0; i < 25; i++) {
        t.press();
        expect(t.isDown()).toBe(true);
        expect([w.live('pointerup'), w.live('pointercancel')]).toEqual([1, 1]);
        w.fire(end);
        expect(t.isDown()).toBe(false);
        expect([w.live(end), w.live(other)]).toEqual([0, 0]); // the one that did not fire is removed as well
      }
      expect(w.added).toBe(50);
      expect(w.removed).toBe(50);
    }
  });

  it('a press that ends by blur, by a key or by unmount (release() called directly) also removes both', () => {
    const w = fakeWindow();
    const t = createPressTracker(() => w);
    t.press();
    t.release();
    expect(t.isDown()).toBe(false);
    expect(w.live()).toBe(0);
    // a pointerup that arrives afterwards finds no listener and changes nothing
    t.press();
    t.release();
    t.press();
    expect(w.live()).toBe(2);
    w.fire('pointerup');
    w.fire('pointerup');
    w.fire('pointercancel');
    expect(t.isDown()).toBe(false);
    expect(w.live()).toBe(0);
    expect(w.added).toBe(w.removed);
  });

  it('two pointer-downs without a release in between do not add a second pair', () => {
    const w = fakeWindow();
    const t = createPressTracker(() => w);
    t.press();
    t.press();
    t.press();
    expect(w.added).toBe(2);
    expect(w.live()).toBe(2);
    w.fire('pointercancel');
    expect(w.live()).toBe(0);
    expect(t.isDown()).toBe(false);
  });

  it('release() without a press, and creating a tracker, never touch the window (none exists at build time)', () => {
    let lookups = 0;
    const w = fakeWindow();
    const t = createPressTracker(() => {
      lookups++;
      return w;
    });
    expect(lookups).toBe(0);
    t.release(); // blur, a key press or unmount with no pointer down
    t.release();
    expect(t.isDown()).toBe(false);
    expect(lookups).toBe(0);
    expect(w.removed).toBe(0);
    const none = createPressTracker(() => {
      throw new Error('no window');
    });
    expect(() => none.release()).not.toThrow();
    expect(none.isDown()).toBe(false);
  });

  it('two sliders keep separate listeners; releasing one leaves the other pressed until its own release', () => {
    const w = fakeWindow();
    const a = createPressTracker(() => w);
    const b = createPressTracker(() => w);
    a.press();
    b.press();
    expect(w.live()).toBe(4);
    a.release(); // e.g. slider a lost focus
    expect([a.isDown(), b.isDown()]).toEqual([false, true]);
    expect(w.live()).toBe(2);
    w.fire('pointerup');
    expect(b.isDown()).toBe(false);
    expect(w.live()).toBe(0);
  });

  it('the widget uses the tracker for every window listener of the slider, and releases on unmount', () => {
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    expect(widget).not.toMatch(/window\.addEventListener|once: true|dragging\.current/);
    expect(widget).toContain('tracker.current = createPressTracker(() => window);');
    expect(widget).toContain('useEffect(() => press.release, [press]);'); // the effect's clean-up is release()
    expect(widget).toContain('onPointerDown={press.press}');
    expect(widget).toContain('onBlur={press.release}');
    expect(widget).toMatch(/onKeyDown=\{\(e\) => \{\s*press\.release\(\);/);
    expect(widget).toContain('lo, hi, press.isDown()))}');
  });
});

describe('topic 7 · the text quotes what the widget shows (zh.mdx and en.mdx)', () => {
  const dir = import.meta.dirname;
  const zh = readFileSync(join(dir, 'zh.mdx'), 'utf8');
  const en = readFileSync(join(dir, 'en.mdx'), 'utf8');
  const widget = readFileSync(join(dir, 'Widget.tsx'), 'utf8');
  /** "4.28×10⁻¹⁸" as it is written in the MDX: "4.28\times10^{-18}". */
  const tex = (s: string): string => {
    const sup = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    return s.replace(/×10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/, (_, e: string) => `\\times10^{${[...e].map((c) => (c === '⁻' ? '-' : String(sup.indexOf(c)))).join('')}}`);
  };
  const n5 = (tK: number): string => tex(fmtPhotons(thermalPhotons(5e9, tK)));

  it('tex() helper', () => {
    expect(tex('4.28×10⁻¹⁸')).toBe('4.28\\times10^{-18}');
    expect(tex('0.0566')).toBe('0.0566');
  });
  it('the computed numbers of the tasks and self-checks appear in both languages', () => {
    const quoted = [
      // Task 1
      ...STAGES.map((s) => n5(s.tK)),
      ...STAGES.map((s) => fmtTemp(s.tK)),
      `=${fmtTemp(characteristicTemperature(5e9)).replace(' mK', '$ mK')}`,
      // Task 2
      `\\bar n=${fmtPhotons(thermalPhotons(5e9, 0.346))}$`,
      `\\bar n=${fmtPhotons(thermalPhotons(5e9, 0.347))}$`,
      thermalPhotons(5e9, 0.347).toFixed(3),
      `\\approx${(tempForPhotons(5e9, 1) * 1000).toFixed(1)}$ mK`,
      // Task 3
      `\\bar n=${fmtPhotons(thermalPhotons(1.93e9, 0.02))}$`,
      `\\bar n=${fmtPhotons(thermalPhotons(1.92e9, 0.02))}$`,
      `x=${sci(photonEnergyRatio(1.92e9, 0.02))}$`,
      `\\ln101\\approx${Math.log(101).toFixed(3)}$`,
      `f\\approx${(freqForPhotons(0.02, 0.01) / GHZ).toPrecision(4)}$ GHz`,
      `\\bar n=${fmtPhotons(thermalPhotons(1e9, 0.02))}$`,
      // Task 4
      `x=${sci(photonEnergyRatio(5e9, 4))}$`,
      fmtRelError(approximations(5e9, 4).highT.relError),
      fmtPhotons(approximations(5e9, 4).lowT.value),
      fmtRelError(approximations(5e9, 4).lowT.relError),
      `x=${sci(photonEnergyRatio(5e9, 0.02))}$`,
      tex(fmtPhotons(approximations(5e9, 0.02).lowT.value)),
      fmtSigned(approximations(5e9, 0.02).highT.value),
      `k_BT/hf=${sci(1 / photonEnergyRatio(5e9, 0.02))}$`,
      // Task 5
      `x=${tex(sci(photonEnergyRatio(5e9, 300)))}$`,
      `x=${sci(photonEnergyRatio(3e14, 300))}$`,
      `\\bar n=${tex(fmtPhotons(thermalPhotons(3e14, 300)))}$`,
      // Self-checks
      `x=288/50=${photonEnergyRatio(6e9, 0.05).toPrecision(3)}$`,
      `\\ln100\\approx${LOW_T_LIMIT_TEXT}$`,
      `\\ln1001\\approx${Math.log(1001).toFixed(2)}$`,
      `\\approx${(tempForPhotons(5e9, 1e-3) * 1000).toFixed(1)}$ mK`,
      tex(fmtPhotons(thermalPhotons(5e9, 0.0347))),
      fmtPhotons(thermalPhotons(5e9, 0.035)),
      // Math details: the two validity limits and the error at 0.3
      `x<${HIGH_T_LIMIT_TEXT}$`,
      '0.87%',
      `\\approx${(characteristicTemperature(1e9) * 1000).toFixed(1)}$ mK/GHz`,
    ];
    for (const q of quoted) {
      expect(zh, `zh.mdx should contain ${q}`).toContain(q);
      expect(en, `en.mdx should contain ${q}`).toContain(q);
    }
  });
  it('the headline sentences carry the computed values, as whole phrases', () => {
    // Each phrase is built from the core value; [phrase, how often it occurs].
    const n = (tK: number): number => thermalPhotons(5e9, tK);
    const n4K = n(4).toFixed(0);
    const kTOverHf = (1 / photonEnergyRatio(5e9, 4)).toFixed(0);
    const perMillion = (n(0.02) * 1e6).toFixed(0);
    const factor3 = thermalPhotons(1e9, 0.02) / n(0.02); // Task 3: 1 GHz against 5 GHz
    const factor4 = 1 / photonEnergyRatio(5e9, 0.02) / n(0.02); // Task 4: classical against full
    const factor5 = 3e14 / 5e9; // Task 5: frequencies
    const comma = (v: number, sig: number): string => Number(v.toPrecision(sig)).toLocaleString('en-US');
    const wan = (v: number, sig: number): string => `${Number((v / 1e4).toPrecision(sig))} 萬倍`;
    const v = STAGES.map((s) => n5(s.tK));
    const at = STAGES.map((s) => fmtTemp(s.tK));
    expect([n4K, kTOverHf, perMillion, factor5]).toEqual(['16', '17', '6', 60000]);
    const zhPhrases: ReadonlyArray<readonly [string, number]> = [
      [`大約 **${n4K} 個**`, 1],
      [`的 ${kTOverHf} 倍`, 1],
      [`百萬分之 ${perMillion}，`, 1],
      [`約是 5 GHz 時的 ${wan(factor3, 2)}`, 1],
      [`高估了約 ${wan(factor4, 3)}`, 1],
      [`高估約 ${wan(factor4, 3)}`, 1],
      ['低了六萬倍', 1],
      ['古典公式永遠高估', 1],
      ['古典值永遠高估', 1],
      [`${v[0]}（室溫，${at[0]}）→ ${v[1]}（「50 K」級，${at[1]}）→ ${v[2]}（「4 K」級，${at[2]}）→ ${v[3]}（Still，${at[3]}）→ ${v[4]}（冷板，${at[4]}）→ $${v[5]}$（混合室，${at[5]}）`, 1],
    ];
    const enPhrases: ReadonlyArray<readonly [string, number]> = [
      [`About **${n4K}**`, 1],
      [`is ${kTOverHf} times`, 1],
      [`to ${perMillion} per million`, 1],
      [`about ${comma(factor3, 2)} times the value at 5 GHz`, 1],
      [`by a factor of about ${comma(factor4, 3)}`, 2],
      [`${comma(factor5, 1)} times lower in frequency`, 1],
      ['the classical formula always overestimates', 1],
      ['the classical value always overestimates', 1],
      [`${v[0]} (room temperature, ${at[0]}) → ${v[1]} ("50 K" stage, ${at[1]}) → ${v[2]} ("4 K" stage, ${at[2]}) → ${v[3]} (still, ${at[3]}) → ${v[4]} (cold plate, ${at[4]}) → $${v[5]}$ (mixing chamber, ${at[5]})`, 1],
    ];
    for (const [text, phrases, name] of [[zh, zhPhrases, 'zh.mdx'], [en, enPhrases, 'en.mdx']] as const)
      for (const [phrase, count] of phrases) expect(text.split(phrase).length - 1, `${name}: ${phrase}`).toBe(count);
  });
  it('cited facts: the transition temperature has a source, and residual excitation is not put down to one cause', () => {
    for (const text of [zh, en]) {
      expect(text).toMatch(/1\.2 K[^\n]*Cochran (與|and) Mapother 1958/);
      expect(text).toContain('https://doi.org/10.1103/PhysRev.111.132)');
      expect(text).toContain('hot quasiparticle');
    }
    expect(zh).not.toContain('教科書數值');
    expect(en).not.toContain('textbook value');
    expect(zh).not.toContain('有效溫度，取決於沿訊號線傳下來的熱輻射');
    expect(en).not.toContain('is set by thermal radiation coming down the signal lines');
  });
  it('zh gives the English of each technical term where it first appears', () => {
    const page = `${zh.slice(0, zh.indexOf('<Widget'))}${T.zh.fridge}${T.zh.caption}${zh.slice(zh.indexOf('<Tasks>'))}`;
    for (const [term, english] of [['電磁模態', 'mode'], ['稀釋冷凍機', 'dilution refrigerator'], ['冷板', 'cold plate'], ['混合室', 'mixing chamber'], ['衰減器', 'attenuator'], ['諧振子', 'harmonic oscillator']] as const)
      expect(page.slice(page.indexOf(term)), term).toMatch(new RegExp(`^${term}（${english}）`));
  });
  it('task 2 says how to watch the marker: the slider keeps the arrow keys while the chart is on screen', () => {
    expect(zh).toContain('放開滑桿後直接捲到下方的圖，再按 ← →。');
    expect(en).toContain('let go of the slider, scroll down to the chart and press ← →.');
  });
  it('the old rounding slips are gone', () => {
    for (const text of [zh, en]) {
      expect(text).not.toContain('approx35$ mK');
      expect(text).not.toContain('approx4.62');
      expect(text).not.toContain('0.3$ 時相對誤差小於');
      expect(text).not.toContain('le0.3');
      expect(text).not.toMatch(/x>4\.61\b/);
    }
  });
  it('stage names are never written as bare temperatures', () => {
    // every "50 K" on the page is inside quotation marks (it is a name; the stage sits at 35 K)
    for (const text of [zh, widget]) expect(text.replace(/「50 K」/g, '').replace(/"50 K"/g, '')).not.toMatch(/50 K/);
    expect(en.replace(/"50 K"/g, '')).not.toMatch(/50 K/);
    // "4 K" also names a real temperature (the preset "5 GHz at 4 K"), so only the stage is checked
    for (const text of [zh, en, widget]) {
      expect(text).not.toMatch(/(?<!["「])4 K(?!["」]) ?(級|stage)/);
      expect(text).toMatch(/35 K/);
      expect(text).toMatch(/2\.85 K/);
    }
    // the sentence that says so, in both languages, on the page and under the schematic
    expect(zh).toContain('是慣用的名稱，不是溫度');
    expect(en).toContain('customary names, not temperatures');
    expect(widget).toContain('慣用的名稱，不是它們的溫度');
    expect(widget).toContain('customary names of those two stages, not their temperatures');
  });
  it('presets named in the tasks exist with exactly that label', () => {
    for (const p of presets) {
      if (p.state.T === 0.1) continue; // the 1 GHz preset is not used by a task
      expect(zh, p.label.zh).toContain(`「${p.label.zh}」`);
      expect(en, p.label.en).toContain(`"${p.label.en}"`);
    }
  });
});
