/** Number / phase formatting shared by widgets. */

/** Fixed decimals, with −0 shown as 0. */
export function fx(v: number, digits = 3): string {
  const s = v.toFixed(digits);
  return /^-0\.?0*$/.test(s) ? s.slice(1) : s;
}

/**
 * Round to `digits` decimals, exact ties away from zero. Slider angles are often ties (0.8125π,
 * 146.25°), and the 10 digits kept in the URL move such a value by a tiny amount: the nudge
 * (1e-6 of the last printed digit) makes the slider and the reopened link print the same text.
 */
function roundAngle(v: number, digits: number): number {
  return (Math.sign(v) * Math.round(Math.abs(v) * 10 ** digits + 1e-6)) / 10 ** digits;
}

/** Angle as a multiple of π. */
export function piFrac(rad: number, digits = 3): string {
  return `${fx(roundAngle(rad / Math.PI, digits), digits)}π`;
}

export function deg(rad: number): string {
  return `${fx(roundAngle((rad * 180) / Math.PI, 1), 1)}°`;
}

/**
 * `sig` significant digits: plain for 0.001 ≤ |v| < 100000, otherwise m×10ⁿ with 1 ≤ |m| < 10.
 * The value is rounded first, so the mantissa is always normalised (9.996e-7 → "1.00×10⁻⁶") and a
 * value that rounds to 0.001 prints as "0.001". Not-a-number prints "—", infinities "∞" / "-∞".
 */
export function sci(v: number, sig = 3): string {
  if (Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '-∞';
  if (v === 0) return '0';
  // toExponential rounds to `sig` digits and normalises: v ≈ mantissa × 10^e with 1 ≤ |mantissa| < 10.
  const [mantissa, exponent] = v.toExponential(sig - 1).split('e');
  const e = Number(exponent);
  if (e >= -3 && e < 5) return String(Number(v.toPrecision(sig)));
  return `${mantissa}×10${superscript(e)}`;
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
export function superscript(n: number): string {
  return String(n)
    .split('')
    .map((c) => SUP[c] ?? c)
    .join('');
}

/**
 * Split a text at its Unicode superscripts: "6.16×10⁻⁶" → [{ "6.16×10" }, { "−6", raised }].
 * Fonts draw those characters very small; <Exponents> and <SvgExponents> (controls.tsx) use this to
 * draw ordinary digits, raised. Keep the plain string from sci() for aria-labels.
 */
export function exponentParts(text: string): ReadonlyArray<{ text: string; raised: boolean }> {
  const plain = Object.fromEntries(Object.entries(SUP).map(([c, s]) => [s, c === '-' ? '−' : c]));
  return text
    .split(/([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/)
    .map((part, i) => ({ text: i % 2 ? [...part].map((c) => plain[c] ?? c).join('') : part, raised: i % 2 === 1 }))
    .filter((part) => part.text !== '');
}

/** Colour for a complex phase: hue wheel, 0 → red, π/2 → yellow-green, π → cyan, −π/2 → violet. */
export function phaseColor(phase: number): string {
  const hue = ((((phase * 180) / Math.PI) % 360) + 360) % 360;
  return `hsl(${hue.toFixed(1)} 72% 50%)`;
}

/** Binary label of a basis index, e.g. ket(2, 2) = "|10⟩". */
export function ket(index: number, n: number): string {
  return `|${index.toString(2).padStart(n, '0')}⟩`;
}

export function pct(p: number, digits = 1): string {
  return `${fx(p * 100, digits)}%`;
}
