/** Topic 7 — the dilution refrigerator and thermal photons. Physics: docs/physics.md §7, §0.6. */
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { characteristicTemperature, thermalExcited, thermalPhotons } from '../../core';
import type { Lang } from '../../platform/i18n';
import { Curve } from '../../platform/ui/charts';
import { Exponents, ModeBadge, Readout, SvgExponents } from '../../platform/ui/controls';
import { sci, superscript } from '../../platform/ui/format';
import { useUrlState } from '../../platform/ui/hooks';
import {
  type ApproxRow,
  DEFAULTS,
  F_MAX_GHZ,
  F_MIN_GHZ,
  GHZ,
  HIGH_T_LIMIT_TEXT,
  HIGH_T_RANGE_LABEL,
  LOG_STEP,
  LOW_T_LIMIT_TEXT,
  LOW_T_RANGE_LABEL,
  type PressTracker,
  STAGES,
  T_MAX_K,
  T_MIN_K,
  approximations,
  clampState,
  createPressTracker,
  curvePoints,
  fmtFreq,
  fmtPhotons,
  fmtRelError,
  fmtSigned,
  fmtTemp,
  keyStep,
  logClip,
  photonsEquation,
  regime,
  sliderValue,
  stageAt,
  thermalFrequency,
} from './logic';

export const T = {
  zh: {
    controls: '頻率與溫度（對數滑桿）',
    freq: '頻率 f',
    temp: '溫度 T',
    result: '平均熱光子數（單一模態，理想熱平衡）',
    formula: 'n̄ = 1 / (e^{x} − 1)，x = hf / k_{B}T',
    fNote: '這裡的 f 是頻率（Hz），搭配 h；不是角頻率 ω = 2πf。',
    keyNote: '拖曳滑桿粗調，再用鍵盤 ← → 微調：每按一次改變第三位有效數字。',
    ratio: 'x = hf / k_{B}T',
    tStar: '特徵溫度 T* = hf / k_{B}',
    kTh: 'k_{B}T / h（熱能寫成 E/h，單位是頻率）',
    classicalN: 'k_{B}T / hf = 1/x（古典等分配）',
    pe: '二能階激發態佔據率 P_{e} = 1/(1 + e^{x})',
    peNote: 'P_{e} 假設能隙 hf 的二能階系統處於理想熱平衡；是公式值，沒有取樣。',
    regimes: {
      quantum: `量子區 k_{B}T ≪ hf（${LOW_T_RANGE_LABEL}）：熱能不夠激發一個光子，模態幾乎是空的，n̄ ≈ e^{−x}。`,
      crossover: `過渡區 k_{B}T ~ hf（x 約在 ${HIGH_T_LIMIT_TEXT} 與 ${LOW_T_LIMIT_TEXT} 之間）：兩個近似式的誤差都在 1% 以上，只能用完整公式。`,
      classical: `古典區 k_{B}T ≫ hf（${HIGH_T_RANGE_LABEL}）：模態裡有不只一個熱光子，n̄ ≈ k_{B}T/hf − ½。`,
    },
    perMillion: (v: string) => `≈ 百萬分之 ${v}`,
    approx: '兩個近似式與完整公式',
    colExpr: '式子',
    colValue: '值',
    colErr: '相對誤差',
    colRange: '誤差 < 1% 的範圍',
    exact: '完整公式',
    exactRange: (x: string) => `所有 x > 0（目前 x\u00a0=\u00a0${x}）`,
    lowT: '低溫 e^{−x}',
    highT: '高溫 1/x − ½',
    inRange: '適用',
    outRange: '不適用',
    fridge: '稀釋冷凍機（dilution refrigerator）示意圖（點任一級或下方按鈕，把 T 設成該級的範例溫度）',
    caption: '通用示意圖，不按比例；六塊板子的高度代表溫度（對數軸），樣品與外殼畫在哪個高度不代表它們的溫度。CP 是冷板（cold plate），MXC 是混合室（mixing chamber），Still 是蒸餾室。各級溫度是一台已發表機器在空機時的量測值（Krinner 等人，2019，表 1），僅為範例，每台機器不同。「50 K」與「4 K」是這兩級慣用的名稱，不是它們的溫度：這台範例機器量到的是 35 K 與 2.85 K。室溫取 300 K。',
    axis: '溫度（對數）',
    sample: '樣品（量子位元晶片）',
    eg: '例',
    stageButtons: '溫度級',
    chart: (f: string) => `n̄ 對溫度（log–log），f = ${f}`,
    chartNote: '藍色實線：目前的 f。兩條虛線曲線供比較：上面那條（橘褐色）是 1 GHz，下面那條（紫色）是 10 GHz；目前的 f 剛好是 1 GHz 或 10 GHz 時，藍線會蓋住對應的那一條。灰色垂直虛線是各級的範例溫度，由左到右：混合室 MXC、冷板 CP、Still、「4 K」級、「50 K」級。紅色水平虛線是 n̄ = 1。低於 10⁻¹² 的值畫在圖的底邊。',
    xLabel: '溫度 T',
    yLabel: '熱光子數 n̄',
    chartAria: (f: string, t: string, n: string) => `熱光子數對溫度的 log-log 圖，頻率 ${f}，目前溫度 ${t}，光子數 ${n}`,
    fridgeAria: (t: string) => `稀釋冷凍機示意圖，目前溫度 ${t}`,
  },
  en: {
    controls: 'Frequency and temperature (log sliders)',
    freq: 'Frequency f',
    temp: 'Temperature T',
    result: 'Mean thermal photon number (one mode, ideal thermal equilibrium)',
    formula: 'n̄ = 1 / (e^{x} − 1), x = hf / k_{B}T',
    fNote: 'Here f is the frequency in Hz, paired with h; not the angular frequency ω = 2πf.',
    keyNote: 'Drag a slider for coarse changes, then fine-tune with the ← → keys: each press changes the third significant digit by one.',
    ratio: 'x = hf / k_{B}T',
    tStar: 'Characteristic temperature T* = hf / k_{B}',
    kTh: 'k_{B}T / h (thermal energy as E/h, a frequency)',
    classicalN: 'k_{B}T / hf = 1/x (classical equipartition)',
    pe: 'Two-level excited population P_{e} = 1/(1 + e^{x})',
    peNote: 'P_{e} assumes a two-level system with gap hf in ideal thermal equilibrium; a formula value, nothing is sampled.',
    regimes: {
      quantum: `Quantum regime k_{B}T ≪ hf (${LOW_T_RANGE_LABEL}): too little thermal energy to excite one photon; the mode is almost empty, n̄ ≈ e^{−x}.`,
      crossover: `Crossover k_{B}T ~ hf (x between about ${HIGH_T_LIMIT_TEXT} and ${LOW_T_LIMIT_TEXT}): both approximations are off by 1% or more; use the full formula.`,
      classical: `Classical regime k_{B}T ≫ hf (${HIGH_T_RANGE_LABEL}): more than one thermal photon in the mode, n̄ ≈ k_{B}T/hf − ½.`,
    },
    perMillion: (v: string) => `≈ ${v} per million`,
    approx: 'The two approximations against the full formula',
    colExpr: 'Expression',
    colValue: 'Value',
    colErr: 'Relative error',
    colRange: 'Range with error < 1%',
    exact: 'Full formula',
    exactRange: (x: string) => `all x > 0 (now x\u00a0=\u00a0${x})`,
    lowT: 'Low T: e^{−x}',
    highT: 'High T: 1/x − ½',
    inRange: 'valid',
    outRange: 'not valid',
    fridge: 'Dilution refrigerator schematic (click a stage, or a button below, to set T to its example temperature)',
    caption: 'Generic schematic, not to scale; the height of the six plates encodes temperature on a log axis, while the positions of the sample and the shields do not. Stage temperatures are values measured on one published machine when empty (Krinner et al., 2019, Table 1): examples only, every machine differs. "50 K" and "4 K" are the customary names of those two stages, not their temperatures: this example machine measured 35 K and 2.85 K there. Room temperature is taken as 300 K.',
    axis: 'Temperature (log)',
    sample: 'Sample (qubit chip)',
    eg: 'e.g.',
    stageButtons: 'Temperature stages',
    chart: (f: string) => `n̄ versus temperature (log–log), f = ${f}`,
    chartNote: 'Solid blue: the selected f. Two dashed curves for comparison: the upper one (orange-brown) is 1 GHz, the lower one (purple) is 10 GHz; when the selected f is exactly 1 GHz or 10 GHz, the blue curve covers the matching one. The grey dashed vertical lines are the example stage temperatures, from left to right: mixing chamber (MXC), cold plate (CP), still, "4 K" stage, "50 K" stage. The red dashed horizontal line is n̄ = 1. Values below 10⁻¹² are drawn on the bottom edge.',
    xLabel: 'Temperature T',
    yLabel: 'Thermal photons n̄',
    chartAria: (f: string, t: string, n: string) => `Log-log chart of thermal photon number versus temperature at ${f}; current temperature ${t}, photon number ${n}`,
    fridgeAria: (t: string) => `Dilution refrigerator schematic, current temperature ${t}`,
  },
} as const;

const LOG_T_MIN = Math.log10(T_MIN_K);
const LOG_T_MAX = Math.log10(T_MAX_K);
const N_FLOOR = -12;
const N_CEIL = 6;

const X_TICKS: ReadonlyArray<readonly [number, string]> = [
  [-3, '1 mK'],
  [-2, '10 mK'],
  [-1, '100 mK'],
  [0, '1 K'],
  [1, '10 K'],
  [2, '100 K'],
];
const Y_TICKS: ReadonlyArray<readonly [number, string]> = [-12, -9, -6, -3, 0, 3, 6].map((e) => [e, e === 0 ? '1' : `10${superscript(e)}`] as const);

/** Warm → cold ramp built from the two chart series colours, so it follows the theme. */
function stageColor(i: number): string {
  const warm = Math.round(100 * (1 - i / (STAGES.length - 1)));
  return `color-mix(in srgb, var(--c1) ${warm}%, var(--c0))`;
}

/**
 * Turns `_{…}` and `^{…}` in a label into <sub> / <sup>, and "10⁻¹²" into a raised ordinary "−12".
 * "n̄" is set in the monospace font: the sans-serif font draws its bar beside the n, not over it.
 */
function rich(text: string): JSX.Element {
  return (
    <>
      {text.split(/([_^]\{[^}]*\}|n̄)/).map((part, i) => {
        if (part.startsWith('_{')) return <sub key={i}>{part.slice(2, -1)}</sub>;
        if (part.startsWith('^{')) return <sup key={i}>{part.slice(2, -1)}</sup>;
        if (part === 'n̄') return <span key={i} class="mono">n̄</span>;
        return <Exponents key={i} text={part} />;
      })}
    </>
  );
}

/**
 * Log slider with the shared `.w-slider` look. The arrow keys are handled here (keyStep) so that each
 * press changes the third significant digit by one: the browser's own step of LOG_STEP decade would
 * often round back to the same 3-digit value and leave the thumb stuck. Every other change of the
 * thumb goes through sliderValue(), which is told whether a pointer is dragging it: from pointer-down
 * on the slider until the pointer is released anywhere (or the slider loses focus, or a key is pressed).
 * The press tracker listens on the window for that release and removes its listeners again, whichever
 * way the press ends; the effect below does the same if the slider is removed while a pointer is down.
 */
function LogSlider(props: { label: string; value: number; lo: number; hi: number; format: (v: number) => string; onChange: (v: number) => void }): JSX.Element {
  const { label, value, lo, hi, format, onChange } = props;
  const tracker = useRef<PressTracker | null>(null);
  if (!tracker.current) tracker.current = createPressTracker(() => window);
  const press = tracker.current;
  useEffect(() => press.release, [press]);
  return (
    <label class="w-slider">
      <span>{label}</span>
      <input
        type="range"
        min={Math.log10(lo)}
        max={Math.log10(hi)}
        step={LOG_STEP}
        value={Math.log10(value)}
        aria-valuetext={format(value)}
        onPointerDown={press.press}
        onBlur={press.release}
        onInput={(e) => onChange(sliderValue(Number((e.currentTarget as HTMLInputElement).value), value, lo, hi, press.isDown()))}
        onKeyDown={(e) => {
          press.release();
          if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
          const next = keyStep(e.key, value, lo, hi);
          if (next === null) return;
          e.preventDefault();
          onChange(next);
        }}
      />
      <output>{format(value)}</output>
    </label>
  );
}

// ───────── fridge drawing (viewBox units) ─────────
const FW = 545;
const FH = 500;
const AXIS_X = 62;
const CX = 215;
const TOP = 40;
const PX_PER_DECADE = 78;
const HALF_WIDTHS = [110, 96, 82, 68, 56, 46];
const LABEL_X = 340;
const yOfT = (tK: number): number => TOP + (LOG_T_MAX - Math.log10(tK)) * PX_PER_DECADE;

function Fridge(props: { fGHz: number; tK: number; lang: Lang; onPick: (tK: number) => void }): JSX.Element {
  const t = T[props.lang];
  const active = stageAt(props.tK);
  const ys = STAGES.map((s) => yOfT(s.tK));
  const yNow = yOfT(props.tK);
  const yMxc = ys[ys.length - 1]!;
  return (
    <svg viewBox={`0 0 ${FW} ${FH}`} role="img" aria-label={t.fridgeAria(fmtTemp(props.tK))}>
      {/* log-temperature axis */}
      <text x={AXIS_X} y={12} text-anchor="middle" font-size="11" style="fill:var(--ink-2)">{t.axis}</text>
      <line x1={AXIS_X} x2={AXIS_X} y1={TOP} y2={yOfT(T_MIN_K)} stroke="var(--ink-2)" stroke-width="1.5" />
      {X_TICKS.map(([e, label]) => (
        <g key={e}>
          <line x1={AXIS_X - 5} x2={AXIS_X} y1={yOfT(10 ** e)} y2={yOfT(10 ** e)} stroke="var(--ink-2)" stroke-width="1.5" />
          <text x={AXIS_X - 8} y={yOfT(10 ** e) + 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">{label}</text>
        </g>
      ))}

      {/* outer vacuum can and nested radiation shields, hanging from their plates */}
      {[0, 1, 2, 3].map((i) => {
        const hw = HALF_WIDTHS[i]!;
        const bottom = 486 - i * 10;
        return (
          <path
            key={`s${i}`}
            d={`M ${CX - hw} ${ys[i]!} V ${bottom - 8} Q ${CX - hw} ${bottom} ${CX - hw + 8} ${bottom} H ${CX + hw - 8} Q ${CX + hw} ${bottom} ${CX + hw} ${bottom - 8} V ${ys[i]!}`}
            fill="none"
            style={`stroke:${stageColor(i)}`}
            stroke-width={i === 0 ? 2 : 1.5}
            stroke-dasharray={i === 0 ? undefined : '5 4'}
            opacity="0.7"
          />
        );
      })}

      {/* support rods between plates, and down to the sample */}
      {ys.slice(1).map((y, i) => {
        const dx = HALF_WIDTHS[i + 1]! - 14;
        return (
          <g key={`r${i}`} stroke="var(--line)" stroke-width="3">
            <line x1={CX - dx} x2={CX - dx} y1={ys[i]!} y2={y} />
            <line x1={CX + dx} x2={CX + dx} y1={ys[i]!} y2={y} />
          </g>
        );
      })}
      <line x1={CX} x2={CX} y1={yMxc} y2={yMxc + 20} stroke="var(--line)" stroke-width="3" />
      <rect x={CX - 20} y={yMxc + 18} width="40" height="18" rx="3" fill="var(--surface)" stroke="var(--accent)" stroke-width="2" />
      <rect x={CX - 9} y={yMxc + 23} width="18" height="8" fill="var(--accent)" />
      <text x={LABEL_X} y={yMxc + 40} font-size="11" style="fill:var(--ink-2)">← {t.sample}</text>

      {/* current temperature */}
      <line x1={AXIS_X} x2={LABEL_X - 8} y1={yNow} y2={yNow} stroke="var(--accent)" stroke-width="2" stroke-dasharray="7 4" />
      <path d={`M ${AXIS_X} ${yNow} l -9 -6 v 12 z`} fill="var(--accent)" />

      {/* plates and labels */}
      {STAGES.map((s, i) => {
        const y = ys[i]!;
        const hw = HALF_WIDTHS[i]!;
        const on = active?.id === s.id;
        const n = thermalPhotons(props.fGHz * GHZ, s.tK);
        // Pointer shortcut only: the svg is one image for assistive technology, and the button row
        // under it offers the same six actions to the keyboard and to screen readers.
        return (
          <g key={s.id} style="cursor:pointer" onClick={() => props.onPick(s.tK)}>
            <rect x={CX - 118} y={y - 13} width={FW - (CX - 118)} height="32" fill="transparent" />
            <rect x={CX - hw} y={y - 5} width={hw * 2} height="10" rx="5" style={`fill:${stageColor(i)};stroke:${on ? 'var(--ink)' : 'var(--surface)'}`} stroke-width={on ? 3 : 1} />
            <text x={LABEL_X} y={y} font-size="13" font-weight="700" style={on ? 'fill:var(--accent)' : undefined}>
              {on ? '▸ ' : ''}{s.name[props.lang]}
            </text>
            <text x={LABEL_X} y={y + 16} font-size="13" style="fill:var(--ink-2)">
              <SvgExponents text={`${s.fromSource ? t.eg : '≈'} ${fmtTemp(s.tK)} · n̄ ${fmtPhotons(n)}`} />
            </text>
          </g>
        );
      })}

      {/* Written last, so that no plate covers it; it lets clicks through to the plate below it. */}
      <text class="halo" x={AXIS_X + 6} y={yNow - 10} font-size="12" font-weight="700" style="fill:var(--accent);pointer-events:none">
        T = {fmtTemp(props.tK)}
      </text>
    </svg>
  );
}

export type FridgeState = typeof DEFAULTS;

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const [s, set] = useUrlState(DEFAULTS);
  return <FridgeView lang={lang} s={s} set={set} />;
}

/** Everything on screen for one state. Separate from Widget so that the tests can render any state. */
export function FridgeView({ lang, s, set }: { lang: Lang; s: FridgeState; set: (patch: Partial<FridgeState>) => void }): JSX.Element {
  const t = T[lang];
  // The URL may carry anything: everything below uses the clamped, 3-digit values only.
  const { f: fGHz, T: tK } = clampState(s);
  const fHz = fGHz * GHZ;

  const a = approximations(fHz, tK);
  const reg = regime(a.x);
  const pe = thermalExcited(fHz, tK);
  const active = stageAt(tK);

  const series = useMemo(
    () => [
      { points: curvePoints(1 * GHZ, N_FLOOR), color: 'var(--c1)', dashed: true },
      { points: curvePoints(10 * GHZ, N_FLOOR), color: 'var(--c2)', dashed: true },
      { points: curvePoints(fHz, N_FLOOR), color: 'var(--c0)' },
    ],
    [fHz],
  );

  const approxRow = (label: string, r: ApproxRow, range: string, value: string): JSX.Element => (
    <tr style={r.valid ? undefined : 'color:var(--ink-2);background:var(--surface-2)'}>
      <th scope="row">{rich(label)}</th>
      <td><Exponents text={value} /></td>
      <td><Exponents text={fmtRelError(r.relError)} /></td>
      <td>{range} {r.valid ? `✓ ${t.inRange}` : `✗ ${t.outRange}`}</td>
    </tr>
  );

  return (
    <div class="w w-col">
      <div class="w-grid">
        <div class="w-col">
          <div class="w-h">{t.fridge}</div>
          <Fridge fGHz={fGHz} tK={tK} lang={lang} onPick={(v) => set({ T: v })} />
          <div class="w-row" role="group" aria-label={t.stageButtons}>
            {STAGES.map((st) => (
              <button type="button" class="btn" key={st.id} aria-pressed={active?.id === st.id} onClick={() => set({ T: st.tK })}>
                {st.short[lang]}{lang === 'zh' ? '：' : ': '}{fmtTemp(st.tK)}
              </button>
            ))}
          </div>
          <p class="w-note">{t.caption}</p>
        </div>

        <div class="w-col">
          <div class="w-panel">
            <h3>{t.controls}</h3>
            <LogSlider label={t.freq} value={fGHz} lo={F_MIN_GHZ} hi={F_MAX_GHZ} format={fmtFreq} onChange={(v) => set({ f: v })} />
            <LogSlider label={t.temp} value={tK} lo={T_MIN_K} hi={T_MAX_K} format={fmtTemp} onChange={(v) => set({ T: v })} />
            <p class="w-note">{t.fNote}</p>
            <p class="w-note">{t.keyNote}</p>
          </div>

          <div class="w-panel">
            <h3>{t.result} <ModeBadge kind="formula" lang={lang} /></h3>
            <div class="w-big" style="font-size:2em"><Exponents text={photonsEquation(a.exact)} /></div>
            <p class="w-note mono">
              {rich(t.formula)}
              {a.exact > 0 && a.exact < 1e-3 && a.exact >= 1e-9 && (
                <>{' '}<span style="display:inline-block;margin-left:0.9em"><Exponents text={t.perMillion(sci(a.exact * 1e6))} /></span></>
              )}
            </p>
            <div class="w-explain" style="margin:0.6em 0">{rich(t.regimes[reg])}</div>
            <Readout
              rows={[
                [rich(t.ratio), <Exponents text={sci(a.x)} />],
                [rich(t.tStar), fmtTemp(characteristicTemperature(fHz))],
                [rich(t.kTh), fmtFreq(thermalFrequency(tK) / GHZ)],
                [rich(t.classicalN), <Exponents text={sci(1 / a.x)} />],
                [<>{rich(t.pe)} <ModeBadge kind="formula" lang={lang} /></>, <Exponents text={fmtPhotons(pe)} />],
              ]}
            />
            <p class="w-note">{rich(t.peNote)}</p>
          </div>

          <div class="w-panel">
            <h3>{t.approx}</h3>
            <div class="w-table-scroll">
              <table class="w-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colExpr}</th>
                    <th scope="col">{t.colValue}</th>
                    <th scope="col">{t.colErr}</th>
                    <th scope="col">{t.colRange}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">{t.exact}</th>
                    <td><strong><Exponents text={fmtPhotons(a.exact)} /></strong></td>
                    <td>—</td>
                    <td><Exponents text={t.exactRange(sci(a.x))} /></td>
                  </tr>
                  {approxRow(t.lowT, a.lowT, LOW_T_RANGE_LABEL, fmtPhotons(a.lowT.value))}
                  {approxRow(t.highT, a.highT, HIGH_T_RANGE_LABEL, fmtSigned(a.highT.value))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="w-panel">
        <h3 style="text-transform:none">{rich(t.chart(fmtFreq(fGHz)))}</h3>
        {/* 760 units wide: on a narrow screen the chart keeps a readable width and scrolls sideways.
            The grey lines carry their temperatures, never a stage name such as "50 K", on this kelvin axis. */}
        <div class="w-scroll">
          <Curve
            series={series}
            xRange={[LOG_T_MIN, LOG_T_MAX]}
            yRange={[N_FLOOR, N_CEIL]}
            xTicks={X_TICKS}
            yTicks={Y_TICKS}
            hLines={[{ y: 0, color: 'var(--bad)', label: 'n̄ = 1' }]}
            vLines={STAGES.filter((st) => st.fromSource).map((st) => ({ x: Math.log10(st.tK), color: 'var(--ink-2)', label: fmtTemp(st.tK) }))}
            markers={[{ x: Math.log10(tK), y: Math.min(N_CEIL, logClip(a.exact, N_FLOOR)), color: 'var(--accent)', label: photonsEquation(a.exact) }]}
            xLabel={t.xLabel}
            yLabel={t.yLabel}
            width={760}
            height={320}
            ariaLabel={t.chartAria(fmtFreq(fGHz), fmtTemp(tK), fmtPhotons(a.exact))}
          />
        </div>
        <p class="w-note">{rich(t.chartNote)}</p>
      </div>
    </div>
  );
}
