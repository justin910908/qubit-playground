/** Topic 5 — QFT, period finding and Shor. Physics: docs/physics.md §5.1, §5.2. */
import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import { gcd, orderFindingDistribution, qftCombDistribution, type ShorVerdict } from '../../core';
import type { Lang } from '../../platform/i18n';
import { ModeBadge, Readout, SeedInput, Slider, Tabs } from '../../platform/ui/controls';
import { fx, pct } from '../../platform/ui/format';
import { useStepKeys, useUrlState } from '../../platform/ui/hooks';
import {
  DRAW_MAX,
  QFT_T_MAX,
  QFT_T_MIN,
  SHOR_T_MAX,
  SHOR_T_MIN,
  type OutcomeReport,
  clampQft,
  combInput,
  drawOutcome,
  explainOutcome,
  fCount,
  fValues,
  finish,
  guaranteedT,
  idealPeaks,
  isDrawnOutcome,
  massNearPeaks,
  maxStep,
  nextAction,
  normalizeMode,
  overview,
  parseOutcome,
  probabilityText,
  qftStats,
  runOutcomeProbabilities,
  shorParams,
  snapToPeak,
  tallestBars,
  verdictCounts,
} from './logic';
import { StemChart } from './StemChart';

/** `t` belongs to the QFT explorer; `tp` is the Shor register size (0 = default 2⌈log₂N⌉). */
export const DEFAULTS = { mode: 'qft' as string, t: 6, r: 8, x0: 0, N: 15, a: 7, tp: 0, y: -1, step: 0, seed: 1, draw: 0 };

const T = {
  zh: {
    modeQft: 'QFT：週期 → 尖峰',
    modeShor: 'Shor：分解 15 與 21',
    // QFT
    tQubits: 't（量子位元數）',
    period: 'r（週期）',
    offset: 'x₀（位移）',
    inTitle: '輸入：梳狀態（comb state）的 |振幅|²',
    outTitle: 'QFT 之後量到 y 的機率 P(y)',
    xIn: 'x（暫存器的整數值）',
    xOut: 'y（量測結果）　▲ = 理想位置 k·Q/r',
    teeth: '梳齒數 M',
    spacing: '尖峰間距 Q/r',
    divides: 'r 整除 Q？',
    yes: '是',
    no: '否',
    tallest: '最高的長條 P(0) = M/Q',
    lowest: '最矮的主峰',
    ariaTallest: '最高的幾根長條',
    near: '落在理想位置 ±1 內的機率',
    qftExact: (r: number) => `r 整除 Q：恰好 ${r} 個尖峰，位在 k·Q/r（k = 0, …, r−1），每個都是 1/r，其餘全部為 0。量到的 y 一定是 Q/r 的整數倍。`,
    qftLeak: 'r 不整除 Q：有些理想位置 k·Q/r 不是整數，那些尖峰只能落在鄰近幾格並展寬。這和 FFT 視窗內不是整數個週期時的頻譜洩漏（spectral leakage）是同一件事。',
    x0Note: '拉 x₀：梳子平移，但下圖不變。位移只改變輸出振幅的相位，不改變 P(y)（例外：平移後尾端少一根齒時，M 少 1，各長條的高度也跟著變；齒數越少，變化越明顯）。',
    // Shor
    notSimulated: '本頁沒有模擬模冪（modular exponentiation）電路：aˣ mod N 是用古典方式直接算的。在真正的量子電腦上那是最昂貴的部分。這裡只計算相位估計（phase estimation）暫存器的量測機率分佈（假設模冪電路理想）。',
    problem: '題目',
    pickA: '選 a（點一下；顏色與小字是這個 a 的結局）',
    tagOdd: (r: number) => `r=${r} 奇`,
    tagMinus: '≡ −1',
    counts: (n: number, ok: number, g: number, m: number, o: number) => `${n} 個 a 之中：${ok} 個成功、${g} 個 gcd 直接給因數、${m} 個 a^(r/2) ≡ −1、${o} 個 r 為奇數。`,
    register: '相位估計暫存器',
    tShor: 't（量子位元數）',
    qBig: 'Q ≥ N²（y 最接近尖峰時，連分數保證成立的條件）',
    steps: ['選 N 與 a', '週期', '量測分佈', '量測', '連分數', '求因數'],
    prev: '← 上一步',
    next: '下一步 →',
    reset: '重來 (R)',
    lucky: (a: number, N: number, g: number, c: number) => `運氣好：gcd(${a}, ${N}) = ${g} 已經是因數，${N} = ${g} × ${c}。用輾轉相除法就算得出來，不需要量子電腦。流程到此結束，換一個 a 試試。`,
    coprime: (a: number, N: number) => `gcd(${a}, ${N}) = 1：a 與 N 互質（coprime），gcd 沒有給出因數。下一步要找 a 的階（order）r：使 aʳ ≡ 1 (mod N) 的最小正整數，也就是 f(x) = aˣ mod N 的週期。`,
    fTitle: (a: number, N: number) => `f(x) = ${a}ˣ mod ${N}（古典計算）`,
    fNote: (r: number) => `橘褐色：f(x) = 1 的位置，x = 0, ${r}, ${2 * r}, …　所以週期 r = ${r}。`,
    fClassical: '這張圖是古典算出來的。在真正的量子電腦上，這一步是模冪電路，是整個演算法最昂貴的部分，本頁沒有模擬。量子部分要做的事，是在「不能把整張表讀出來」的情況下把 r 找出來。',
    distTitle: '相位估計暫存器的量測分佈 P(y)',
    distX: 'y　▲ = 理想位置 s·Q/r',
    distWhat: '模擬內容：假設模冪電路理想，t 個量子位元的暫存器量到 y 的機率（Born rule，封閉式見數學細節）。',
    distExact: (r: number) => `r = ${r} 整除 Q：只有 ${r} 個可能的結果 y = s·Q/r，各 1/${r}。`,
    distLeak: (m: string) => `r 不整除 Q：理想位置不是整數的尖峰會展寬；${m} 的機率落在理想位置 ±1 內。`,
    measureBtn: '量測一次',
    pickHint: '或直接點圖上的長條（會吸附到附近最高的一格），或輸入 y：',
    noY: '還沒有量測結果。按「量測一次」（或按 →）。',
    measured: '量到',
    picked: '選定',
    impossible: (r: number, spacing: number) => `r = ${r} 整除 Q：只有 Q/r = ${spacing} 的整數倍量得到。這個 y 的機率是 0，實際上量不到（它是手動選的）。`,
    cfIntro: (y: number, Q: number, N: number) => `把 y/Q = ${y}/${Q} 展成連分數，取分母 < N = ${N} 的最後一個漸近分數（convergent）s′/r′：`,
    cfCols: ['k', '部分商（quotient）', '漸近分數', '分母 < N'],
    chosen: '← 採用',
    check: '檢查：',
    kExact: (r: number) => `r′ = ${r} 就是真正的階 r：這個 y 給出了 r。下一步用它做古典收尾。`,
    kZero: 'y = 0：0/Q 對任何 r 都成立，沒有資訊。這個 y 得不到 r，必須重跑。',
    kShared: (s: number, r: number, num: number, den: number, a: number, N: number, pw: number) =>
      `y 是最接近第 s = ${s} 個尖峰的整數：s/r = ${s}/${r} 約分後是 ${num}/${den}。連分數只能還原最簡分數，所以只拿到 r 的因數 r′ = ${den}，而 ${a}^${den} mod ${N} = ${pw} ≠ 1。這個 y 得不到 r，必須重跑。`,
    kCoarse: (s: number, frac: string, sg: number, rg: number, Q: number, N: number, where: string, a: number, pw: number) =>
      `y 是最接近第 s = ${s} 個尖峰的整數，但 Q = ${Q} < N² = ${N * N}，暫存器太粗：分母 < N 的最後一個漸近分數是 ${sg}/${rg}，不是 s/r = ${frac}（${where}）。${a}^${rg} mod ${N} = ${pw} ≠ 1，檢查不通過。把 t 加大再量。`,
    inTable: (frac: string, row: number) => `${frac} 在表中 k = ${row} 那一列`,
    notInTable: (frac: string) => `${frac} 不在表中`,
    kOff: (p: string, rg: number, a: number, N: number, pw: number) =>
      `y 不是最接近任何理想位置 s·Q/r 的整數（這個 y 的機率是 ${p}），沒有任何保證能還原出 s/r。這裡 r′ = ${rg}，${a}^${rg} mod ${N} = ${pw} ≠ 1，檢查不通過，必須重跑。`,
    kMultiple: (rg: number, r: number, m: number) => `檢查通過，但 r′ = ${rg} 是真正的階 r = ${r} 的 ${m} 倍，不是最小的指數：這個 y 沒有給出 r。`,
    kMultEven: (a: number, h: number, N: number, g1: number, g2: number) =>
      `若拿 r′ 去求因數：r′/r 是偶數，所以 ${a}^${h} mod ${N} = 1，兩個 gcd 是 gcd(0, ${N}) = ${g1} 與 gcd(2, ${N}) = ${g2}，只有平凡因數。必須重跑。`,
    kMultOdd: (a: number, h: number, N: number, half: number, g1: number, g2: number) =>
      `若拿 r′ 去求因數：r′/r 是奇數，所以 ${a}^${h} mod ${N} = ${half}，和 a^(r/2) 相同，結果與用真正的 r 一樣：gcd(${half - 1}, ${N}) = ${g1}、gcd(${half + 1}, ${N}) = ${g2}。`,
    kMultOddGuess: (r: number) => `r′ 是奇數（r = ${r} 也是），a^(r′/2) 沒有意義：和用真正的 r 一樣，求不出因數。`,
    runTitle: '單次執行的結果機率',
    runExact: 'r′ = r（得到正確的 r）',
    runZero: 'y = 0（沒有資訊）',
    runDivisor: 'y ≠ 0，r′ 是 r 的真因數',
    runOther: '其他（r′ 是 r 的倍數，或兩者互不整除）',
    runNote: '重跑幾次即可。尖峰上的結果給出 r′ = r/gcd(s, r)，所以兩次得到不同的 r′ 時，取最小公倍數常常就是 r。',
    runCoarse: (tMin: number) => `Q < N²：條件 Q ≥ N² 不成立，所以沒有保證「分母 < N 的最後一個漸近分數」就是 s/r（但仍可能是）。t ≥ ${tMin} 時條件成立。`,
    finTitle: (r: number) => `古典收尾（使用真正的 r = ${r}）`,
    finTrue: '如果你那次量測沒有得到 r，實際上要重跑到得到為止；這裡直接用真正的 r 繼續。',
    finOdd: (r: number) => `r = ${r} 是奇數，r/2 不是整數，a^(r/2) 沒有意義。這個 a 失敗：換一個 a，整個流程重來。`,
    finMinus: (a: number, N: number) => `a^(r/2) ≡ −1 (mod ${N})，所以 a^(r/2) + 1 是 N 的倍數，兩個 gcd 只給出 1 與 N 本身（平凡因數，trivial factor）。這個 a = ${a} 失敗：換一個 a，整個流程重來。`,
    finWhy: (N: number) => `因為 aʳ − 1 = (a^(r/2) − 1)(a^(r/2) + 1) ≡ 0 (mod ${N})：N 整除乘積，卻不整除其中任何一個，所以兩邊各帶一個因數。`,
    success: '成功',
    fail: '失敗',
    yInput: 'y',
  },
  en: {
    modeQft: 'QFT: period → peaks',
    modeShor: 'Shor: factoring 15 and 21',
    tQubits: 't (qubits)',
    period: 'r (period)',
    offset: 'x₀ (offset)',
    inTitle: 'Input: |amplitude|² of the comb state',
    outTitle: 'Probability P(y) of measuring y after the QFT',
    xIn: 'x (integer value of the register)',
    xOut: 'y (measurement outcome)   ▲ = ideal position k·Q/r',
    teeth: 'teeth M',
    spacing: 'peak spacing Q/r',
    divides: 'r divides Q?',
    yes: 'yes',
    no: 'no',
    tallest: 'tallest bar P(0) = M/Q',
    lowest: 'lowest main peak',
    ariaTallest: 'tallest bars',
    near: 'probability within ±1 of an ideal position',
    qftExact: (r: number) => `r divides Q: exactly ${r} ${r === 1 ? 'peak' : 'peaks'} at k·Q/r (k = 0, …, r−1), each 1/r, and zero everywhere else. The measured y is always a multiple of Q/r.`,
    qftLeak: 'r does not divide Q: some ideal positions k·Q/r are not integers, and those peaks spread over the neighbouring bins. This is the spectral leakage of an FFT whose window does not hold a whole number of periods.',
    x0Note: 'Move x₀: the comb shifts but the lower chart stays put. The offset only changes the phases of the output amplitudes, not P(y) (exception: when the shift drops a tooth off the end, M falls by 1 and the heights change too; the fewer the teeth, the larger the change).',
    notSimulated: 'This page does not simulate the modular-exponentiation circuit: aˣ mod N is computed classically. On a real quantum computer that circuit is the expensive part. Only the probability distribution of the phase-estimation register is computed here (assuming ideal modular exponentiation).',
    problem: 'Problem',
    pickA: 'Pick a (click; colour and small print give the verdict for that a)',
    tagOdd: (r: number) => `r=${r} odd`,
    tagMinus: '≡ −1',
    counts: (n: number, ok: number, g: number, m: number, o: number) =>
      `Of ${n} choices of a: ${ok} ${ok === 1 ? 'succeeds' : 'succeed'}, ${g} ${g === 1 ? 'gives' : 'give'} a factor by gcd alone, ${m} ${m === 1 ? 'has' : 'have'} a^(r/2) ≡ −1, ${o} ${o === 1 ? 'has' : 'have'} odd r.`,
    register: 'Phase-estimation register',
    tShor: 't (qubits)',
    qBig: 'Q ≥ N² (guarantee for continued fractions, if y is nearest to a peak)',
    steps: ['Pick N, a', 'Period', 'Distribution', 'Measure', 'Continued fraction', 'Factors'],
    prev: '← Back',
    next: 'Next →',
    reset: 'Restart (R)',
    lucky: (a: number, N: number, g: number, c: number) => `Lucky guess: gcd(${a}, ${N}) = ${g} is already a factor, ${N} = ${g} × ${c}. Euclid's algorithm finds it; no quantum computer needed. The walkthrough ends here — pick another a.`,
    coprime: (a: number, N: number) => `gcd(${a}, ${N}) = 1: a and N are coprime, so the gcd reveals no factor. Next we need the order r of a: the smallest positive integer with aʳ ≡ 1 (mod N), i.e. the period of f(x) = aˣ mod N.`,
    fTitle: (a: number, N: number) => `f(x) = ${a}ˣ mod ${N} (computed classically)`,
    fNote: (r: number) => `Orange-brown: where f(x) = 1, at x = 0, ${r}, ${2 * r}, …  So the period is r = ${r}.`,
    fClassical: 'This chart is computed classically. On a real quantum computer this step is the modular-exponentiation circuit, the expensive part of the algorithm; it is not simulated on this page. The quantum part must find r without being able to read this table out.',
    distTitle: 'Measurement distribution P(y) of the phase-estimation register',
    distX: 'y   ▲ = ideal position s·Q/r',
    distWhat: 'What is simulated: the probability that the t-qubit register gives y, assuming ideal modular exponentiation (Born rule; closed form in the math details).',
    distExact: (r: number) => `r = ${r} divides Q: only ${r} outcomes y = s·Q/r are possible, each with probability 1/${r}.`,
    distLeak: (m: string) => `r does not divide Q: peaks whose ideal position is not an integer broaden; ${m} of the probability lies within ±1 of an ideal position.`,
    measureBtn: 'Measure once',
    pickHint: 'Or click a bar (snaps to the tallest bin nearby), or type y:',
    noY: 'No measurement yet. Press "Measure once" (or →).',
    measured: 'Measured',
    picked: 'Chosen',
    impossible: (r: number, spacing: number) => `r = ${r} divides Q, so only multiples of Q/r = ${spacing} can be measured. This y has probability 0 and cannot actually occur (it was picked by hand).`,
    cfIntro: (y: number, Q: number, N: number) => `Expand y/Q = ${y}/${Q} as a continued fraction and take the last convergent s′/r′ with denominator < N = ${N}:`,
    cfCols: ['k', 'quotient', 'convergent', 'denominator < N'],
    chosen: '← chosen',
    check: 'Check:',
    kExact: (r: number) => `r′ = ${r} is the true order r: this y gives r. The next step is the classical finish with it.`,
    kZero: 'y = 0: 0/Q fits every r, so it carries no information. This y does not give r; the run must be repeated.',
    kShared: (s: number, r: number, num: number, den: number, a: number, N: number, pw: number) =>
      `y is the integer nearest to peak s = ${s}: s/r = ${s}/${r} reduces to ${num}/${den}. Continued fractions can only return the reduced fraction, so you get the divisor r′ = ${den} of r, and ${a}^${den} mod ${N} = ${pw} ≠ 1. This y does not give r; the run must be repeated.`,
    kCoarse: (s: number, frac: string, sg: number, rg: number, Q: number, N: number, where: string, a: number, pw: number) =>
      `y is the integer nearest to peak s = ${s}, but Q = ${Q} < N² = ${N * N}, so the register is too coarse: the last convergent with denominator < N is ${sg}/${rg}, not s/r = ${frac} (${where}). ${a}^${rg} mod ${N} = ${pw} ≠ 1, so the check fails. Raise t and measure again.`,
    inTable: (frac: string, row: number) => `${frac} is row k = ${row} of the table`,
    notInTable: (frac: string) => `${frac} is not in the table`,
    kOff: (p: string, rg: number, a: number, N: number, pw: number) =>
      `y is not the integer nearest to any ideal position s·Q/r (this y has probability ${p}), so nothing guarantees that s/r comes back. Here r′ = ${rg} and ${a}^${rg} mod ${N} = ${pw} ≠ 1: the check fails and the run must be repeated.`,
    kMultiple: (rg: number, r: number, m: number) => `The check passes, but r′ = ${rg} is ${m} times the true order r = ${r}, not the smallest exponent: this y does not give r.`,
    kMultEven: (a: number, h: number, N: number, g1: number, g2: number) =>
      `If r′ were used for the factors: r′/r is even, so ${a}^${h} mod ${N} = 1 and the two gcds are gcd(0, ${N}) = ${g1} and gcd(2, ${N}) = ${g2} — trivial factors only. The run must be repeated.`,
    kMultOdd: (a: number, h: number, N: number, half: number, g1: number, g2: number) =>
      `If r′ were used for the factors: r′/r is odd, so ${a}^${h} mod ${N} = ${half}, the same as a^(r/2), and the result is the same as with the true r: gcd(${half - 1}, ${N}) = ${g1}, gcd(${half + 1}, ${N}) = ${g2}.`,
    kMultOddGuess: (r: number) => `r′ is odd (and so is r = ${r}), so a^(r′/2) is meaningless: as with the true r, no factors come out.`,
    runTitle: 'What a single run gives',
    runExact: 'r′ = r (the true r)',
    runZero: 'y = 0 (no information)',
    runDivisor: 'y ≠ 0, r′ a proper divisor of r',
    runOther: 'other (r′ a multiple of r, or neither divides the other)',
    runNote: 'Just repeat a few times. An outcome on a peak gives r′ = r/gcd(s, r), so when two runs give different r′, their least common multiple is often r.',
    runCoarse: (tMin: number) => `Q < N²: the condition Q ≥ N² fails, so there is no guarantee that the last convergent with denominator < N is s/r (it may still be). The condition holds from t = ${tMin} on.`,
    finTitle: (r: number) => `Classical finish (using the true r = ${r})`,
    finTrue: 'If your measurement did not give r, in practice you repeat until one does; here we continue with the true r.',
    finOdd: (r: number) => `r = ${r} is odd, so r/2 is not an integer and a^(r/2) is meaningless. This a fails: pick another a and start over.`,
    finMinus: (a: number, N: number) => `a^(r/2) ≡ −1 (mod ${N}), so a^(r/2) + 1 is a multiple of N and the two gcds return only 1 and N itself (trivial factors). This a = ${a} fails: pick another a and start over.`,
    finWhy: (N: number) => `Because aʳ − 1 = (a^(r/2) − 1)(a^(r/2) + 1) ≡ 0 (mod ${N}): N divides the product but neither factor, so each side carries one factor of N.`,
    success: 'success',
    fail: 'fails',
    yInput: 'y',
  },
} as const;

type Strings = (typeof T)[Lang];

/** base^exp with a real superscript (unicode superscript digits are unreliable in monospace fonts). */
function Pow({ base, exp }: { base: number | string; exp: number | string }): JSX.Element {
  return <span>{base}<sup style="font-size:0.65em">{exp}</sup></span>;
}
const PLAIN = 'text-transform:none;letter-spacing:0';

/** Text alternative of a probability chart: its six tallest bars with their values. */
function barSummary(label: string, probs: ArrayLike<number>): string {
  return `${label}: ${tallestBars(probs, 6).map((b) => `y=${b.y} ${fx(b.p, 4)}`).join(', ')}`;
}

const BANNER = 'border-left:0.25em solid var(--warn);background:var(--warn-soft);border-radius:0.4em;padding:0.45em 0.8em;font-size:0.88em;margin:0';
const KIND_COLOR: Record<ShorVerdict['kind'], string> = { success: 'var(--good)', 'gcd-shortcut': 'var(--ink-2)', 'odd-order': 'var(--bad)', 'minus-one': 'var(--bad)' };

function verdictTag(v: ShorVerdict, t: Strings): string {
  switch (v.kind) {
    case 'gcd-shortcut': return `gcd ${v.factor}`;
    case 'odd-order': return t.tagOdd(v.r);
    case 'minus-one': return t.tagMinus;
    case 'success': return `${v.factors[0]}×${v.factors[1]}`;
  }
}

export function QftView({ lang, s, set }: { lang: Lang; s: typeof DEFAULTS; set: (p: Partial<typeof DEFAULTS>) => void }): JSX.Element {
  const t = T[lang];
  const q = clampQft(s.t, s.r, s.x0);
  const input = useMemo(() => combInput(q.t, q.r, q.x0), [q.t, q.r, q.x0]);
  const output = useMemo(() => qftCombDistribution(q.t, q.r, q.x0), [q.t, q.r, q.x0]);
  const st = useMemo(() => qftStats(q.t, q.r, q.x0), [q.t, q.r, q.x0]);
  const marks = idealPeaks(st.Q, q.r).map((x, k) => ({ x, label: k === 0 ? '0' : k === 1 ? 'Q/r' : `${k}Q/r` }));
  const update = (patch: { t?: number; r?: number; x0?: number }): void => set(clampQft(patch.t ?? q.t, patch.r ?? q.r, patch.x0 ?? q.x0));
  return (
    <div class="w-grid">
      <div class="w-col">
        <div class="w-panel">
          <h3 style={PLAIN}>{t.inTitle} <ModeBadge sampled={false} lang={lang} /></h3>
          <StemChart values={input} height={150} xLabel={t.xIn} yLabel="|c|²" ariaLabel={`${t.inTitle}: r=${q.r}, x0=${q.x0}`} />
        </div>
        <div class="w-panel">
          <h3 style={PLAIN}>{t.outTitle} <ModeBadge sampled={false} lang={lang} /></h3>
          <StemChart values={output} height={215} marks={marks} hLine={{ y: st.invR, label: '1/r' }} xLabel={t.xOut} yLabel="P(y)" ariaLabel={`${t.outTitle}: t=${q.t}, r=${q.r}, x0=${q.x0}. ${barSummary(t.ariaTallest, output)}`} />
        </div>
      </div>
      <div class="w-col">
        <div class="w-panel">
          <Slider label={t.tQubits} value={q.t} min={QFT_T_MIN} max={QFT_T_MAX} step={1} onChange={(v) => update({ t: v })} />
          <Slider label={t.period} value={q.r} min={1} max={2 ** (q.t - 1)} step={1} onChange={(v) => update({ r: v })} />
          <Slider label={t.offset} value={q.x0} min={0} max={Math.max(q.r - 1, 1)} step={1} disabled={q.r === 1} onChange={(v) => update({ x0: v })} />
          <p class="w-note">{t.x0Note}</p>
        </div>
        <div class="w-panel">
          <div class="w-big">Q = <Pow base={2} exp={q.t} /> = {st.Q}　Q/r = {Number.isInteger(st.spacing) ? st.spacing : fx(st.spacing, 2)}</div>
          <Readout
            rows={[
              [t.teeth, String(st.M)],
              [t.divides, <span class={st.divides ? 'ok' : 'fail'}>{st.divides ? t.yes : t.no}</span>],
              ['1/r', fx(st.invR, 4)],
              [t.tallest, fx(st.tallest, 4)],
              [t.lowest, fx(st.lowestPeak, 4)],
              [t.near, pct(st.nearMass, 1)],
            ]}
          />
        </div>
        <div class="w-explain">{st.divides ? t.qftExact(q.r) : t.qftLeak}</div>
      </div>
    </div>
  );
}

/**
 * The explanation under the continued-fraction table, one text per kind of outcome (logic.ts › explainOutcome).
 * `prob` is P(y) as text. Exported so that the tests can check every sentence against brute-force facts.
 */
export function outcomeText(lang: Lang, rep: OutcomeReport, a: number, N: number, r: number, prob: string): string {
  const t: Strings = T[lang];
  const { guess, peak, check } = rep;
  switch (rep.kind) {
    case 'zero': return t.kZero;
    case 'exact': return t.kExact(r);
    case 'shared': return t.kShared(peak.s, r, peak.num, peak.den, a, N, check);
    case 'coarse': {
      const reduced = `${peak.num}/${peak.den}`;
      const frac = peak.den === r ? reduced : `${peak.s}/${r} = ${reduced}`;
      const where = rep.peakRow >= 0 ? t.inTable(reduced, rep.peakRow) : t.notInTable(reduced);
      return t.kCoarse(peak.s, frac, guess.s, guess.rGuess, guess.Q, N, where, a, check);
    }
    case 'off': return t.kOff(prob, guess.rGuess, a, N, check);
    case 'multiple': {
      const use = rep.multiple!;
      const head = t.kMultiple(guess.rGuess, r, use.m) + (lang === 'en' ? ' ' : '');
      if (use.kind === 'odd-guess') return head + t.kMultOddGuess(r);
      const h = guess.rGuess / 2;
      return head + (use.kind === 'even-ratio' ? t.kMultEven(a, h, N, use.gcds[0], use.gcds[1]) : t.kMultOdd(a, h, N, use.half, use.gcds[0], use.gcds[1]));
    }
  }
}

export function ShorView({ lang, s, set }: { lang: Lang; s: typeof DEFAULTS; set: (p: Partial<typeof DEFAULTS>) => void }): JSX.Element {
  const t = T[lang];
  // The URL is user input: every value is validated here, and only the validated ones are used below.
  const { N, a, r, t: tp, Q, lastStep: last, step, y, seed, draw } = shorParams(s);
  const rows = useMemo(() => overview(N), [N]);
  const counts = useMemo(() => verdictCounts(N), [N]);
  const dist = useMemo(() => (r > 0 ? orderFindingDistribution(tp, r) : null), [tp, r]);
  const run = useMemo(() => (r > 0 ? runOutcomeProbabilities(tp, a, N) : null), [tp, a, N, r]);
  /** True when y is the outcome of the last press of "Measure once" (not typed, not clicked). */
  const drawn = useMemo(() => dist !== null && isDrawnOutcome(dist, seed, draw, y), [dist, seed, draw, y]);
  const report = useMemo(() => (r > 0 && y >= 0 ? explainOutcome(y, tp, a, N) : null), [r, y, tp, a, N]);
  const prob = dist && report ? probabilityText(dist[y]!, report.possible) : '';

  const measure = (): void => {
    if (!dist) return;
    const d = Math.min(DRAW_MAX, draw + 1);
    set({ draw: d, y: drawOutcome(dist, seed, d) });
  };
  const choose = (text: string): void => set({ y: parseOutcome(text, Q) });
  const next = (): void => {
    const action = nextAction(step, y >= 0, last);
    if (action === 'measure') measure();
    else if (action === 'advance') set({ step: step + 1 });
  };
  const prev = (): void => set({ step: Math.max(0, step - 1) });
  const reset = (): void => set({ step: 0, y: -1, draw: 0 });
  useStepKeys({ next, prev, reset, last: () => set({ step: last }) });

  const pickN = (n: number): void => set({ N: n, a: n === 21 ? 2 : 7, tp: 0, y: -1, draw: 0, step: 0 });
  const pickA = (v: number): void => set({ a: v, y: -1, draw: 0, step: Math.min(step, maxStep(N, v)) });

  const marks = r > 0 ? idealPeaks(Q, r).map((x, k) => ({ x, label: `s=${k}` })) : [];
  const distChart = dist && (
    <StemChart
      values={dist}
      height={215}
      marks={marks}
      hLine={{ y: 1 / r, label: '1/r' }}
      selected={y >= 0 ? y : undefined}
      selectedLabel={y >= 0 ? `y = ${y}` : undefined}
      onPick={step === 3 ? (i) => set({ y: snapToPeak(dist, i, Math.ceil(Q / 100)) }) : undefined}
      xLabel={t.distX}
      yLabel="P(y)"
      ariaLabel={`${t.distTitle}: N=${N}, a=${a}, t=${tp}, r=${r}. ${barSummary(t.ariaTallest, dist)}`}
    />
  );

  const stepBody = (): JSX.Element => {
    if (step === 0) {
      const g = gcd(a, N);
      return (
        <div class="w-panel">
          <div class="w-big">N = {N}　a = {a}　gcd(a, N) = <span class={g > 1 ? 'ok' : undefined}>{g}</span></div>
          <div class="w-explain" style="margin-top:0.6em">{g > 1 ? t.lucky(a, N, g, N / g) : t.coprime(a, N)}</div>
        </div>
      );
    }
    if (step === 1) {
      const f = fValues(a, N, fCount(r));
      return (
        <div class="w-panel">
          <h3 style={PLAIN}>{t.fTitle(a, N)}</h3>
          <StemChart
            values={f}
            height={200}
            yMax={N}
            color={(i) => (i % r === 0 ? 'var(--c1)' : Math.floor(i / r) % 2 === 0 ? 'var(--c0)' : 'var(--c2)')}
            valueLabel={(i) => String(f[i])}
            xLabel="x"
            yLabel="f(x)"
            ariaLabel={`${t.fTitle(a, N)}: ${f.join(', ')}`}
          />
          <div class="w-big" style="margin-top:0.3em">r = {r}</div>
          <p class="w-note">{t.fNote(r)}</p>
          <p style={`${BANNER};margin-top:0.6em`}>{t.fClassical}</p>
        </div>
      );
    }
    if (step === 2 || step === 3) {
      const near = massNearPeaks(dist!, r);
      return (
        <div class="w-panel">
          {step === 3 && (
            <div class="w-row" style="margin-bottom:0.6em">
              <button type="button" class="btn primary" onClick={measure}>{t.measureBtn}</button>
              <SeedInput value={seed} onChange={(v) => set({ seed: v, draw: 0, y: -1 })} lang={lang} />
              {drawn && <ModeBadge sampled lang={lang} shots={1} />}
            </div>
          )}
          <h3 style={PLAIN}>{t.distTitle} <ModeBadge sampled={false} lang={lang} /></h3>
          {distChart}
          <p class="w-note">{t.distWhat}</p>
          {step === 2 ? (
            <div class="w-explain" style="margin-top:0.6em">{Q % r === 0 ? t.distExact(r) : t.distLeak(pct(near, 1))}</div>
          ) : (
            <>
              <label class="w-row w-note">
                <span>{t.pickHint}</span>
                <input type="number" min={0} max={Q - 1} step={1} value={y >= 0 ? y : ''} aria-label={t.yInput} onChange={(e) => choose((e.currentTarget as HTMLInputElement).value)} />
              </label>
              <div class="w-explain" style="margin-top:0.6em">
                {y < 0 ? t.noY : (
                  <span class="w-big">{drawn ? t.measured : t.picked} y = {y}　y/Q = {y}/{Q} = {fx(y / Q, 4)}　<span style="font-size:0.6em;font-weight:400">P(y) = {prob}</span></span>
                )}
              </div>
              {report && !report.possible && <p class="w-note">{t.impossible(r, Q / r)}</p>}
            </>
          )}
        </div>
      );
    }
    if (step === 4) {
      const stats = (
        <>
          <h3 style={`${PLAIN};margin-top:0.9em`}>{t.runTitle} (t = {tp}) <ModeBadge sampled={false} lang={lang} /></h3>
          <Readout
            rows={[
              [<strong>{t.runExact}</strong>, <strong class="ok">{pct(run!.exact, 1)}</strong>],
              [t.runZero, pct(run!.zero, 1)],
              [t.runDivisor, pct(run!.divisor, 1)],
              [t.runOther, pct(run!.multiple + run!.unrelated, 1)],
            ]}
          />
          <p class="w-note">{Q >= N * N ? t.runNote : t.runCoarse(guaranteedT(N))}</p>
        </>
      );
      if (!report)
        return (
          <div class="w-panel">
            <div class="w-explain">{t.noY}</div>
            <button type="button" class="btn primary" style="margin-top:0.6em" onClick={measure}>{t.measureBtn}</button>
            {stats}
          </div>
        );
      const { guess, check: pw, chosenRow: chosenIdx } = report;
      return (
        <div class="w-panel">
          <div class="w-big" style="margin-bottom:0.4em">
            s′/r′ = {guess.s}/{guess.rGuess}　{t.check} <Pow base={a} exp={guess.rGuess} /> mod {N} = {pw} <span class={report.kind === 'exact' ? 'ok' : pw === 1 ? undefined : 'fail'}>{pw === 1 ? '✓' : '✗'}</span>
          </div>
          <p style="margin:0 0 0.5em">{t.cfIntro(y, Q, N)}</p>
          <div class="w-table-scroll"><table class="w-table">
            <thead><tr>{t.cfCols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {guess.convergents.map((c, i) => (
                <tr key={i} style={i === chosenIdx ? 'background:var(--accent-soft);font-weight:700' : undefined}>
                  <td>{i}</td>
                  <td>{c.a}</td>
                  <td>{c.num}/{c.den}</td>
                  <td>{c.den < N ? '✓' : '✗'}{i === chosenIdx ? ` ${t.chosen}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div class="w-explain" style="margin-top:0.6em">{outcomeText(lang, report, a, N, r, prob)}</div>
          {!report.possible && <p class="w-note">{t.impossible(r, Q / r)}</p>}
          {stats}
        </div>
      );
    }
    const fin = finish(N, a);
    if (fin.kind === 'gcd-shortcut') return <div class="w-panel" />;
    const h = fin.kind === 'odd-order' ? 0 : fin.r / 2;
    return (
      <div class="w-panel">
        <h3 style={PLAIN}>{t.finTitle(fin.r)}</h3>
        {fin.kind === 'odd-order' ? (
          <>
            <div class="w-big fail">r = {fin.r} → {t.fail}</div>
            <div class="w-explain" style="margin-top:0.6em">{t.finOdd(fin.r)}</div>
          </>
        ) : (
          <>
            <div class="w-big" style="line-height:1.6">
              <div><Pow base="a" exp="r/2" /> = <Pow base={a} exp={h} /> = {fin.power}{fin.power !== fin.half ? ` ≡ ${fin.half}` : ''}{fin.kind === 'minus-one' ? ' ≡ −1' : ''} (mod {N})</div>
              <div>gcd({fin.half} − 1, {N}) = gcd({fin.half - 1}, {N}) = {fin.gcds[0]}</div>
              <div>gcd({fin.half} + 1, {N}) = gcd({fin.half + 1}, {N}) = {fin.gcds[1]}</div>
              {fin.kind === 'success' ? <div class="ok">{N} = {fin.gcds[0]} × {fin.gcds[1]}　✓ {t.success}</div> : <div class="fail">✗ {t.fail}</div>}
            </div>
            <div class="w-explain" style="margin-top:0.6em">{fin.kind === 'success' ? t.finWhy(N) : t.finMinus(a, N)}</div>
          </>
        )}
        <p class="w-note">{t.finTrue}</p>
      </div>
    );
  };

  return (
    <div class="w-grid">
      <div class="w-col">
        <div class="w-row">
          {t.steps.map((name, i) => (
            <button type="button" class="btn" key={name} aria-pressed={i === step} disabled={i > last} style="font-size:0.82em;padding:0.25em 0.6em" onClick={() => set({ step: i })}>
              {i} {name}
            </button>
          ))}
        </div>
        {/* Above everything whose height depends on y: the buttons must not move between mouse down and mouse up. */}
        <div class="w-row">
          <button type="button" class="btn" disabled={step === 0} onClick={prev}>{t.prev}</button>
          <button type="button" class="btn primary" disabled={step >= last} onClick={next}>{t.next}</button>
          <button type="button" class="btn" onClick={reset}>{t.reset}</button>
        </div>
        <div class="w-row mono" style="font-size:0.95em">
          {/* each dot belongs to the item before it, so that a wrapped line never starts with one */}
          <span>N = {N} ·</span><span>a = {a}{r > 0 && step >= 1 ? ' ·' : ''}</span>
          {r > 0 && step >= 1 && <span>r = {r}{step >= 2 ? ' ·' : ''}</span>}
          {r > 0 && step >= 2 && <span>Q = <Pow base={2} exp={tp} /> = {Q}{step >= 3 ? ' ·' : ''}</span>}
          {/* the place for y is kept free, so that this line does not wrap (and push the panel down) when y appears */}
          {r > 0 && step >= 3 && <span>y = <span style="display:inline-block;min-width:4ch">{y >= 0 ? y : '—'}</span></span>}
        </div>
        {stepBody()}
        <p style={BANNER}>{t.notSimulated}</p>
      </div>
      <div class="w-col">
        <div class="w-panel">
          <h3 style={PLAIN}>{t.problem}</h3>
          <div class="w-row">
            <span>N =</span>
            <Tabs value={N} onChange={pickN} options={[{ value: 15, label: '15' }, { value: 21, label: '21' }]} label="N" />
          </div>
          <div class="w-h" style={`${PLAIN};margin-top:0.8em`}>{t.pickA}</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(4.4em,1fr));gap:0.35em">
            {rows.map((row) => (
              <button
                type="button"
                class="btn"
                key={row.a}
                aria-pressed={row.a === a}
                title={`a = ${row.a}: ${verdictTag(row.verdict, t)}`}
                style={`padding:0.15em 0.2em;line-height:1.15;border-bottom:0.25em solid ${KIND_COLOR[row.verdict.kind]}`}
                onClick={() => pickA(row.a)}
              >
                <span class="mono" style="font-weight:700;display:block">{row.a}</span>
                <span style={`font-size:0.72em;display:block;white-space:nowrap;color:${KIND_COLOR[row.verdict.kind]}`}>{verdictTag(row.verdict, t)}</span>
              </button>
            ))}
          </div>
          <p class="w-note">{t.counts(rows.length, counts.success, counts['gcd-shortcut'], counts['minus-one'], counts['odd-order'])}</p>
        </div>
        <div class="w-panel">
          <h3 style={PLAIN}>{t.register}</h3>
          <Slider label={t.tShor} value={tp} min={SHOR_T_MIN} max={SHOR_T_MAX} step={1} onChange={(v) => set({ tp: v, y: -1, draw: 0 })} />
          <Readout
            rows={[
              [<Pow base="Q = 2" exp="t" />, String(Q)],
              [<Pow base="N" exp={2} />, String(N * N)],
              [t.qBig, <span class={Q >= N * N ? 'ok' : 'fail'}>{Q >= N * N ? t.yes : t.no}</span>],
              ...(r > 0 ? [['Q/r', Number.isInteger(Q / r) ? String(Q / r) : fx(Q / r, 2)] as const] : []),
            ]}
          />
        </div>
      </div>
    </div>
  );
}

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const t = T[lang];
  const [s, set] = useUrlState(DEFAULTS);
  const mode = normalizeMode(s.mode);
  return (
    <div class="w w-col">
      <Tabs value={mode} onChange={(m) => set({ mode: m })} options={[{ value: 'qft', label: t.modeQft }, { value: 'shor', label: t.modeShor }]} />
      {mode === 'qft' ? <QftView lang={lang} s={s} set={set} /> : <ShorView lang={lang} s={s} set={set} />}
    </div>
  );
}
