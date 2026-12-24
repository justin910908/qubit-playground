/**
 * SVG charts shared by widgets. All sizes are in viewBox units, so they scale with the container.
 * Text that a line can cross has class "halo" (global.css): an outline in the surface colour.
 */
import type { JSX } from 'preact';
import { barAxis, finite, spanOf, valueLabelY } from './chartmath';
import { SvgExponents } from './controls';
import { fx } from './format';
import { describeAmplitudes, describeBars, describeCurve, joinLabel } from './labels';

export interface BarsProps {
  values: ArrayLike<number>;
  /** Category labels under the bars (thinned automatically when crowded). */
  labels?: readonly string[];
  /** One colour for all bars or one per bar. */
  color?: string | ((i: number) => string);
  /** Optional reference values drawn as tick marks (e.g. exact probabilities over sampled bars). */
  reference?: ArrayLike<number>;
  /** ± error bars (same units as values). */
  errors?: ArrayLike<number>;
  /** y range; default [0, max(values, reference)]. Negative minimum draws a zero line. */
  min?: number;
  max?: number;
  height?: number;
  width?: number;
  yLabel?: string;
  showValues?: boolean;
  /** Decimals of the printed values (labels and aria-labels); default 3. Give more when k/N needs them. */
  valueDigits?: number;
  highlight?: ReadonlySet<number> | undefined;
  /** Makes the bars clickable (and, up to 32 bars, reachable with Tab and activated with Enter / Space). */
  onPick?: ((i: number) => void) | undefined;
  /** Name of the chart for assistive technology; the bar values are appended automatically. */
  ariaLabel?: string;
}

/** More bars than this would flood the Tab order, so they stay click-only. */
const MAX_FOCUSABLE_BARS = 32;

export function Bars(p: BarsProps): JSX.Element {
  const W = p.width ?? 460;
  const H = p.height ?? 200;
  const padL = 46;
  const padR = 8;
  const padT = p.showValues ? 16 : 12; // room for the label over a bar that reaches the top
  const valueDigits = p.valueDigits ?? 3;
  const padB = p.labels ? 30 : 12;
  const n = p.values.length;
  const { lo, hi, ticks, digits } = barAxis(p.values, { reference: p.reference, errors: p.errors, min: p.min, max: p.max });
  const y = (v: number): number => padT + ((hi - finite(v)) / spanOf(lo, hi)) * (H - padT - padB);
  const bw = (W - padL - padR) / Math.max(1, n);
  const gap = n > 64 ? 0 : Math.min(bw * 0.18, 6);
  const colorOf = (i: number): string => (typeof p.color === 'function' ? p.color(i) : (p.color ?? 'var(--c0)'));
  const labelEvery = Math.max(1, Math.ceil(n / 16));
  const focusable = p.onPick !== undefined && n <= MAX_FOCUSABLE_BARS;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role={focusable ? 'group' : 'img'} aria-label={joinLabel(p.ariaLabel, describeBars(p.values, p.labels, valueDigits))}>
      {ticks.map((t, k) => (
        <g key={k}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--grid)" stroke-width={t === 0 ? 1.5 : 1} />
          <text x={padL - 6} y={y(t) + 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">
            {fx(t, digits)}
          </text>
        </g>
      ))}
      {p.yLabel && (
        <text x={12} y={H / 2} font-size="11" text-anchor="middle" transform={`rotate(-90 12 ${H / 2})`} style="fill:var(--ink-2)">
          {p.yLabel}
        </text>
      )}
      {Array.from({ length: n }, (_, i) => {
        const v = finite(p.values[i]);
        const err = Math.max(0, finite(p.errors?.[i]));
        const x = padL + i * bw + gap / 2;
        const top = Math.min(y(v), y(0));
        const h = Math.abs(y(v) - y(0));
        const dim = p.highlight && !p.highlight.has(i);
        const pick = p.onPick;
        return (
          <g
            key={i}
            onClick={pick ? () => pick(i) : undefined}
            style={pick ? 'cursor:pointer' : undefined}
            role={focusable ? 'button' : undefined}
            tabindex={focusable ? 0 : undefined}
            aria-label={focusable ? `${p.labels?.[i] ?? i} ${fx(v, valueDigits)}` : undefined}
            onKeyDown={
              focusable && pick
                ? (e: KeyboardEvent) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    pick(i);
                  }
                : undefined
            }
          >
            {p.onPick && <rect x={padL + i * bw} y={padT} width={bw} height={H - padT - padB} fill="transparent" />}
            <rect x={x} y={top} width={Math.max(bw - gap, 0.5)} height={Math.max(h, 0)} fill={colorOf(i)} opacity={dim ? 0.35 : 1} />
            {err > 0 && (
              <line x1={x + (bw - gap) / 2} x2={x + (bw - gap) / 2} y1={y(v + err)} y2={y(v - err)} stroke="var(--ink)" stroke-width="1.5" />
            )}
            {p.reference && (
              <line x1={x - 1} x2={x + bw - gap + 1} y1={y(finite(p.reference[i]))} y2={y(finite(p.reference[i]))} stroke="var(--ink)" stroke-width="2" stroke-dasharray="4 2" />
            )}
            {p.showValues && n <= 16 && (
              <text
                class="halo"
                x={x + (bw - gap) / 2}
                y={v >= 0 ? valueLabelY(top, err > 0 ? y(v + err) : top, p.reference ? y(finite(p.reference[i])) : top) : top + h + 9}
                text-anchor="middle"
                font-size="11"
              >
                {fx(v, valueDigits)}
              </text>
            )}
            {p.labels && i % labelEvery === 0 && (
              <text x={x + (bw - gap) / 2} y={H - padB + 15} text-anchor="middle" font-size={n > 8 ? 10 : 12}>
                {p.labels[i]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export interface CurveProps {
  /** Each series: points in data coordinates. */
  series: ReadonlyArray<{ points: ReadonlyArray<readonly [number, number]>; color: string; dashed?: boolean; label?: string; dots?: boolean }>;
  xRange: readonly [number, number];
  yRange: readonly [number, number];
  xTicks?: ReadonlyArray<readonly [number, string]>;
  yTicks?: ReadonlyArray<readonly [number, string]>;
  /** Marker at a data point. */
  markers?: ReadonlyArray<{ x: number; y: number; color: string; label?: string }>;
  /** Horizontal reference lines. */
  hLines?: ReadonlyArray<{ y: number; color: string; label: string }>;
  vLines?: ReadonlyArray<{ x: number; color: string; label?: string }>;
  xLabel?: string;
  yLabel?: string;
  width?: number;
  height?: number;
  ariaLabel?: string;
}

/** Rough width (viewBox units) of a bold 12-unit monospace label: 0.62 of the font size per character. */
function markerLabelWidth(label: string): number {
  return label.length * 12 * 0.62;
}

export function Curve(p: CurveProps): JSX.Element {
  const W = p.width ?? 460;
  const H = p.height ?? 230;
  const padL = 50;
  const padR = 14;
  const padT = 14;
  const padB = 36;
  // A degenerate range (both ends equal) or a non-finite point must not turn the whole drawing into NaN.
  const sx = (x: number): number => padL + ((finite(x) - p.xRange[0]) / spanOf(p.xRange[0], p.xRange[1])) * (W - padL - padR);
  const sy = (y: number): number => padT + ((p.yRange[1] - finite(y)) / spanOf(p.yRange[0], p.yRange[1])) * (H - padT - padB);
  const drawable = (pt: readonly [number, number]): boolean => Number.isFinite(pt[0]) && Number.isFinite(pt[1]);
  const markers = (p.markers ?? []).filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y)).map((m) => {
    // A label that would run past the right edge is put on the left of its marker instead.
    const flip = m.label !== undefined && sx(m.x) + 9 + markerLabelWidth(m.label) > W - 2;
    // A combining mark (the bar of "n\u0304") takes no width of its own.
    const width = m.label ? markerLabelWidth(m.label.replace(/\p{M}/gu, '')) : 0;
    return { ...m, flip, width, left: sx(m.x) + (flip ? -9 - width : 9), top: sy(m.y) - 19 };
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={joinLabel(p.ariaLabel, describeCurve(p)) || undefined}>
      <rect x={padL} y={padT} width={W - padL - padR} height={H - padT - padB} fill="none" stroke="var(--line)" />
      {(p.xTicks ?? []).map(([x, label], k) => (
        <g key={`x${k}`}>
          <line x1={sx(x)} x2={sx(x)} y1={padT} y2={H - padB} stroke="var(--grid)" />
          <text x={sx(x)} y={H - padB + 15} text-anchor="middle" font-size="11"><SvgExponents text={label} /></text>
        </g>
      ))}
      {(p.yTicks ?? []).map(([yv, label], k) => (
        <g key={`y${k}`}>
          <line x1={padL} x2={W - padR} y1={sy(yv)} y2={sy(yv)} stroke="var(--grid)" />
          <text x={padL - 6} y={sy(yv) + 4} text-anchor="end" font-size="11"><SvgExponents text={label} /></text>
        </g>
      ))}
      {/* named at the left end: rising curves and the marker values meet the line further right */}
      {(p.hLines ?? []).map((l, k) => (
        <g key={`h${k}`}>
          <line x1={padL} x2={W - padR} y1={sy(l.y)} y2={sy(l.y)} stroke={l.color} stroke-dasharray="6 4" stroke-width="1.5" />
          <text x={padL + 4} y={sy(l.y) - 4} text-anchor="start" font-size="11" style={`fill:${l.color}`}>{l.label}</text>
        </g>
      ))}
      {(p.vLines ?? []).map((l, k) => (
        <g key={`v${k}`}>
          <line x1={sx(l.x)} x2={sx(l.x)} y1={padT} y2={H - padB} stroke={l.color} stroke-dasharray="6 4" stroke-width="1.5" />
          {l.label && <text x={sx(l.x) + 4} y={padT + 12} font-size="11" style={`fill:${l.color}`}>{l.label}</text>}
        </g>
      ))}
      {p.series.map((s, i) =>
        s.dots ? (
          <g key={i}>{s.points.filter(drawable).map(([x, y], j) => <circle key={j} cx={sx(x)} cy={sy(y)} r="3" fill={s.color} />)}</g>
        ) : (
          <polyline
            key={i}
            fill="none"
            stroke={s.color}
            stroke-width="2.2"
            stroke-dasharray={s.dashed ? '6 4' : undefined}
            stroke-linejoin="round"
            points={s.points.filter(drawable).map(([x, y]) => `${sx(x).toFixed(1)},${sy(Math.max(p.yRange[0], Math.min(p.yRange[1], y))).toFixed(1)}`).join(' ')}
          />
        ),
      )}
      {markers.map((m, i) => (
        <g key={`m${i}`}>
          <circle cx={sx(m.x)} cy={sy(m.y)} r="6" fill={m.color} stroke="var(--surface)" stroke-width="2" />
          {m.label && (
            <>
              {/* The halo alone leaves bits of a curve between the characters: above a decimal point they turn "6.16" into "6:16". */}
              <rect x={m.left} y={m.top} width={m.width} height="13" fill="var(--surface)" />
              <text class="halo" x={sx(m.x) + (m.flip ? -9 : 9)} y={sy(m.y) - 8} text-anchor={m.flip ? 'end' : 'start'} font-size="12" font-weight="700">
                <SvgExponents text={m.label} />
              </text>
            </>
          )}
        </g>
      ))}
      {p.xLabel && <text x={(padL + W - padR) / 2} y={H - 4} text-anchor="middle" font-size="12" style="fill:var(--ink-2)">{p.xLabel}</text>}
      {p.yLabel && (
        <text x={13} y={(padT + H - padB) / 2} text-anchor="middle" font-size="12" transform={`rotate(-90 13 ${(padT + H - padB) / 2})`} style="fill:var(--ink-2)">
          {p.yLabel}
        </text>
      )}
      <g>
        {p.series
          .filter((s) => s.label)
          .map((s, i) => (
            <g key={`l${i}`} transform={`translate(${padL + 10 + i * 150}, ${padT + 14})`}>
              <line x1="0" x2="22" y1="-4" y2="-4" stroke={s.color} stroke-width="2.5" stroke-dasharray={s.dashed ? '6 4' : undefined} />
              <text class="halo" x="28" y="0" font-size="11">{s.label}</text>
            </g>
          ))}
      </g>
    </svg>
  );
}

/** Complex amplitude bars: height = |c|, colour = phase. Used wherever a full state is shown. */
export function AmplitudeBars(props: {
  re: ArrayLike<number>;
  im: ArrayLike<number>;
  labels: readonly string[];
  height?: number;
  width?: number;
  /** Name of the chart for assistive technology; magnitudes and phases are appended automatically. */
  ariaLabel?: string;
}): JSX.Element {
  const n = props.re.length;
  const re = Array.from({ length: n }, (_, i) => finite(props.re[i]));
  const im = Array.from({ length: n }, (_, i) => finite(props.im[i]));
  const mags = re.map((a, i) => Math.hypot(a, im[i]!));
  const W = props.width ?? 460;
  const H = props.height ?? 210;
  const padL = 46;
  const padB = 46;
  const padT = 14;
  const bw = (W - padL - 8) / Math.max(1, n);
  const y = (v: number): number => padT + (1 - v) * (H - padT - padB);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={joinLabel(props.ariaLabel, describeAmplitudes(re, im, props.labels))}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - 8} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
          <text x={padL - 6} y={y(t) + 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">{t}</text>
        </g>
      ))}
      <text x={12} y={H / 2 - 10} font-size="11" text-anchor="middle" transform={`rotate(-90 12 ${H / 2 - 10})`} style="fill:var(--ink-2)">|c|</text>
      {mags.map((m, i) => {
        const ph = Math.atan2(im[i]!, re[i]!);
        const x = padL + i * bw + bw * 0.15;
        const cx = x + (bw * 0.7) / 2;
        const col = `hsl(${((((ph * 180) / Math.PI) % 360) + 360) % 360} 72% 50%)`;
        return (
          <g key={i}>
            <rect x={x} y={y(m)} width={bw * 0.7} height={Math.max(y(0) - y(m), 0)} fill={m > 1e-9 ? col : 'var(--grid)'} />
            {m > 1e-9 && <text x={cx} y={y(m) - 5} text-anchor="middle" font-size="12">{fx(m, 3)}</text>}
            <text x={cx} y={H - padB + 16} text-anchor="middle" font-size="13">{props.labels[i]}</text>
            {/* phase dial */}
            <circle cx={cx} cy={H - 14} r="9" fill="none" stroke="var(--line)" />
            {m > 1e-9 && <line x1={cx} y1={H - 14} x2={cx + 9 * Math.cos(ph)} y2={H - 14 - 9 * Math.sin(ph)} stroke={col} stroke-width="2.5" stroke-linecap="round" />}
          </g>
        );
      })}
    </svg>
  );
}

/** Legend strip for the phase colour wheel. */
export function PhaseLegend(props: { lang: 'zh' | 'en' }): JSX.Element {
  const stops = Array.from({ length: 25 }, (_, i) => `hsl(${i * 15} 72% 50%) ${(i / 24) * 100}%`).join(',');
  return (
    <div class="w-row" style="font-size:0.8em;color:var(--ink-2)">
      <span>{props.lang === 'zh' ? '顏色＝相位' : 'colour = phase'}</span>
      <span>0</span>
      <span style={`flex:1 1 8em;min-width:8em;max-width:12em;height:0.7em;border-radius:1em;background:linear-gradient(90deg,${stops})`} />
      <span>2π</span>
      <span>{props.lang === 'zh' ? '（小圓盤的指針也是相位）' : '(the dial needle is the phase too)'}</span>
    </div>
  );
}
