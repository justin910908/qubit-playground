/**
 * Pure logic of the fridge widget (unit-tested in fridge.test.ts). Physics: docs/physics.md §7 and §0.6.
 * Everything here uses the frequency f in Hz and Planck's constant h (never ħω); x = hf / k_B T.
 */
import { BOLTZMANN_K, PLANCK_H, photonEnergyRatio, thermalPhotons } from '../../core';
import { pct, sci } from '../../platform/ui/format';

export const GHZ = 1e9;
/** Slider ranges. Frequency is stored in GHz, temperature in K. */
export const F_MIN_GHZ = 0.1;
export const F_MAX_GHZ = 1e6;
export const T_MIN_K = 1e-3;
export const T_MAX_K = 300;

/** URL state of the widget. f: frequency in GHz; T: temperature in K. */
export const DEFAULTS = { f: 5, T: 0.02 };

export interface Stage {
  readonly id: string;
  /**
   * Name of the stage. "50 K" and "4 K" are customary NAMES of the two warmest cold stages, not their
   * temperatures, so they are always written in quotation marks and followed by the word "stage".
   */
  readonly name: { readonly zh: string; readonly en: string };
  /** Short name for the buttons (same quoting rule). */
  readonly short: { readonly zh: string; readonly en: string };
  /** Example temperature in K. */
  readonly tK: number;
  /** True when tK is a measured value read from Table 1 of Krinner et al. (2019). */
  readonly fromSource: boolean;
}

/**
 * Stages of a generic dilution refrigerator. The five cold-stage temperatures are the measured values
 * of ONE published machine (S. Krinner et al., EPJ Quantum Technology 6, 2 (2019), Table 1, empty
 * refrigerator): example values, different on every machine. Room temperature is a round nominal 300 K.
 */
export const STAGES: readonly Stage[] = [
  { id: 'rt', name: { zh: '室溫法蘭', en: 'Room-temp. flange' }, short: { zh: '室溫', en: 'Room temperature' }, tK: 300, fromSource: false },
  { id: '50k', name: { zh: '「50 K」級', en: '"50 K" stage' }, short: { zh: '「50 K」級', en: '"50 K" stage' }, tK: 35, fromSource: true },
  { id: '4k', name: { zh: '「4 K」級', en: '"4 K" stage' }, short: { zh: '「4 K」級', en: '"4 K" stage' }, tK: 2.85, fromSource: true },
  { id: 'still', name: { zh: '蒸餾室 Still', en: 'Still' }, short: { zh: 'Still', en: 'Still' }, tK: 0.882, fromSource: true },
  { id: 'cp', name: { zh: '冷板 CP', en: 'Cold plate (CP)' }, short: { zh: 'CP', en: 'CP' }, tK: 0.082, fromSource: true },
  { id: 'mxc', name: { zh: '混合室 MXC', en: 'Mixing chamber (MXC)' }, short: { zh: 'MXC', en: 'MXC' }, tK: 0.006, fromSource: true },
];

/** The stage whose example temperature equals tK (after slider rounding), if any. */
export function stageAt(tK: number): Stage | undefined {
  return STAGES.find((s) => Math.abs(tK / s.tK - 1) < 1e-6);
}

/** Clamp to [lo, hi] and round to 3 significant digits: the value shown is exactly the value used. */
export function snap3(v: number, lo: number, hi: number): number {
  return Number(Math.min(hi, Math.max(lo, v)).toPrecision(3));
}

/**
 * The URL can carry any number (a link can be edited by hand): a value that is not a positive finite
 * number falls back to the default, anything else is clamped to the slider range and rounded to the
 * 3 significant digits the widget displays.
 */
export function clampState(s: { readonly f: number; readonly T: number }): { f: number; T: number } {
  const one = (v: number, lo: number, hi: number, fallback: number): number => (Number.isFinite(v) && v > 0 ? snap3(v, lo, hi) : fallback);
  return { f: one(s.f, F_MIN_GHZ, F_MAX_GHZ, DEFAULTS.f), T: one(s.T, T_MIN_K, T_MAX_K, DEFAULTS.T) };
}

// ───────── log sliders ─────────
/** Step of both sliders, in decades (0.001 decade ≈ 0.23 %). */
export const LOG_STEP = 0.001;

/** The neighbouring 3-significant-digit number above (dir = 1) or below (dir = −1) a positive v. */
export function step3(v: number, dir: 1 | -1): number {
  const [mantissa, exponent] = v.toExponential(2).split('e');
  let digits = Math.round(Number(mantissa) * 100) + dir; // 100…999, then one up or down
  let exp = Number(exponent) - 2;
  if (digits < 100) {
    // one below 1.00×10^e is 9.99×10^(e−1)
    digits = 999;
    exp -= 1;
  }
  return Number(`${digits}e${exp}`);
}

/**
 * Keyboard stepping on a log slider: → / ↑ go to the next 3-digit value, ← / ↓ to the previous one,
 * so every press changes the displayed number (except at the ends of the range) and every 3-digit
 * value can be reached. Returns null for a key the slider does not handle itself.
 */
export function keyStep(key: string, cur: number, lo: number, hi: number): number | null {
  const dir = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 0;
  if (dir === 0) return null;
  return Math.min(hi, Math.max(lo, step3(cur, dir)));
}

/** Where a range input with min = log10(lo), max = log10(hi) and step LOG_STEP puts its thumb for the value v. */
export function sliderHome(v: number, lo: number, hi: number): number {
  const min = Math.log10(lo);
  const last = Math.floor((Math.log10(hi) - min) / LOG_STEP + 1e-9); // the last step that is still ≤ max
  const k = Math.min(last, Math.max(0, Math.round((Math.log10(v) - min) / LOG_STEP)));
  return min + k * LOG_STEP;
}

/**
 * New value when the thumb of a log slider arrives at `logPos` while the widget shows `cur`.
 * Normally that is 10^logPos rounded to 3 digits, and while a pointer drags the thumb (`dragging`)
 * it is always that. Where the 3-digit values lie further apart than one slider step (mantissa below
 * about 2.3), a small move rounds back to `cur` and the browser would put the thumb back where it
 * was. For a move that is not a drag (an assistive tool stepping the slider, a key the browser
 * handles itself) the value then goes to the neighbouring 3-digit value in the direction of the move,
 * so such a step always changes the value.
 */
export function sliderValue(logPos: number, cur: number, lo: number, hi: number, dragging = false): number {
  const target = snap3(10 ** logPos, lo, hi);
  if (target !== cur || dragging) return target;
  const moved = logPos - sliderHome(cur, lo, hi);
  if (!(Math.abs(moved) > LOG_STEP / 2)) return cur; // the thumb is where it was
  return Math.min(hi, Math.max(lo, step3(cur, moved > 0 ? 1 : -1)));
}

// ───────── is a pointer holding the slider? ─────────
/** The part of `window` a press needs. */
export interface ReleaseTarget {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** The events that end a press, wherever the pointer is by then. */
export const RELEASE_EVENTS = ['pointerup', 'pointercancel'] as const;

export interface PressTracker {
  /** A pointer went down on the slider. */
  press(): void;
  /** The press is over: pointer released or cancelled, focus lost, a key pressed, slider removed from the page. */
  release(): void;
  /** Is a pointer holding the slider right now? */
  isDown(): boolean;
}

/**
 * Remembers whether a pointer is holding a slider. press() starts listening on the target (the window)
 * for the end of the press. release() removes every one of those listeners, whichever way the press
 * ended, so none is left behind and none piles up over many presses; at most one listener per release
 * event exists at any time. The target is looked up only when it is needed: there is no window while
 * the page is rendered at build time.
 */
export function createPressTracker(target: () => ReleaseTarget): PressTracker {
  let down = false;
  let listening = false;
  const release = (): void => {
    down = false;
    if (!listening) return;
    listening = false;
    for (const type of RELEASE_EVENTS) target().removeEventListener(type, release);
  };
  const press = (): void => {
    down = true;
    if (listening) return;
    listening = true;
    for (const type of RELEASE_EVENTS) target().addEventListener(type, release);
  };
  return { press, release, isDown: () => down };
}

// ───────── approximations ─────────
/**
 * Where each approximation is within 1 % of the full formula (docs/physics.md §7).
 * Low T: the relative error of e^{−x} is exactly e^{−x}, so it is below 1 % for x > ln 100 = 4.60517….
 * High T: the relative error of 1/x − 1/2 grows with x and reaches 1 % at x = 0.319416… (found
 * numerically; the constant is that root, pinned by a bisection in fridge.test.ts).
 */
export const LOW_T_MIN_X = Math.log(100);
export const HIGH_T_MAX_X = 0.319416092815156;
/** The same limits to 4 digits, as printed on screen (0.3194 is rounded down, so "x < 0.3194" stays true). */
export const LOW_T_LIMIT_TEXT = '4.605';
export const HIGH_T_LIMIT_TEXT = '0.3194';
export const LOW_T_RANGE_LABEL = `x > ln 100 ≈ ${LOW_T_LIMIT_TEXT}`;
export const HIGH_T_RANGE_LABEL = `x < ${HIGH_T_LIMIT_TEXT}`;

export type Regime = 'quantum' | 'crossover' | 'classical';

/** Regime by x = hf / k_B T, using the same limits as the approximations. */
export function regime(x: number): Regime {
  if (x > LOW_T_MIN_X) return 'quantum';
  if (x < HIGH_T_MAX_X) return 'classical';
  return 'crossover';
}

/** Low-temperature (Boltzmann-factor) approximation n̄ ≈ e^{−x}; within 1 % for x > ln 100. */
export function lowTApprox(x: number): number {
  return Math.exp(-x);
}

/** High-temperature approximation n̄ ≈ 1/x − 1/2 (= k_B T / hf − 1/2); within 1 % for x < 0.3194. */
export function highTApprox(x: number): number {
  return 1 / x - 0.5;
}

/** |approx − exact| / exact; NaN when the exact value underflowed to 0. */
export function relError(approx: number, exact: number): number {
  return exact > 0 ? Math.abs(approx - exact) / exact : Number.NaN;
}

export interface ApproxRow {
  readonly value: number;
  readonly relError: number;
  /** Inside the stated validity range (error < 1 %). */
  readonly valid: boolean;
}

/** Exact value and both approximations with their relative errors at one (f, T) point. */
export function approximations(fHz: number, tK: number): { x: number; exact: number; lowT: ApproxRow; highT: ApproxRow } {
  const x = photonEnergyRatio(fHz, tK);
  const exact = thermalPhotons(fHz, tK);
  const lo = lowTApprox(x);
  const hi = highTApprox(x);
  return {
    x,
    exact,
    lowT: { value: lo, relError: relError(lo, exact), valid: x > LOW_T_MIN_X },
    highT: { value: hi, relError: relError(hi, exact), valid: x < HIGH_T_MAX_X },
  };
}

/** Temperature (K) at which a mode of frequency fHz holds n̄ thermal photons: T = hf / (k_B ln(1 + 1/n̄)). */
export function tempForPhotons(fHz: number, nbar: number): number {
  return (PLANCK_H * fHz) / (BOLTZMANN_K * Math.log1p(1 / nbar));
}

/** Frequency (Hz) at which a mode at temperature tK holds n̄ thermal photons: f = k_B T ln(1 + 1/n̄) / h. */
export function freqForPhotons(tK: number, nbar: number): number {
  return (BOLTZMANN_K * tK * Math.log1p(1 / nbar)) / PLANCK_H;
}

/** Thermal energy expressed as a frequency, k_B T / h, in Hz (an energy written as E/h). */
export function thermalFrequency(tK: number): number {
  return (BOLTZMANN_K * tK) / PLANCK_H;
}

/** log10 of a photon number, clipped at `floor` (also when the value underflowed to 0). */
export function logClip(n: number, floor: number): number {
  return n > 0 ? Math.max(floor, Math.log10(n)) : floor;
}

/** Chart curve: points (log10 T, log10 n̄) from T_MIN_K to T_MAX_K, n̄ clipped at 10^floor. */
export function curvePoints(fHz: number, floor: number, samples = 160): Array<readonly [number, number]> {
  const a = Math.log10(T_MIN_K);
  const b = Math.log10(T_MAX_K);
  return Array.from({ length: samples + 1 }, (_, i) => {
    const lt = a + ((b - a) * i) / samples;
    return [lt, logClip(thermalPhotons(fHz, 10 ** lt), floor)] as const;
  });
}

/** Smallest photon number the widget prints; thermalPhotons() returns exactly 0 once e^x overflows (x > 709.78, n̄ < 10⁻³⁰⁸). */
export const UNDERFLOW_TEXT = '< 10⁻³⁰⁰';

/** A photon number or population as text: 3 significant digits, or "< 10⁻³⁰⁰" when it underflowed to 0. */
export function fmtPhotons(n: number): string {
  return n > 0 ? sci(n) : UNDERFLOW_TEXT;
}

/** The same with its symbol: "n̄ = 6.16×10⁻⁶", or "n̄ < 10⁻³⁰⁰" (never "= <"). */
export function photonsEquation(n: number, symbol = 'n̄'): string {
  return n > 0 ? `${symbol} = ${sci(n)}` : `${symbol} ${UNDERFLOW_TEXT}`;
}

/** A value of an approximation as text, with a real minus sign. */
export function fmtSigned(v: number): string {
  return sci(v).replace(/^-/, '−');
}

/**
 * Relative error as text. Below 0.01 %: "< 0.01%"; up to 10 (1000 %): a percentage with two decimals;
 * above: a factor. An error just under 1 % gets more decimals instead of being rounded up to "1.00%",
 * so the table never shows "1.00%" beside "valid" (the limit is error < 1 %).
 */
export function fmtRelError(e: number): string {
  if (Number.isNaN(e)) return '—';
  // no-break spaces: in the narrow table column "<" and "×" must not end up on a line of their own
  if (e < 1e-4) return '<\u00a00.01%';
  if (e >= 10) return `${sci(e)}\u00a0×`;
  let digits = 2;
  while (e < 0.01 && digits < 8 && pct(e, digits).startsWith('1.')) digits++;
  return pct(e, digits);
}

function sig3(v: number): string {
  return String(Number(v.toPrecision(3)));
}

/** Frequency given in GHz, printed in MHz / GHz / THz. */
export function fmtFreq(ghz: number): string {
  if (ghz < 1) return `${sig3(ghz * 1000)} MHz`;
  if (ghz < 1000) return `${sig3(ghz)} GHz`;
  return `${sig3(ghz / 1000)} THz`;
}

/** Temperature given in K, printed in mK / K. */
export function fmtTemp(k: number): string {
  return k < 1 ? `${sig3(k * 1000)} mK` : `${sig3(k)} K`;
}
