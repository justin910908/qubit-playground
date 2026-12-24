/** Axis arithmetic for the shared charts, as pure functions (tested in tests/platform.test.ts). */

/** Charts never draw NaN or ±∞: such a value is treated as 0. */
export function finite(v: number | undefined | null): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** Width of a range for dividing; a degenerate or broken range counts as 1 so nothing becomes NaN. */
export function spanOf(lo: number, hi: number): number {
  const s = hi - lo;
  return Number.isFinite(s) && s !== 0 ? s : 1;
}

export interface Ticks {
  readonly ticks: readonly number[];
  /** Decimals needed to print every tick exactly. */
  readonly digits: number;
}

/**
 * Round tick values inside [lo, hi]: multiples of a step 1, 2, 2.5 or 5 × 10^k chosen so that
 * there are 3 to 5 of them. Example: [0, 1] → 0, 0.5, 1; [0, 0.37] → 0, 0.1, 0.2, 0.3.
 */
export function niceTicks(lo: number, hi: number): Ticks {
  const span = hi - lo;
  if (!Number.isFinite(span) || !(span > 0)) return { ticks: [finite(lo)], digits: 2 };
  const raw = span / 2;
  const pow = 10 ** Math.floor(Math.log10(raw));
  let mult = 1;
  for (const c of [1, 2, 2.5, 5]) if (c * pow <= raw * (1 + 1e-9)) mult = c;
  const step = mult * pow;
  const ticks: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) ticks.push(Number((k * step).toPrecision(12)));
  let stepDigits = 0;
  while (stepDigits < 12 && Math.abs(step * 10 ** stepDigits - Math.round(step * 10 ** stepDigits)) > 1e-9 * step * 10 ** stepDigits) stepDigits++;
  return { ticks, digits: Math.max(stepDigits, span < 0.2 ? 3 : span < 10 ? 2 : 0) };
}

/**
 * Baseline of the value label over a bar (SVG units, y grows downwards): 4 units above the highest of
 * the bar's top, its error-bar end and its reference line, but never so high that the 11-unit digits
 * leave the drawing. In that last case a mark can still pass behind the digits; the halo keeps them readable.
 */
export function valueLabelY(...marks: readonly number[]): number {
  return Math.max(11, Math.min(...marks) - 4);
}

export interface BarAxis extends Ticks {
  /** Bottom and top of the plotting area in data units (hi > lo always). */
  readonly lo: number;
  readonly hi: number;
}

/**
 * y axis of a bar chart.
 *  - `max` given: the axis ends exactly there; ticks at both ends and the middle (plus 0 when the
 *    range straddles it), without duplicates.
 *  - `max` omitted: 8 % headroom above the tallest bar / error bar / reference mark, and round tick
 *    values that never exceed the data (a probability of 1 gets a tick "1", not "1.08").
 */
export function barAxis(
  values: ArrayLike<number>,
  opts: { reference?: ArrayLike<number> | undefined; errors?: ArrayLike<number> | undefined; min?: number | undefined; max?: number | undefined } = {},
): BarAxis {
  let top = 0;
  let bottom = 0;
  for (let i = 0; i < values.length; i++) {
    const v = finite(values[i]);
    top = Math.max(top, v + Math.max(0, finite(opts.errors?.[i])), finite(opts.reference?.[i]));
    bottom = Math.min(bottom, v);
  }
  const fixedMax = opts.max !== undefined && Number.isFinite(opts.max);
  const lo = opts.min !== undefined && Number.isFinite(opts.min) ? opts.min : bottom;
  const dataTop = top <= 0 ? 1 : top;
  let hi = fixedMax ? (opts.max as number) : top <= 0 ? 1 : top * 1.08;
  if (!(hi > lo)) hi = lo + 1;
  if (!fixedMax) return { lo, hi, ...niceTicks(lo, Math.max(dataTop, lo + (hi - lo) / 2)) };
  const ticks: number[] = [];
  for (const t of [lo, (lo + hi) / 2, hi, ...(lo < 0 && hi > 0 ? [0] : [])]) {
    if (!ticks.some((u) => Math.abs(u - t) <= 1e-12 * Math.max(1, Math.abs(hi - lo)))) ticks.push(t);
  }
  ticks.sort((a, b) => a - b);
  return { lo, hi, ticks, digits: Math.abs(hi - lo) < 0.2 ? 3 : 2 };
}
