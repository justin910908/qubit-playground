/**
 * Bar chart over an integer axis 0..n−1 for this topic: handles up to 2048 bars, marks ideal
 * (non-integer) peak positions, and lets the reader pick a bar. Sizes are in viewBox units.
 */
import type { JSX } from 'preact';
import { niceTicks } from '../../platform/ui/chartmath';
import { fx } from '../../platform/ui/format';

export interface StemChartProps {
  values: ArrayLike<number>;
  ariaLabel: string;
  width?: number;
  height?: number;
  /** Per-bar colour (used when there are at most 128 bars). */
  color?: (i: number) => string;
  yMax?: number;
  /** Ideal positions on the x axis (may be fractional): a triangle under the axis and a faint line. */
  marks?: ReadonlyArray<{ x: number; label?: string }>;
  /** Horizontal reference line. */
  hLine?: { y: number; label: string };
  /** Highlighted bar. */
  selected?: number | undefined;
  selectedLabel?: string | undefined;
  /** Text above a bar (small charts only). */
  valueLabel?: (i: number) => string | undefined;
  xLabel?: string;
  yLabel?: string;
  /** Called with the bar index under the pointer. */
  onPick?: ((i: number) => void) | undefined;
}

/**
 * y axis of the chart: `hi` is the top of the plotting area, `ticks` are round values that never
 * exceed the data (a probability of 1 gets a tick "1", not "1.12").
 * Without `yMax` the axis leaves 12 % headroom above the tallest bar or the reference line.
 */
export function stemAxis(values: ArrayLike<number>, refLine?: number, yMax?: number): { hi: number; ticks: readonly number[]; digits: number } {
  let top = yMax ?? 0;
  if (yMax === undefined) {
    for (let i = 0; i < values.length; i++) if (Number.isFinite(values[i]!)) top = Math.max(top, values[i]!);
    top = Math.max(top, refLine ?? 0);
  }
  if (!(top > 0)) top = 1;
  return { hi: yMax === undefined ? top * 1.12 : top, ...niceTicks(0, top) };
}

export function StemChart(p: StemChartProps): JSX.Element {
  const W = p.width ?? 460;
  const H = p.height ?? 190;
  const axis = stemAxis(p.values, p.hLine?.y, p.yMax);
  const padL = axis.digits > 4 ? 66 : 58; // tick labels with five decimals (t = 10, r = 1) need more room
  const padR = 10;
  const padT = 22;
  const padB = p.xLabel ? 40 : 26;
  const n = p.values.length;
  const hi = axis.hi;
  const plotW = W - padL - padR;
  const bw = plotW / n;
  const y = (v: number): number => padT + (1 - v / hi) * (H - padT - padB);
  const xc = (pos: number): number => padL + (pos + 0.5) * bw;
  const yFmt = (v: number): string => (v === 0 ? '0' : fx(v, axis.digits));

  const xStep = n <= 16 ? 1 : 2 ** Math.ceil(Math.log2(n / 8));
  const xTicks: number[] = [];
  for (let i = 0; i < n; i += xStep) xTicks.push(i);

  const dense = n > 128;
  let path = '';
  if (dense) {
    const y0 = y(0).toFixed(1);
    for (let i = 0; i < n; i++) {
      const v = p.values[i]!;
      if (v > hi * 2e-3) path += `M${xc(i).toFixed(2)} ${y0}V${y(v).toFixed(1)}`;
    }
  }
  const gap = n > 64 ? 0 : Math.min(bw * 0.2, 6);
  const marks = p.marks ?? [];
  const sel = p.selected !== undefined && p.selected >= 0 && p.selected < n ? p.selected : undefined;

  // The label of the selected bar, and where it stands: the dashed line of an ideal position must not run through it.
  const selTop = sel === undefined ? 0 : Math.min(y(p.values[sel]!), y(0) - 6);
  const selAnchor = sel === undefined ? 'middle' : sel > n * 0.8 ? 'end' : sel < n * 0.2 ? 'start' : 'middle';
  const selWidth = (p.selectedLabel?.length ?? 0) * 7.5;
  const selLeft = sel === undefined ? 0 : xc(sel) - (selAnchor === 'end' ? selWidth : selAnchor === 'middle' ? selWidth / 2 : 0);
  /** Top end of the dashed line at x: below the label of the selected bar or of the reference line if it would cross one. */
  const markTop = (x: number): number => {
    let top = padT;
    if (sel !== undefined && p.selectedLabel && x > selLeft - 5 && x < selLeft + selWidth + 5) top = Math.max(top, selTop);
    if (p.hLine && x > W - padR - 24) top = Math.max(top, y(p.hLine.y));
    return top;
  };

  const pick = (e: MouseEvent): void => {
    if (!p.onPick) return;
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const xv = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.floor((xv - padL) / bw);
    if (i >= 0 && i < n) p.onPick(i);
  };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.ariaLabel} onClick={pick} style={p.onPick ? 'cursor:crosshair' : undefined}>
      {axis.ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={y(t) + 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">{yFmt(t)}</text>
        </g>
      ))}
      {p.yLabel && (
        <text x={7} y={(padT + H - padB) / 2} font-size="11" text-anchor="middle" transform={`rotate(-90 7 ${(padT + H - padB) / 2})`} style="fill:var(--ink-2)">
          {p.yLabel}
        </text>
      )}
      {marks.length <= 64 &&
        marks.map((m, k) => (
          <g key={`m${k}`}>
            <line x1={xc(m.x)} x2={xc(m.x)} y1={markTop(xc(m.x))} y2={y(0)} stroke="var(--c1)" stroke-width="1" stroke-dasharray="3 3" opacity="0.7" />
            <path d={`M${xc(m.x)} ${y(0) + 1}l-4 7h8z`} fill="var(--c1)" />
            {m.label && marks.length <= 8 && (
              <text x={xc(m.x)} y={padT - 7} text-anchor="middle" font-size="10" style="fill:var(--c1)">{m.label}</text>
            )}
          </g>
        ))}
      {p.hLine && (
        <line x1={padL} x2={W - padR} y1={y(p.hLine.y)} y2={y(p.hLine.y)} stroke="var(--ink-2)" stroke-width="1.2" stroke-dasharray="6 4" />
      )}
      {dense ? (
        <path d={path} stroke="var(--c0)" stroke-width={Math.max(bw * 0.9, 1.1)} fill="none" />
      ) : (
        Array.from({ length: n }, (_, i) => {
          const v = p.values[i]!;
          const label = p.valueLabel?.(i);
          return (
            <g key={i}>
              <rect x={padL + i * bw + gap / 2} y={y(v)} width={Math.max(bw - gap, 0.5)} height={Math.max(y(0) - y(v), 0)} fill={p.color?.(i) ?? 'var(--c0)'} />
              {label !== undefined && <text x={xc(i)} y={y(v) - 4} text-anchor="middle" font-size="11">{label}</text>}
            </g>
          );
        })
      )}
      {/* after the bars, which would cover it when they are dense */}
      {p.hLine && <text class="halo" x={W - padR - 2} y={y(p.hLine.y) - 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">{p.hLine.label}</text>}
      {sel !== undefined && (
        <g>
          <line x1={xc(sel)} x2={xc(sel)} y1={y(0)} y2={selTop} stroke="var(--c2)" stroke-width={Math.max(bw * 0.9, 3)} />
          <circle cx={xc(sel)} cy={selTop} r="4.5" fill="var(--c2)" stroke="var(--surface)" stroke-width="1.5" />
          {p.selectedLabel && (
            <text class="halo" x={xc(sel)} y={selTop - 9} text-anchor={selAnchor} font-size="12" font-weight="700" style="fill:var(--c2)">
              {p.selectedLabel}
            </text>
          )}
        </g>
      )}
      <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--line)" />
      {xTicks.map((i) => (
        <text key={`x${i}`} x={xc(i)} y={y(0) + 20} text-anchor="middle" font-size={n <= 16 ? 11 : 10} style="fill:var(--ink-2)">{i}</text>
      ))}
      {p.xLabel && <text x={padL + plotW / 2} y={H - 4} text-anchor="middle" font-size="11" style="fill:var(--ink-2)">{p.xLabel}</text>}
    </svg>
  );
}
