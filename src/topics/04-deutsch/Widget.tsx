/** Topic 4 — Deutsch's algorithm, step by step. Physics: docs/physics.md §4. */
import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { blochVector } from '../../core';
import type { Lang } from '../../platform/i18n';
import { BlochSphere } from '../../platform/ui/BlochSphere';
import { AmplitudeBars, Bars, PhaseLegend } from '../../platform/ui/charts';
import { ModeBadge, Tabs } from '../../platform/ui/controls';
import { fx, phaseColor } from '../../platform/ui/format';
import { useStepKeys, useUrlState } from '../../platform/ui/hooks';
import { isStateHash } from '../../platform/urlstate';
import {
  CURSOR_X, type Cards, GATE_HALF, GATE_X, LAST_STEP, MARKER_CY, MARKER_R, MARKER_ROW_TOP, NO_CARDS, type OracleId, type QubitShape,
  SIGN_GLYPH_COLOR, type Sign, VIEW_H, VIEW_W, type Verdict, WIRE_Y, branchSigns, cardsFor, certainOutcome, clampStep, classicalSummary,
  describeQubit, fValue, factorise, isActivationKey, isConstant, leadingSign, measureNote, parseOracle, q0Probs, stateAt, stepHitRects, turnCard,
  verdictOf,
} from './logic';

export const DEFAULTS = { f: 'zero' as string, step: 0 };
export type DeutschState = typeof DEFAULTS;

const F_LABEL: Record<OracleId, string> = { zero: 'f(x) = 0', one: 'f(x) = 1', id: 'f(x) = x', not: 'f(x) = NOT x' };

const T = {
  zh: {
    oracle: '黑盒子裡的函數',
    constant: '常數',
    balanced: '平衡',
    circuit: '電路（點任一段或下方的編號，直接跳到那一步）',
    query: '輸入 x',
    target: '目標 y',
    inside: '盒內實作',
    noGate: '（沒有閘）',
    prev: '← 上一步',
    next: '下一步 →',
    reset: '重來 (R)',
    step: '步驟',
    jump: (k: number) => `跳到步驟 ${k}`,
    steps: (f: OracleId, k: number): string => {
      const c = isConstant(f);
      switch (k) {
        case 0: return '兩顆量子位元都從 |0⟩ 出發：q0 是送進黑盒子的輸入 x，q1 是接收輸出的目標 y。';
        case 1: return 'X 把 q1 翻成 |1⟩，下一步的 H 才會把它變成 |−⟩。';
        case 2: return 'H 把 q0 變成 |+⟩（x = 0 與 x = 1 等量疊加）、q1 變成 |−⟩：四個振幅大小都是 1/2，|01⟩ 與 |11⟩ 帶負號。';
        case 3:
          if (f === 'zero') return 'f(0) = f(1) = 0：黑盒子什麼都沒做，兩個分支的符號都是 +，狀態完全不變。';
          if (f === 'one') return 'f(0) = f(1) = 1：兩個分支都乘上 −1。這只是全域相位，q0 在 Bloch 球上仍是 |+⟩。';
          if (f === 'id') return 'f(1) = 1：只有 x = 1 的分支乘上 −1。q1 仍是 |−⟩，q0 卻從 |+⟩ 變成 |−⟩：這就是 phase kickback。';
          return 'f(0) = 1：只有 x = 0 的分支乘上 −1。q1 仍是 |−⟩，q0 變成 −|−⟩，在 Bloch 球上就是 |−⟩：這就是 phase kickback。';
        case 4:
          return (
            (c
              ? '兩個分支同號：H 讓通往 |1⟩ 的兩條路徑相消，q0 回到 |0⟩。'
              : '兩個分支異號：H 讓通往 |0⟩ 的兩條路徑相消，q0 變成 |1⟩。') +
            (leadingSign(f) < 0 ? '前面多出的 −1 是全域相位，量不到。' : '')
          );
        default:
          return c ? '量測 q0：一定得到 0，所以 f 是常數函數。' : '量測 q0：一定得到 1，所以 f 是平衡函數。';
      }
    },
    full: '完整狀態 |q0 q1⟩',
    fullNote: '高度＝振幅大小，顏色＝相位。−1 就是相位 π：顯示為青色，指針朝左。',
    kick: 'Phase kickback：符號落在哪一條線上',
    kickWait: '走到步驟 2（兩個 H 之後）這裡會開始顯示兩個分支的符號。',
    branch: '分支',
    before: '黑盒子之前',
    after: '黑盒子之後',
    factor: '由模擬出的四個振幅分解而得（已驗證是乘積態，product state：可以拆成 q0 的狀態 ⊗ q1 的狀態）：',
    kickWhy: '|−⟩ 被 X 作用只會變成 −|−⟩。所以 f(x) = 1 的分支，目標 q1 看起來沒變，多出來的 −1 只能記在輸入 q0 的那個分支上，成為該分支的符號 sₓ = (−1)^f(x)。兩個分支同號時只是全域相位，異號時才是相對相位。',
    bloch: 'q0 的 Bloch 向量（約化態，reduced state：不看 q1 時 q0 的狀態；長度 1）',
    blochNote: '同號 → |+⟩，異號 → |−⟩；最後的 H 再把 |+⟩／|−⟩ 轉成 |0⟩／|1⟩（主題 1 的 H–Z–H）。',
    measure: '量測 q0',
    nowBasis: '還沒進入疊加，量 q0 一定是 0，但這時還沒問過黑盒子。',
    nowNoInfo: '如果現在就量 q0：0 與 1 各半。黑盒子還沒被呼叫，狀態裡還沒有任何關於 f 的資訊。',
    nowHidden: '如果現在就量 q0：0 與 1 各半。黑盒子已經被呼叫，但 f 的資訊還藏在相位裡，這樣直接量看不出來。',
    exactWhy: '機率恰好是 0 或 1（理想、無雜訊的電路），每次執行結果都相同，所以不需要取樣統計。',
    result: (bit: number, v: Verdict) => `q0 = ${bit} → ${v === 'constant' ? '常數' : '平衡'}`,
    scope: '量測給的只有 f(0) ⊕ f(1) 這 1 個位元；光看量測結果，無法知道 f(0)、f(1) 各是多少。',
    classical: '古典對照：一次只能翻一張',
    card: (x: number) => `查詢 f(${x})`,
    queries: '古典查詢次數',
    quantumUses: '量子電路使用 U_f 的次數',
    c0: '每翻一張卡＝呼叫黑盒子一次。翻一張看看，能不能判斷常數或平衡？',
    c1: (x: number, v: number, a: string, b: string) => `只知道 f(${x}) = ${v}：「${a}」（常數）與「${b}」（平衡）都還符合，一次查詢分不出來。`,
    c2: (name: string, c: boolean) => `查了 2 次才確定：${name}，是${c ? '常數' : '平衡'}函數。`,
    hide: '蓋回去',
  },
  en: {
    oracle: 'Function inside the black box',
    constant: 'constant',
    balanced: 'balanced',
    circuit: 'Circuit (click a segment or a numbered marker to jump to that step)',
    query: 'input x',
    target: 'target y',
    inside: 'inside the box',
    noGate: '(no gate)',
    prev: '← Back',
    next: 'Next →',
    reset: 'Reset (R)',
    step: 'Step',
    jump: (k: number) => `Jump to step ${k}`,
    steps: (f: OracleId, k: number): string => {
      const c = isConstant(f);
      switch (k) {
        case 0: return 'Both qubits start in |0⟩: q0 is the input x fed to the black box, q1 is the target y that receives the output.';
        case 1: return 'X flips q1 to |1⟩ so that the next H turns it into |−⟩.';
        case 2: return 'H makes q0 = |+⟩ (equal superposition of x = 0 and x = 1) and q1 = |−⟩: all four amplitudes have size 1/2, with minus signs on |01⟩ and |11⟩.';
        case 3:
          if (f === 'zero') return 'f(0) = f(1) = 0: the box does nothing, both branches keep a + sign, the state is unchanged.';
          if (f === 'one') return 'f(0) = f(1) = 1: both branches pick up −1. That is only a global phase; q0 is still |+⟩ on the Bloch sphere.';
          if (f === 'id') return 'f(1) = 1: only the x = 1 branch picks up −1. q1 is still |−⟩, yet q0 went from |+⟩ to |−⟩: this is phase kickback.';
          return 'f(0) = 1: only the x = 0 branch picks up −1. q1 is still |−⟩ and q0 becomes −|−⟩, i.e. |−⟩ on the Bloch sphere: this is phase kickback.';
        case 4:
          return (
            (c
              ? 'Equal signs: under H the two paths into |1⟩ cancel, and q0 returns to |0⟩.'
              : 'Opposite signs: under H the two paths into |0⟩ cancel, and q0 becomes |1⟩.') +
            (leadingSign(f) < 0 ? ' The −1 in front is a global phase: no measurement can see it.' : '')
          );
        default:
          return c ? 'Measure q0: the result is 0 with certainty, so f is constant.' : 'Measure q0: the result is 1 with certainty, so f is balanced.';
      }
    },
    full: 'Full state |q0 q1⟩',
    fullNote: 'Height = magnitude, colour = phase. A −1 is phase π: shown in cyan, needle pointing left.',
    kick: 'Phase kickback: which wire gets the sign',
    kickWait: 'From step 2 (after the two H gates) this panel shows the sign of each branch.',
    branch: 'branch',
    before: 'before the box',
    after: 'after the box',
    factor: 'Factorised from the four simulated amplitudes (checked to be a product state, i.e. q0 state ⊗ q1 state):',
    kickWhy: 'X acting on |−⟩ only gives −|−⟩. So in a branch with f(x) = 1 the target q1 looks untouched, and the extra −1 can only be booked on that branch of the input q0, as the branch sign sₓ = (−1)^f(x). Equal signs on both branches are only a global phase; different signs are a relative phase.',
    bloch: 'Bloch vector of q0 (reduced state: q0 with q1 ignored; length 1)',
    blochNote: 'Equal signs → |+⟩, opposite signs → |−⟩; the last H then turns |+⟩ / |−⟩ into |0⟩ / |1⟩ (the H–Z–H of topic 1).',
    measure: 'Measuring q0',
    nowBasis: 'No superposition yet: q0 would give 0 for sure, but the box has not been asked anything.',
    nowNoInfo: 'If you measured q0 now: 0 or 1 with equal probability. The box has not been called yet, so the state holds no information about f.',
    nowHidden: 'If you measured q0 now: 0 or 1 with equal probability. The box has been called, but the information about f is still hidden in a phase that this measurement cannot see.',
    exactWhy: 'The probability is exactly 0 or 1 (ideal, noiseless circuit), so every run gives the same result and no sampling statistics are needed.',
    result: (bit: number, v: Verdict) => `q0 = ${bit} → ${v === 'constant' ? 'constant' : 'balanced'}`,
    scope: 'The measurement gives only the single bit f(0) ⊕ f(1); from that result alone you cannot tell what f(0) and f(1) are.',
    classical: 'Classical contrast: one card at a time',
    card: (x: number) => `Query f(${x})`,
    queries: 'Classical queries used',
    quantumUses: 'Uses of U_f in the quantum circuit',
    c0: 'Turning a card = calling the black box once. Turn one: can you tell constant from balanced?',
    c1: (x: number, v: number, a: string, b: string) => `Knowing only f(${x}) = ${v}: both "${a}" (constant) and "${b}" (balanced) still fit. One query cannot decide.`,
    c2: (name: string, c: boolean) => `Two queries were needed: ${name}, a ${c ? 'constant' : 'balanced'} function.`,
    hide: 'Turn back',
  },
} as const;

const KETS = ['|00⟩', '|01⟩', '|10⟩', '|11⟩'] as const;
const signChar = (s: Sign): string => (s < 0 ? '−' : '+');
/** Phase colour of a sign, the same colour as the amplitude bars: + is phase 0, − is phase π. */
const signColor = (s: Sign): string => phaseColor(s < 0 ? Math.PI : 0);

function shapeText(q: QubitShape | null, name: boolean): string {
  if (!q) return '?';
  if (q.kind === 'basis') return `${q.sign < 0 ? '−' : ''}|${q.bit}⟩`;
  if (name && q.s0 > 0) return q.s1 > 0 ? '|+⟩' : '|−⟩';
  return `(${q.s0 < 0 ? '−' : ''}|0⟩ ${signChar(q.s1)} |1⟩)/√2`;
}

/* ── circuit geometry (viewBox units): the numbers and the click targets live in logic.ts ── */
const VW = VIEW_W;
const VH = VIEW_H;
const [Y0, Y1] = WIRE_Y;
const WIRE_X0 = 64;
const WIRE_X1 = 700;
const GX = GATE_X;

function GateBox(p: { x: number; y: number; label: string; on: boolean }): JSX.Element {
  return (
    <g>
      <rect x={p.x - GATE_HALF} y={p.y - GATE_HALF} width={2 * GATE_HALF} height={2 * GATE_HALF} rx="5" fill="var(--surface)" stroke={p.on ? 'var(--accent)' : 'var(--ink-2)'} stroke-width={p.on ? 2.5 : 1.5} />
      <text x={p.x} y={p.y + 6} text-anchor="middle" font-size="17" font-weight="700">{p.label}</text>
    </g>
  );
}

function Cnot(p: { x: number }): JSX.Element {
  return (
    <g stroke="var(--ink)" stroke-width="2" fill="none">
      <line x1={p.x} y1={Y0} x2={p.x} y2={Y1 + 11} />
      <circle cx={p.x} cy={Y0} r="5" fill="var(--ink)" />
      <circle cx={p.x} cy={Y1} r="11" fill="var(--surface-2)" />
      <line x1={p.x - 11} y1={Y1} x2={p.x + 11} y2={Y1} />
      <line x1={p.x} y1={Y1 - 11} x2={p.x} y2={Y1 + 11} />
    </g>
  );
}

function Circuit(p: { f: OracleId; step: number; outcome: 0 | 1 | null; lang: Lang; onPick: (k: number) => void }): JSX.Element {
  const t = T[p.lang];
  const on = (k: number): boolean => p.step >= k;
  const mid = (GX.box0 + GX.box1) / 2;
  const cur = CURSOR_X[p.step]!;
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} role="group" aria-label={`${t.circuit}; ${t.step} ${p.step}/${LAST_STEP}`}>
      {/* wire labels */}
      <text x="2" y={Y0 - 2} font-size="15" font-weight="700">q0 |0⟩</text>
      <text x="2" y={Y0 + 14} font-size="11" style="fill:var(--ink-2)">{t.query}</text>
      <text x="2" y={Y1 - 2} font-size="15" font-weight="700">q1 |0⟩</text>
      <text x="2" y={Y1 + 14} font-size="11" style="fill:var(--ink-2)">{t.target}</text>
      <line x1={WIRE_X0} y1={Y0} x2={GX.m} y2={Y0} stroke="var(--ink)" stroke-width="1.5" />
      {/* classical bit after the meter */}
      <line x1={GX.m} y1={Y0 - 2.5} x2={WIRE_X1 - 22} y2={Y0 - 2.5} stroke="var(--ink)" stroke-width="1.2" />
      <line x1={GX.m} y1={Y0 + 2.5} x2={WIRE_X1 - 22} y2={Y0 + 2.5} stroke="var(--ink)" stroke-width="1.2" />
      <line x1={WIRE_X0} y1={Y1} x2={WIRE_X1 - 22} y2={Y1} stroke="var(--ink)" stroke-width="1.5" />

      <GateBox x={GX.x} y={Y1} label="X" on={on(1)} />
      <GateBox x={GX.h} y={Y0} label="H" on={on(2)} />
      <GateBox x={GX.h} y={Y1} label="H" on={on(2)} />

      {/* the oracle box with its actual implementation inside */}
      <rect x={GX.box0} y={Y0 - 30} width={GX.box1 - GX.box0} height={Y1 - Y0 + 60} rx="8" fill="var(--surface-2)" stroke={on(3) ? 'var(--accent)' : 'var(--ink-2)'} stroke-width={on(3) ? 2.5 : 1.5} />
      <line x1={GX.box0} y1={Y0} x2={GX.box1} y2={Y0} stroke="var(--ink)" stroke-width="1.5" />
      <line x1={GX.box0} y1={Y1} x2={GX.box1} y2={Y1} stroke="var(--ink)" stroke-width="1.5" />
      <text x={mid} y={Y0 - 38} text-anchor="middle" font-size="15" font-weight="700">U_f　{F_LABEL[p.f]}</text>
      {p.f === 'zero' && <text x={mid} y={(Y0 + Y1) / 2 + 4} text-anchor="middle" font-size="12" style="fill:var(--ink-2)">{t.noGate}</text>}
      {p.f === 'one' && <GateBox x={mid} y={Y1} label="X" on={false} />}
      {p.f === 'id' && <Cnot x={mid} />}
      {p.f === 'not' && (
        <>
          <Cnot x={mid - 30} />
          <GateBox x={mid + 30} y={Y1} label="X" on={false} />
        </>
      )}

      <GateBox x={GX.h2} y={Y0} label="H" on={on(4)} />

      {/* meter */}
      <rect x={GX.m - 20} y={Y0 - 18} width="40" height="36" rx="5" fill="var(--surface)" stroke={on(5) ? 'var(--accent)' : 'var(--ink-2)'} stroke-width={on(5) ? 2.5 : 1.5} />
      <path d={`M ${GX.m - 12} ${Y0 + 9} A 12 12 0 0 1 ${GX.m + 12} ${Y0 + 9}`} fill="none" stroke="var(--ink)" stroke-width="1.5" />
      <line x1={GX.m} y1={Y0 + 9} x2={GX.m + 9} y2={Y0 - 9} stroke="var(--ink)" stroke-width="1.5" />
      {on(5) && p.outcome !== null && <text x={WIRE_X1 - 8} y={Y0 + 8} text-anchor="middle" font-size="24" font-weight="700" style="fill:var(--accent)">{p.outcome}</text>}

      {/* cursor */}
      <line x1={cur} y1="12" x2={cur} y2={MARKER_ROW_TOP} stroke="var(--accent)" stroke-width="3" stroke-dasharray="7 5" />

      {/* One button per step, with two click targets: its gate segment and its numbered marker. */}
      {CURSOR_X.map((x, k) => (
        <g
          key={k}
          style="cursor:pointer"
          role="button"
          tabindex={0}
          aria-label={t.jump(k)}
          aria-pressed={k === p.step}
          onClick={() => p.onPick(k)}
          onKeyDown={(e) => {
            if (!isActivationKey(e.key)) return;
            e.preventDefault(); // Space must not scroll the page, nor reach the stepper keys
            p.onPick(k);
          }}
        >
          <title>{t.jump(k)}</title>
          <circle cx={x} cy={MARKER_CY} r={MARKER_R} fill={k === p.step ? 'var(--accent)' : 'var(--surface)'} stroke={k <= p.step ? 'var(--accent)' : 'var(--ink-2)'} stroke-width="1.5" />
          <text x={x} y={MARKER_CY + 5} text-anchor="middle" font-size="14" font-weight="700" style={k === p.step ? 'fill:var(--accent-ink)' : undefined}>{k}</text>
          {stepHitRects(k).map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} fill="transparent" />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** The widget as a function of the URL state (the render tests call it directly). Only the turned cards are its own state. */
export function DeutschView({ lang, s, set }: { lang: Lang; s: DeutschState; set: (patch: Partial<DeutschState>) => void }): JSX.Element {
  const t = T[lang];
  const f = parseOracle(s.f);
  const step = clampStep(s.step);
  // Cards remember which function they were read from: for any other function they are face-down.
  const [cards, setCards] = useState<Cards>(NO_CARDS);
  const seen = cardsFor(cards, f);
  // Picking a function in the tabs puts a new black box on the table: its cards start face-down, so
  // coming back to a function never shows the values (and the query count) of an earlier visit.
  const pickFunction = (v: OracleId): void => {
    set({ f: v });
    setCards(NO_CARDS);
  };

  useStepKeys({
    next: () => set({ step: Math.min(LAST_STEP, step + 1) }),
    prev: () => set({ step: Math.max(0, step - 1) }),
    reset: () => set({ step: 0 }),
    last: () => set({ step: LAST_STEP }),
  });

  // A preset, the stage's Reset button or the Back button re-reads the URL (the platform announces
  // each of them with `hashchange`, also when the hash text did not change): start with face-down cards.
  useEffect(() => {
    const faceDown = (): void => {
      if (isStateHash(location.hash)) setCards(NO_CARDS);
    };
    window.addEventListener('hashchange', faceDown);
    return () => window.removeEventListener('hashchange', faceDown);
  }, []);

  const state = useMemo(() => stateAt(f, step), [f, step]);
  const fac = useMemo(() => factorise(state), [state]);
  const signsBefore = useMemo(() => branchSigns(stateAt(f, 2)), [f]);
  const signsAfter = useMemo(() => branchSigns(stateAt(f, 3)), [f]);
  const probs = q0Probs(state);
  const outcome = certainOutcome(probs);
  const note = measureNote(step);
  const r = blochVector(state, 0);
  const q0Shape = describeQubit(fac.q0);
  const q1Shape = describeQubit(fac.q1);

  const classical = classicalSummary(seen);
  const classicalText =
    classical.queries === 0
      ? t.c0
      : classical.queries === 1
        ? t.c1(classical.x, classical.value, F_LABEL[classical.constant], F_LABEL[classical.balanced])
        : t.c2(F_LABEL[classical.f], classical.constant);

  const signCell = (v: Sign | undefined, hidden: boolean): JSX.Element =>
    hidden || v === undefined ? (
      <td style="color:var(--ink-2)">?</td>
    ) : (
      <td>
        <strong style={`font-size:1.5em;line-height:1;color:${SIGN_GLYPH_COLOR}`}>{signChar(v)}</strong>
        <span aria-hidden="true" style={`display:inline-block;width:0.7em;height:0.7em;margin-left:0.4em;border-radius:50%;background:${signColor(v)};box-shadow:0 0 0 1px var(--ink-2)`} />
      </td>
    );

  return (
    <div class="w w-col">
      <div class="w-panel">
        <div class="w-row" style="margin-bottom:0.5em">
          <span class="w-h" style="margin:0">{t.oracle}</span>
          <Tabs
            label={t.oracle}
            value={f}
            onChange={pickFunction}
            options={(['zero', 'one', 'id', 'not'] as OracleId[]).map((o) => ({ value: o, label: F_LABEL[o] }))}
          />
          <span class="mono">
            f(0) = {fValue(f, 0)}, f(1) = {fValue(f, 1)} → <strong>{isConstant(f) ? t.constant : t.balanced}</strong>
          </span>
        </div>
        <div class="w-h">{t.circuit}</div>
        <Circuit f={f} step={step} outcome={outcome} lang={lang} onPick={(k) => set({ step: k })} />
        <div class="w-row" style="margin:0.6em 0">
          <button type="button" class="btn" disabled={step === 0} onClick={() => set({ step: step - 1 })}>{t.prev}</button>
          <button type="button" class="btn primary" disabled={step === LAST_STEP} onClick={() => set({ step: step + 1 })}>{t.next}</button>
          <button type="button" class="btn" onClick={() => set({ step: 0 })}>{t.reset}</button>
          <strong class="mono">{t.step} {step} / {LAST_STEP}</strong>
        </div>
        <div class="w-explain" aria-live="polite">{t.steps(f, step)}</div>
      </div>

      <div class="w-grid">
        <div class="w-col">
          <div class="w-panel">
            <h3>{t.full}</h3>
            <AmplitudeBars re={state.re} im={state.im} labels={KETS} height={200} ariaLabel={`${t.full}, ${t.step} ${step}`} />
            <PhaseLegend lang={lang} />
            <p class="w-note">{t.fullNote}</p>
            <p class="w-note mono">
              {KETS.map((k, i) => `${state.re[i]! < -1e-12 ? '−' : '+'}${fx(Math.abs(state.re[i]!), 3)} ${k}`).join('  ')}
            </p>
          </div>

          <div class="w-panel">
            <h3>{t.measure} <ModeBadge sampled={false} lang={lang} /></h3>
            {step === LAST_STEP && outcome !== null && (
              <div class="w-big" style="font-size:2em;color:var(--accent);margin-bottom:0.2em" aria-live="polite">
                {t.result(outcome, verdictOf(outcome))}
              </div>
            )}
            <Bars values={probs} labels={['q0 = 0', 'q0 = 1']} max={1} height={150} showValues yLabel="P" ariaLabel={`${t.measure}, ${t.step} ${step}`} />
            <p class="w-note">{note === 'basis' ? t.nowBasis : note === 'noInfo' ? t.nowNoInfo : note === 'hidden' ? t.nowHidden : t.exactWhy}</p>
            {step === LAST_STEP && <p class="w-note"><strong>{t.scope}</strong></p>}
          </div>
        </div>

        <div class="w-col">
          <div class="w-panel">
            <h3>{t.kick}</h3>
            {step < 2 ? (
              <p class="w-note">{t.kickWait}</p>
            ) : (
              <>
                <table class="w-table">
                  <thead>
                    <tr>
                      <th>{t.branch}</th>
                      <th>f(x)</th>
                      <th>{t.before}</th>
                      <th>{t.after}<br />sₓ = (−1)^f(x)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {([0, 1] as const).map((x) => (
                      <tr key={x}>
                        <td>x = {x}</td>
                        <td>{fValue(f, x)}</td>
                        {signCell(signsBefore?.[x], false)}
                        {signCell(signsAfter?.[x], step < 3)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p class="w-note">{t.factor}</p>
                <div class="w-big" style="font-size:1.15em;margin:0.2em 0 0.4em">
                  {fac.isProduct ? (
                    <>
                      q0: <span style="color:var(--accent)">{shapeText(q0Shape, false)}</span> ⊗ q1: {shapeText(q1Shape, true)}
                    </>
                  ) : '—'}
                </div>
                <p class="w-note">{t.kickWhy}</p>
              </>
            )}
            <div class="w-h" style="margin-top:0.9em">{t.bloch}</div>
            <BlochSphere vectors={[{ v: r }]} maxEm={15} ariaLabel={`${t.bloch}: (${fx(r[0], 2)}, ${fx(r[1], 2)}, ${fx(r[2], 2)})`} />
            <p class="w-note">{t.blochNote}</p>
          </div>

          <div class="w-panel">
            <h3>{t.classical}</h3>
            <div class="w-row" style="justify-content:center;gap:1em">
              {([0, 1] as const).map((x) => {
                const v = seen[x];
                return (
                  <button
                    type="button"
                    key={x}
                    class="btn"
                    style={`min-width:7.5em;padding:0.9em 0.6em;font-family:var(--mono);font-size:1.05em;border-style:${v === null ? 'dashed' : 'solid;opacity:1;cursor:default'}`}
                    disabled={v !== null}
                    aria-label={v === null ? t.card(x) : `f(${x}) = ${v}`}
                    onClick={() => setCards(turnCard(cards, f, x))}
                  >
                    {v === null ? (
                      <>f({x}) = ?<br /><small>{t.card(x)}</small></>
                    ) : (
                      <>f({x}) = <strong style="font-size:1.5em">{v}</strong></>
                    )}
                  </button>
                );
              })}
            </div>
            <table class="w-table" style="margin-top:0.7em">
              <tbody>
                <tr>
                  <th style="text-align:left">{t.queries}</th>
                  <td><strong style="font-size:1.3em">{classical.queries}</strong></td>
                </tr>
                <tr>
                  <th style="text-align:left">{t.quantumUses}</th>
                  <td><strong style="font-size:1.3em">1</strong></td>
                </tr>
              </tbody>
            </table>
            <p class="w-note" aria-live="polite" style="min-height:3.2em">{classicalText}</p>
            <button type="button" class="btn" disabled={classical.queries === 0} onClick={() => setCards(NO_CARDS)}>{t.hide}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Widget({ lang }: { lang: Lang }): JSX.Element {
  const [s, set] = useUrlState(DEFAULTS);
  return <DeutschView lang={lang} s={s} set={set} />;
}
