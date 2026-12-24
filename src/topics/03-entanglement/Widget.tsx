/** Topic 3 — entanglement and CHSH. Physics: docs/physics.md §3. */
import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import { CHSH_CLASSICAL_BOUND, CHSH_QUANTUM_BOUND } from '../../core';
import type { Lang } from '../../platform/i18n';
import { BlochSphere } from '../../platform/ui/BlochSphere';
import { AmplitudeBars } from '../../platform/ui/charts';
import { ModeBadge, SeedInput, Slider, Tabs } from '../../platform/ui/controls';
import { deg, fx, ket, piFrac } from '../../platform/ui/format';
import { useUrlState } from '../../platform/ui/hooks';
import { useSampler } from '../../platform/ui/useSampler';
import { type SamplerView, useKeyedSampler } from './keyedSampler';
import {
  ANGLE_STEP, CLAIM_SIGMAS, DEFAULTS, type PairId, SHOT_OPTIONS, type SampleVerdict, type Step, type WidgetState, checkedCounts, chshFromE,
  chshRows, clampPairSeed, direction, errorText, estimateE, exceedsClassical, isEntangled, jointZ, localModelExists, marginalsPM, maxChshInPlane,
  optimalAngles, pairSeeds, prepare, reducedInfo, sText, sampleVerdict, sanitizeState, settingsKey, sigmasText, spreadAngles, stdErrE, stdErrS,
  strongestPlacement, swapAngles, swapForPlacement, visibleTerms,
} from './logic';

export type { SamplerView } from './keyedSampler';

const H = Math.PI / 2;

/** "高出 1.8 個" but "高出不到 0.1 個": a space only before a number. */
const spaced = (k: string): string => (/^\d|^∞/.test(k) ? ` ${k}` : k);

export const T = {
  zh: {
    partA: '第一部分：用兩個閘做出狀態',
    stage: '電路走到哪裡',
    stages: ['|00⟩', '第一個閘之後', 'CNOT 之後'],
    alpha: 'α（第一個閘 Ry 的角度）',
    hBtn: 'H（α = π/2）',
    hNote: 'Ry(π/2) 對 |0⟩ 的作用和 H 一樣：都得到 (|0⟩+|1⟩)/√2。用 Ry(α) 是為了讓你調整糾纏的程度。',
    now: '現在',
    amps: '四個振幅（|q0 q1⟩，高度＝大小）',
    stateIs: '狀態',
    product: '乘積態（product state）：可以拆成（q0 的狀態）⊗（q1 的狀態），沒有糾纏。⊗ 是 Kronecker 積。',
    entangled: '糾纏態：拆不成（q0 的狀態）⊗（q1 的狀態）。⊗ 是 Kronecker 積。',
    joint: '兩個都量 Z 的聯合機率',
    marg: '邊際',
    reduced: (q: number) => `q${q} 的約化態`,
    len: '|r|（箭頭長度）',
    purity: '純度 Tr ρ²',
    blochRule: 'Bloch 球只能畫「一個」量子位元。這兩顆球畫的是約化態（reduced state：把另一個量子位元丟掉不看之後剩下的狀態），不是「每個量子位元各自的純態（pure state）」。糾纏時箭頭縮進球內；Bell 態時縮到球心，代表單看一邊只是公平硬幣。純度（purity）等於 (1 + |r|²)/2：1 表示這個量子位元自己有確定的狀態，0.5 表示公平硬幣。',
    partB: '第二部分：CHSH 測試',
    angles: '量測角度（x–z 平面，從 +z 往 +x 量）',
    left: '左邊（量 q0）',
    right: '右邊（量 q1）',
    optimal: '這個狀態的最佳角度',
    equal: '四個角度都設成 a',
    dirs: '四個量測方向',
    table: '四組設定的結果',
    freqTable: '取樣得到的頻率（次數 ÷ 取樣次數）',
    pair: '設定',
    exactE: 'E（精確）',
    estE: 'Ê ± σ',
    eNote: 'E = P(++) + P(−−) − P(+−) − P(−+)。++ 表示兩邊都量到 +1。算 S 時，E(a′, b′) 是減的，其他三個是加的。',
    nosig: '單看一邊（邊際機率，marginal probability）：不受對方角度影響',
    otherUses: (x: string, y: string) => `對方用 ${x} ／ ${y}`,
    sLabel: 'S = E(a,b) + E(a,b′) + E(a′,b) − E(a′,b′)',
    sMax: '這個狀態把四個角度調到最好時：',
    violate: (v: string) => `|S| = ${v} > 2：任何局域隱變數（local hidden variable）模型（兩邊事先講好的查表、共用的亂數）都做不到。`,
    classical: (v: string, m: string) => `|S| = ${v} ≤ 2，把減號換到其他三項的任何一項也不會超過 2（四種放法中最大的是 ${m}）：這四張表用兩邊事先共享的亂數就做得出來，還證明不了任何事。`,
    otherSign: (v: string, pair: string, m: string) => `這個組合的 |S| = ${v} ≤ 2，單看它證明不了什麼。但把減號改放在 E(${pair}) 上，同樣四個關聯值合起來是 |S| = ${m} > 2：局域隱變數（local hidden variable）模型一樣做不到。把角度對調，指標就會落到古典區外面：`,
    swapLeft: '對調 a 與 a′',
    swapRight: '對調 b 與 b′',
    swapBoth: '對調 a 與 a′、b 與 b′',
    gauge: '由精確機率算出的 S',
    bandC: '局域隱變數做得到：|S| ≤ 2',
    bandQ: '只有量子',
    exactS: '精確 S',
    exactTag: '精確值',
    sampling: '有限次數的取樣',
    sample: '取樣',
    perPair: '每組設定的取樣次數',
    busy: '取樣中…',
    clearSample: '清除取樣結果',
    sHat: '取樣估計',
    sampleError: '取樣沒有完成，所以沒有結果可以顯示。請再按一次「取樣」。',
    lessThan: '不到 0.1',
    notAbove: (v: string) => `|Ŝ| = ${v}，沒有超過 2：這個 Ŝ 看不出違反古典上限。`,
    otherPlacement: (v: string) => `|Ŝ| = ${v}，但這只是減號放在 E(a′, b′) 的組合。古典上限對四種放法都成立，而上面的精確值顯示換一種放法就超過 2：單看這個 Ŝ 不能判斷有沒有違反。請先按上面的對調按鈕，再取樣。`,
    notAboveHidden: '（精確的 |S| 其實超過 2，只是被這次取樣的統計起伏蓋住了；取樣次數越多，起伏越小。）',
    notEnough: (k: string, n: number) => `|Ŝ| 只比 2 高出${spaced(k)} 個標準誤差，不到本頁要求的 ${n} 個：還不足以宣稱違反古典上限。取樣次數越多，標準誤差越小。`,
    barely: (n: number) => `|Ŝ| 比 2 高出不到 0.1 個標準誤差，遠低於本頁要求的 ${n} 個：還不足以宣稱違反古典上限。取樣次數越多，標準誤差越小。`,
    scatter: (k: string, v: string) => `|Ŝ| 比 2 高出${spaced(k)} 個標準誤差，但精確的 |S| = ${v}，並沒有超過 2：這只是統計起伏，取樣再多次也不會變成違反。`,
    claim: (k: string, n: number) => `|Ŝ| 比 2 高出${spaced(k)} 個標準誤差，達到本頁的教學門檻（${n} 個）：依這個門檻，可以宣稱違反了古典上限。`,
    fluctuation: (k: string, n: number, v: string) => `|Ŝ| 比 2 高出${spaced(k)} 個標準誤差，過了本頁的門檻（${n} 個），但精確的 |S| = ${v}，並沒有超過 2。這是統計起伏造成的假警報，不是違反古典上限。`,
    thresholdNote: (n: number) => `本頁的門檻：|Ŝ| 至少比 2 高出 ${n} 個標準誤差，才說「可以宣稱違反」。這是為了教學選的數字，不是證明的標準：即使精確的 |S| 沒有超過 2，光靠統計起伏也可能過關。常態分佈近似成立時（取樣次數多），機率最高約 2%；取樣次數少、關聯值又接近 ±1 時這個近似不成立，機率可以高出好幾倍。`,
    sampNote: '每組設定都重新製備狀態、各取樣這麼多次（四組合計是 4 倍）。Ê 是由取樣頻率算出的關聯值，Ŝ 是四個 Ê 依同一條式子合成的值。σ 是標準誤差（standard error），用精確的 E 算：√((1−E²)/取樣次數)；Ŝ 的標準誤差是四項平方和開根號。精確的 S 等於 2√2 時（Bell 態加上它的最佳角度），不論取樣幾次，Ŝ 都有大約一半的機會落在 2√2 上方：那是統計起伏，取樣次數越多，超出的幅度越小（與 1/√取樣次數 成正比）。',
  },
  en: {
    partA: 'Part 1: make the state with two gates',
    stage: 'Where in the circuit',
    stages: ['|00⟩', 'after the first gate', 'after the CNOT'],
    alpha: 'α (angle of the first gate, Ry)',
    hBtn: 'H (α = π/2)',
    hNote: 'Ry(π/2) does to |0⟩ what H does: both give (|0⟩+|1⟩)/√2. Ry(α) is used so that you can dial the amount of entanglement.',
    now: 'now',
    amps: 'The four amplitudes (|q0 q1⟩, height = magnitude)',
    stateIs: 'State',
    product: 'Product state: it factors into (state of q0) ⊗ (state of q1). No entanglement. ⊗ is the Kronecker product.',
    entangled: 'Entangled: it cannot be written as (state of q0) ⊗ (state of q1). ⊗ is the Kronecker product.',
    joint: 'Joint probabilities when both are measured in Z',
    marg: 'marginal',
    reduced: (q: number) => `Reduced state of q${q}`,
    len: '|r| (arrow length)',
    purity: 'purity Tr ρ²',
    blochRule: 'A Bloch sphere holds ONE qubit. These two spheres show reduced states (what is left of one qubit when the other is ignored), not "the pure state of each qubit". With entanglement the arrow shrinks inside the sphere; for a Bell state it shrinks to the centre: one side alone is a fair coin. The purity equals (1 + |r|²)/2: 1 means this qubit has a definite state of its own, 0.5 means a fair coin.',
    partB: 'Part 2: the CHSH test',
    angles: 'Measurement angles (x–z plane, from +z towards +x)',
    left: 'Left: measures q0',
    right: 'Right: measures q1',
    optimal: 'Best angles for this state',
    equal: 'Set all four to a',
    dirs: 'The four measurement directions',
    table: 'Results for the four setting pairs',
    freqTable: 'Sampled frequencies (counts ÷ shots)',
    pair: 'settings',
    exactE: 'E (exact)',
    estE: 'Ê ± σ',
    eNote: 'E = P(++) + P(−−) − P(+−) − P(−+). ++ means both sides got +1. In S, E(a′, b′) is subtracted and the other three are added.',
    nosig: 'One side alone (marginals): unaffected by the other side\'s angle',
    otherUses: (x: string, y: string) => `other side uses ${x} / ${y}`,
    sLabel: 'S = E(a,b) + E(a,b′) + E(a′,b) − E(a′,b′)',
    sMax: 'Best this state can do over all four angles: ',
    violate: (v: string) => `|S| = ${v} > 2: no local hidden-variable model (a lookup table agreed in advance, shared random numbers) can do this.`,
    classical: (v: string, m: string) => `|S| = ${v} ≤ 2, and moving the minus sign to any of the other three terms does not exceed 2 either (largest of the four: ${m}): shared random numbers prepared in advance can produce these four tables. Nothing is proved yet.`,
    otherSign: (v: string, pair: string, m: string) => `|S| = ${v} ≤ 2 for this combination, which on its own proves nothing. But with the minus sign on E(${pair}) instead, the same four correlations give |S| = ${m} > 2: no local hidden-variable model can produce them. Exchange the angles and the pointer leaves the classical band:`,
    swapLeft: 'Swap a and a′',
    swapRight: 'Swap b and b′',
    swapBoth: 'Swap a with a′ and b with b′',
    gauge: 'S from the exact probabilities',
    bandC: 'local hidden variables can reach: |S| ≤ 2',
    bandQ: 'quantum\nonly',
    exactS: 'exact S',
    exactTag: 'exact value',
    sampling: 'Sampling with a finite number of shots',
    sample: 'Sample',
    perPair: 'Shots per setting pair',
    busy: 'Sampling…',
    clearSample: 'Clear the sample',
    sHat: 'sampled estimate',
    sampleError: 'Sampling did not finish, so there is no result to show. Press Sample again.',
    lessThan: 'less than 0.1',
    notAbove: (v: string) => `|Ŝ| = ${v} is not above 2: this Ŝ shows no violation of the classical bound.`,
    otherPlacement: (v: string) => `|Ŝ| = ${v}, but this is only the combination with the minus sign on E(a′, b′). The classical bound holds for all four positions, and the exact values above exceed 2 for another one: this Ŝ alone cannot decide whether there is a violation. Press the swap button above, then sample again.`,
    notAboveHidden: ' (The exact |S| is above 2; the scatter of this sample hides it. More shots mean less scatter.)',
    notEnough: (k: string, n: number) => `|Ŝ| is only ${k} standard errors above 2, fewer than the ${n} this page asks for: not enough to claim a violation. More shots shrink the standard error.`,
    barely: (n: number) => `|Ŝ| is above 2 by less than 0.1 standard errors, far fewer than the ${n} this page asks for: not enough to claim a violation. More shots shrink the standard error.`,
    scatter: (k: string, v: string) => `|Ŝ| is ${k} standard errors above 2, but the exact |S| = ${v} is not above 2: this is statistical scatter, and more shots will not turn it into a violation.`,
    claim: (k: string, n: number) => `|Ŝ| is ${k} standard errors above 2, which reaches this page's teaching threshold (${n}): by that threshold, a violation of the classical bound can be claimed.`,
    fluctuation: (k: string, n: number, v: string) => `|Ŝ| is ${k} standard errors above 2, past this page's threshold (${n}), yet the exact |S| = ${v} is not above 2. This is a false alarm caused by statistical fluctuation, not a violation.`,
    thresholdNote: (n: number) => `Threshold on this page: a violation is claimed only when |Ŝ| is at least ${n} standard errors above 2. That number is a teaching choice, not a standard of proof: even when the exact |S| is not above 2, chance alone can pass it. Where the normal approximation holds (many shots) that happens in at most about 2 % of runs; with few shots and correlations close to ±1 the approximation fails, and it can happen several times more often.`,
    sampNote: 'Each setting pair gets that many freshly prepared copies (four times as many in total). Ê is the correlation computed from the sampled frequencies, and Ŝ combines the four Ê by the same formula. σ is the standard error, computed from the exact E: √((1−E²)/shots); the standard error of Ŝ is the root-sum-square of the four. When the exact S equals 2√2 (the Bell state with its best angles), Ŝ lands above 2√2 in about half of the runs at any shot count: that is statistical scatter, and the overshoot shrinks in proportion to 1/√shots.',
  },
} as const;

const LEFT = 'var(--c0)';
const RIGHT = 'var(--c1)';
const PAIR_LABEL: Record<PairId, string> = { ab: 'a, b', ab2: 'a, b′', a2b: 'a′, b', a2b2: 'a′, b′' };
const angleFmt = (v: number): string => `${piFrac(v, 3)} = ${deg(v)}`;
/** Signed number with a real minus sign; a value that prints as zero is never shown as "−0.000". */
const signed = (v: number, d = 3): string => {
  const body = fx(Math.abs(v), d);
  return (v < 0 && Number(body) !== 0 ? '−' : '+') + body;
};

/** Two-wire circuit; gates that have not been applied yet have grey, dashed outlines. q0 on top = left ket bit. */
function Circuit(props: { step: Step; alpha: number; now: string; onPick: (s: Step) => void }): JSX.Element {
  const { step, alpha } = props;
  const y0 = 42;
  const y1 = 100;
  const stops = [78, 248, 388] as const;
  /** Colour and dash pattern of a gate that is applied from stage `need` on. */
  const ink = (need: number): string => (step >= need ? 'var(--ink)' : 'var(--ink-2)');
  const dash = (need: number): string | undefined => (step >= need ? undefined : '5 4');
  return (
    <svg viewBox="0 0 460 140" role="img" aria-label={`circuit: ry(${fx(alpha, 3)}) on q0, then CNOT q0→q1; stage ${step}`}>
      <text x="4" y={y0 + 5} font-size="14">q0 |0⟩</text>
      <text x="4" y={y1 + 5} font-size="14">q1 |0⟩</text>
      <line x1="62" x2="440" y1={y0} y2={y0} stroke="var(--ink)" stroke-width="1.5" />
      <line x1="62" x2="440" y1={y1} y2={y1} stroke="var(--ink)" stroke-width="1.5" />
      <g>
        <rect x="118" y={y0 - 19} width="96" height="38" rx="5" fill="var(--surface)" stroke={ink(1)} stroke-width="1.5" stroke-dasharray={dash(1)} />
        <text x="166" y={y0 + 5} text-anchor="middle" font-size="14" style={`fill:${ink(1)}`}>Ry({piFrac(alpha, 2)})</text>
      </g>
      <g>
        <line x1="318" x2="318" y1={y0} y2={y1 - 13} stroke={ink(2)} stroke-width="1.5" stroke-dasharray={dash(2)} />
        <circle cx="318" cy={y0} r="6" fill={ink(2)} />
        <circle cx="318" cy={y1} r="13" fill="var(--surface)" stroke={ink(2)} stroke-width="1.5" stroke-dasharray={dash(2)} />
        <line x1="305" x2="331" y1={y1} y2={y1} stroke={ink(2)} stroke-width="1.5" />
        <line x1="318" x2="318" y1={y1 - 13} y2={y1 + 13} stroke={ink(2)} stroke-width="1.5" />
        <text x="318" y={y0 - 14} text-anchor="middle" font-size="12" style="fill:var(--ink-2)">CNOT</text>
      </g>
      {stops.map((x, i) => (
        <g key={i} onClick={() => props.onPick(i as Step)} style="cursor:pointer">
          <rect x={x - 16} y="6" width="32" height="130" fill="transparent" />
          <line x1={x} x2={x} y1="20" y2="124" stroke={i === step ? 'var(--warn)' : 'var(--line)'} stroke-width={i === step ? 2.5 : 1.5} stroke-dasharray="5 4" />
          <text x={x} y="14" text-anchor="middle" font-size="12" font-weight={i === step ? 700 : 400} style={`fill:${i === step ? 'var(--warn)' : 'var(--ink-2)'}`}>
            {i === step ? `▼ ${props.now}` : i}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** The names of the arrows stand on a ring outside the circle (radius 96), at least this far apart. */
const NAME_RING = 113;
const NAME_GAP = (13.5 * Math.PI) / 180;

/** The four measurement axes in the x–z plane. */
export function Directions(props: { a: number; a2: number; b: number; b2: number; left: string; right: string }): JSX.Element {
  const cx = 150;
  const cy = 132;
  const R = 96;
  const items = [
    { ang: props.a, label: 'a', color: LEFT, dashed: false },
    { ang: props.a2, label: 'a′', color: LEFT, dashed: true },
    { ang: props.b, label: 'b', color: RIGHT, dashed: false },
    { ang: props.b2, label: 'b′', color: RIGHT, dashed: true },
  ];
  const nameAt = spreadAngles(items.map((it) => it.ang), NAME_GAP);
  return (
    <svg viewBox="0 -14 460 278" role="img" aria-label={`measurement directions: a=${deg(props.a)}, a'=${deg(props.a2)}, b=${deg(props.b)}, b'=${deg(props.b2)}`}>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--line)" stroke-width="1.5" />
      <line x1={cx - R - 5} x2={cx + R + 5} y1={cy} y2={cy} stroke="var(--grid)" stroke-width="1.5" />
      <line x1={cx} x2={cx} y1={cy - R - 5} y2={cy + R + 5} stroke="var(--grid)" stroke-width="1.5" />
      {/* the axis names stand outside the ring of the arrow names, so the two never meet */}
      <text x={cx} y="4" text-anchor="middle" font-size="13" style="fill:var(--ink-2)">+z (Z)</text>
      <text x="275" y={cy + 5} font-size="13" style="fill:var(--ink-2)">+x</text>
      <text x="275" y={cy + 21} font-size="13" style="fill:var(--ink-2)">(X)</text>
      {items.map((it, i) => {
        const [dx, dz] = direction(it.ang);
        // left side slightly longer so that coincident arrows of the two sides stay visible
        const len = R * (i < 2 ? 1 : 0.8);
        const x = cx + len * dx;
        const y = cy - len * dz;
        const [nx, nz] = direction(nameAt[i]!);
        return (
          <g key={it.label}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke={it.color} stroke-width={i < 2 ? 3.5 : 3} stroke-dasharray={it.dashed ? '7 5' : undefined} stroke-linecap="round" />
            <circle cx={x} cy={y} r="5" fill={it.color} />
            <text x={cx + NAME_RING * nx} y={cy - NAME_RING * nz + 5} text-anchor="middle" font-size="15" font-weight="700" style={`fill:${it.color}`}>{it.label}</text>
          </g>
        );
      })}
      <g font-size="13" transform="translate(8 0)">
        <line x1="300" x2="330" y1="60" y2="60" stroke={LEFT} stroke-width="3.5" />
        <text x="338" y="65">a = {deg(props.a)}</text>
        <line x1="300" x2="330" y1="84" y2="84" stroke={LEFT} stroke-width="3.5" stroke-dasharray="7 5" />
        <text x="338" y="89">a′ = {deg(props.a2)}</text>
        <text x="300" y="40" font-weight="700" style={`fill:${LEFT}`}>{props.left}</text>
        <text x="300" y="130" font-weight="700" style={`fill:${RIGHT}`}>{props.right}</text>
        <line x1="300" x2="330" y1="150" y2="150" stroke={RIGHT} stroke-width="3" />
        <text x="338" y="155">b = {deg(props.b)}</text>
        <line x1="300" x2="330" y1="174" y2="174" stroke={RIGHT} stroke-width="3" stroke-dasharray="7 5" />
        <text x="338" y="179">b′ = {deg(props.b2)}</text>
        <text x="300" y="216" style="fill:var(--ink-2)">b − a = {deg(props.b - props.a)}</text>
      </g>
    </svg>
  );
}

/** Horizontal gauge for S with the classical band and the quantum bound. */
export function Gauge(props: { S: number; est?: { S: number; sigma: number } | undefined; t: (typeof T)[Lang] }): JSX.Element {
  const { S, est, t } = props;
  const W = 720;
  const lo = -4;
  const hi = 4;
  const sx = (v: number): number => 40 + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (W - 80);
  const top = 38;
  const bot = 86;
  const C = CHSH_CLASSICAL_BOUND;
  const QB = CHSH_QUANTUM_BOUND;
  const ticks: ReadonlyArray<readonly [number, string]> = [[-4, '−4'], [-QB, '−2√2'], [-C, '−2'], [0, '0'], [C, '2'], [QB, '2√2'], [4, '4']];
  const clampX = (x: number): number => Math.max(96, Math.min(W - 96, x));
  // the label of the sample is up to 340 units wide: near an end of the gauge it is aligned with that end
  const ex = est ? sx(est.S) : 0;
  const [labelX, labelAnchor] = ex > W - 170 ? ([W - 4, 'end'] as const) : ex < 170 ? ([4, 'start'] as const) : ([ex, 'middle'] as const);
  /** The caption of a quantum-only band, on one or two lines. */
  const bandQ = (x: number): JSX.Element[] =>
    t.bandQ.split('\n').map((line, i, all) => (
      <text key={`${x}-${i}`} x={x} y={bot - 8 - 12 * (all.length - 1 - i)} text-anchor="middle" font-size="11" style="fill:var(--warn)">{line}</text>
    ));
  return (
    <svg viewBox={`0 0 ${W} ${est ? 154 : 116}`} role="img" aria-label={`CHSH gauge: S = ${sText(S)}; classical bound 2, quantum bound 2√2 = 2.828${est ? `; sampled ${sText(est.S)} ± ${errorText(est.sigma)}` : ''}`}>
      <rect x={sx(lo)} y={top} width={sx(hi) - sx(lo)} height={bot - top} fill="none" stroke="var(--line)" />
      <rect x={sx(-QB)} y={top} width={sx(-C) - sx(-QB)} height={bot - top} fill="var(--warn-soft)" />
      <rect x={sx(C)} y={top} width={sx(QB) - sx(C)} height={bot - top} fill="var(--warn-soft)" />
      <rect x={sx(-C)} y={top} width={sx(C) - sx(-C)} height={bot - top} fill="var(--accent-soft)" />
      <text x={sx(0)} y={bot - 8} text-anchor="middle" font-size="12" style="fill:var(--accent)">{t.bandC}</text>
      {bandQ((sx(C) + sx(QB)) / 2)}
      {bandQ((sx(-C) + sx(-QB)) / 2)}
      {ticks.map(([v, label]) => (
        <g key={label}>
          <line x1={sx(v)} x2={sx(v)} y1={v === 0 ? bot : top} y2={bot + 6} stroke={Math.abs(v) === C || Math.abs(v) === QB ? 'var(--ink)' : 'var(--ink-2)'} stroke-width={Math.abs(v) === C || Math.abs(v) === QB ? 2 : 1} />
          <text x={sx(v)} y={bot + 22} text-anchor="middle" font-size="13">{label}</text>
        </g>
      ))}
      {/* exact value; the pointer ends above the captions of the bands */}
      <line x1={sx(S)} x2={sx(S)} y1={top - 8} y2={top + 17} stroke="var(--ink)" stroke-width="4" />
      <path d={`M ${sx(S) - 8} ${top - 14} L ${sx(S) + 8} ${top - 14} L ${sx(S)} ${top - 2} Z`} fill="var(--ink)" />
      <text x={clampX(sx(S))} y={top - 20} text-anchor="middle" font-size="15" font-weight="700">{t.exactS} = {sText(S)}</text>
      {/* sampled estimate with ±1σ */}
      {est && (
        <g>
          <line x1={sx(est.S - est.sigma)} x2={sx(est.S + est.sigma)} y1="124" y2="124" stroke="var(--c1)" stroke-width="3" />
          <line x1={sx(est.S - est.sigma)} x2={sx(est.S - est.sigma)} y1="117" y2="131" stroke="var(--c1)" stroke-width="3" />
          <line x1={sx(est.S + est.sigma)} x2={sx(est.S + est.sigma)} y1="117" y2="131" stroke="var(--c1)" stroke-width="3" />
          <circle cx={sx(est.S)} cy="124" r="6.5" fill="var(--c1)" stroke="var(--surface)" stroke-width="2" />
          <line x1={sx(C)} x2={sx(C)} y1="112" y2="136" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3" />
          <line x1={sx(-C)} x2={sx(-C)} y1="112" y2="136" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3" />
          <text x={labelX} y="150" text-anchor={labelAnchor} font-size="14" font-weight="700" style="fill:var(--c1)">
            {t.sHat} Ŝ = {sText(est.S)} ± {errorText(est.sigma)}
          </text>
        </g>
      )}
    </svg>
  );
}

/** Cells of the two wide tables: narrow padding, so that all six columns fit a half-width panel. */
const CELL = 'padding:0.2em 0.3em';
/** A cell that must stay on one line: numbers to be compared, or a name with its angle. */
const ONE_LINE = `${CELL};white-space:nowrap`;

/**
 * The whole screen as a function of the (checked) state and the sampler: no URL, no worker.
 * Rendered directly by the tests to check that it shows what the page text says.
 */
export function EntanglementView(props: { lang: Lang; s: WidgetState; set: (patch: Partial<typeof DEFAULTS>) => void; sampler: SamplerView }): JSX.Element {
  const { lang, s, set, sampler } = props;
  const t = T[lang];
  const { step, shots } = s;
  const angles = { a: s.a, a2: s.a2, b: s.b, b2: s.b2 };

  const state = useMemo(() => prepare(step, s.alpha), [step, s.alpha]);
  const rows = useMemo(() => chshRows(state, s.a, s.a2, s.b, s.b2), [state, s.a, s.a2, s.b, s.b2]);
  const exactE = rows.map((r) => r.E);
  const S = chshFromE(exactE);
  const sMax = maxChshInPlane(state);
  const red = [reducedInfo(state, 0), reducedInfo(state, 1)] as const;
  const jz = jointZ(state);
  const entangled = isEntangled(state);

  // A sample is shown only if its counts add up to the shot count they are divided by.
  const counts = checkedCounts(sampler.counts, shots);
  const sampled = counts !== null;
  const estE = counts ? counts.map((c) => estimateE(c)) : null;
  const sigmaE = exactE.map((e) => stdErrE(e, shots));
  const est = estE ? { S: chshFromE(estE), sigma: stdErrS(exactE, shots) } : undefined;
  const local = localModelExists(exactE);
  const verdict = est ? sampleVerdict(est.S, est.sigma, S, local) : null;

  const runSample = (): void => {
    const seeds = pairSeeds(s.seed);
    sampler.run(rows.map((r, i) => ({ probs: [...r.probs], shots, seed: seeds[i]! })));
  };

  const terms = visibleTerms(state.re).map(
    ({ index, value }, n) => `${n > 0 ? (value >= 0 ? '+ ' : '− ') : value < 0 ? '−' : ''}${fx(Math.abs(value), 3)} ${ket(index, 2)}`,
  );
  const violated = exceedsClassical(S);
  const strongest = strongestPlacement(exactE);
  const swap = swapForPlacement(strongest.index);
  const exactAbs = sText(Math.abs(S));
  const strongestAbs = sText(Math.abs(strongest.S));
  const mA = [marginalsPM(rows[0]!.probs).left, marginalsPM(rows[1]!.probs).left, marginalsPM(rows[2]!.probs).left, marginalsPM(rows[3]!.probs).left] as const;
  const mB = [marginalsPM(rows[0]!.probs).right, marginalsPM(rows[2]!.probs).right, marginalsPM(rows[1]!.probs).right, marginalsPM(rows[3]!.probs).right] as const;

  const verdictText = (v: SampleVerdict, sHat: number): string => {
    const k = v.sigmas < 0.1 ? t.lessThan : sigmasText(v.sigmas);
    switch (v.kind) {
      case 'otherPlacement':
        return t.otherPlacement(sText(Math.abs(sHat)));
      case 'notAbove':
        return t.notAbove(sText(Math.abs(sHat))) + (v.exactViolates ? t.notAboveHidden : '');
      case 'notEnough':
        return v.sigmas < 0.1 ? t.barely(CLAIM_SIGMAS) : t.notEnough(k, CLAIM_SIGMAS);
      case 'scatter':
        return t.scatter(k, exactAbs);
      case 'claim':
        return t.claim(k, CLAIM_SIGMAS);
      case 'fluctuation':
        return t.fluctuation(k, CLAIM_SIGMAS, exactAbs);
    }
  };

  return (
    <div class="w w-col">
      {/* ───────── Part 1: the state ───────── */}
      <div class="w-h" style="margin:0">{t.partA}</div>
      <div class="w-grid">
        <div class="w-col">
          <div class="w-panel">
            <h3>{t.stage}</h3>
            <Circuit step={step} alpha={s.alpha} now={t.now} onPick={(v) => set({ step: v })} />
            <div class="w-row" style="margin:0.4em 0">
              <Tabs value={step} onChange={(v) => set({ step: v })} label={t.stage} options={[0, 1, 2].map((v) => ({ value: v as Step, label: `${v}: ${t.stages[v]!}` }))} />
            </div>
            <Slider label={t.alpha} value={s.alpha} min={0} max={Math.PI} step={ANGLE_STEP} format={angleFmt} onChange={(v) => set({ alpha: v })} />
            <div class="w-row" style="margin-top:0.3em">
              <button type="button" class="btn gate" aria-pressed={Math.abs(s.alpha - H) < 1e-6} onClick={() => set({ alpha: H })}>{t.hBtn}</button>
            </div>
            <p class="w-note">{t.hNote}</p>
          </div>
          <div class="w-panel">
            <h3>{t.amps}</h3>
            <AmplitudeBars re={state.re} im={state.im} labels={[0, 1, 2, 3].map((i) => ket(i, 2))} height={190} ariaLabel={`|ψ⟩ = ${terms.join(' ')}`} />
            <div class="w-explain" style="min-height:0">
              <div class="mono">{t.stateIs} |ψ⟩ = {terms.join(' ')}</div>
              <div>{entangled ? t.entangled : t.product}</div>
            </div>
          </div>
        </div>

        <div class="w-col">
          <div class="w-panel">
            <h3>{t.joint} <ModeBadge sampled={false} lang={lang} /></h3>
            <table class="w-table">
              <thead>
                <tr><th /><th>q1 = 0</th><th>q1 = 1</th><th>{t.marg} q0</th></tr>
              </thead>
              <tbody>
                {[0, 1].map((i) => (
                  <tr key={i}>
                    <th>q0 = {i}</th>
                    <td><strong>{fx(jz.p[i]![0], 3)}</strong></td>
                    <td><strong>{fx(jz.p[i]![1], 3)}</strong></td>
                    <td>{fx(jz.q0[i]!, 3)}</td>
                  </tr>
                ))}
                <tr><th>{t.marg} q1</th><td>{fx(jz.q1[0], 3)}</td><td>{fx(jz.q1[1], 3)}</td><td>1</td></tr>
              </tbody>
            </table>
          </div>
          <div class="w-panel">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.6em">
              {([0, 1] as const).map((q) => (
                <div key={q} style="min-width:0;text-align:center">
                  <div class="w-h" style={`color:${q === 0 ? LEFT : RIGHT}`}>{t.reduced(q)}</div>
                  <BlochSphere
                    vectors={[{ v: red[q].r, color: q === 0 ? LEFT : RIGHT, label: 'r' }]}
                    maxEm={13}
                    ariaLabel={`Bloch sphere of the reduced state of q${q}: r = (${fx(red[q].r[0], 2)}, ${fx(red[q].r[1], 2)}, ${fx(red[q].r[2], 2)}), length ${fx(red[q].len, 3)}`}
                  />
                  <div class="mono" style="font-size:0.8em;white-space:nowrap">r = ({fx(red[q].r[0], 2)}, {fx(red[q].r[1], 2)}, {fx(red[q].r[2], 2)})</div>
                  <div style="font-size:0.9em">{t.len} = <strong class="mono">{fx(red[q].len, 3)}</strong></div>
                  <div style="font-size:0.9em">{t.purity} = <strong class="mono">{fx(red[q].purity, 3)}</strong></div>
                </div>
              ))}
            </div>
            <p class="w-note">{t.blochRule}</p>
          </div>
        </div>
      </div>

      {/* ───────── Part 2: CHSH ───────── */}
      <div class="w-h" style="margin:0.4em 0 0">{t.partB}</div>
      <div class="w-grid">
        <div class="w-col">
          <div class="w-panel">
            <h3>{t.angles}</h3>
            <div class="w-h" style={`color:${LEFT};margin-bottom:0.2em`}>{t.left}</div>
            <Slider label="a" value={s.a} min={-Math.PI} max={Math.PI} step={ANGLE_STEP} format={angleFmt} onChange={(v) => set({ a: v })} />
            <Slider label="a′" value={s.a2} min={-Math.PI} max={Math.PI} step={ANGLE_STEP} format={angleFmt} onChange={(v) => set({ a2: v })} />
            <div class="w-h" style={`color:${RIGHT};margin:0.5em 0 0.2em`}>{t.right}</div>
            <Slider label="b" value={s.b} min={-Math.PI} max={Math.PI} step={ANGLE_STEP} format={angleFmt} onChange={(v) => set({ b: v })} />
            <Slider label="b′" value={s.b2} min={-Math.PI} max={Math.PI} step={ANGLE_STEP} format={angleFmt} onChange={(v) => set({ b2: v })} />
            <div class="w-row" style="margin-top:0.5em">
              <button type="button" class="btn primary" onClick={() => set({ ...optimalAngles(state) })}>{t.optimal}</button>
              <button type="button" class="btn" onClick={() => set({ a2: s.a, b: s.a, b2: s.a })}>{t.equal}</button>
            </div>
          </div>
          <div class="w-panel">
            <h3>{t.dirs}</h3>
            <Directions a={s.a} a2={s.a2} b={s.b} b2={s.b2} left={t.left} right={t.right} />
          </div>
        </div>

        <div class="w-col">
          <div class="w-panel">
            {/* exact numbers only; the sample, when there is one, gets its own table and badge below */}
            <h3>{t.table} <ModeBadge sampled={false} lang={lang} /></h3>
            <div class="w-table-scroll">
              <table class="w-table">
                <thead>
                  <tr>{[t.pair, 'P(++)', 'P(+−)', 'P(−+)', 'P(−−)', t.exactE].map((h) => <th key={h} style={CELL}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <th style={`${CELL};white-space:nowrap`}>E({PAIR_LABEL[r.id]})</th>
                      {[0, 1, 2, 3].map((j) => <td key={j} style={CELL}>{fx(r.probs[j]!, 3)}</td>)}
                      <td style={CELL}><strong>{signed(r.E)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p class="w-note">{t.eNote}</p>
            {counts && estE && (
              <div style="margin-top:0.8em">
                <div class="w-h">{t.freqTable} <ModeBadge sampled lang={lang} shots={shots} /></div>
                <div class="w-table-scroll">
                  <table class="w-table">
                    <thead>
                      <tr>{[t.pair, '++', '+−', '−+', '−−', t.estE].map((h) => <th key={h} style={CELL}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={r.id} style="color:var(--c1)">
                          <th style={`${CELL};white-space:nowrap`}>Ê({PAIR_LABEL[r.id]})</th>
                          {[0, 1, 2, 3].map((j) => <td key={j} style={CELL}>{fx(counts[i]![j]! / shots, 3)}</td>)}
                          {/* the error stands on its own line: a cut-off "± 0.071" would read "± 0" */}
                          <td style={`${CELL};white-space:nowrap`}><strong>{signed(estE[i]!)}</strong>{' '}<br /><span style={errorText(sigmaE[i]!).length > 5 ? 'font-size:0.75em' : undefined}>± {errorText(sigmaE[i]!)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          <div class="w-panel">
            <h3>{t.nosig} <ModeBadge sampled={false} lang={lang} /></h3>
            <table class="w-table">
              <tbody>
                <tr><th style={`${ONE_LINE};color:${LEFT}`}>P(+) @ a</th><th style={CELL}>{t.otherUses('b', 'b′')}</th><td style={ONE_LINE}>{fx(mA[0], 3)} / {fx(mA[1], 3)}</td></tr>
                <tr><th style={`${ONE_LINE};color:${LEFT}`}>P(+) @ a′</th><th style={CELL}>{t.otherUses('b', 'b′')}</th><td style={ONE_LINE}>{fx(mA[2], 3)} / {fx(mA[3], 3)}</td></tr>
                <tr><th style={`${ONE_LINE};color:${RIGHT}`}>P(+) @ b</th><th style={CELL}>{t.otherUses('a', 'a′')}</th><td style={ONE_LINE}>{fx(mB[0], 3)} / {fx(mB[1], 3)}</td></tr>
                <tr><th style={`${ONE_LINE};color:${RIGHT}`}>P(+) @ b′</th><th style={CELL}>{t.otherUses('a', 'a′')}</th><td style={ONE_LINE}>{fx(mB[2], 3)} / {fx(mB[3], 3)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="w-panel">
        {/* Exact part: the badge, the big number, the formula line and the verdict are all exact values. */}
        <h3>{t.gauge} <ModeBadge sampled={false} lang={lang} /></h3>
        <div class="w-row" style="justify-content:space-between;align-items:baseline">
          <div>
            <div class="w-note mono" style="margin:0">{t.sLabel}</div>
            <div class="mono" style="font-size:0.95em">= {signed(exactE[0]!)} {signed(exactE[1]!)} {signed(exactE[2]!)} − ({signed(exactE[3]!)})</div>
          </div>
          <div style="text-align:right">
            <div><span class="w-badge exact">{t.exactTag}</span></div>
            <div class="w-big" style={`font-size:2.2em;color:${violated ? 'var(--warn)' : 'var(--ink)'}`}>S = {sText(S)}</div>
          </div>
        </div>
        <div class="w-scroll">
          <Gauge S={S} est={est} t={t} />
        </div>
        <div class="w-explain" style="min-height:0;margin-top:0.5em">
          <div>
            {violated
              ? t.violate(exactAbs)
              : local
                ? t.classical(exactAbs, strongestAbs)
                : t.otherSign(exactAbs, PAIR_LABEL[rows[strongest.index]!.id], strongestAbs)}
          </div>
          {!violated && !local && (
            <div class="w-row" style="margin-top:0.4em">
              <button type="button" class="btn" onClick={() => set({ ...swapAngles(angles, swap) })}>
                {swap.left && swap.right ? t.swapBoth : swap.left ? t.swapLeft : t.swapRight}
              </button>
            </div>
          )}
          <div class="w-note">{t.sMax}S<sub>max</sub> = <strong class="mono">{sText(sMax)}</strong></div>
        </div>

        {/* Sampled part: its own heading, badge and colour. */}
        <div class="w-h" style="margin:0.9em 0 0.4em">{t.sampling} {sampled && <ModeBadge sampled lang={lang} shots={shots} />}</div>
        <div class="w-row">
          <button type="button" class="btn primary" disabled={sampler.busy} onClick={runSample}>{sampler.busy ? t.busy : t.sample}</button>
          <label class="w-row">
            <span>{t.perPair}</span>
            <select value={shots} onChange={(e) => set({ shots: Number((e.currentTarget as HTMLSelectElement).value) })}>
              {SHOT_OPTIONS.map((n) => <option value={n} key={n}>{n}</option>)}
            </select>
          </label>
          <SeedInput value={s.seed} onChange={(v) => set({ seed: clampPairSeed(v) })} lang={lang} />
          {sampled && <button type="button" class="btn" onClick={sampler.clear}>{t.clearSample}</button>}
        </div>
        {sampler.error && <p class="w-note" role="alert" style="color:var(--warn)">{t.sampleError}</p>}
        {est && verdict && (
          <div style="margin-top:0.6em;border-left:0.25em solid var(--c1);padding-left:0.7em">
            <div class="w-big" style="color:var(--c1)">Ŝ = {sText(est.S)} ± {errorText(est.sigma)}</div>
            <div>{verdictText(verdict, est.S)}</div>
          </div>
        )}
        <p class="w-note">{t.sampNote}</p>
        <p class="w-note">{t.thresholdNote(CLAIM_SIGMAS)}</p>
      </div>
    </div>
  );
}

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const [raw, set] = useUrlState(DEFAULTS);
  // Values from the URL can be anything: everything shown and computed uses the checked copy.
  const s = useMemo(() => sanitizeState(raw), [raw]);
  // Any change of the state, the angles or the sampling settings invalidates the sample (and abandons a running one).
  const sampler = useKeyedSampler(settingsKey(s), useSampler());
  return <EntanglementView lang={lang} s={s} set={set} sampler={sampler} />;
}
