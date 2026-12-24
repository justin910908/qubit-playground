import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { type GateOp, type State, basisState, blochVector, fromAmplitudes, probabilities, runCircuit } from '../../core';
import { fx, phaseColor } from '../../platform/ui/format';
import { isStateHash } from '../../platform/urlstate';
import presets from './presets';
import {
  type Bit, CURSOR_X, type Cards, FACE_DOWN, GATE_HALF, GATE_X, LAST_STEP, MARKER_CY, MARKER_R, MARKER_ROW_TOP, NO_CARDS, ORACLES, type OracleId,
  SEGMENT_EDGE, SIGN_GLYPH_COLOR, VIEW_H, VIEW_W, WIRE_Y, branchSigns, candidates, cardsFor, certainOutcome, clampStep, classicalSummary, classicalVerdict,
  describeQubit, fValue, factorise, isActivationKey, isConstant, leadingSign, markerEdges, measureNote, oracleOps, parseOracle, q0Probs, stateAt,
  stepAtPoint, stepHitRects, stepOps, turnCard, verdictOf,
} from './logic';
import { DEFAULTS, DeutschView } from './Widget';

const REL = 1e-6;
const close = (got: number, want: number): void => expect(Math.abs(got - want)).toBeLessThanOrEqual(REL * Math.max(1, Math.abs(want)));
const expectState = (s: State, re: readonly number[]): void => {
  re.forEach((v, i) => {
    close(s.re[i]!, v);
    close(s.im[i]!, 0);
  });
};
const sign = (f: OracleId, x: Bit): number => (fValue(f, x) === 1 ? -1 : 1);

describe('topic 4 · Deutsch: truth tables and oracle circuits', () => {
  it('truth tables', () => {
    expect(ORACLES.map((f) => [fValue(f, 0), fValue(f, 1)])).toEqual([[0, 0], [1, 1], [0, 1], [1, 0]]);
    expect(ORACLES.map(isConstant)).toEqual([true, true, false, false]);
  });

  it('each oracle circuit maps |x y⟩ to |x, y ⊕ f(x)⟩ on all four basis states', () => {
    for (const f of ORACLES)
      for (const x of [0, 1] as const)
        for (const y of [0, 1] as const) {
          const out = runCircuit(2, oracleOps(f), basisState(2, 2 * x + y));
          const want = 2 * x + (y ^ fValue(f, x));
          close(probabilities(out)[want]!, 1);
          close(out.re[want]!, 1);
        }
  });

  it('parseOracle / clampStep sanitise URL input', () => {
    expect(parseOracle('not')).toBe('not');
    expect(parseOracle('bogus')).toBe('zero');
    expect([-3, 0, 2.4, 5, 9, Number.NaN].map(clampStep)).toEqual([0, 0, 2, 5, 5, 0]);
    // anything a hand-typed link can carry ends up as one of the four functions and a whole step 0…5
    for (const v of ['', 'ZERO', ' id', 'constructor', 'toString', '0', 'id,not']) expect(parseOracle(v)).toBe('zero');
    for (const f of ORACLES) expect(parseOracle(f)).toBe(f);
    expect([Infinity, -Infinity, 1e12, -1e12, 4.4, 4.6, -0.4, 5.49].map(clampStep)).toEqual([0, 0, 5, 0, 4, 5, 0, 5]);
    for (const v of [-7, -0.2, 0.3, 1.5, 3.7, 99, 1e308, Number.NaN]) {
      const k = clampStep(v);
      expect(Number.isInteger(k) && k >= 0 && k <= LAST_STEP).toBe(true);
      expect(() => stateAt('id', v)).not.toThrow();
    }
    expect(stepOps('id', 0)).toEqual([]);
    expect(stepOps('id', 5)).toEqual([]);
    expect(stepOps('not', 3)).toEqual(oracleOps('not'));
  });
});

describe('topic 4 · Deutsch: states step by step (docs/physics.md §4)', () => {
  it('steps 0–2 do not depend on f: |00⟩, |01⟩, |+⟩|−⟩', () => {
    for (const f of ORACLES) {
      expectState(stateAt(f, 0), [1, 0, 0, 0]);
      expectState(stateAt(f, 1), [0, 1, 0, 0]);
      expectState(stateAt(f, 2), [0.5, -0.5, 0.5, -0.5]);
    }
  });

  it('step 3: (−1)^f(0)|0⟩ + (−1)^f(1)|1⟩ over √2, times |−⟩', () => {
    for (const f of ORACLES) {
      const s0 = sign(f, 0);
      const s1 = sign(f, 1);
      expectState(stateAt(f, 3), [s0 / 2, -s0 / 2, s1 / 2, -s1 / 2]);
    }
  });

  it('step 4: (−1)^f(0) |f(0)⊕f(1)⟩ ⊗ |−⟩; step 5 leaves it unchanged', () => {
    for (const f of ORACLES) {
      const b = fValue(f, 0) ^ fValue(f, 1);
      const g = sign(f, 0) * Math.SQRT1_2;
      const want = b === 0 ? [g, -g, 0, 0] : [0, 0, g, -g];
      expectState(stateAt(f, 4), want);
      expectState(stateAt(f, 5), want);
    }
  });

  it('leadingSign is the sign the widget shows in front of q0 after the last H', () => {
    expect(ORACLES.map(leadingSign)).toEqual([1, -1, 1, -1]);
    for (const f of ORACLES)
      for (const step of [4, 5]) {
        const q0 = describeQubit(factorise(stateAt(f, step)).q0);
        expect(q0).toEqual({ kind: 'basis', bit: isConstant(f) ? 0 : 1, sign: leadingSign(f) });
      }
  });

  it('GOLDEN: constant → P(q0 = 0) = 1; balanced → P(q0 = 1) = 1', () => {
    for (const f of ORACLES) {
      const [p0, p1] = q0Probs(stateAt(f, LAST_STEP));
      close(p0, isConstant(f) ? 1 : 0);
      close(p1, isConstant(f) ? 0 : 1);
    }
  });

  it('before the last H the query qubit is 50/50 for every f (numbers quoted in the text)', () => {
    for (const f of ORACLES)
      for (const step of [2, 3]) {
        const [p0, p1] = q0Probs(stateAt(f, step));
        close(p0, 0.5);
        close(p1, 0.5);
      }
  });
});

describe('topic 4 · Deutsch: phase kickback read from the simulated state', () => {
  it('every stage is a product state and the factors multiply back to the amplitudes', () => {
    for (const f of ORACLES)
      for (let step = 0; step <= LAST_STEP; step++) {
        const s = stateAt(f, step);
        const fac = factorise(s);
        expect(fac.isProduct).toBe(true);
        for (let x = 0; x < 2; x++)
          for (let y = 0; y < 2; y++) {
            close(fac.q0.re[x]! * fac.q1.re[y]! - fac.q0.im[x]! * fac.q1.im[y]!, s.re[2 * x + y]!);
            close(fac.q0.re[x]! * fac.q1.im[y]! + fac.q0.im[x]! * fac.q1.re[y]!, s.im[2 * x + y]!);
          }
      }
  });

  it('signs extracted numerically equal (−1)^f(x); the target stays |−⟩', () => {
    for (const f of ORACLES) {
      expect(branchSigns(stateAt(f, 2))).toEqual([1, 1]);
      expect(branchSigns(stateAt(f, 3))).toEqual([sign(f, 0), sign(f, 1)]);
      for (const step of [2, 3, 4, 5]) {
        const { q1 } = factorise(stateAt(f, step));
        expect(describeQubit(q1)).toEqual({ kind: 'super', s0: 1, s1: -1 });
      }
      const after = describeQubit(factorise(stateAt(f, 4)).q0);
      expect(after).toEqual({ kind: 'basis', bit: fValue(f, 0) ^ fValue(f, 1), sign: sign(f, 0) });
    }
    expect(branchSigns(stateAt('id', 1))).toBeNull();
    expect(branchSigns(stateAt('id', 4))).toBeNull();
  });

  it('factorise flags an entangled state and handles complex phases', () => {
    const bell = runCircuit(2, [{ name: 'h', qubits: [0] }, { name: 'cx', qubits: [0, 1] }]);
    const fac = factorise(bell);
    expect(fac.isProduct).toBe(false);
    expect(fac.residual).toBeGreaterThan(0.1);
    expect(branchSigns(bell)).toBeNull();
    // (|0⟩ + i|1⟩)/√2 ⊗ i|1⟩ : product, but q0 is not a ± shape
    const c = fromAmplitudes([0, 0, 0, -1], [0, 1, 0, 0]);
    const fc = factorise(c);
    expect(fc.isProduct).toBe(true);
    close(fc.q1.re[1], 1);
    expect(describeQubit(fc.q0)).toBeNull();
    expect(describeQubit({ re: [0.6, 0.8], im: [0, 0] })).toBeNull();
    expect(describeQubit({ re: [0, -1], im: [0, 0] })).toEqual({ kind: 'basis', bit: 1, sign: -1 });
  });

  it('Bloch vector of q0 (second route): |+⟩, then ±x by the kickback, then ±z; always length 1', () => {
    for (const f of ORACLES) {
      const d = isConstant(f) ? 1 : -1;
      const want: Record<number, readonly [number, number, number]> = { 0: [0, 0, 1], 1: [0, 0, 1], 2: [1, 0, 0], 3: [d, 0, 0], 4: [0, 0, d], 5: [0, 0, d] };
      for (let step = 0; step <= LAST_STEP; step++) {
        const r = blochVector(stateAt(f, step), 0);
        r.forEach((v, k) => close(v, want[step]![k]!));
        close(Math.hypot(...r), 1);
        // the same thing from the factorised q0 amplitudes: x = 2 Re(a0* a1), z = |a0|² − |a1|²
        const { q0 } = factorise(stateAt(f, step));
        close(2 * (q0.re[0] * q0.re[1] + q0.im[0] * q0.im[1]), r[0]);
        close(q0.re[0] ** 2 + q0.im[0] ** 2 - q0.re[1] ** 2 - q0.im[1] ** 2, r[2]);
      }
    }
  });
});

describe('topic 4 · Deutsch: classical contrast and presets', () => {
  it('one classical query always leaves one constant and one balanced candidate', () => {
    expect(candidates([null, null])).toEqual(ORACLES);
    for (const f of ORACLES)
      for (const x of [0, 1] as const) {
        const seen: [Bit | null, Bit | null] = [null, null];
        seen[x] = fValue(f, x);
        const c = candidates(seen);
        expect(c).toHaveLength(2);
        expect(c).toContain(f);
        expect(c.filter(isConstant)).toHaveLength(1);
        expect(classicalVerdict(seen)).toBeNull();
      }
  });

  it('two classical queries decide', () => {
    expect(classicalVerdict([null, null])).toBeNull();
    for (const f of ORACLES) {
      const seen = [fValue(f, 0), fValue(f, 1)] as const;
      expect(candidates(seen)).toEqual([f]);
      expect(classicalVerdict(seen)).toBe(isConstant(f) ? 'constant' : 'balanced');
    }
  });

  it('presets use valid state', () => {
    for (const p of presets) {
      expect(Object.keys(p.state).every((k) => k === 'f' || k === 'step')).toBe(true);
      expect(ORACLES).toContain(p.state.f);
      expect(clampStep(Number(p.state.step ?? 0))).toBe(Number(p.state.step ?? 0));
    }
  });
});

describe('topic 4 · Deutsch: what the measurement panel says at each step', () => {
  it('the note follows the step', () => {
    expect([0, 1, 2, 3, 4, 5].map(measureNote)).toEqual(['basis', 'basis', 'noInfo', 'hidden', 'certain', 'certain']);
    expect(measureNote(-4)).toBe('basis');
    expect(measureNote(99)).toBe('certain');
    expect(measureNote(Number.NaN)).toBe('basis');
  });

  it('each note is true of the simulated state', () => {
    const amps = (f: OracleId, step: number): string => Array.from(stateAt(f, step).re, (v) => fx(v, 9)).join(',');
    for (let step = 0; step <= LAST_STEP; step++) {
      const note = measureNote(step);
      const distinct = new Set(ORACLES.map((f) => amps(f, step))).size;
      for (const f of ORACLES) {
        const [p0, p1] = q0Probs(stateAt(f, step));
        if (note === 'basis') {
          close(p0, 1); // "q0 would give 0 for sure"
          expect(distinct).toBe(1); // "the box has not been asked anything"
        } else if (note === 'noInfo') {
          close(p0, 0.5);
          close(p1, 0.5);
          expect(distinct).toBe(1); // "the state holds no information about f"
        } else if (note === 'hidden') {
          close(p0, 0.5); // f is in the state now (four different states) but q0 is still 50/50
          close(p1, 0.5);
          expect(distinct).toBe(4);
        } else {
          expect(certainOutcome([p0, p1])).toBe(isConstant(f) ? 0 : 1); // "exactly 0 or 1"
        }
      }
    }
  });

  it('certainOutcome reports a bit only when it is certain', () => {
    expect(certainOutcome([1, 0])).toBe(0);
    expect(certainOutcome([0, 1])).toBe(1);
    expect(certainOutcome([1 - 1e-12, 1e-12])).toBe(0);
    expect(certainOutcome([0.5, 0.5])).toBeNull();
    expect(certainOutcome([0.999, 0.001])).toBeNull();
    expect(certainOutcome([Number.NaN, Number.NaN])).toBeNull();
    for (const f of ORACLES) {
      for (const step of [2, 3]) expect(certainOutcome(q0Probs(stateAt(f, step)))).toBeNull();
      for (const step of [0, 1]) expect(certainOutcome(q0Probs(stateAt(f, step)))).toBe(0);
    }
  });
});

describe('topic 4 · Deutsch: what is on the screen', () => {
  const screen = (lang: 'zh' | 'en', f: OracleId, step: number): string => render(h(DeutschView, { lang, s: { ...DEFAULTS, f, step }, set: () => {} }));

  it('verdictOf(measured bit) says constant / balanced as the truth table does', () => {
    for (const f of ORACLES) expect(verdictOf(certainOutcome(q0Probs(stateAt(f, LAST_STEP)))!)).toBe(isConstant(f) ? 'constant' : 'balanced');
  });

  it('the headline at step 5, in both languages, and no headline before it', () => {
    const want = { zh: { zero: 'q0 = 0 → 常數', one: 'q0 = 0 → 常數', id: 'q0 = 1 → 平衡', not: 'q0 = 1 → 平衡' }, en: { zero: 'q0 = 0 → constant', one: 'q0 = 0 → constant', id: 'q0 = 1 → balanced', not: 'q0 = 1 → balanced' } };
    for (const lang of ['zh', 'en'] as const)
      for (const f of ORACLES) {
        expect(/<div class="w-big"[^>]*font-size:2em[^>]*>(.*?)<\/div>/.exec(screen(lang, f, 5))?.[1]).toBe(want[lang][f]);
        expect(screen(lang, f, 4)).not.toMatch(/q0 = \d → /);
      }
  });

  it('step 3, 50/50: the text limits the claim to this measurement (the phase is relative and the next H reads it)', () => {
    expect(screen('zh', 'id', 3)).toContain('但 f 的資訊還藏在相位裡，這樣直接量看不出來。');
    expect(screen('zh', 'id', 3)).not.toContain('量不出來');
    expect(screen('en', 'id', 3)).toContain('a phase that this measurement cannot see');
  });

  it('step 5: the values stay unknown "from the measurement result" (the screen itself shows them beside the tabs)', () => {
    expect(screen('zh', 'not', 5)).toContain('f(0) = 1, f(1) = 0');
    expect(screen('zh', 'not', 5)).toContain('光看量測結果，無法知道 f(0)、f(1) 各是多少');
    expect(screen('en', 'not', 5)).toContain('from that result alone you cannot tell what f(0) and f(1) are');
  });

  it('the q0 wire is called the input in both languages', () => {
    expect(screen('zh', 'zero', 0)).toContain('>輸入 x</text>');
    expect(screen('en', 'zero', 0)).toContain('>input x</text>');
  });

  it('the single arrow of the Bloch sphere has no label of its own, and a turned card is not faded', () => {
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    expect(widget).toContain('vectors={[{ v: r }]}');
    expect(widget).toContain("'solid;opacity:1;cursor:default'");
  });
});

describe('topic 4 · Deutsch: classical cards', () => {
  const none: Cards = { f: 'zero', seen: FACE_DOWN };

  it('turning a card reveals f(x) of the current function and keeps the other card', () => {
    for (const f of ORACLES) {
      const one = turnCard(none, f, 0);
      expect(one).toEqual({ f, seen: [fValue(f, 0), null] });
      expect(turnCard(one, f, 1)).toEqual({ f, seen: [fValue(f, 0), fValue(f, 1)] });
      expect(turnCard(none, f, 1)).toEqual({ f, seen: [null, fValue(f, 1)] });
      expect(turnCard(one, f, 0)).toEqual(one);
    }
  });

  it('cards read from another function are face-down at once (no stale value is ever shown)', () => {
    const both = turnCard(turnCard(none, 'not', 0), 'not', 1);
    expect(cardsFor(both, 'not')).toEqual([1, 0]);
    for (const f of ['zero', 'one', 'id'] as const) {
      expect(cardsFor(both, f)).toEqual([null, null]);
      // turning a card after the switch starts from face-down cards of the new function
      expect(turnCard(both, f, 1)).toEqual({ f, seen: [null, fValue(f, 1)] });
    }
    expect(cardsFor(none, 'zero')).toEqual([null, null]);
    expect(candidates(cardsFor(none, 'id'))).toEqual(ORACLES);
  });

  it('switching the function away and back does not bring earlier cards back (the tabs clear them)', () => {
    // The widget keeps two pieces of state: the function f (URL) and the cards. Its transitions:
    //   card click  → cards = turnCard(cards, f, x)
    //   tab click   → f = v, cards = NO_CARDS        (pickFunction in Widget.tsx)
    // What it shows is always cardsFor(cards, f).
    interface W { readonly f: OracleId; readonly cards: Cards }
    const turn = (w: W, x: Bit): W => ({ f: w.f, cards: turnCard(w.cards, w.f, x) });
    const pick = (v: OracleId): W => ({ f: v, cards: NO_CARDS }); // whatever was on the table before
    /** The old behaviour: a tab click changed f only. */
    const pickKeepingCards = (w: W, v: OracleId): W => ({ f: v, cards: w.cards });
    const shown = (w: W): readonly [Bit | null, Bit | null] => cardsFor(w.cards, w.f);
    expect(NO_CARDS.seen).toEqual([null, null]);
    for (const f of ORACLES) expect(cardsFor(NO_CARDS, f)).toEqual([null, null]);

    for (const home of ORACLES) {
      for (const away of ORACLES) {
        // both cards turned for `home` (as at the end of task 4)
        const done = turn(turn(pick(home), 0), 1);
        expect(shown(done)).toEqual([fValue(home, 0), fValue(home, 1)]);
        expect(classicalSummary(shown(done))).toEqual({ queries: 2, f: home, constant: isConstant(home) });
        // away (or the same tab again) …
        const there = pick(away);
        expect(shown(there)).toEqual([null, null]);
        expect(classicalSummary(shown(there))).toEqual({ queries: 0 });
        // … and back: face-down, zero queries, and the cards can be turned again one by one
        const back = pick(home);
        expect(shown(back)).toEqual([null, null]);
        expect(classicalSummary(shown(back))).toEqual({ queries: 0 });
        expect(shown(turn(back, 0))).toEqual([fValue(home, 0), null]);
        expect(classicalSummary(shown(turn(back, 0)))).toMatchObject({ queries: 1, x: 0, value: fValue(home, 0) });
        // Why cardsFor() alone was not enough: with a tab click that changes f only, the cards are hidden
        // while away, but come back face-up (2 queries) on return although nothing was queried on this visit.
        if (away !== home) {
          const stale = pickKeepingCards(pickKeepingCards(done, away), home);
          expect(shown(pickKeepingCards(done, away))).toEqual([null, null]);
          expect(shown(stale)).toEqual([fValue(home, 0), fValue(home, 1)]);
          expect(classicalSummary(shown(stale))).toMatchObject({ queries: 2 });
        }
      }
    }

    // The widget source really makes these transitions, and the tabs have no other handler.
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    expect(widget).toMatch(/const pickFunction = \(v: OracleId\): void => \{\s*set\(\{ f: v \}\);\s*setCards\(NO_CARDS\);\s*\};/);
    expect(widget).toContain('onChange={pickFunction}');
    expect(widget.match(/<Tabs\b/g)).toHaveLength(1);
    expect(widget).toContain('onClick={() => setCards(turnCard(cards, f, x))}');
    expect(widget).toContain('const seen = cardsFor(cards, f);');
    expect(widget).not.toMatch(/const NO_CARDS\b/); // the one from logic.ts, tested above
    expect(widget.match(/set\(\{ f:/g)).toHaveLength(1); // f is written nowhere else (the URL is the only other route)
  });

  it('a preset or the stage Reset turns the cards face-down even when f does not change', () => {
    // The platform announces Reset and a re-clicked preset with `hashchange` (a different preset fires it natively) …
    const stage = readFileSync(join(import.meta.dirname, '..', '..', 'platform', 'components', 'Interactive.astro'), 'utf8');
    expect(stage).toMatch(/const announce = \(\): void => \{\s*window\.dispatchEvent\(new HashChangeEvent\('hashchange'\)\);/);
    expect(stage.match(/announce\(\);/g)).toHaveLength(2); // Reset button, and a preset whose hash is already in the address bar
    // … and the widget clears its cards on that event, unless the hash is only an in-page anchor.
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    expect(widget).toContain('if (isStateHash(location.hash)) setCards(NO_CARDS);');
    expect(widget).toContain("window.addEventListener('hashchange', faceDown);");
    expect(['', '#', '#f=not&step=0', '#step=3'].map(isStateHash)).toEqual([true, true, true, true]);
    expect(isStateHash('#main')).toBe(false);
  });
});

describe('topic 4 · Deutsch: what the classical panel reports', () => {
  it('no query, one query (one constant and one balanced function left), two queries (decided)', () => {
    expect(classicalSummary([null, null])).toEqual({ queries: 0 });
    expect(classicalSummary([1, null])).toEqual({ queries: 1, x: 0, value: 1, constant: 'one', balanced: 'not' });
    expect(classicalSummary([0, null])).toEqual({ queries: 1, x: 0, value: 0, constant: 'zero', balanced: 'id' });
    expect(classicalSummary([null, 1])).toEqual({ queries: 1, x: 1, value: 1, constant: 'one', balanced: 'id' });
    expect(classicalSummary([null, 0])).toEqual({ queries: 1, x: 1, value: 0, constant: 'zero', balanced: 'not' });
    for (const f of ORACLES) {
      expect(classicalSummary([fValue(f, 0), fValue(f, 1)])).toEqual({ queries: 2, f, constant: isConstant(f) });
      for (const x of [0, 1] as const) {
        const seen: [Bit | null, Bit | null] = [null, null];
        seen[x] = fValue(f, x);
        const sum = classicalSummary(seen);
        if (sum.queries !== 1) throw new Error('expected one query');
        // the two functions named really agree with the revealed value, and f is one of them
        expect(fValue(sum.constant, x)).toBe(sum.value);
        expect(fValue(sum.balanced, x)).toBe(sum.value);
        expect(isConstant(sum.constant)).toBe(true);
        expect(isConstant(sum.balanced)).toBe(false);
        expect([sum.constant, sum.balanced]).toContain(f);
        expect(classicalVerdict(seen)).toBeNull();
      }
    }
  });
});

describe('topic 4 · Deutsch: click targets of the circuit', () => {
  const steps = [0, 1, 2, 3, 4, 5];

  it('every numbered marker lies inside its own target, with room to spare', () => {
    for (const k of steps) {
      const [, row] = stepHitRects(k);
      // whole circle, plus at least one more radius on each side
      expect(CURSOR_X[k]! - 2 * MARKER_R).toBeGreaterThanOrEqual(row.x);
      expect(CURSOR_X[k]! + 2 * MARKER_R).toBeLessThanOrEqual(row.x + row.width);
      expect(MARKER_CY - MARKER_R).toBeGreaterThan(row.y);
      expect(MARKER_CY + MARKER_R).toBeLessThan(row.y + row.height);
      for (let a = 0; a < 360; a += 5)
        for (const r of [0, MARKER_R / 2, MARKER_R]) {
          const x = CURSOR_X[k]! + r * Math.cos((a * Math.PI) / 180);
          const y = MARKER_CY + r * Math.sin((a * Math.PI) / 180);
          expect(stepAtPoint(x, y), `marker ${k} at ${a}°, r = ${r}`).toBe(k);
        }
    }
    expect(markerEdges()).toEqual([50, 140, 236, 383, 527, 622, 706]);
  });

  it('every gate lies inside the segment of the step that applies it', () => {
    const [y0, y1] = WIRE_Y;
    const corners = (cx: number, cy: number, hx: number, hy: number): [number, number][] => [[cx - hx, cy - hy], [cx + hx, cy - hy], [cx - hx, cy + hy], [cx + hx, cy + hy], [cx, cy]];
    const gates: [number, [number, number][]][] = [
      [1, corners(GATE_X.x, y1, GATE_HALF, GATE_HALF)],
      [2, [...corners(GATE_X.h, y0, GATE_HALF, GATE_HALF), ...corners(GATE_X.h, y1, GATE_HALF, GATE_HALF)]],
      [3, corners((GATE_X.box0 + GATE_X.box1) / 2, (y0 + y1) / 2, (GATE_X.box1 - GATE_X.box0) / 2, (y1 - y0) / 2 + 30)],
      [4, corners(GATE_X.h2, y0, GATE_HALF, GATE_HALF)],
      [5, corners(GATE_X.m, y0, 20, GATE_HALF)],
    ];
    for (const [k, pts] of gates) for (const [x, y] of pts) expect(stepAtPoint(x, y), `gate of step ${k} at (${x}, ${y})`).toBe(k);
    // the start of the wires belongs to step 0, and every gate is above the marker row
    expect(stepAtPoint(70, y0)).toBe(0);
    expect(y1 + GATE_HALF).toBeLessThan(MARKER_ROW_TOP);
    expect(y1 + 30).toBeLessThan(MARKER_ROW_TOP);
  });

  it('the twelve targets tile the drawing: no overlap, no gap', () => {
    const rects = steps.flatMap((k) => stepHitRects(k).map((r) => ({ ...r, k })));
    expect(rects).toHaveLength(12);
    let area = 0;
    for (const r of rects) {
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
      area += r.width * r.height;
      for (const q of rects) {
        if (q === r) continue;
        const w = Math.min(r.x + r.width, q.x + q.width) - Math.max(r.x, q.x);
        const h = Math.min(r.y + r.height, q.y + q.height) - Math.max(r.y, q.y);
        expect(w > 0 && h > 0, `targets of steps ${r.k} and ${q.k} overlap`).toBe(false);
      }
    }
    const left = SEGMENT_EDGE[0];
    const right = SEGMENT_EDGE[LAST_STEP + 1]!;
    expect(area).toBe((right - left) * VIEW_H);
    expect(right).toBeLessThanOrEqual(VIEW_W);
    // a grid of points: inside the drawing exactly one step answers, outside none
    for (let x = left + 0.5; x < right; x += 4)
      for (let y = 0.5; y < VIEW_H; y += 4) {
        const owners = rects.filter((r) => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height);
        expect(owners).toHaveLength(1);
        expect(stepAtPoint(x, y)).toBe(owners[0]!.k);
      }
    expect(stepAtPoint(left - 1, 100)).toBeNull();
    expect(stepAtPoint(right + 1, 100)).toBeNull();
    expect(stepAtPoint(300, VIEW_H + 1)).toBeNull();
    expect(() => stepHitRects(6)).toThrow();
    expect(() => stepHitRects(-1)).toThrow();
    expect(() => stepHitRects(1.5)).toThrow();
  });

  it('the cursor after step k stands at the right end of that step’s gate segment', () => {
    for (const k of [1, 2, 3, 4]) expect(CURSOR_X[k]).toBe(SEGMENT_EDGE[k + 1]);
    expect(CURSOR_X).toHaveLength(LAST_STEP + 1);
    expect(SEGMENT_EDGE).toHaveLength(LAST_STEP + 2);
  });

  it('Enter and Space press a role="button" element; other keys do not', () => {
    expect(['Enter', ' ', 'Spacebar'].map(isActivationKey)).toEqual([true, true, true]);
    expect(['ArrowRight', 'ArrowLeft', 'r', 'Tab', 'Escape', 'a', ''].map(isActivationKey)).toEqual([false, false, false, false, false, false, false]);
  });
});

describe('topic 4 · Deutsch: the decisive − signs are readable in both themes', () => {
  const css = readFileSync(join(import.meta.dirname, '..', '..', 'platform', 'styles', 'global.css'), 'utf8');
  const block = (selector: string): Record<string, string> => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    const body = css.slice(start + selector.length + 2, css.indexOf('}', start));
    return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1]!.slice(2), m[2]!]));
  };
  const themes = { light: block(':root'), dark: block(":root[data-theme='dark']") };
  type Rgb = [number, number, number];
  const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
  /** CSS "hsl(h s% l%)" → sRGB components in 0…1. */
  const hsl = (text: string): Rgb => {
    const m = /^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/.exec(text);
    if (!m) throw new Error(`not an hsl() colour: ${text}`);
    const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
    const a = s * Math.min(l, 1 - l);
    const f = (n: number): number => {
      const k = (n + h / 30) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  };
  /** WCAG 2.x relative luminance and contrast ratio. */
  const luminance = (c: Rgb): number => {
    const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: Rgb, b: Rgb): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

  it('the contrast formula and the hsl conversion reproduce reference values', () => {
    expect(contrast(hex('#000000'), hex('#ffffff'))).toBeCloseTo(21, 10);
    expect(contrast(hex('#777777'), hex('#ffffff'))).toBeCloseTo(4.478, 3);
    expect(hsl('hsl(0.0 100% 50%)').map((v) => Math.round(v * 255))).toEqual([255, 0, 0]);
    expect(hsl('hsl(180.0 72% 50%)').map((v) => Math.round(v * 255))).toEqual([36, 219, 219]);
  });

  it('the sign glyph uses the ink colour: at least 7:1 (WCAG AAA) on every panel background, light and dark', () => {
    expect(SIGN_GLYPH_COLOR).toBe('var(--ink)');
    for (const [name, t] of Object.entries(themes))
      for (const ground of ['surface', 'surface-2', 'bg']) expect(contrast(hex(t['ink']!), hex(t[ground]!)), `${name}: ink on ${ground}`).toBeGreaterThanOrEqual(7);
    // the values behind the claim (computed, not typed from memory)
    expect(contrast(hex(themes.light['ink']!), hex(themes.light['surface']!))).toBeCloseTo(16.43, 2);
    expect(contrast(hex(themes.dark['ink']!), hex(themes.dark['surface']!))).toBeCloseTo(14.26, 2);
  });

  it('why the phase colour is not used for the glyph: as text it fails 3:1 in one theme or the other', () => {
    const minus = hsl(phaseColor(Math.PI)); // cyan
    const plus = hsl(phaseColor(0)); // red
    expect(contrast(minus, hex(themes.light['surface']!))).toBeLessThan(3); // 1.71:1
    expect(contrast(minus, hex(themes.light['surface']!))).toBeCloseTo(1.71, 2);
    expect(contrast(plus, hex(themes.dark['surface']!))).toBeLessThan(4.5); // 3.44:1
    // and the widget source really draws the glyph with SIGN_GLYPH_COLOR, the phase colour only as the dot beside it
    const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
    expect(widget).toMatch(/color:\$\{SIGN_GLYPH_COLOR\}`\}>\{signChar\(v\)\}/);
    expect(widget).not.toMatch(/color:\$\{signColor\(/);
    expect(widget).toMatch(/background:\$\{signColor\(v\)\}/);
  });
});

describe('topic 4 · Deutsch: every number and claim quoted in zh.mdx / en.mdx', () => {
  const zh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
  const en = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
  const widget = readFileSync(join(import.meta.dirname, 'Widget.tsx'), 'utf8');
  /** "(+0.5, −0.5, …)" as the tasks write the four amplitudes. */
  const tuple = (s: State): string => `(${Array.from(s.re, (v) => `${v < 0 ? '−' : '+'}${fx(Math.abs(v), 1)}`).join(', ')})`;
  const both = (text: string): void => {
    expect(zh, text).toContain(text);
    expect(en, text).toContain(text);
  };

  it('task 1 (f = 0, step 2): four bars of 0.5, |01⟩ and |11⟩ at phase π, P(q0) = 0.5 / 0.5', () => {
    const s = stateAt('zero', 2);
    expect(Array.from(s.re, (v) => fx(Math.abs(v), 3))).toEqual(['0.500', '0.500', '0.500', '0.500']);
    expect(Array.from(s.re, (v) => v < 0)).toEqual([false, true, false, true]);
    expect(q0Probs(s).map((p) => fx(p, 3))).toEqual(['0.500', '0.500']);
    both('P(q0 = 0) = P(q0 = 1) = 0.5');
  });

  it('task 2 (preset f = x, step 3): only |10⟩ and |11⟩ change; x = 1 row turns to −; q1 stays |−⟩; q0 goes |+⟩ → |−⟩', () => {
    const preset = presets.find((p) => p.label.en === 'The phase-kickback moment')!;
    expect(preset.state).toEqual({ f: 'id', step: 3 });
    expect(zh).toContain(`「${preset.label.zh}」`);
    expect(en).toContain(`"${preset.label.en}"`);
    const before = stateAt('id', 2);
    const after = stateAt('id', 3);
    expect(tuple(before)).toBe('(+0.5, −0.5, +0.5, −0.5)');
    expect(tuple(after)).toBe('(+0.5, −0.5, −0.5, +0.5)');
    both(`${tuple(before)}`);
    both(`${tuple(after)}`);
    expect([0, 1, 2, 3].filter((i) => Math.abs(before.re[i]! - after.re[i]!) > 1e-9)).toEqual([2, 3]);
    expect(branchSigns(before)).toEqual([1, 1]);
    expect(branchSigns(after)).toEqual([1, -1]);
    expect(describeQubit(factorise(after).q1)).toEqual({ kind: 'super', s0: 1, s1: -1 });
    blochVector(before, 0).forEach((v, k) => close(v, [1, 0, 0][k]!));
    blochVector(after, 0).forEach((v, k) => close(v, [-1, 0, 0][k]!));
    expect(q0Probs(after).map((p) => fx(p, 1))).toEqual(['0.5', '0.5']);
  });

  it('task 3 (f = 1): step 3 flips all four signs, Bloch vector unchanged; step 4 is −0.707|00⟩ + 0.707|01⟩ with P(q0 = 0) = 1', () => {
    const s2 = stateAt('one', 2);
    const s3 = stateAt('one', 3);
    for (let i = 0; i < 4; i++) close(s3.re[i]!, -s2.re[i]!);
    blochVector(s3, 0).forEach((v, k) => close(v, blochVector(s2, 0)[k]!));
    const s4 = stateAt('one', 4);
    expect(Array.from(s4.re, (v) => fx(v, 3))).toEqual(['-0.707', '0.707', '0.000', '0.000']);
    both('−0.707 $|00\\rangle$ + 0.707 $|01\\rangle$');
    expect(q0Probs(s4).map((p) => fx(p, 3))).toEqual(['1.000', '0.000']);
    expect(q0Probs(stateAt('zero', 4)).map((p) => fx(p, 3))).toEqual(['1.000', '0.000']); // "the same outcome as for f(x) = 0"
  });

  it('task 4 (f = NOT x): f(0) = 1 leaves "f(x) = 1" and "f(x) = NOT x"; the second card decides: balanced', () => {
    const none: Cards = { f: 'zero', seen: FACE_DOWN };
    const one = turnCard(none, 'not', 0);
    expect(cardsFor(one, 'not')).toEqual([1, null]);
    expect(candidates(cardsFor(one, 'not'))).toEqual(['one', 'not']);
    expect(classicalSummary(cardsFor(one, 'not'))).toEqual({ queries: 1, x: 0, value: 1, constant: 'one', balanced: 'not' });
    expect(classicalVerdict(cardsFor(one, 'not'))).toBeNull();
    const two = turnCard(one, 'not', 1);
    expect(candidates(cardsFor(two, 'not'))).toEqual(['not']);
    expect(classicalVerdict(cardsFor(two, 'not'))).toBe('balanced');
    expect(classicalSummary(cardsFor(two, 'not'))).toEqual({ queries: 2, f: 'not', constant: false });
    both('f(0) = 1');
    // the names the widget prints for these two candidates
    expect(widget).toContain("one: 'f(x) = 1'");
    expect(widget).toContain("not: 'f(x) = NOT x'");
    expect(zh).toContain('「f(x) = 1」（常數）與「f(x) = NOT x」（平衡）');
    expect(en).toContain('"f(x) = 1" (constant) and "f(x) = NOT x" (balanced)');
  });

  it('task 5 (step 5): constant → q0 = 0, balanced → q0 = 1, probability 1.000; switching f keeps the step', () => {
    for (const f of ORACLES) {
      const p = q0Probs(stateAt(f, 5));
      expect(certainOutcome(p)).toBe(isConstant(f) ? 0 : 1);
      expect(fx(Math.max(...p), 3)).toBe('1.000');
    }
    both('1.000');
    // the function tabs patch f only (and turn the cards face-down), R patches the step only
    expect(widget).toMatch(/const pickFunction = \(v: OracleId\): void => \{\s*set\(\{ f: v \}\);\s*setCards\(NO_CARDS\);\s*\};/);
    expect(widget).toContain('onChange={pickFunction}');
    expect(widget).toContain('reset: () => set({ step: 0 })');
  });

  it('predict: one classical query never decides, two always do; the quantum circuit returns f(0) ⊕ f(1)', () => {
    for (const f of ORACLES) {
      for (const x of [0, 1] as const) expect(classicalVerdict(cardsFor(turnCard({ f, seen: FACE_DOWN }, f, x), f))).toBeNull();
      expect(certainOutcome(q0Probs(stateAt(f, LAST_STEP)))).toBe(fValue(f, 0) ^ fValue(f, 1));
    }
  });

  it('self-check 1: with the X of step 1 left out (target |+⟩) no f leaves a phase and q0 always gives 0', () => {
    const hh: GateOp[] = [{ name: 'h', qubits: [0] }, { name: 'h', qubits: [1] }];
    for (const f of ORACLES) {
      const afterBox = runCircuit(2, [...hh, ...oracleOps(f)]);
      expectState(afterBox, [0.5, 0.5, 0.5, 0.5]); // identical to before the box: not even a −1
      const end = runCircuit(2, [...hh, ...oracleOps(f), { name: 'h', qubits: [0] }]);
      const [p0, p1] = q0Probs(end);
      close(p0, 1);
      close(p1, 0);
    }
  });

  it('self-check 2: after step 3, f = x gives |−⟩|−⟩ and f = NOT x gives −|−⟩|−⟩ (a global −1 only)', () => {
    const minusMinus = [0.5, -0.5, -0.5, 0.5]; // (|0⟩ − |1⟩)(|0⟩ − |1⟩)/2
    expectState(stateAt('id', 3), minusMinus);
    expectState(stateAt('not', 3), minusMinus.map((v) => -v));
    expect(probabilities(stateAt('id', 3))).toEqual(probabilities(stateAt('not', 3)));
    blochVector(stateAt('id', 3), 0).forEach((v, k) => close(v, blochVector(stateAt('not', 3), 0)[k]!));
  });

  it('myth 2 / kickback note: the −1 is a relative phase only when one branch is flipped', () => {
    for (const f of ORACLES) {
      const [s0, s1] = branchSigns(stateAt(f, 3))!;
      expect(s0 !== s1).toBe(!isConstant(f));
      // equal signs: q0 is physically the same state as before the box
      blochVector(stateAt(f, 3), 0).forEach((v, k) => close(v, [isConstant(f) ? 1 : -1, 0, 0][k]!));
    }
  });

  it('presets: a label that says constant / balanced agrees with the function it loads', () => {
    for (const p of presets) {
      const f = parseOracle(String(p.state.f));
      if (/constant|balanced/.test(p.label.en)) expect(p.label.en.includes('constant')).toBe(isConstant(f));
      if (/常數|平衡/.test(p.label.zh)) expect(p.label.zh.includes('常數')).toBe(isConstant(f));
    }
    const last = presets.find((p) => p.label.en === 'The final answer')!;
    expect(certainOutcome(q0Probs(stateAt(parseOracle(String(last.state.f)), Number(last.state.step))))).toBe(1);
  });

  it('both languages define constant and balanced where the words first appear', () => {
    both('$f(0)=f(1)$');
    both('$f(0)\\ne f(1)$');
    expect(zh).toContain('常數（constant，$f(0)=f(1)$）還是平衡（balanced，$f(0)\\ne f(1)$）');
  });

  it('U_f and ⊗, which are on the screen from steps 0 and 2, are explained before the first task sends the reader there', () => {
    expect(zh.indexOf('U_f 就是黑盒子，⊗ 表示')).toBeGreaterThan(0);
    expect(zh.indexOf('U_f 就是黑盒子，⊗ 表示')).toBeLessThan(zh.indexOf('選 $f(x)=0$'));
    expect(en.indexOf('U_f in the circuit is the black box, and ⊗ puts')).toBeGreaterThan(0);
    expect(en.indexOf('U_f in the circuit is the black box, and ⊗ puts')).toBeLessThan(en.indexOf('Choose $f(x)=0$'));
  });
});
