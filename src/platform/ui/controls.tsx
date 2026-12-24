/** Small form controls shared by widgets. */
import type { ComponentChildren, JSX } from 'preact';
import { exponentParts } from './format';
import { type BadgeKind, modeBadgeLabel } from './labels';

export type { BadgeKind } from './labels';

export function Slider(props: {
  label: ComponentChildren;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
}): JSX.Element {
  const { label, value, min, max, step = 0.01, format, onChange, disabled } = props;
  return (
    <label class="w-slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onInput={(e) => onChange(Number((e.currentTarget as HTMLInputElement).value))}
      />
      <output>{format ? format(value) : value}</output>
    </label>
  );
}

export function Tabs<T extends string | number>(props: {
  value: T;
  options: ReadonlyArray<{ value: T; label: ComponentChildren }>;
  onChange: (v: T) => void;
  label?: string;
}): JSX.Element {
  return (
    <div class="w-tabs" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button type="button" key={String(o.value)} aria-pressed={o.value === props.value} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Readout(props: { rows: ReadonlyArray<readonly [ComponentChildren, ComponentChildren]> }): JSX.Element {
  return (
    <dl class="w-readout">
      {props.rows.map(([k, v], i) => (
        <>
          <dt key={`k${i}`}>{k}</dt>
          <dd key={`v${i}`}>{v}</dd>
        </>
      ))}
    </dl>
  );
}

/** HTML text whose exponents ("10⁻⁶" from sci()) are drawn as ordinary digits, raised. */
export function Exponents(props: { text: string }): JSX.Element {
  return <>{exponentParts(props.text).map((p, i) => (p.raised ? <sup key={i}>{p.text}</sup> : p.text))}</>;
}

/** The same inside an SVG <text> element. */
export function SvgExponents(props: { text: string }): JSX.Element {
  const parts = exponentParts(props.text);
  if (!parts.some((p) => p.raised)) return <>{props.text}</>;
  return (
    <>
      {parts.map((p, i) =>
        p.raised ? (
          <tspan key={i} dy="-0.45em" font-size="75%">{p.text}</tspan>
        ) : (
          // 0.45em of the 75 % size, back down to the line
          <tspan key={i} dy={parts[i - 1]?.raised ? '0.3375em' : undefined}>{p.text}</tspan>
        ),
      )}
    </>
  );
}

/**
 * Says where a displayed number comes from. Every probability display carries one.
 *
 *   <ModeBadge sampled={false} lang={lang} />             精確機率（Born rule） / Exact probability (Born rule)
 *   <ModeBadge sampled lang={lang} shots={1000} />        取樣結果（1000 次） / Sampled (1000 shots)
 *   <ModeBadge kind="formula" lang={lang} />              公式值（未取樣） / Formula value (not sampled)
 *
 * `kind="formula"` (or the shorthand `formula`) is for a value that comes straight from a closed
 * formula: nothing is sampled and no state vector is involved (e.g. a thermal occupation).
 * `kind` wins over `formula`, which wins over `sampled`.
 */
export function ModeBadge(props: { sampled?: boolean; formula?: boolean; kind?: BadgeKind; lang: 'zh' | 'en'; shots?: number }): JSX.Element {
  const kind: BadgeKind = props.kind ?? (props.formula ? 'formula' : props.sampled ? 'sampled' : 'exact');
  return <span class={`w-badge ${kind}`}>{modeBadgeLabel(kind, props.lang, props.shots)}</span>;
}

/** Largest seed the generator tells apart: makeRng() reads the seed as an unsigned 32-bit integer. */
export const SEED_MAX = 0xffffffff;

/** Whatever was typed → a whole number in [0, SEED_MAX]; anything unreadable becomes 0. */
export function clampSeed(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(SEED_MAX, Math.max(0, Math.floor(v)));
}

/**
 * The seed is committed while typing, not only when the field loses focus: a sample of the old seed
 * (and the lines it adds to the panel) is then gone before the pointer reaches "Sample", so that one
 * press on the button hits it and starts the run. An empty field commits nothing until it is left.
 */
export function SeedInput(props: { value: number; onChange: (v: number) => void; lang: 'zh' | 'en' }): JSX.Element {
  return (
    <label class="w-row" title={props.lang === 'zh' ? '同一個 seed 會得到完全相同的取樣結果' : 'The same seed reproduces the same samples'}>
      <span>seed</span>
      <input
        type="number"
        min={0}
        max={SEED_MAX}
        step={1}
        value={props.value}
        onInput={(e) => {
          const text = (e.currentTarget as HTMLInputElement).value;
          if (text.trim() !== '') props.onChange(clampSeed(Number(text)));
        }}
        onChange={(e) => {
          const field = e.currentTarget as HTMLInputElement;
          const seed = clampSeed(Number(field.value));
          field.value = String(seed); // what is in use is what the field shows (an emptied field becomes 0)
          if (seed !== props.value) props.onChange(seed); // already committed while typing: not twice
        }}
      />
    </label>
  );
}
