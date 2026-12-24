/** Topic 6 — Grover search. Physics: docs/physics.md §6. */
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { groverOptimal, groverSuccess, groverTheta } from '../../core';
import type { Lang } from '../../platform/i18n';
import { Bars, Curve } from '../../platform/ui/charts';
import { ModeBadge, Readout, SeedInput, Slider, clampSeed } from '../../platform/ui/controls';
import { fx, pct } from '../../platform/ui/format';
import { useStepKeys, useUrlState } from '../../platform/ui/hooks';
import { type Sampler, useSampler } from '../../platform/ui/useSampler';
import {
  ampValueFont, AMP_CATEGORY_FONT, AMP_CATEGORY_Y, AMP_CHART, AMP_SUB_Y, ANGLE_DECIMALS, type AmpStep, type Change, FULL_BARS_MAX,
  N_QUBITS_MAX, N_QUBITS_MIN, PLANE, SHOT_OPTIONS, THETA_DECIMALS, ampStep, ampValueBaseline, ampValueBox, ampY, clampParams, clampShotOption,
  classicalMeanQueries, classicalSeries, classicalSuccess, degrees, diffuse, distinctDecimals, fullAmplitudes, kStatus, keyScaling, markedIndices,
  oracleMeanMove, peakSuccess, planeLabels, planePoint, reflectAngle, standardError, stateAngle, stepNext, stepPrev, successSeries,
} from './logic';

/** URL state. Every value is validated before use: clampParams (n, M, k, half), clampShotOption, clampSeed. */
export const DEFAULTS = { n: 3, M: 1, k: 0, half: false, zoom: false, shots: 1000, seed: 1 };
export type GroverState = typeof DEFAULTS;

/** Fixed decimals with a real minus sign (−), as in the page text. */
function fm(v: number, digits: number): string {
  return fx(v, digits).replace('-', '−');
}
/** An angle given in radians, printed in degrees. */
function degText(rad: number, digits: number): string {
  return `${fm(degrees(rad), digits)}°`;
}

/** Bilingual strings (exported for the render test). */
export const T = {
  zh: {
    setup: '搜尋問題',
    nLabel: '量子位元數 n',
    mLabel: '標記項目數 M',
    kLabel: '迭代次數 k',
    items: '個項目',
    back: '◀ 上一步',
    fwd: '下一步 ▶',
    reset: '重設（k = 0）',
    toOpt: '跳到最佳 k',
    keys: '鍵盤：→ 前進半步（先 oracle，再擴散；兩個名詞見下方第一個任務），← 退半步，R 回到 k = 0。焦點在滑桿上時，方向鍵移動的是那個滑桿（k 滑桿一次跳一整次迭代）；要走半步請用上面的按鈕。',
    geo: '幾何圖像：每次迭代轉 2θ',
    geoAria: '二維平面上的狀態向量',
    amp: '振幅（實數，可正可負）',
    ampAria: '各項目的振幅長條圖',
    zoom: '放大縱軸（看未標記項目與平均線；標記項目可能超出刻度）',
    mean: '平均',
    eachMarked: '每個標記項目',
    eachUnmarked: '每個未標記項目',
    markedAt: (list: string) => `標記項目的索引：${list}`,
    markedSpread: (m: number) => `${m} 個標記項目平均散佈在索引上`,
    summary: (n: number) => `N = ${n} 太多，改畫兩根代表：同一類的項目振幅完全相同。`,
    ghost: '虛線框＝擴散步驟之後（對平均線鏡射）',
    afterK: (k: number, a: string, p: string) => `做完 ${k} 次迭代：狀態在 (2k+1)θ = ${a}，成功率 sin² = ${p}。`,
    start: (a: string, p: string) => `起點：所有項目振幅相同，狀態在 θ = ${a}，成功率 M/N = ${p}（等於亂猜一次）。`,
    constant: 'θ = 45°：每次迭代轉 90°，不管 k 是多少，成功率都是 50%，多做迭代沒有用。',
    before: (kopt: number) => `還沒到第一個峰（k_opt = ${kopt}）：下一次迭代會讓成功率上升。`,
    peak: '這是第一個峰（k = k_opt）：下一次迭代會讓成功率下降。',
    past: (kopt: number, pk: string, next: string) => `已經轉過第一個峰（k_opt = ${kopt}，那時的成功率是 ${pk}）。成功率隨 k 來回振盪：${next}`,
    next: { up: '下一次迭代會讓它上升。', down: '下一次迭代會讓它下降。', same: '下一次迭代不會改變它。' },
    sep: '',
    halfMsg: (k: number, a0: string, a1: string, mean: string, a2: string, u2: string) =>
      `第 ${k} 次迭代的前半：oracle 把標記項目的振幅變號（${a0} → ${a1}）。機率一個都沒變，但全體振幅的平均${mean}。接著擴散步驟把每個振幅對平均線鏡射：標記項目變成 ${a2}，其餘變成 ${u2}。`,
    meanMove: { down: (m0: string, m1: string) => `從 ${m0} 降到 ${m1}`, up: (m0: string, m1: string) => `從 ${m0} 升到 ${m1}` },
    meanSame: (m0: string) => `幾乎不變（仍約 ${m0}）`,
    now: '現在的成功率',
    theta: 'θ = arcsin√(M/N)',
    angle: '目前角度 (2k+1)θ',
    angleHalf: '目前角度 −(2k+1)θ（oracle 之後）',
    afterOracle: (a: string) => `${a}（oracle 之後）`,
    kopt: '最佳迭代次數 k_opt（第一個峰）',
    pPeak: 'k_opt 時的成功率',
    cNow: '古典：查 k 次再猜一次的成功率',
    cMean: '古典：找到標記項目為止的平均查詢次數 (N+1)/(M+1)',
    ratio: '古典平均查詢次數 ÷ k_opt',
    curve: '成功率對迭代次數',
    curveAria: '成功率對迭代／查詢次數 k 的曲線：Grover，以及古典隨機搜尋（查 k 次後再猜一次）',
    quantum: 'Grover',
    classical: '古典：查 k 次再猜一次',
    curveNote: '橫軸對兩條線都是 oracle／查詢次數 k，兩邊用同一把尺：用掉 k 次之後交出一個不再驗證的答案（Grover 量測一次；古典沒查到就從沒查過的項目裡猜一個），所以 k = 0 時兩條線都是 M/N。Grover 的值由 Born rule 算出，古典線是組合公式的值，而且不會下降。',
    curveOsc: 'Grover 過了第一個峰就下降，之後隨 k 來回振盪。',
    curveFlat: 'θ = 45° 時 Grover 的成功率是一條 50% 的水平線。',
    kAxis: '迭代／查詢次數 k',
    pAxis: '成功率',
    sampling: '跑很多次再量測',
    run: '執行並量測',
    shotsLabel: '取樣次數',
    shotsOption: (v: number) => `${v} 次`,
    busy: '取樣中…',
    showExact: '回到精確機率',
    hit: '量到標記項目',
    miss: '量到其他',
    sampledNote: '每一次都重新跑 k 次迭代再量一次。虛線是精確機率，誤差棒是 ±1 個標準誤差（standard error）。',
    sampledLine: (hit: number, shots: number, est: string, exact: string, se: string) => `量到標記項目：${hit} / ${shots} = ${est}（精確值 ${exact}，標準誤差 ${se} 個百分點）`,
    sampleError: '取樣沒有完成，沒有結果可以顯示。請再按一次「執行並量測」。',
    exactNote: '由 Born rule 算出：所有標記項目的振幅平方和。',
    table: '金鑰搜尋的尺度：平方加速，不是指數加速',
    bits: '金鑰長度（位元）',
    cCol: '古典平均嘗試次數 ≈',
    qCol: 'Grover 循序 oracle 呼叫 ≈',
    tableNote: '近似式 2^(b−1) 與 (π/4)·2^(b/2) 適用於 M = 1、N = 2^b ≫ 1。指數減半，不是變成多項式。',
    projection: '在 |β⟩ 上的投影',
    // in words: the printed projection is rounded, so "0.9997² = 0.9995" would not check by hand
    squared: '投影的平方',
    oracle: 'oracle：對 |α⟩ 軸鏡射',
    diffusion: '擴散：對 |s⟩ 鏡射',
    alphaNote: '|α⟩＝所有未標記項目的等權疊加（superposition），|β⟩＝所有標記項目的等權疊加，|s⟩＝起始的均勻疊加。',
  },
  en: {
    setup: 'The search problem',
    nLabel: 'qubits n',
    mLabel: 'marked items M',
    kLabel: 'iterations k',
    items: 'items',
    back: '◀ Back',
    fwd: 'Step ▶',
    reset: 'Reset (k = 0)',
    toOpt: 'Jump to optimal k',
    keys: 'Keys: → half a step forward (oracle, then diffusion; both terms are explained in the first task below), ← half a step back, R back to k = 0. While a slider has focus the arrow keys move that slider instead (the k slider jumps whole iterations); use the buttons above for half steps.',
    geo: 'Geometry: each iteration rotates by 2θ',
    geoAria: 'State vector in the two-dimensional plane',
    amp: 'Amplitudes (real, may be negative)',
    ampAria: 'Bar chart of the amplitude of each item',
    zoom: 'Zoom in on the unmarked items and the mean (marked bars may run off the scale)',
    mean: 'mean',
    eachMarked: 'each marked item',
    eachUnmarked: 'each unmarked item',
    markedAt: (list: string) => `Marked indices: ${list}`,
    markedSpread: (m: number) => `${m} marked items, spread evenly over the indices`,
    summary: (n: number) => `N = ${n} is too many bars: two representatives are drawn, since all items of one kind share the same amplitude.`,
    ghost: 'Dashed outlines = after the diffusion step (mirror image about the mean line)',
    afterK: (k: number, a: string, p: string) => `After ${k} iteration${k === 1 ? '' : 's'}: the state sits at (2k+1)θ = ${a}; success probability sin² = ${p}.`,
    start: (a: string, p: string) => `Start: all amplitudes equal, state at θ = ${a}, success probability M/N = ${p} (one blind guess).`,
    constant: 'θ = 45°: every iteration turns the state by 90°, so the success probability is 50% whatever k is; more iterations gain nothing.',
    before: (kopt: number) => `Not at the first peak yet (k_opt = ${kopt}): the next iteration raises the success probability.`,
    peak: 'This is the first peak (k = k_opt): the next iteration lowers the success probability.',
    past: (kopt: number, pk: string, next: string) => `Past the first peak (k_opt = ${kopt}, where the success probability was ${pk}). The success probability oscillates with k: ${next}`,
    next: { up: 'the next iteration raises it.', down: 'the next iteration lowers it.', same: 'the next iteration leaves it unchanged.' },
    sep: ' ',
    halfMsg: (k: number, a0: string, a1: string, mean: string, a2: string, u2: string) =>
      `First half of iteration ${k}: the oracle flips the sign of the marked amplitudes (${a0} → ${a1}). No probability has changed, but the mean of all amplitudes ${mean}. The diffusion step then mirrors every amplitude about the mean line: the marked ones become ${a2}, the others ${u2}.`,
    meanMove: { down: (m0: string, m1: string) => `drops from ${m0} to ${m1}`, up: (m0: string, m1: string) => `rises from ${m0} to ${m1}` },
    meanSame: (m0: string) => `hardly moves (still about ${m0})`,
    now: 'Success probability now',
    theta: 'θ = arcsin√(M/N)',
    angle: 'current angle (2k+1)θ',
    angleHalf: 'current angle −(2k+1)θ (after the oracle)',
    afterOracle: (a: string) => `${a} (after the oracle)`,
    kopt: 'optimal iterations k_opt (first peak)',
    pPeak: 'success probability at k_opt',
    cNow: 'classical success probability: k queries, then one guess',
    cMean: 'classical: average number of queries until a marked item is found, (N+1)/(M+1)',
    ratio: 'classical average queries ÷ k_opt',
    curve: 'Success probability versus iterations',
    curveAria: 'Success probability versus iterations / queries k: Grover, and classical random search (k queries, then one guess)',
    quantum: 'Grover',
    classical: 'classical: k queries + 1 guess',
    curveNote: 'For both curves the horizontal axis counts oracle calls / queries k, and both are scored the same way: spend k of them, then hand in one answer that is not checked again (Grover measures once; the classical searcher, if its queries found nothing, guesses one of the items it has not queried). So at k = 0 both curves equal M/N. Grover\'s values come from the Born rule; the classical curve is a counting formula and never falls.',
    curveOsc: 'Grover falls once past its first peak and then keeps oscillating with k.',
    curveFlat: 'At θ = 45° Grover\'s success probability is a flat line at 50%.',
    kAxis: 'iterations / queries k',
    pAxis: 'success probability',
    sampling: 'Run it many times and measure',
    run: 'Run and measure',
    shotsLabel: 'number of shots',
    shotsOption: (v: number) => `${v} shots`,
    busy: 'Sampling…',
    showExact: 'Back to exact probabilities',
    hit: 'marked item',
    miss: 'anything else',
    sampledNote: 'Each run repeats the k iterations and measures once. Dashed lines: exact probabilities; error bars: ±1 standard error.',
    sampledLine: (hit: number, shots: number, est: string, exact: string, se: string) => `marked item: ${hit} / ${shots} = ${est} (exact ${exact}, standard error ${se} percentage points)`,
    sampleError: 'Sampling did not finish, so there is no result to show. Press "Run and measure" again.',
    exactNote: 'From the Born rule: the sum of squared amplitudes of the marked items.',
    table: 'Key-search scaling: quadratic, not exponential',
    bits: 'key length (bits)',
    cCol: 'classical mean trials ≈',
    qCol: 'Grover sequential oracle calls ≈',
    tableNote: 'The approximations 2^(b−1) and (π/4)·2^(b/2) hold for M = 1 and N = 2^b ≫ 1. The exponent is halved; it does not become polynomial.',
    projection: 'projection on |β⟩',
    squared: 'its square',
    oracle: 'oracle: mirror in the |α⟩ axis',
    diffusion: 'diffusion: mirror in |s⟩',
    alphaNote: '|α⟩ = equal superposition of all unmarked items, |β⟩ = equal superposition of all marked items, |s⟩ = the uniform starting state.',
  },
} as const;

const KEY_BITS = [4, 8, 16, 32, 64, 128, 256];
const C_MARK = 'var(--c1)';
const C_REST = 'var(--c0)';

/** Polyline along a circular arc of radius r from angle a0 to a1 (mathematical orientation, y up). */
function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 0.05));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / steps;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy - r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
}

function Arrow(p: { cx: number; cy: number; r: number; a: number; color: string; width?: number; dashed?: boolean; opacity?: number }): JSX.Element {
  const tx = p.cx + p.r * Math.cos(p.a);
  const ty = p.cy - p.r * Math.sin(p.a);
  const h = 11;
  const w = 0.42;
  const head = [
    `${tx},${ty}`,
    `${tx - h * Math.cos(p.a - w)},${ty + h * Math.sin(p.a - w)}`,
    `${tx - h * Math.cos(p.a + w)},${ty + h * Math.sin(p.a + w)}`,
  ].join(' ');
  return (
    <g opacity={p.opacity ?? 1}>
      <line x1={p.cx} y1={p.cy} x2={tx} y2={ty} stroke={p.color} stroke-width={p.width ?? 3} stroke-dasharray={p.dashed ? '6 4' : undefined} stroke-linecap="round" />
      <polygon points={head} fill={p.color} />
    </g>
  );
}

/** The (|α⟩, |β⟩) plane: state vector, trail, θ and 2θ, the two reflections of a half-step, projection on |β⟩. */
function Plane(p: { theta: number; k: number; half: boolean; N: number; M: number; t: (typeof T)[Lang]; ariaLabel: string }): JSX.Element {
  const { theta, k, half, t } = p;
  const { W, H, cx, cy, R } = PLANE;
  const cur = stateAngle(p.N, p.M, k, half); // what is drawn solid
  const before = stateAngle(p.N, p.M, k, false);
  const after = reflectAngle(cur, theta); // only used when half: where the diffusion sends it
  const tip = planePoint;
  const [tx, ty] = tip(cur);
  const sinNow = Math.sin(cur);
  const trail = Array.from({ length: k }, (_, j) => (2 * j + 1) * theta);
  const labels = planeLabels(p.N, p.M, k, half);
  const [sx, sy] = tip(theta, R + 16);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.ariaLabel}>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--line)" stroke-width="1.5" />
      <line x1={cx - R - 14} x2={cx + R + 14} y1={cy} y2={cy} stroke="var(--grid)" stroke-width="1.5" />
      <line x1={cx} x2={cx} y1={cy - R - 14} y2={cy + R + 14} stroke="var(--grid)" stroke-width="1.5" />
      <text x={cx + R + 18} y={cy + 20} font-size="15">|α⟩</text>
      <text x={cx} y={cy - R - 20} font-size="15" text-anchor="middle">|β⟩</text>

      {/* |s⟩: starting direction and mirror line of the diffusion step */}
      <line
        x1={cx - (half ? (R + 8) * Math.cos(theta) : 0)}
        y1={cy + (half ? (R + 8) * Math.sin(theta) : 0)}
        x2={cx + (R + 8) * Math.cos(theta)}
        y2={cy - (R + 8) * Math.sin(theta)}
        stroke="var(--c2)"
        stroke-width="1.5"
        stroke-dasharray="5 4"
      />
      <text x={sx} y={sy - 6} font-size="14" style="fill:var(--c2)">|s⟩</text>

      {/* θ between |α⟩ and |s⟩ */}
      <polyline points={arcPoints(cx, cy, PLANE.thetaArc, 0, theta)} fill="none" stroke="var(--c2)" stroke-width="2" />

      {/* earlier iterations */}
      {trail.map((a, j) => {
        const [x, y] = tip(a);
        const recent = k - j <= 6;
        return (
          <g key={j} opacity={recent ? 0.5 : 0.25}>
            {recent && <line x1={cx} y1={cy} x2={x} y2={y} stroke={C_REST} stroke-width="1" />}
            <circle cx={x} cy={y} r="3" fill={C_REST} />
          </g>
        );
      })}

      {/* the step 2θ; a small one is drawn outside the circle, clear of the arrows */}
      {labels.step && (
        <polyline points={arcPoints(cx, cy, labels.stepOutside ? R + 6 : PLANE.stepArc, half ? before : before - 2 * theta, half ? before + 2 * theta : before)} fill="none" stroke="var(--accent)" stroke-width="2.5" />
      )}

      {/* half-step: the two reflections */}
      {half && (
        <g>
          <Arrow cx={cx} cy={cy} r={R} a={before} color={C_REST} opacity={0.4} />
          <line x1={tip(before)[0]} y1={tip(before)[1]} x2={tx} y2={ty} stroke={C_MARK} stroke-width="1.5" stroke-dasharray="2 4" />
          <line x1={tx} y1={ty} x2={tip(after)[0]} y2={tip(after)[1]} stroke="var(--c2)" stroke-width="1.5" stroke-dasharray="2 4" />
          <Arrow cx={cx} cy={cy} r={R} a={after} color={C_REST} dashed width={2} opacity={0.75} />
        </g>
      )}

      {/* projection on |β⟩: its square is the success probability */}
      <line x1={tx} y1={ty} x2={cx} y2={ty} stroke="var(--ink-2)" stroke-width="1.2" stroke-dasharray="4 3" />
      <line x1={cx} y1={cy} x2={cx} y2={ty} stroke={C_MARK} stroke-width="6" stroke-linecap="round" opacity="0.85" />

      <Arrow cx={cx} cy={cy} r={R} a={cur} color={half ? C_MARK : C_REST} width={3.5} />
      <circle cx={cx} cy={cy} r="3.5" fill="var(--ink)" />

      {/* the angle labels come last: whatever passes behind them is cut out by their halo */}
      {labels.leader && (
        <g stroke="var(--c2)" fill="var(--c2)">
          <line x1={labels.leader[0]} y1={labels.leader[1]} x2={labels.leader[2]} y2={labels.leader[3]} stroke="var(--surface)" stroke-width="4" />
          <line x1={labels.leader[0]} y1={labels.leader[1]} x2={labels.leader[2]} y2={labels.leader[3]} stroke-width="1.3" />
          <circle cx={labels.leader[2]} cy={labels.leader[3]} r="2" stroke="none" />
        </g>
      )}
      <text class="halo" x={labels.theta.x} y={labels.theta.y + 4.5} font-size="13" text-anchor="middle" style="fill:var(--c2)">θ</text>
      {labels.step && (
        <text class="halo" x={labels.step.x} y={labels.step.y + 5} font-size="14" font-weight="700" text-anchor="middle" style="fill:var(--accent)">2θ</text>
      )}

      <text x={8} y={H - 26} font-size="13">
        <tspan style={`fill:${C_MARK}`} font-weight="700">▍</tspan>
        {t.projection} = {fm(sinNow, 4)}　→　P = {t.squared} = {fx(sinNow * sinNow, 4)}
      </text>
      {half && (
        <text x={8} y={H - 6} font-size="12">
          <tspan style={`fill:${C_MARK}`}>{t.oracle}</tspan>　<tspan style="fill:var(--c2)">{t.diffusion}</tspan>
        </text>
      )}
    </svg>
  );
}

/** Signed real amplitudes with the mean line; all N bars when N ≤ 64, otherwise one bar per kind of item. */
function AmpChart(p: { N: number; M: number; step: AmpStep; all: Float64Array | null; marked: readonly number[]; half: boolean; zoom: boolean; t: (typeof T)[Lang]; ariaLabel: string }): JSX.Element {
  const { N, M, step, all, half, t } = p;
  const { W, H, padL, padR } = AMP_CHART;
  const next = diffuse(step); // drawn as outlines during a half-step
  const peak = p.zoom
    ? 1.6 * Math.max(Math.abs(step.unmarked), Math.abs(step.mean), 1 / Math.sqrt(N)) // marked bars may run off the scale
    : 1 / Math.sqrt(M);
  const y = (v: number): number => ampY(v, peak); // values off the scale are drawn at its end
  const isMarked = new Set(p.marked);
  const bars: Array<{ v: number; ghost: number; color: string; label: string; sub?: string }> = all
    ? Array.from(all, (v, i) => ({
        v,
        ghost: isMarked.has(i) ? next.marked : next.unmarked,
        color: isMarked.has(i) ? C_MARK : C_REST,
        label: N <= 16 || (isMarked.has(i) && M <= 8) ? String(i) : '',
      }))
    : [
        { v: step.marked, ghost: next.marked, color: C_MARK, label: t.eachMarked, sub: `× ${M}` },
        { v: step.unmarked, ghost: next.unmarked, color: C_REST, label: t.eachUnmarked, sub: `× ${N - M}` },
      ];
  const n = bars.length;
  const bw = (W - padL - padR) / n;
  const inner = all ? Math.max(bw * 0.78, 1) : bw * 0.42;
  const digits = peak < 0.2 ? 3 : 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={p.ariaLabel}>
      {[-peak, -peak / 2, 0, peak / 2, peak].map((v) => (
        <g key={v}>
          <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--grid)" stroke-width={v === 0 ? 2 : 1} />
          <text x={padL - 6} y={y(v) + 4} text-anchor="end" font-size="11" style="fill:var(--ink-2)">{fm(v, digits)}</text>
        </g>
      ))}
      {bars.map((b, i) => {
        const x = padL + i * bw + (bw - inner) / 2;
        return (
          <g key={i}>
            <rect x={x} y={Math.min(y(b.v), y(0))} width={inner} height={Math.abs(y(b.v) - y(0))} fill={b.color} />
            {half && (
              <rect x={x} y={Math.min(y(b.ghost), y(0))} width={inner} height={Math.abs(y(b.ghost) - y(0))} fill="none" stroke="var(--ink-2)" stroke-width="1.2" stroke-dasharray="3 2" />
            )}
            {b.label && (
              <text x={x + inner / 2} y={AMP_CATEGORY_Y} text-anchor="middle" font-size={all ? (n > 16 ? 10 : 12) : AMP_CATEGORY_FONT} style={`fill:${all && b.color === C_MARK ? C_MARK : 'var(--ink)'}`}>
                {b.label}
              </text>
            )}
            {b.sub && <text x={x + inner / 2} y={AMP_SUB_Y} text-anchor="middle" font-size="12" style="fill:var(--ink-2)">{b.sub}</text>}
          </g>
        );
      })}
      {/* mean of all N amplitudes */}
      <line x1={padL} x2={W - padR} y1={y(step.mean)} y2={y(step.mean)} stroke="var(--ink)" stroke-width="1.8" stroke-dasharray="7 4" />
      {/* the number at the bar end (under a negative bar: in the free band above the category labels), on
          a plate that covers the sides of the next step's outline; it stands clear of the mean line and of
          the end of the outline */}
      {(!all || n <= 8) && bars.map((b, i) => {
        const text = fm(b.v, 4);
        const mid = padL + (i + 0.5) * bw;
        const size = ampValueFont(n);
        const base = ampValueBaseline(b.v, peak, step.mean, size, half ? b.ghost : null);
        const box = ampValueBox(base, size);
        return (
          <g key={`v${i}`}>
            <rect class="value-plate" x={mid - (text.length * size * 0.61) / 2} y={box.top} width={text.length * size * 0.61} height={box.bottom - box.top} fill="var(--surface)" />
            <text x={mid} y={base} text-anchor="middle" font-size={size}>{text}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** The sampler as the view needs it (the real hook in the page, a stub in the render tests). */
export type SamplerView = Pick<Sampler, 'counts' | 'busy' | 'error' | 'run' | 'clear'>;

/** The whole widget as a function of the URL state: no state of its own. */
export function GroverView({ lang, s, set, sampler }: { lang: Lang; s: GroverState; set: (patch: Partial<GroverState>) => void; sampler: SamplerView }): JSX.Element {
  const t = T[lang];
  // Everything read from the URL is validated here, and only the validated values are used below.
  const { n, N, M, k, kmax, half } = clampParams(s.n, s.M, s.k, s.half);
  const shots = clampShotOption(s.shots);
  const seed = clampSeed(s.seed);
  const zoom = s.zoom === true;

  const theta = groverTheta(N, M);
  const kopt = groverOptimal(N, M);
  const p = groverSuccess(N, M, k); // the oracle half-step changes no probability
  const pPeak = peakSuccess(N, M);
  const status = kStatus(N, M, k);
  const step = ampStep(N, M, k, half);
  const before = ampStep(N, M, k, false);
  const marked = useMemo(() => markedIndices(N, M), [N, M]);
  const all = useMemo(() => (N <= FULL_BARS_MAX ? fullAmplitudes(N, M, k, half) : null), [N, M, k, half]);
  const quantum = useMemo(() => successSeries(N, M, kmax), [N, M, kmax]);
  const classical = useMemo(() => classicalSeries(N, M, kmax), [N, M, kmax]);
  const cNow = classicalSuccess(N, M, k);
  const cMean = classicalMeanQueries(N, M);

  // A sample belongs to one setting: any change of it forgets the result. The effect can run after a quick
  // press on the button that follows the change, so it must not cancel a run started for the new setting.
  const clear = sampler.clear;
  const key = [N, M, k, shots, seed].join('/');
  const runKey = useRef<string | null>(null);
  useEffect(() => {
    if (runKey.current !== key) clear();
  }, [key, clear]);
  const runSample = (): void => {
    runKey.current = key;
    sampler.run([{ probs: [...probs], shots, seed }]);
  };

  const go = (st: { k: number; half: boolean }): void => set({ k: st.k, half: st.half });
  const next = (): void => go(stepNext({ k, half }, kmax));
  const prev = (): void => go(stepPrev({ k, half }));
  const reset = (): void => go({ k: 0, half: false });
  useStepKeys({ next, prev, reset });

  const counts = sampler.counts?.[0];
  const sampled = counts !== undefined && counts.length === 2;
  const probs = [p, 1 - p];
  const est = sampled ? [counts[0]! / shots, counts[1]! / shots] : probs;
  const stderr = standardError(p, shots);

  // (2k+1)θ after k iterations; −(2k+1)θ once the oracle of the next iteration has mirrored the state in the |α⟩ axis.
  const angle = stateAngle(N, M, k, half);
  const angleText = degText(angle, ANGLE_DECIMALS);
  const xStep = Math.max(1, Math.ceil(kmax / 8));
  const xTicks = Array.from({ length: Math.floor(kmax / xStep) + 1 }, (_, i) => [i * xStep, String(i * xStep)] as const);

  let message: string;
  if (half) {
    const after = diffuse(step);
    // four decimals, or six where four would print the same number twice
    const meanDigits = distinctDecimals(before.mean, step.mean);
    const ampDigits = distinctDecimals(before.marked, step.marked);
    const m0 = fm(before.mean, meanDigits);
    const m1 = fm(step.mean, meanDigits);
    const move: Change = m0 === m1 ? 'same' : oracleMeanMove(N, M, k);
    const mean = move === 'same' ? t.meanSame(m0) : t.meanMove[move](m0, m1);
    message = t.halfMsg(k + 1, fm(before.marked, ampDigits), fm(step.marked, ampDigits), mean, fm(after.marked, 4), fm(after.unmarked, 4));
  } else {
    const head = k === 0 ? t.start(angleText, fx(p, 4)) : t.afterK(k, angleText, fx(p, 4));
    const tail =
      status.place === 'constant'
        ? t.constant
        : status.place === 'before'
          ? k === 0
            ? ''
            : t.before(kopt)
          : status.place === 'peak'
            ? t.peak
            : t.past(kopt, pct(pPeak, 2), t.next[status.next]);
    message = tail ? `${head}${t.sep}${tail}` : head;
  }
  const markedList = marked.join(', ');

  return (
    <div class="w w-col">
      <div class="w-grid">
        <div class="w-col">
          <div class="w-panel">
            <h3>{t.geo}</h3>
            <Plane theta={theta} k={k} half={half} N={N} M={M} t={t} ariaLabel={`${t.geoAria}, k = ${k}${half ? ' + ½' : ''}, ${half ? t.afterOracle(angleText) : angleText}`} />
            <p class="w-note">{t.alphaNote}</p>
          </div>
        </div>

        <div class="w-col">
          <div class="w-panel">
            <h3>{t.setup}</h3>
            <Slider label={t.nLabel} value={n} min={N_QUBITS_MIN} max={N_QUBITS_MAX} step={1} format={(v) => `${v} → N = ${2 ** v}`} onChange={(v) => set({ n: v, M: Math.min(M, 2 ** v / 2), k: 0, half: false })} />
            <Slider label={t.mLabel} value={M} min={1} max={N / 2} step={1} format={(v) => `M = ${v}`} onChange={(v) => set({ M: v, k: 0, half: false })} />
            <Slider label={t.kLabel} value={k} min={0} max={kmax} step={1} format={(v) => `k = ${v}${half ? ' + ½' : ''}`} onChange={(v) => set({ k: v, half: false })} />
            <div class="w-row" style="margin-top:0.5em">
              <button type="button" class="btn" onClick={prev} disabled={k === 0 && !half}>{t.back}</button>
              <button type="button" class="btn primary" onClick={next} disabled={k >= kmax}>{t.fwd}</button>
              <button type="button" class="btn" onClick={() => go({ k: kopt, half: false })}>{t.toOpt}</button>
              <button type="button" class="btn" onClick={reset}>{t.reset}</button>
            </div>
            <p class="w-note">{t.keys}</p>
          </div>

          <div class="w-panel">
            <h3>{t.now} <ModeBadge sampled={false} lang={lang} /></h3>
            <div class="w-big" style={`font-size:2.2em;color:${status.worseThanFirstPeak ? 'var(--warn)' : 'var(--accent)'}`}>
              {pct(p, 2)} <span style="font-size:0.5em;color:var(--ink-2)">= sin²({angleText})</span>
            </div>
            <Readout
              rows={[
                [t.theta, degText(theta, THETA_DECIMALS)],
                [half ? t.angleHalf : t.angle, angleText],
                [t.kopt, String(kopt)],
                [t.pPeak, pct(pPeak, 2)],
                [<>{t.cNow} <ModeBadge kind="formula" lang={lang} /></>, pct(cNow, 2)],
                [t.cMean, fx(cMean, 2)],
                [t.ratio, kopt > 0 ? `${fx(cMean / kopt, 1)}×` : '—'],
              ]}
            />
          </div>
          <div class="w-explain">{message}</div>
        </div>
      </div>

      <div class="w-grid">
        <div class="w-panel">
          <h3>{t.amp}</h3>
          <AmpChart N={N} M={M} step={step} all={all} marked={marked} half={half} zoom={zoom} t={t} ariaLabel={`${t.ampAria}, k = ${k}${half ? ' + ½' : ''}`} />
          <div class="w-row" style="font-size:0.85em;gap:1em">
            <span><span style={`color:${C_MARK}`}>■</span> {t.eachMarked} {fm(step.marked, 4)}</span>
            <span><span style={`color:${C_REST}`}>■</span> {t.eachUnmarked} {fm(step.unmarked, 4)}</span>
            <span><strong>┅ {t.mean} {fm(step.mean, 4)}</strong></span>
            <label class="w-row" style="flex-wrap:nowrap">
              <input type="checkbox" checked={zoom} onChange={(e) => set({ zoom: (e.currentTarget as HTMLInputElement).checked })} />
              {t.zoom}
            </label>
          </div>
          <p class="w-note">
            {all ? (M <= 8 ? t.markedAt(markedList) : t.markedSpread(M)) : t.summary(N)}
            {half ? `　${t.ghost}` : ''}
          </p>
        </div>

        <div class="w-panel">
          <h3>{t.curve} <ModeBadge sampled={false} lang={lang} /></h3>
          <Curve
            series={[
              { points: quantum, color: C_REST, label: t.quantum },
              ...(kmax <= 40 ? [{ points: quantum, color: C_REST, dots: true }] : []),
              { points: classical, color: 'var(--c2)', dashed: true, label: t.classical },
            ]}
            xRange={[0, kmax]}
            yRange={[0, 1.18]}
            xTicks={xTicks}
            yTicks={[[0, '0'], [0.25, '0.25'], [0.5, '0.5'], [0.75, '0.75'], [1, '1']]}
            vLines={[{ x: kopt, color: 'var(--accent)' }]}
            markers={[{ x: k, y: p, color: C_MARK }]}
            xLabel={`${t.kAxis}　┆ k_opt = ${kopt}`}
            yLabel={t.pAxis}
            height={270}
            ariaLabel={t.curveAria}
          />
          <p class="w-note">{`${t.curveNote}${t.sep}${status.place === 'constant' ? t.curveFlat : t.curveOsc}`}</p>
        </div>
      </div>

      <div class="w-grid">
        <div class="w-panel">
          <h3>{t.sampling} <ModeBadge sampled={sampled} lang={lang} shots={shots} /></h3>
          <Bars
            values={est}
            labels={[t.hit, t.miss]}
            max={1}
            height={170}
            color={(i) => (i === 0 ? C_MARK : C_REST)}
            reference={sampled ? probs : undefined}
            errors={sampled ? [stderr, stderr] : undefined}
            showValues
            valueDigits={sampled ? Math.max(3, Math.round(Math.log10(shots))) : 3} // every frequency hits/shots exactly
            yLabel="P"
            ariaLabel={t.sampling}
          />
          <p class="w-note">{sampled ? t.sampledNote : t.exactNote}</p>
          {sampled && <p class="w-note mono">{t.sampledLine(counts[0]!, shots, pct(est[0]!, 2), pct(p, 2), fx(100 * stderr, 2))}</p>}
          {sampler.error && <p class="w-note" role="alert" style="color:var(--warn)">{t.sampleError}</p>}
          <div class="w-row" style="margin-top:0.5em">
            <button type="button" class="btn primary" disabled={sampler.busy} onClick={runSample}>
              {sampler.busy ? t.busy : t.run}
            </button>
            <select value={shots} onChange={(e) => set({ shots: clampShotOption(Number((e.currentTarget as HTMLSelectElement).value)) })} aria-label={t.shotsLabel}>
              {SHOT_OPTIONS.map((v) => <option value={v} key={v}>{t.shotsOption(v)}</option>)}
            </select>
            <SeedInput value={seed} onChange={(v) => set({ seed: v })} lang={lang} />
            {sampled && <button type="button" class="btn" onClick={sampler.clear}>{t.showExact}</button>}
          </div>
        </div>

        <div class="w-panel">
          <h3>{t.table}</h3>
          <table class="w-table">
            <thead>
              <tr><th>{t.bits}</th><th>{t.cCol}</th><th>{t.qCol}</th></tr>
            </thead>
            <tbody>
              {KEY_BITS.map((b) => {
                const sc = keyScaling(b);
                return (
                  <tr key={b}>
                    <td>{b}</td>
                    <td>2<sup>{sc.classicalLog2}</sup></td>
                    <td>2<sup>{fx(sc.groverLog2, 2)}</sup></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p class="w-note">{t.tableNote}</p>
        </div>
      </div>
    </div>
  );
}

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const [s, set] = useUrlState(DEFAULTS);
  const sampler = useSampler();
  return <GroverView lang={lang} s={s} set={set} sampler={sampler} />;
}
