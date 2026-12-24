/** Text of shared labels, as pure functions (tested in tests/platform.test.ts). */
import { fx } from './format';

/**
 * Where a displayed number comes from:
 *   exact    Born-rule probability computed from the state
 *   sampled  relative frequency from seeded random samples
 *   formula  value of a closed formula: nothing sampled, no state vector involved
 */
export type BadgeKind = 'exact' | 'sampled' | 'formula';

/**
 * Badge text. The shot count is written as "1000 shots" / 「1000 次」 and never with the letter N,
 * which the topics use for the number of items (Grover) or the number to factor (Shor).
 */
export function modeBadgeLabel(kind: BadgeKind, lang: 'zh' | 'en', shots?: number): string {
  if (kind === 'formula') return lang === 'zh' ? '公式值（未取樣）' : 'Formula value (not sampled)';
  if (kind === 'exact') return lang === 'zh' ? '精確機率（Born rule）' : 'Exact probability (Born rule)';
  const n = shots !== undefined && Number.isFinite(shots) && shots >= 1 ? Math.round(shots) : 0;
  if (lang === 'zh') return n ? `取樣結果（${n} 次）` : '取樣結果';
  return n ? `Sampled (${n} ${n === 1 ? 'shot' : 'shots'})` : 'Sampled';
}

const MAX_DESCRIBED = 16;

/** Accessible summary of a bar chart: "label value, label value, …" (first 16 bars). */
export function describeBars(values: ArrayLike<number>, labels?: readonly string[], digits = 3): string {
  const n = values.length;
  const parts: string[] = [];
  for (let i = 0; i < Math.min(n, MAX_DESCRIBED); i++) {
    const v = values[i]!;
    const text = Number.isFinite(v) ? fx(v, digits) : '—';
    parts.push(labels?.[i] !== undefined ? `${labels[i]} ${text}` : text);
  }
  if (n > MAX_DESCRIBED) parts.push('…');
  return parts.join(', ');
}

/** Accessible summary of complex amplitudes: "label |c| ∠ phase in degrees". */
export function describeAmplitudes(re: ArrayLike<number>, im: ArrayLike<number>, labels: readonly string[]): string {
  const n = re.length;
  const parts: string[] = [];
  for (let i = 0; i < Math.min(n, MAX_DESCRIBED); i++) {
    const a = Number.isFinite(re[i]!) ? re[i]! : 0;
    const b = Number.isFinite(im[i]!) ? im[i]! : 0;
    const mag = Math.hypot(a, b);
    const name = labels[i] ?? String(i);
    parts.push(mag > 1e-9 ? `${name} ${fx(mag, 3)} ∠ ${fx((Math.atan2(b, a) * 180) / Math.PI, 0)}°` : `${name} 0`);
  }
  if (n > MAX_DESCRIBED) parts.push('…');
  return parts.join(', ');
}

/**
 * Accessible name of a line chart: the texts a sighted reader sees on it (axis titles, legend,
 * marker and reference-line labels), each once. The curve's values are not listed: a caller that
 * wants them read out says so in one sentence through `ariaLabel`.
 */
export function describeCurve(c: {
  xLabel?: string | undefined;
  yLabel?: string | undefined;
  series?: ReadonlyArray<{ label?: string | undefined }> | undefined;
  markers?: ReadonlyArray<{ label?: string | undefined }> | undefined;
  hLines?: ReadonlyArray<{ label?: string | undefined }> | undefined;
  vLines?: ReadonlyArray<{ label?: string | undefined }> | undefined;
}): string {
  const texts = [c.yLabel, c.xLabel];
  for (const list of [c.series, c.markers, c.hLines, c.vLines]) for (const item of list ?? []) texts.push(item.label);
  const seen = new Set<string>();
  for (const t of texts) {
    const text = t?.trim();
    if (text) seen.add(text);
  }
  return [...seen].join(', ');
}

/** `given` first, then the automatic summary; either may be missing. */
export function joinLabel(given: string | undefined, summary: string): string {
  if (!given) return summary;
  return summary ? `${given}: ${summary}` : given;
}
