/**
 * Platform code: URL state, keyboard rules, animation / debounce timing, number formatting,
 * shared labels, chart axes, the Bloch-sphere camera, sampling jobs, and the style sheet's
 * contrast and lecture-mode rules. Everything here is checked without a browser.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRng, sampleCounts } from '../src/core/rng';
import { ui } from '../src/platform/i18n';
import { type KeyInfo, type KeyTarget, describeTarget, isPresenting, isTextEntry, stageKeyAction, stepKeyAction } from '../src/platform/keys';
import { type TweenClock, createDebounced, createTween } from '../src/platform/timing';
import { BACK_DEPTH, type Vec3, camera, dot, grabMode, project, unproject } from '../src/platform/ui/blochcamera';
import rehypeKeepPunctuation from '../src/platform/rehype-keep-punctuation.mjs';
import { KETS, type LabelBox, canvasColor, circleAbout, overlapArea, placeLabels } from '../src/platform/ui/blochlabels';
import { barAxis, finite, niceTicks, spanOf, valueLabelY } from '../src/platform/ui/chartmath';
import { AmplitudeBars, Bars, Curve, PhaseLegend } from '../src/platform/ui/charts';
import { Exponents, ModeBadge, SEED_MAX, SeedInput, SvgExponents, clampSeed } from '../src/platform/ui/controls';
import { deg, exponentParts, fx, piFrac, sci } from '../src/platform/ui/format';
import { describeAmplitudes, describeBars, describeCurve, joinLabel, modeBadgeLabel } from '../src/platform/ui/labels';
import { decodeState, encodeState, isStateHash } from '../src/platform/urlstate';
import { MAX_SHOTS, type SampleJob, type SampleResponse, clampShots, handleRequest, jobProblem, runJob } from '../src/platform/worker/jobs';

const root = join(import.meta.dirname, '..');
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8');

describe('URL state: numbers', () => {
  const defaults = { seed: 1, shots: 100, th: 0, on: false, mode: 'a' };

  it('writes integers exactly, however long (a seed must survive "copy link")', () => {
    for (const seed of [8, 999999, 12345678, 123456789, 20261223, 4294967295, 2 ** 53 - 1]) {
      const hash = encodeState({ ...defaults, seed }, defaults);
      expect(hash).toBe(`seed=${seed}`);
      expect(decodeState(`#${hash}`, defaults).seed).toBe(seed);
    }
  });

  it('writes other numbers with 10 significant digits', () => {
    expect(encodeState({ ...defaults, th: Math.PI }, defaults)).toBe('th=3.141592654');
    expect(encodeState({ ...defaults, th: Math.PI / 2 }, defaults)).toBe('th=1.570796327');
    expect(encodeState({ ...defaults, th: 0.1 + 0.2 }, defaults)).toBe('th=0.3');
    expect(encodeState({ ...defaults, th: -2.5e-12 }, defaults)).toBe('th=-2.5e-12');
    const back = decodeState(`#${encodeState({ ...defaults, th: Math.PI / 3 }, defaults)}`, defaults).th;
    expect(Math.abs(back - Math.PI / 3)).toBeLessThan(1e-9);
  });

  it('leaves out values equal to the default and writes −0 as 0', () => {
    expect(encodeState(defaults, defaults)).toBe('');
    expect(encodeState({ ...defaults, th: -0 }, defaults)).toBe('');
    expect(encodeState({ seed: 7, th: 1.5 })).toBe('seed=7&th=1.5');
  });

  it('decodes as before: unknown keys and unreadable numbers are ignored, booleans are 1 / true', () => {
    expect(decodeState('#seed=abc&zzz=3&on=1&mode=b', defaults)).toEqual({ ...defaults, on: true, mode: 'b' });
    expect(decodeState('#on=true', defaults).on).toBe(true);
    expect(decodeState('#on=0', defaults).on).toBe(false);
    expect(decodeState('#seed=1e3&th=-0.25', defaults)).toEqual({ ...defaults, seed: 1000, th: -0.25 });
    expect(decodeState('', defaults)).toEqual(defaults);
    expect(decodeState('#main', defaults)).toEqual(defaults);
  });

  it('tells a state hash from an in-page anchor (an anchor must not reset the widget)', () => {
    for (const hash of ['', '#', '#seed=7', 'th=1.5&on=1', '#a=']) expect(isStateHash(hash), hash).toBe(true);
    for (const hash of ['#main', 'main', '#top', '#%E4%B8%BB']) expect(isStateHash(hash), hash).toBe(false);
    // every hash the encoder writes is recognised as state
    expect(isStateHash(`#${encodeState({ ...defaults, seed: 7, mode: 'b' }, defaults)}`)).toBe(true);
    expect(isStateHash(`#${encodeState(defaults, defaults)}`)).toBe(true);
    // such a hash leaves the state alone AND is replaced by the state again, so that "copy link" copies it
    expect(read('src/platform/ui/hooks.ts')).toMatch(/if \(!isStateHash\(location\.hash\)\) \{\s*w\.schedule\(stateRef\.current\);\s*return;\s*\}/);
  });

  it('does not range-check: a widget has to clamp what it reads', () => {
    expect(decodeState('#shots=1e10', defaults).shots).toBe(1e10);
    expect(decodeState('#shots=0', defaults).shots).toBe(0);
  });
});

describe('keyboard rules', () => {
  const key = (k: string, extra: Partial<KeyInfo> = {}): KeyInfo => ({ key: k, ...extra });
  const el = (tag: string, type = '', extra: Partial<KeyTarget> = {}): KeyTarget => ({ tag, type, editable: false, activatable: false, ...extra });
  const body = el('BODY');
  const button = el('BUTTON', '', { activatable: true });
  const range = el('INPUT', 'range');
  const checkbox = el('INPUT', 'checkbox', { activatable: true });
  const text = el('INPUT', 'text');
  const number = el('INPUT', 'number');

  it('→ ← R step anywhere on the page, fullscreen or not', () => {
    for (const presenting of [false, true]) {
      for (const t of [body, button, checkbox]) {
        expect(stepKeyAction(key('ArrowRight'), t, presenting)).toBe('next');
        expect(stepKeyAction(key('ArrowLeft'), t, presenting)).toBe('prev');
        expect(stepKeyAction(key('r'), t, presenting)).toBe('reset');
        expect(stepKeyAction(key('R', { shiftKey: true }), t, presenting)).toBe('reset');
      }
    }
  });

  it('nothing is taken while typing or with a modifier key held', () => {
    for (const t of [text, number, el('INPUT', ''), el('INPUT', 'search'), el('TEXTAREA'), el('SELECT'), el('DIV', '', { editable: true })]) {
      expect(isTextEntry(t)).toBe(true);
      for (const k of ['ArrowRight', 'ArrowLeft', 'r', 'R', ' ', 'PageDown', 'PageUp', 'Home', 'End']) expect(stepKeyAction(key(k), t, true)).toBeNull();
      expect(stageKeyAction(key('f'), t)).toBeNull();
      expect(stageKeyAction(key('Escape'), t)).toBeNull();
    }
    for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      expect(stepKeyAction(key('ArrowRight', { [mod]: true }), body, true)).toBeNull();
      expect(stepKeyAction(key('r', { [mod]: true }), body, true)).toBeNull();
      expect(stageKeyAction(key('f', { [mod]: true }), body)).toBeNull();
    }
    // Shift + arrow extends a text selection; Shift + R is just a capital R
    for (const k of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', ' ']) expect(stepKeyAction(key(k, { shiftKey: true }), body, true)).toBeNull();
    expect(stepKeyAction(key('R', { shiftKey: true }), body, false)).toBe('reset');
    expect(stepKeyAction(key('ArrowRight', { defaultPrevented: true }), body, true)).toBeNull();
    expect(stepKeyAction(key('ArrowRight', { isComposing: true }), body, true)).toBeNull();
  });

  it('Space, Page Down / Up, Home and End are taken only in fullscreen', () => {
    for (const k of [' ', 'PageDown', 'PageUp', 'Home', 'End']) expect(stepKeyAction(key(k), body, false)).toBeNull();
    expect(stepKeyAction(key(' '), body, true)).toBe('next');
    expect(stepKeyAction(key('PageDown'), body, true)).toBe('next');
    expect(stepKeyAction(key('PageUp'), body, true)).toBe('prev');
    expect(stepKeyAction(key('Home'), body, true)).toBe('reset');
    expect(stepKeyAction(key('End'), body, true)).toBe('last');
  });

  it('Space is never taken from a control it activates', () => {
    for (const t of [button, checkbox, el('SUMMARY', '', { activatable: true }), el('rect', '', { activatable: true }), el('INPUT', 'radio', { activatable: true })]) {
      expect(stepKeyAction(key(' '), t, true)).toBeNull();
      expect(stepKeyAction(key(' '), t, false)).toBeNull();
    }
    expect(stepKeyAction(key(' ', { shiftKey: true }), body, true)).toBeNull();
    // A browser opens a link with Enter only: after a click on a preset link, Space still means "next".
    const link = describeTarget({ tagName: 'A', closest: (sel: string) => (/a\[href\]|area\[href\]|\[role="link"\]/.test(sel) ? {} : null) });
    expect(link).toEqual({ tag: 'A', type: '', editable: false, activatable: false });
    expect(stepKeyAction(key(' '), link, true)).toBe('next');
    expect(stepKeyAction(key(' '), link, false)).toBeNull();
    // A clicker's Page Down still works while a button has focus.
    expect(stepKeyAction(key('PageDown'), button, true)).toBe('next');
  });

  it('a focused range slider keeps its own keys but does not block R, F, Escape or Space', () => {
    expect(isTextEntry(range)).toBe(false);
    for (const k of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End']) expect(stepKeyAction(key(k), range, true)).toBeNull();
    expect(stepKeyAction(key('ArrowRight'), range, false)).toBeNull();
    expect(stepKeyAction(key('r'), range, false)).toBe('reset');
    expect(stepKeyAction(key(' '), range, true)).toBe('next');
    expect(stageKeyAction(key('f'), range)).toBe('fullscreen');
    expect(stageKeyAction(key('Escape'), range)).toBe('exit');
    // arrows inside a radio group move the selection
    expect(stepKeyAction(key('ArrowRight'), el('INPUT', 'radio', { activatable: true }), false)).toBeNull();
  });

  it('checkboxes and buttons do not block F / Escape; a held F does not flicker', () => {
    for (const t of [body, button, checkbox, range]) {
      expect(stageKeyAction(key('F'), t)).toBe('fullscreen');
      expect(stageKeyAction(key('Escape'), t)).toBe('exit');
    }
    expect(stageKeyAction(key('f', { repeat: true }), body)).toBeNull();
    expect(stageKeyAction(key('g'), body)).toBeNull();
  });

  it('describeTarget reads tag, input type, editability and "Space activates it"', () => {
    const fake = (tagName: string, type: string | undefined, match: boolean, editable = false): unknown => ({ tagName, type, isContentEditable: editable, closest: () => (match ? {} : null) });
    expect(describeTarget(fake('input', 'RANGE', false))).toEqual({ tag: 'INPUT', type: 'range', editable: false, activatable: false });
    expect(describeTarget(fake('INPUT', 'checkbox', false))).toEqual({ tag: 'INPUT', type: 'checkbox', editable: false, activatable: true });
    expect(describeTarget(fake('SPAN', undefined, true))).toEqual({ tag: 'SPAN', type: '', editable: false, activatable: true });
    expect(describeTarget(fake('DIV', undefined, false, true)).editable).toBe(true);
    // a <button> has a `type` too, but only an <input>'s type is reported
    expect(describeTarget(fake('BUTTON', 'button', true)).type).toBe('');
    for (const nothing of [null, undefined, 'x', {}]) expect(describeTarget(nothing)).toEqual({ tag: '', type: '', editable: false, activatable: false });
  });

  it('isPresenting: real fullscreen of the stage, or the CSS fallback', () => {
    const doc = (full: string[] | null, fake: boolean): Document =>
      ({ fullscreenElement: full ? { classList: { contains: (c: string) => full.includes(c) } } : null, querySelector: () => (fake ? {} : null) }) as unknown as Document;
    expect(isPresenting(doc(null, false))).toBe(false);
    expect(isPresenting(doc(['stage'], false))).toBe(true);
    expect(isPresenting(doc(['video'], false))).toBe(false);
    expect(isPresenting(doc(null, true))).toBe(true);
  });
});

describe('createTween', () => {
  /** Manual clock: frames run only when `tick` is called. */
  function fakeClock(reduced = false): TweenClock & { tick(ms: number): void; queued(): number } {
    let now = 1000;
    let next = 1;
    const queue = new Map<number, (t: number) => void>();
    return {
      now: () => now,
      request(cb) {
        queue.set(next, cb);
        return next++;
      },
      cancel(id) {
        queue.delete(id);
      },
      reducedMotion: () => reduced,
      tick(ms) {
        now += ms;
        const due = [...queue.entries()];
        queue.clear();
        for (const [, cb] of due) cb(now);
      },
      queued: () => queue.size,
    };
  }

  it('reports progress 0 → 1 and calls done once, after the last frame', () => {
    const clock = fakeClock();
    const tween = createTween(clock);
    const seen: number[] = [];
    const done = vi.fn();
    tween(400, (t) => seen.push(t), done);
    expect(tween.isRunning()).toBe(true);
    expect(seen).toEqual([]);
    clock.tick(100);
    clock.tick(100);
    expect(seen).toEqual([0.25, 0.5]);
    expect(done).not.toHaveBeenCalled();
    clock.tick(500);
    expect(seen).toEqual([0.25, 0.5, 1]);
    expect(done).toHaveBeenCalledTimes(1);
    expect(tween.isRunning()).toBe(false);
    clock.tick(100);
    expect(seen.length).toBe(3);
    expect(clock.queued()).toBe(0);
  });

  it('cancel() stops at once and does not call done', () => {
    const clock = fakeClock();
    const tween = createTween(clock);
    const frame = vi.fn();
    const done = vi.fn();
    tween(400, frame, done);
    clock.tick(100);
    tween.cancel();
    expect(tween.isRunning()).toBe(false);
    clock.tick(1000);
    expect(frame).toHaveBeenCalledTimes(1);
    expect(done).not.toHaveBeenCalled();
    tween.cancel(); // harmless when idle
  });

  it('finish() jumps to the end: frame(1), then done', () => {
    const clock = fakeClock();
    const tween = createTween(clock);
    const seen: number[] = [];
    const done = vi.fn(() => seen.push(-1));
    tween(400, (t) => seen.push(t), done);
    clock.tick(100);
    tween.finish();
    expect(seen).toEqual([0.25, 1, -1]);
    clock.tick(1000);
    expect(seen).toEqual([0.25, 1, -1]);
    tween.finish(); // nothing left to finish
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('starting a second animation cancels the first without calling its done', () => {
    const clock = fakeClock();
    const tween = createTween(clock);
    const done1 = vi.fn();
    const done2 = vi.fn();
    const frame1 = vi.fn();
    tween(650, frame1, done1);
    clock.tick(300);
    tween(650, () => {}, done2);
    clock.tick(700);
    expect(frame1).toHaveBeenCalledTimes(1);
    expect(done1).not.toHaveBeenCalled();
    expect(done2).toHaveBeenCalledTimes(1);
  });

  it('commit-first pattern: two quick gates both take effect, only the drawing is animated', () => {
    // The widget commits the new state when the button is pressed; the tween only moves a drawn overlay.
    const clock = fakeClock();
    const tween = createTween(clock);
    let committed = 0; // number of gates applied to the stored state
    let overlay: number | null = null;
    const press = (): void => {
      committed += 1;
      tween(650, (t) => (overlay = t), () => (overlay = null));
    };
    press();
    clock.tick(100);
    press(); // before the first animation has finished
    expect(committed).toBe(2);
    clock.tick(700);
    expect(overlay).toBeNull();
    expect(committed).toBe(2);
  });

  it('reduced motion or a non-positive duration: one final frame, done, nothing scheduled', () => {
    for (const [clock, ms] of [[fakeClock(true), 400], [fakeClock(), 0], [fakeClock(), -5], [fakeClock(), Number.NaN]] as const) {
      const tween = createTween(clock);
      const seen: number[] = [];
      const done = vi.fn();
      tween(ms, (t) => seen.push(t), done);
      expect(seen).toEqual([1]);
      expect(done).toHaveBeenCalledTimes(1);
      expect(clock.queued()).toBe(0);
      expect(tween.isRunning()).toBe(false);
    }
  });

  it('never reports a negative progress, and survives cancel() from inside a frame', () => {
    const clock = fakeClock();
    const tween = createTween(clock);
    const seen: number[] = [];
    tween(400, (t) => seen.push(t));
    clock.tick(-5); // a frame timestamp slightly before the start time
    expect(seen).toEqual([0]);
    const done = vi.fn();
    tween(400, () => tween.cancel(), done);
    clock.tick(100);
    clock.tick(1000);
    expect(done).not.toHaveBeenCalled();
    expect(clock.queued()).toBe(0);
  });
});

describe('createDebounced', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once, with the latest argument, after the delay', () => {
    const fn = vi.fn();
    const d = createDebounced<string>(fn, 120);
    d.schedule('a');
    vi.advanceTimersByTime(100);
    d.schedule('b');
    vi.advanceTimersByTime(119);
    expect(fn).not.toHaveBeenCalled();
    expect(d.pending()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(fn.mock.calls).toEqual([['b']]);
    expect(d.pending()).toBe(false);
  });

  it('cancel() drops the pending call (the URL was replaced from outside)', () => {
    const fn = vi.fn();
    const d = createDebounced<string>(fn, 120);
    d.schedule('old state');
    d.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('flush() runs the pending call now and only once', () => {
    const fn = vi.fn();
    const d = createDebounced<number>(fn, 120);
    d.flush();
    expect(fn).not.toHaveBeenCalled();
    d.schedule(7);
    d.flush();
    expect(fn.mock.calls).toEqual([[7]]);
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('sci()', () => {
  it('normalises the mantissa after rounding', () => {
    expect(sci(9.996e-7)).toBe('1.00×10⁻⁶');
    expect(sci(9.994e-7)).toBe('9.99×10⁻⁷');
    expect(sci(-9.999e12)).toBe('-1.00×10¹³');
    expect(sci(9.96e-18, 2)).toBe('1.0×10⁻¹⁷');
    expect(sci(123456)).toBe('1.23×10⁵');
    expect(sci(6.1559e-6)).toBe('6.16×10⁻⁶');
  });

  it('chooses plain or scientific from the ROUNDED value', () => {
    expect(sci(0.00099996)).toBe('0.001');
    expect(sci(0.001)).toBe('0.001');
    expect(sci(0.000999)).toBe('9.99×10⁻⁴');
    expect(sci(99999.9)).toBe('1.00×10⁵');
    expect(sci(99949)).toBe('99900');
    expect(sci(16.174)).toBe('16.2');
    expect(sci(1250)).toBe('1250');
    expect(sci(-0.5)).toBe('-0.5');
  });

  it('handles 0, infinities, not-a-number and the ends of the double range', () => {
    expect(sci(0)).toBe('0');
    expect(sci(-0)).toBe('0');
    expect(sci(Number.POSITIVE_INFINITY)).toBe('∞');
    expect(sci(Number.NEGATIVE_INFINITY)).toBe('-∞');
    expect(sci(Number.NaN)).toBe('—');
    expect(sci(Number.MAX_VALUE)).toBe('1.80×10³⁰⁸');
    expect(sci(Number.MIN_VALUE)).toBe('4.94×10⁻³²⁴');
  });

  it('property: the printed mantissa is always in [1, 10) and the value is reproduced to the printed precision', () => {
    const rng = makeRng(2026);
    const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    for (let i = 0; i < 20000; i++) {
      const sig = 2 + Math.floor(rng.next() * 3);
      const v = (rng.next() < 0.5 ? -1 : 1) * 10 ** (rng.next() * 80 - 40) * (1 + rng.next() * 9);
      const s = sci(v, sig);
      const m = /^(-?\d(?:\.\d+)?)×10(⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/.exec(s);
      let value: number;
      if (m) {
        const mant = Number(m[1]);
        expect(Math.abs(mant)).toBeGreaterThanOrEqual(1);
        expect(Math.abs(mant)).toBeLessThan(10);
        const exp = Number(m[2]!.replace('⁻', '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUP.indexOf(c))));
        expect(exp < -3 || exp >= 5, s).toBe(true);
        value = mant * 10 ** exp;
      } else {
        value = Number(s);
        expect(Number.isFinite(value), s).toBe(true);
      }
      expect(Math.abs(value - v) / Math.abs(v)).toBeLessThanOrEqual(0.5 * 10 ** (1 - sig) * 1.0001);
    }
  });
});

describe('angles', () => {
  const STEP = Math.PI / 48; // the slider of the interference page

  it('a slider value and the same value read back from the URL print the same text (97 slider steps)', () => {
    for (let k = 0; k <= 96; k++) {
      const live = k * STEP;
      const fromUrl = Number(live.toPrecision(10));
      expect(piFrac(fromUrl), `step ${k}`).toBe(piFrac(live));
      expect(deg(fromUrl), `step ${k}`).toBe(deg(live));
      // exact half-up rounding, in whole numbers: k/48 to 3 decimals, 3.75k to 1 decimal
      expect(piFrac(live)).toBe(`${(Math.floor((2 * k * 1000 + 48) / 96) / 1000).toFixed(3)}π`);
      expect(deg(live)).toBe(`${(Math.floor((375 * k + 5) / 10) / 10).toFixed(1)}°`);
    }
    expect(piFrac(39 * STEP)).toBe('0.813π');
    expect(deg(39 * STEP)).toBe('146.3°');
    expect(deg(2.552544031)).toBe('146.3°');
  });

  it('negative angles are the mirror image; nothing prints as −0', () => {
    for (let k = 1; k <= 96; k++) {
      expect(deg(-k * STEP)).toBe(`-${deg(k * STEP)}`);
      expect(piFrac(-k * STEP)).toBe(`-${piFrac(k * STEP)}`);
    }
    expect(deg(-1e-9)).toBe('0.0°');
    expect(piFrac(-0)).toBe('0.000π');
    expect(deg(Math.PI)).toBe('180.0°');
  });
});

describe('exponents', () => {
  it('superscript characters become ordinary digits, raised', () => {
    expect(exponentParts('n̄ = 4.28×10⁻¹⁸ mK')).toEqual([{ text: 'n̄ = 4.28×10', raised: false }, { text: '−18', raised: true }, { text: ' mK', raised: false }]);
    expect(exponentParts('0.5')).toEqual([{ text: '0.5', raised: false }]);
    expect(render(h(Exponents, { text: sci(6.1559e-6) }))).toBe('6.16×10<sup>−6</sup>');
    // in SVG the text after an exponent comes back down by exactly the rise: 0.45 × 75 %
    expect(render(h(SvgExponents, { text: '10³ K' }))).toBe('<tspan>10</tspan><tspan dy="-0.45em" font-size="75%">3</tspan><tspan dy="0.3375em"> K</tspan>');
    expect(0.45 * 0.75).toBeCloseTo(0.3375, 12);
  });
});

describe('ModeBadge', () => {
  it('uses the agreed wording, with the shot count in words', () => {
    expect(modeBadgeLabel('exact', 'zh')).toBe('精確機率（Born rule）');
    expect(modeBadgeLabel('exact', 'en')).toBe('Exact probability (Born rule)');
    expect(modeBadgeLabel('sampled', 'zh', 1000)).toBe('取樣結果（1000 次）');
    expect(modeBadgeLabel('sampled', 'en', 1000)).toBe('Sampled (1000 shots)');
    expect(modeBadgeLabel('sampled', 'en', 1)).toBe('Sampled (1 shot)');
    expect(modeBadgeLabel('sampled', 'zh', 1)).toBe('取樣結果（1 次）');
    expect(modeBadgeLabel('sampled', 'en', 100000)).toBe('Sampled (100000 shots)');
    expect(modeBadgeLabel('formula', 'zh')).toBe('公式值（未取樣）');
    expect(modeBadgeLabel('formula', 'en')).toBe('Formula value (not sampled)');
  });

  it('never uses the letter N for the shot count, and omits a missing or meaningless count', () => {
    for (const lang of ['zh', 'en'] as const) {
      for (const shots of [1, 10, 1000, 123456]) expect(modeBadgeLabel('sampled', lang, shots)).not.toMatch(/N\s*=|\bN\b/);
      for (const shots of [undefined, 0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(modeBadgeLabel('sampled', lang, shots)).toBe(lang === 'zh' ? '取樣結果' : 'Sampled');
    }
  });

  it('keeps the two-variant API working and adds the formula variant', () => {
    expect(render(h(ModeBadge, { sampled: false, lang: 'en' }))).toBe('<span class="w-badge exact">Exact probability (Born rule)</span>');
    expect(render(h(ModeBadge, { sampled: true, lang: 'zh', shots: 1000 }))).toBe('<span class="w-badge sampled">取樣結果（1000 次）</span>');
    expect(render(h(ModeBadge, { sampled: true, lang: 'en', shots: 1 }))).toBe('<span class="w-badge sampled">Sampled (1 shot)</span>');
    expect(render(h(ModeBadge, { kind: 'formula', lang: 'zh' }))).toBe('<span class="w-badge formula">公式值（未取樣）</span>');
    expect(render(h(ModeBadge, { formula: true, lang: 'en' }))).toBe('<span class="w-badge formula">Formula value (not sampled)</span>');
    expect(render(h(ModeBadge, { lang: 'en' }))).toContain('w-badge exact');
    // `kind` wins over the boolean props
    expect(render(h(ModeBadge, { kind: 'exact', sampled: true, formula: true, lang: 'en' }))).toContain('w-badge exact');
    expect(render(h(ModeBadge, { kind: 'sampled', lang: 'en', shots: 10 }))).toContain('Sampled (10 shots)');
  });

  it('the style sheet has a rule for each variant', () => {
    const css = read('src/platform/styles/global.css');
    for (const kind of ['exact', 'sampled', 'formula']) expect(css).toContain(`.w-badge.${kind} {`);
  });
});

describe('seed input', () => {
  it('keeps every whole seed the generator can tell apart, and nothing else', () => {
    expect(SEED_MAX).toBe(2 ** 32 - 1);
    expect(clampSeed(20261223)).toBe(20261223);
    expect(clampSeed(12345678)).toBe(12345678);
    expect(clampSeed(3.9)).toBe(3);
    expect(clampSeed(-4)).toBe(0);
    expect(clampSeed(Number.NaN)).toBe(0);
    expect(clampSeed(1e12)).toBe(SEED_MAX);
    // makeRng reads the seed as an unsigned 32-bit integer: seeds up to SEED_MAX give different streams
    expect(makeRng(SEED_MAX).next()).not.toBe(makeRng(SEED_MAX - 1).next());
    expect(makeRng(SEED_MAX + 1).next()).toBe(makeRng(0).next());
  });

  /** The <input> of the control, with its handlers (the component uses no hooks, so it can simply be called). */
  const field = (value: number): { fire: (type: 'onInput' | 'onChange', text: string) => string; calls: number[] } => {
    const calls: number[] = [];
    const label = SeedInput({ value, onChange: (v) => calls.push(v), lang: 'en' });
    const input = (label.props.children as Array<{ type: unknown; props: Record<string, (e: unknown) => void> }>).find((c) => c.type === 'input')!;
    return {
      calls,
      fire: (type, text) => {
        const el = { value: text };
        input.props[type]!({ currentTarget: el });
        return el.value;
      },
    };
  };

  it('commits while typing, so that the old sample is gone before "Sample" is pressed', () => {
    const f = field(1);
    f.fire('onInput', '4');
    f.fire('onInput', '42');
    expect(f.calls).toEqual([4, 42]);
    f.fire('onInput', ''); // a field emptied on the way to another number commits nothing
    expect(f.calls).toEqual([4, 42]);
  });

  it('leaving the field commits what was not committed yet, and only that', () => {
    const done = field(42);
    done.fire('onChange', '42'); // typed and committed already
    expect(done.calls).toEqual([]);
    const emptied = field(42);
    expect(emptied.fire('onChange', '')).toBe('0');
    expect(emptied.calls).toEqual([0]);
    const odd = field(42);
    expect(odd.fire('onChange', '-3.7')).toBe('0');
    expect(odd.calls).toEqual([0]);
  });

  it('a new run drops the old counts first', () => {
    const run = /const run = useCallback\(([\s\S]*?)\n {2}\);/.exec(read('src/platform/ui/useSampler.ts'))?.[1] ?? '';
    expect(run.indexOf('setCounts(null);')).toBeGreaterThan(0);
    expect(run.indexOf('setCounts(null);')).toBeLessThan(run.indexOf('jobProblem('));
  });
});

describe('chart axes', () => {
  it('a symmetric range gets each tick once', () => {
    const a = barAxis([0.3, -0.7], { min: -1, max: 1 });
    expect(a.ticks).toEqual([-1, 0, 1]);
    expect(a.lo).toBe(-1);
    expect(a.hi).toBe(1);
    expect(barAxis([0.5, 0.5], { max: 1 }).ticks).toEqual([0, 0.5, 1]);
    expect(barAxis([0.5, -0.2], { max: 1 }).ticks.filter((t) => t === 0)).toEqual([0]);
  });

  it('without max: 8 % headroom, but no tick above the data (a probability of 1 is labelled 1)', () => {
    const a = barAxis([1, 0]);
    expect(a.hi).toBeCloseTo(1.08, 12);
    expect(a.ticks).toEqual([0, 0.5, 1]);
    expect(Math.max(...a.ticks)).toBeLessThanOrEqual(1);
    const b = barAxis([0.37, 0.12, 0.3]);
    expect(b.ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(b.hi).toBeCloseTo(0.37 * 1.08, 12);
    // error bars and reference marks count towards the top
    expect(barAxis([0.5], { errors: [0.25] }).hi).toBeCloseTo(0.81, 12);
    expect(barAxis([0.5], { reference: [0.9] }).hi).toBeCloseTo(0.972, 12);
    // all-zero data still gives a usable axis
    expect(barAxis([0, 0])).toMatchObject({ lo: 0, hi: 1, ticks: [0, 0.5, 1] });
  });

  it('niceTicks: 3 to 5 round values, printed exactly with the reported number of decimals', () => {
    expect(niceTicks(0, 1).ticks).toEqual([0, 0.5, 1]);
    expect(niceTicks(0, 0.517).ticks).toEqual([0, 0.25, 0.5]);
    expect(niceTicks(0, 0.125).ticks).toEqual([0, 0.05, 0.1]);
    expect(niceTicks(0, 2.83).ticks).toEqual([0, 1, 2]);
    expect(niceTicks(-1, 1).ticks).toEqual([-1, 0, 1]);
    expect(niceTicks(0, 480).ticks).toEqual([0, 200, 400]);
    const rng = makeRng(7);
    for (let i = 0; i < 3000; i++) {
      const lo = rng.next() < 0.5 ? 0 : -(10 ** (rng.next() * 6 - 3));
      const hi = 10 ** (rng.next() * 8 - 4);
      const { ticks, digits } = niceTicks(lo, hi);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(new Set(ticks).size).toBe(ticks.length);
      for (const t of ticks) {
        expect(t).toBeGreaterThanOrEqual(lo - 1e-9 * (hi - lo));
        expect(t).toBeLessThanOrEqual(hi + 1e-9 * (hi - lo));
        expect(Math.abs(Number(fx(t, digits)) - t)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(t)));
      }
    }
  });

  it('never produces NaN: non-finite data and degenerate ranges are neutralised', () => {
    expect(finite(Number.NaN)).toBe(0);
    expect(finite(Number.POSITIVE_INFINITY)).toBe(0);
    expect(finite(undefined)).toBe(0);
    expect(finite(0.25)).toBe(0.25);
    expect(spanOf(3, 3)).toBe(1);
    expect(spanOf(0, Number.NaN)).toBe(1);
    expect(spanOf(2, 5)).toBe(3);
    for (const a of [barAxis([Number.NaN, 0.5]), barAxis([]), barAxis([1], { min: 5 }), barAxis([0.2], { min: 1, max: 1 }), barAxis([Number.POSITIVE_INFINITY], { max: Number.NaN })]) {
      expect(Number.isFinite(a.lo) && Number.isFinite(a.hi)).toBe(true);
      expect(a.hi).toBeGreaterThan(a.lo);
      for (const t of a.ticks) expect(Number.isFinite(t)).toBe(true);
    }
    expect(niceTicks(1, 1).ticks).toEqual([1]);
  });

  it('charts render without NaN whatever they are given', () => {
    const svgs = [
      render(h(Bars, { values: [Number.NaN, 0.5, Number.POSITIVE_INFINITY], labels: ['a', 'b', 'c'], errors: [Number.NaN, 0.1, 0], reference: [0.2, Number.NaN, 0.1], showValues: true })),
      render(h(Bars, { values: [] })),
      render(h(Bars, { values: [0.2, 0.8], min: 1, max: 1 })),
      render(h(Curve, { series: [{ points: [[0, 0], [1, Number.NaN], [2, 1]], color: 'red' }, { points: [[0, Number.NaN]], color: 'blue', dots: true }], xRange: [0, 0], yRange: [1, 1], markers: [{ x: Number.NaN, y: 0, color: 'red', label: 'm' }] })),
      render(h(AmplitudeBars, { re: [Number.NaN, 1], im: [0, Number.POSITIVE_INFINITY], labels: ['|0⟩', '|1⟩'] })),
      render(h(AmplitudeBars, { re: [], im: [], labels: [] })),
    ];
    for (const svg of svgs) {
      expect(svg).toContain('<svg');
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it('bar charts are named for assistive technology even when the widget passes no label', () => {
    expect(describeBars([0.5, 0.5], ['|0⟩', '|1⟩'])).toBe('|0⟩ 0.500, |1⟩ 0.500');
    expect(describeBars([0.25, Number.NaN])).toBe('0.250, —');
    expect(describeBars(Array.from({ length: 20 }, () => 0)).endsWith(', …')).toBe(true);
    expect(describeAmplitudes([Math.SQRT1_2, 0], [0, -Math.SQRT1_2], ['|0⟩', '|1⟩'])).toBe('|0⟩ 0.707 ∠ 0°, |1⟩ 0.707 ∠ -90°');
    expect(describeAmplitudes([0], [0], ['|0⟩'])).toBe('|0⟩ 0');
    expect(joinLabel(undefined, 'a 1')).toBe('a 1');
    expect(joinLabel('P', 'a 1')).toBe('P: a 1');
    expect(joinLabel('P', '')).toBe('P');
    expect(render(h(Bars, { values: [0.5, 0.5], labels: ['|0⟩', '|1⟩'], max: 1 }))).toContain('aria-label="|0⟩ 0.500, |1⟩ 0.500"');
    expect(render(h(Bars, { values: [1, 0], labels: ['hit', 'miss'], max: 1, ariaLabel: 'Sampling' }))).toContain('aria-label="Sampling: hit 1.000, miss 0.000"');
    expect(render(h(AmplitudeBars, { re: [1, 0], im: [0, 0], labels: ['|0⟩', '|1⟩'] }))).toContain('aria-label="|0⟩ 1.000 ∠ 0°, |1⟩ 0"');
  });

  it('a line chart is named by the texts drawn on it', () => {
    expect(describeCurve({})).toBe('');
    expect(describeCurve({ xLabel: 'T (K)', yLabel: 'n̄', series: [{ label: 'exact' }, {}, { label: 'approx.' }], markers: [{ label: 'now' }], hLines: [{ label: 'n̄ = 1' }] })).toBe(
      'n̄, T (K), exact, approx., now, n̄ = 1',
    );
    // each text once, blanks dropped
    expect(describeCurve({ xLabel: 'k', series: [{ label: 'k' }, { label: '  ' }], vLines: [{ label: 'k' }] })).toBe('k');
    const named = render(h(Curve, { series: [{ points: [[0, 0], [1, 1]], color: 'red', label: 'P' }], xRange: [0, 1], yRange: [0, 1], xLabel: 'k' }));
    expect(named).toContain('aria-label="k, P"');
    expect(render(h(Curve, { series: [{ points: [[0, 0], [1, 1]], color: 'red', label: 'P' }], xRange: [0, 1], yRange: [0, 1], ariaLabel: 'Success probability' }))).toContain(
      'aria-label="Success probability: P"',
    );
    // nothing to say: no empty attribute
    expect(render(h(Curve, { series: [], xRange: [0, 1], yRange: [0, 1] }))).not.toContain('aria-label');
  });

  /** The value labels and the marks they must stay clear of, read from a rendered bar chart. */
  const barMarks = (svg: string): Array<{ label: number; text: string; marks: number[] }> =>
    svg
      .split('<g>')
      .filter((g) => g.includes('class="halo"'))
      .map((g) => ({
        label: Number(/class="halo"[^>]* y="([^"]+)"/.exec(g)![1]),
        text: /class="halo"[^>]*>([^<]*)</.exec(g)![1]!,
        marks: [...g.matchAll(/<line [^>]*y1="([^"]+)"/g), ...g.matchAll(/<rect [^>]* y="([^"]+)"/g)].map((m) => Number(m[1])),
      }));

  it('Bloch sphere: the names are written after every line, each on an outline in the panel colour', () => {
    const src = read('src/platform/ui/BlochSphere.tsx');
    const at = (part: string): number => {
      expect(src.split(part).length, part).toBe(2);
      return src.indexOf(part);
    };
    const halo = at('ctx.strokeText(');
    expect(src.slice(0, halo)).toMatch(/ctx\.strokeStyle = surface;\s*ctx\.lineWidth = 4;/);
    expect(src.lastIndexOf('ctx.lineTo(')).toBeLessThan(halo);
    expect(halo).toBeLessThan(at('GHOST_DOT_RADIUS : DOT_RADIUS'));
    expect(at('GHOST_DOT_RADIUS : DOT_RADIUS')).toBeLessThan(at('ctx.fillText('));
  });

  it('a value label stands above its bar, its error bar and its reference line', () => {
    for (const [values, reference, err] of [[[0.29, 0.71], [0.33, 0.67], 0.047], [[0.47, 0.53], [0.5, 0.5], 0.05]] as const) {
      const bars = barMarks(render(h(Bars, { values: [...values], reference: [...reference], errors: [err, err], labels: ['a', 'b'], max: 1, height: 170, showValues: true })));
      expect(bars.length).toBe(2);
      for (const b of bars) {
        expect(b.marks.length).toBe(3);
        for (const m of b.marks) expect(b.label).toBeLessThanOrEqual(m - 4 + 1e-9);
      }
    }
    // an error bar past the end of the axis: the label stays inside the drawing
    for (const b of barMarks(render(h(Bars, { values: [1, 0], reference: [0.9, 0.1], errors: [0.095, 0.095], labels: ['a', 'b'], max: 1, height: 170, showValues: true })))) expect(b.label).toBeGreaterThanOrEqual(11);
    // a plain bar that reaches the top: 4 units above it
    const [full] = barMarks(render(h(Bars, { values: [1, 0], max: 1, showValues: true })));
    expect(full!.label).toBeCloseTo(Math.min(...full!.marks) - 4, 9);
    expect(valueLabelY(100, 90, 95)).toBe(86);
    expect(valueLabelY(100, 5)).toBe(11);
  });

  it('valueDigits: 4 decimals print every frequency k / 10000 exactly, so two bars add up to 1', () => {
    const values = [4995 / 10000, 5005 / 10000];
    const svg = render(h(Bars, { values, labels: ['|0⟩', '|1⟩'], max: 1, showValues: true, valueDigits: 4 }));
    expect(barMarks(svg).map((b) => b.text)).toEqual(['0.4995', '0.5005']);
    expect(svg).toContain('aria-label="|0⟩ 0.4995, |1⟩ 0.5005"');
    expect(barMarks(render(h(Bars, { values: [0.25, 0.75], max: 1, showValues: true }))).map((b) => b.text)).toEqual(['0.250', '0.750']);
  });

  it('texts that a line can cross carry a halo in the surface colour', () => {
    const css = read('src/platform/styles/global.css');
    expect(css).toMatch(/\.w svg text\.halo \{\s*paint-order: stroke;\s*stroke: var\(--surface\);\s*stroke-width: 4px;\s*stroke-linejoin: round;/);
    const svg = render(h(Curve, { series: [{ points: [[0, 0], [1, 1]], color: 'red', label: 'legend' }], xRange: [0, 1], yRange: [0, 1], markers: [{ x: 0.5, y: 0.5, color: 'red', label: '0.500' }] }));
    expect(svg).toMatch(/<text class="halo"[^>]*>legend</);
    expect(svg).toMatch(/<text class="halo"[^>]*>0\.500</);
  });

  it('a marker label stands on a plate, so no bit of a curve shows between its characters', () => {
    const plate = (label: string, x: number): { x: number; width: number; y: number; height: number; textX: number; textY: number; cx: number; cy: number } => {
      const svg = render(h(Curve, { series: [], xRange: [0, 1], yRange: [0, 1], markers: [{ x, y: 0.5, color: 'red', label }] }));
      const m = /<circle cx="([^"]+)" cy="([^"]+)"[^>]*>(?:<\/circle>)?<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="var\(--surface\)"[^>]*>(?:<\/rect>)?<text class="halo" x="([^"]+)" y="([^"]+)"/.exec(svg);
      const [cx, cy, rx, ry, width, height, textX, textY] = m!.slice(1).map(Number) as [number, number, number, number, number, number, number, number];
      return { x: rx, y: ry, width, height, textX, textY, cx, cy };
    };
    for (const x of [0.2, 0.98]) {
      const p = plate('n\u0304 = 6.16', x);
      // 8 characters of a 12-unit monospace font (0.6 em each); the combining bar has no width
      expect(p.width).toBeGreaterThanOrEqual(8 * 7.2);
      expect(p.width).toBeLessThan(9 * 7.2);
      expect(x < 0.5 ? p.x : p.x + p.width).toBeCloseTo(p.textX, 9);
      // it covers the digits from top to baseline and leaves the marker (radius 6 + half its outline) alone
      expect(p.y).toBeLessThanOrEqual(p.textY - 9);
      expect(p.y + p.height).toBeGreaterThanOrEqual(p.textY);
      expect(x < 0.5 ? p.x - p.cx : p.cx - (p.x + p.width)).toBeGreaterThanOrEqual(7);
    }
  });

  it('page texts: no line break right before an inline tag (the build drops it, and "licensed under" sticks to its link)', () => {
    for (const file of ['src/platform/components/AboutEn.astro', 'src/platform/components/AboutZh.astro', 'src/pages/index.astro', 'src/pages/en/index.astro']) {
      expect(read(file).match(/[^\s>{}();,=]\r?\n +<(?:a|strong|em|code|kbd)\b[^>]*>/g) ?? [], file).toEqual([]);
    }
  });

  it('the phase strip keeps a readable width; the note wraps instead', () => {
    expect(render(h(PhaseLegend, { lang: 'en' }))).toContain('flex:1 1 8em;min-width:8em;max-width:12em');
  });

  it('clickable bars can be reached and activated from the keyboard', () => {
    const svg = render(h(Bars, { values: [0.5, 0.5], labels: ['a', 'b'], onPick: () => {} }));
    expect(svg).toContain('role="group"');
    expect((svg.match(/role="button"/g) ?? []).length).toBe(2);
    expect((svg.match(/tabindex="0"/g) ?? []).length).toBe(2);
    const plain = render(h(Bars, { values: [0.5, 0.5], labels: ['a', 'b'] }));
    expect(plain).toContain('role="img"');
    expect(plain).not.toContain('tabindex');
    // too many bars to tab through: click-only
    expect(render(h(Bars, { values: Array.from({ length: 64 }, () => 0.1), onPick: () => {} }))).not.toContain('tabindex');
  });

  it('the name of a horizontal line stands at the left end, wherever the marker is', () => {
    for (const [x, y] of [[0.3, 0.52], [0.97, 0.9], [0.97, 0.52]] as const) {
      const svg = render(h(Curve, { series: [], xRange: [0, 1], yRange: [0, 1], hLines: [{ y: 0.5, color: 'red', label: 'n̄ = 1' }], markers: [{ x, y, color: 'blue', label: 'n̄ = 1.12' }] }));
      expect(svg).toMatch(/<text x="54" [^>]*text-anchor="start"[^>]*>n̄ = 1</);
    }
  });

  it('a marker label near the right edge is drawn to the left of its marker', () => {
    const chart = (x: number): string => render(h(Curve, { series: [], xRange: [0, 1], yRange: [0, 1], markers: [{ x, y: 0.5, color: 'red', label: 'n̄ = 1.44×10⁻²¹' }] }));
    expect(chart(0.1)).toContain('text-anchor="start"');
    expect(chart(0.98)).toContain('text-anchor="end"');
  });
});

describe('Bloch-sphere camera', () => {
  const deg = Math.PI / 180;
  const cam0 = camera(22 * deg, 16 * deg); // the view a page opens with
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const close = (a: Vec3, b: Vec3, eps = 1e-12): void => {
    for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(eps);
  };

  it('is an orthonormal, right-handed basis for any view angle', () => {
    const rng = makeRng(11);
    for (let i = 0; i < 500; i++) {
      const c = camera((rng.next() - 0.5) * 20, (rng.next() - 0.5) * 2.9);
      for (const v of [c.right, c.up, c.dir]) expect(Math.abs(dot(v, v) - 1)).toBeLessThan(1e-12);
      expect(Math.abs(dot(c.right, c.up))).toBeLessThan(1e-12);
      close(cross(c.right, c.up), c.dir);
    }
  });

  it('opens with +x towards the viewer, +y to the right, +z up', () => {
    expect(project(cam0, [1, 0, 0])[2]).toBeGreaterThan(0.8);
    expect(project(cam0, [0, 1, 0])[0]).toBeGreaterThan(0.9);
    expect(project(cam0, [0, 0, 1])[1]).toBeGreaterThan(0.9);
  });

  it('unproject inverts project on the hemisphere facing the viewer', () => {
    const rng = makeRng(5);
    for (let i = 0; i < 2000; i++) {
      const c = camera(rng.next() * 6.3, (rng.next() - 0.5) * 2.9);
      const th = Math.acos(2 * rng.next() - 1);
      const ph = rng.next() * 2 * Math.PI;
      const v: Vec3 = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
      const [sx, sy, depth] = project(c, v);
      const back = unproject(c, sx, sy);
      expect(Math.abs(dot(back, back) - 1)).toBeLessThan(1e-9);
      expect(project(c, back)[2]).toBeGreaterThanOrEqual(-1e-12);
      if (depth >= 0) close(back, v, 1e-6);
      else close(back, [v[0] - 2 * depth * c.dir[0], v[1] - 2 * depth * c.dir[1], v[2] - 2 * depth * c.dir[2]], 1e-6); // mirror image
    }
    // outside the disc: pulled back to the rim
    const rim = unproject(cam0, 3, 4);
    expect(Math.abs(project(cam0, rim)[2])).toBeLessThan(1e-12);
    expect(project(cam0, rim)[0]).toBeCloseTo(0.6, 12);
  });

  it('a tip on the far side is not grabbed (it would jump to its mirror image)', () => {
    const minus: Vec3 = [-1, 0, 0];
    const one: Vec3 = [0, 0, -1];
    const minusI: Vec3 = [0, -1, 0];
    // depths in the opening view: −cos16°·cos22°, −sin16°, −cos16°·sin22°
    expect(project(cam0, minus)[2]).toBeCloseTo(-Math.cos(16 * deg) * Math.cos(22 * deg), 12);
    expect(project(cam0, minus)[2]).toBeCloseTo(-0.8913, 4);
    expect(project(cam0, one)[2]).toBeCloseTo(-0.2756, 4);
    expect(project(cam0, minusI)[2]).toBeCloseTo(-0.3601, 4);
    for (const tip of [minus, one, minusI]) {
      const [sx, sy] = project(cam0, tip);
      expect(grabMode(cam0, tip, sx, sy, true)).toBe('view');
    }
    // what would have happened: |−⟩ pressed on its tip maps to the mirror point, far from |−⟩
    const [mx, my] = project(cam0, minus);
    const jumped = unproject(cam0, mx, my);
    expect(Math.acos(jumped[2]) / deg).toBeCloseTo(60.6, 1);
  });

  it('a tip facing the viewer is grabbed on the tip only, and only when dragging is enabled', () => {
    for (const tip of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]) {
      const [sx, sy, depth] = project(cam0, tip);
      expect(depth).toBeGreaterThan(BACK_DEPTH);
      expect(grabMode(cam0, tip, sx, sy, true)).toBe('state');
      expect(grabMode(cam0, tip, sx + 0.2, sy, true)).toBe('state');
      expect(grabMode(cam0, tip, sx + 0.3, sy, true)).toBe('view');
      expect(grabMode(cam0, tip, sx, sy, false)).toBe('view');
    }
    expect(grabMode(cam0, undefined, 0, 0, true)).toBe('view');
    // a tip exactly on the rim counts as facing the viewer
    const side = camera(0, 0);
    expect(grabMode(side, [0, 1, 0], 1, 0, true)).toBe('state');
  });
});

describe('Bloch-sphere labels', () => {
  const rad = Math.PI / 180;
  const cam0 = camera(22 * rad, 16 * rad); // the view a page opens with
  const S2 = Math.SQRT1_2;
  const AXES: ReadonlyArray<{ n: Vec3; label: string } | undefined> = [undefined, { n: [1, 0, 0], label: 'x' }, { n: [0, 1, 0], label: 'y' }, { n: [0, 0, 1], label: 'z' }, { n: [S2, 0, S2], label: '(x+z)/√2' }];
  /** The drawing of one state: every label box, and the dot of the arrow. */
  const layout = (v: Vec3, label: string, o: { axis?: { n: Vec3; label: string } | undefined; px?: number; em?: number; cam?: ReturnType<typeof camera> } = {}): { boxes: LabelBox[]; dot: LabelBox; px: number } => {
    const px = o.px ?? 442;
    const cam = o.cam ?? cam0;
    const fontPx = Math.max(11, px * 0.042);
    const l = placeLabels({ cam, px, fontPx, textWidth: (t) => [...t].length * (o.em ?? 0.55) * fontPx, axis: o.axis, arrows: [{ v, label }] });
    const [sx, sy] = project(cam, v);
    return { boxes: [...l.kets, ...(l.axis ? [l.axis] : []), l.arrows[0]!], dot: { text: 'dot', x: px / 2 + 0.36 * px * sx, y: px / 2 - 0.36 * px * sy, w: 0.04 * px, h: 0.04 * px }, px };
  };

  it('default view, the six axis states: no label touches another label or the dot, all stay on the canvas', () => {
    // Canvas widths from the small spheres of topics 3 and 4 to lecture mode; 0.55 and 0.62 em are
    // the character widths of the usual monospace fonts.
    for (const px of [200, 221, 255, 330, 442, 582]) {
      for (const em of [0.55, 0.62]) {
        for (const axis of AXES) {
          for (const [v, ket] of KETS) {
            for (const label of ['|ψ⟩', 'q0', 'r']) {
              const { boxes, dot: tip } = layout(v, label, { axis, px, em });
              expect(boxes.length).toBe(axis ? 8 : 7);
              const all = [...boxes, tip];
              const where = `${label} at ${ket}, axis ${axis?.label ?? 'none'}, ${px}px, ${em}em`;
              for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(overlapArea(all[i]!, all[j]!), `${where}: ${all[i]!.text} / ${all[j]!.text}`).toBeLessThan(0.5);
              for (const b of boxes) {
                expect(Math.min(b.x - b.w / 2, b.y - b.h / 2), `${where}: ${b.text}`).toBeGreaterThanOrEqual(-1e-9);
                expect(Math.max(b.x + b.w / 2, b.y + b.h / 2), `${where}: ${b.text}`).toBeLessThanOrEqual(px + 1e-9);
              }
            }
          }
        }
      }
    }
  });

  it('the axis name does not read as part of the ket, and does not move while an arrow turns', () => {
    const name = (n: Vec3, label: string, v: Vec3): LabelBox => layout(v, '|ψ⟩', { axis: { n, label } }).boxes[6]!;
    const y = name([0, 1, 0], 'y', [0, 0, 1]);
    const ketPlusI = layout([0, 0, 1], '|ψ⟩').boxes[4]!;
    expect(ketPlusI.text).toBe('|+i⟩');
    expect(Math.abs(y.y - ketPlusI.y)).toBeGreaterThan(18); // on a line of its own, not "|+i⟩y"
    for (const [v] of KETS) expect(name([0, 1, 0], 'y', v)).toEqual(y);
  });

  it('the axis name stands clear of the circle the state runs on (X, Y, Z, H from every axis state)', () => {
    const text = (px: number) => (t: string) => [...t].length * 0.55 * Math.max(11, px * 0.042);
    for (const axis of AXES) {
      if (!axis) continue;
      for (const [v, ket] of KETS)
        for (const px of [330, 442, 582]) {
          const path = circleAbout(axis.n, v);
          for (const q of path) expect(dot(q, q)).toBeCloseTo(1, 12);
          expect(dot(path[36]!, axis.n)).toBeCloseTo(dot(v, axis.n), 12);
          const b = placeLabels({ cam: cam0, px, fontPx: Math.max(11, px * 0.042), textWidth: text(px), axis, path, arrows: [{ v, label: '|ψ⟩' }] }).axis!;
          for (const q of path) {
            const [sx, sy] = project(cam0, q);
            const x = px / 2 + 0.36 * px * sx;
            const y = px / 2 - 0.36 * px * sy;
            expect(Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.h / 2, `${axis.label} from ${ket}, ${px}px`).toBe(false);
          }
        }
    }
  });

  it('the name of the H axis stands at the end of that axis, not at a ket (it would name the vertical axis)', () => {
    const n: Vec3 = [S2, 0, S2];
    for (const px of [330, 442, 582])
      for (const v of [...KETS.map(([k]) => k), [0.49, 0.42, 0.76] as Vec3]) {
        const fontPx = Math.max(11, px * 0.042);
        const b = placeLabels({ cam: cam0, px, fontPx, textWidth: (x) => [...x].length * 0.55 * fontPx, axis: { n, label: '(x+z)/√2' }, path: circleAbout(n, v), arrows: [{ v, label: '|ψ⟩' }] }).axis!;
        const away = (w: Vec3): number => { const [sx, sy] = project(cam0, w); return Math.hypot(px / 2 + 0.36 * px * sx - b.x, px / 2 - 0.36 * px * sy - b.y); };
        for (const [k, ket] of KETS) expect(away(n), `${px}px, near ${ket}`).toBeLessThan(away(k));
        expect(away(n)).toBeLessThan(0.2 * px);
      }
  });

  it('the second arrow (orthogonal state) is not faded beyond recognition', () => {
    const source = read('src/platform/ui/BlochSphere.tsx');
    expect(source).toContain('alpha: item.ghost ? 0.7 :');
    expect(source).toContain('write(labels.arrows[i], color, item.ghost ? 1 : alpha);');
  });

  it('the state label also avoids the kets in a view the user has turned', () => {
    const rng = makeRng(3);
    for (let i = 0; i < 2000; i++) {
      const cam = camera(rng.next() * 2 * Math.PI, (rng.next() - 0.5) * 2.9);
      const th = Math.acos(2 * rng.next() - 1);
      const ph = rng.next() * 2 * Math.PI;
      const { boxes } = layout([Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)], '|ψ⟩', { cam });
      for (const ket of boxes.slice(0, 6)) expect(overlapArea(boxes[6]!, ket)).toBeLessThan(0.5);
    }
  });

  it('CSS variables are looked up before the canvas gets them', () => {
    const css = { getPropertyValue: (name: string) => (name === '--c2' ? ' #7a3fa8' : '') };
    expect(canvasColor('var(--c2)', css, '#0a6e69')).toBe('#7a3fa8');
    expect(canvasColor('#123456', css, '#0a6e69')).toBe('#123456');
    expect(canvasColor(undefined, css, '#0a6e69')).toBe('#0a6e69');
    expect(canvasColor('var(--no-such-colour)', css, '#0a6e69')).toBe('#0a6e69');
    expect(read('src/platform/ui/BlochSphere.tsx')).toContain('canvasColor(item.color, css, accent)');
  });
});

describe('sampling jobs', () => {
  const good: SampleJob = { probs: [0.1, 0.2, 0.3, 0.4], shots: 5000, seed: 12345678 };

  it('clampShots turns any number into a whole shot count in [1, 10 000 000]', () => {
    expect(MAX_SHOTS).toBe(10_000_000);
    expect(clampShots(1000)).toBe(1000);
    expect(clampShots(1e10)).toBe(MAX_SHOTS);
    expect(clampShots(0)).toBe(1);
    expect(clampShots(-50)).toBe(1);
    expect(clampShots(99.9)).toBe(99);
    expect(clampShots(2.5)).toBe(2);
    expect(clampShots(Number.NaN)).toBe(1);
    expect(clampShots(Number.POSITIVE_INFINITY)).toBe(1);
    // what it returns is always accepted
    for (const v of [1000, 1e10, 0, -50, 99.9, Number.NaN]) expect(jobProblem({ ...good, shots: clampShots(v) })).toBeNull();
  });

  it('a job with unusable numbers is refused, not repaired', () => {
    expect(jobProblem(good)).toBeNull();
    expect(jobProblem({ ...good, shots: 1 })).toBeNull();
    expect(jobProblem({ ...good, shots: MAX_SHOTS })).toBeNull();
    for (const shots of [0, -1, 2.5, 1e10, MAX_SHOTS + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(jobProblem({ ...good, shots }), String(shots)).toMatch(/shots/);
      expect(() => runJob({ ...good, shots })).toThrow(/refused/);
    }
    for (const seed of [Number.NaN, Number.POSITIVE_INFINITY, 1e305 * 1e10]) {
      expect(jobProblem({ ...good, seed }), String(seed)).toMatch(/seed/);
      expect(() => runJob({ ...good, seed })).toThrow(/refused/);
    }
  });

  it('a wrong distribution is never sampled (the core sampler rejects it; nothing is renormalised or zeroed)', () => {
    for (const probs of [[0.5, 0.6], [Number.NaN, 1], [-0.3, 1], [-0.3, 1.3], [0.2, 0.2], []]) expect(() => runJob({ ...good, probs }), JSON.stringify(probs)).toThrow();
  });

  it('runJob gives the same counts as the core sampler, and the same seed gives the same counts', () => {
    const counts = runJob(good);
    expect(counts).toEqual(Array.from(sampleCounts(good.probs, good.shots, makeRng(good.seed))));
    expect(runJob(good)).toEqual(counts);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(5000);
    expect(runJob({ ...good, seed: 12345680 })).not.toEqual(counts); // a neighbouring seed, as a rounded link would give
  });

  it('handleRequest reports progress and then all counts', () => {
    const jobs = Array.from({ length: 40 }, (_, i) => ({ probs: [0.5, 0.5], shots: 10, seed: i }));
    const out: SampleResponse[] = [];
    handleRequest({ id: 7, jobs }, (m) => out.push(m));
    const last = out.at(-1)!;
    expect(last.kind).toBe('done');
    expect(last.id).toBe(7);
    if (last.kind === 'done') {
      expect(last.counts.length).toBe(40);
      expect(last.counts).toEqual(jobs.map(runJob));
    }
    const progress = out.filter((m) => m.kind === 'progress');
    expect(progress.length).toBe(20);
    expect(progress.at(-1)).toEqual({ id: 7, kind: 'progress', done: 39, total: 40 });
    expect(out.filter((m) => m.kind === 'done').length).toBe(1);
  });

  it('handleRequest answers a bad job with one error and no counts, and does not throw', () => {
    const out: SampleResponse[] = [];
    expect(() => handleRequest({ id: 3, jobs: [good, { ...good, shots: 1e10 }, good] }, (m) => out.push(m))).not.toThrow();
    expect(out.filter((m) => m.kind === 'done')).toEqual([]);
    const last = out.at(-1)!;
    expect(last.kind).toBe('error');
    if (last.kind === 'error') expect(last.message).toMatch(/shots/);
    const out2: SampleResponse[] = [];
    handleRequest({ id: 4, jobs: [{ ...good, probs: [0.5, 0.6] }] }, (m) => out2.push(m));
    expect(out2).toEqual([{ id: 4, kind: 'error', message: expect.stringMatching(/sum/) as unknown as string }]);
    // an empty request is answered at once
    const out3: SampleResponse[] = [];
    handleRequest({ id: 5, jobs: [] }, (m) => out3.push(m));
    expect(out3).toEqual([{ id: 5, kind: 'done', counts: [] }]);
  });

  it('the worker and the hook use the tested functions', () => {
    expect(read('src/platform/worker/sampler.worker.ts')).toContain('handleRequest(e.data');
    const hook = read('src/platform/ui/useSampler.ts');
    expect(hook).toContain('jobProblem(job) !== null');
    expect(hook).toContain("export { MAX_SHOTS, clampShots } from '../worker/jobs';");
  });
});

describe('style sheet', () => {
  const css = read('src/platform/styles/global.css');
  const block = (selector: string): Record<string, string> => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    const body = css.slice(start + selector.length + 2, css.indexOf('}', start));
    return Object.fromEntries([...body.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1]!.slice(2), m[2]!]));
  };
  const themes = { light: block(':root'), dark: block(":root[data-theme='dark']") };

  /** WCAG 2.x relative luminance and contrast ratio. */
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  it('sub- and superscripts of formulas are 0.8 of the text (at 0.7 a minus sign vanishes)', () => {
    expect(css).toMatch(/\.katex \.sizing\.reset-size6\.size3,\s*\.katex \.fontsize-ensurer\.reset-size6\.size3 \{\s*font-size: 0\.8em;/);
    expect(css).toMatch(/\.katex \.mfrac:has\(\.frac-line\) \.sizing\.reset-size6\.size3:not\(\.msupsub \*\) \{\s*font-size: 0\.7em;/); // parts of an inline fraction, but not the scripts in them
    expect(read('src/platform/Base.astro')).toMatch(/import 'katex\/dist\/katex\.min\.css';\s*import '\.\/styles\/global\.css';/); // ours comes second and wins
  });

  it('a formula keeps its punctuation on the same line', () => {
    expect(css).toMatch(/\.keep \{\s*white-space: nowrap;\s*\}/);
    const f = { type: 'element', tagName: 'span', properties: { className: ['katex'] }, children: [{ type: 'text', value: 'F' }] };
    const run = (...children: unknown[]): string => {
      const tree = { type: 'root', children: [{ type: 'element', tagName: 'p', properties: {}, children }] };
      rehypeKeepPunctuation()(tree);
      const show = (n: { type: string; tagName?: string; value?: string; properties?: { className?: string[] }; children?: unknown[] }): string =>
        n.type === 'text' ? n.value! : n.tagName === 'wbr' ? '~' : n.properties?.className?.includes('keep') ? `[${n.children!.map((c) => show(c as typeof n)).join('')}]` : (n.children ?? []).map((c) => show(c as typeof n)).join('');
      return show(tree);
    };
    const t = (value: string): object => ({ type: 'text', value });
    expect(run(t('a '), f, t('，b'))).toBe('a [F，]b');
    expect(run(t('a（'), f, t('）。b '), f, t(' c'))).toBe('a[（F）。]b F c');
    expect(run(f, t('、'), f, t('.'))).toBe('[F、][F.]');
    expect(run(f)).toBe('F');
    // a long formula can still break between its parts, but not between its last part and the mark
    const base = (value: string): object => ({ type: 'element', tagName: 'span', properties: { className: ['base'] }, children: [t(value)] });
    const long = { ...f, children: [{ type: 'element', tagName: 'span', properties: { className: ['katex-html'] }, children: [base('a='), base('b+'), base('c')] }] };
    expect(run(long, t('，d'))).toBe('[a=~b+~c，]d');
    expect(read('astro.config.mjs')).toContain('rehypePlugins: [rehypeKatex, rehypeKeepPunctuation]');
  });

  it('the contrast formula reproduces the reference values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 10);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.478, 3);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.542, 3);
  });

  it('both themes define every colour', () => {
    for (const t of Object.values(themes)) {
      for (const name of ['bg', 'surface', 'surface-2', 'ink', 'ink-2', 'accent', 'accent-ink', 'accent-soft', 'warn', 'warn-soft', 'bad', 'good', 'c0', 'c1', 'c2']) expect(t[name], name).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it('every text colour reaches WCAG AA (4.5:1) on every background, in both themes', () => {
    const inks = ['ink', 'ink-2', 'accent', 'warn', 'good', 'bad', 'c0', 'c1', 'c2'];
    const grounds = ['bg', 'surface', 'surface-2', 'accent-soft', 'warn-soft'];
    for (const [name, t] of Object.entries(themes)) {
      for (const ink of inks) for (const ground of grounds) expect(contrast(t[ink]!, t[ground]!), `${name}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['accent-ink']!, t['accent']!), `${name}: primary button`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['bg']!, t['ink']!), `${name}: pressed chip / tab`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the labels that carry the exact / sampled rule use those colour pairs', () => {
    expect(css).toMatch(/\.w-badge\.exact \{\s*background: var\(--accent-soft\);\s*color: var\(--accent\);/);
    expect(css).toMatch(/\.w-badge\.sampled \{\s*background: var\(--warn-soft\);\s*color: var\(--warn\);/);
    expect(css).toMatch(/\.w-badge\.formula \{\s*background: var\(--surface-2\);\s*color: var\(--ink-2\);/);
  });

  /* Lecture mode, read from the style sheet: the fullscreen font size and the one-column breakpoint. */
  const base = Number(/html \{\s*font-size: (\d+)px;/.exec(css)?.[1]);
  const fontRule = /\.stage:fullscreen,\s*\.stage\.fake-fullscreen \{[^}]*font-size: clamp\((\d+(?:\.\d+)?)px, min\((\d+(?:\.\d+)?)vw, (\d+(?:\.\d+)?)vh\), (\d+(?:\.\d+)?)px\);/.exec(css);
  const [lo, vw, vh, hi] = [1, 2, 3, 4].map((i) => Number(fontRule?.[i])) as [number, number, number, number];
  /** Fullscreen font size in px on a w × hgt screen: clamp(lo, min(vw % of w, vh % of hgt), hi). */
  const size = (w: number, hgt: number): number => Math.min(hi, Math.max(lo, Math.min((vw * w) / 100, (vh * hgt) / 100)));
  const oneColumnRule = /@media \(max-width: (\d+)px\) \{\s*\.stage:fullscreen \.w-grid,\s*\.stage\.fake-fullscreen \.w-grid \{\s*grid-template-columns: 1fr;/.exec(css);
  const oneColumnUpTo = Number(oneColumnRule?.[1]);
  /** Columns of the widget grid in fullscreen on a screen w px wide. */
  const columns = (w: number): number => (w <= oneColumnUpTo ? 1 : 2);

  it('lecture mode enlarges text to at least 1.3× at 1280 px and stops growing on wide screens', () => {
    expect(base).toBe(17);
    expect(fontRule, 'fullscreen font-size rule').not.toBeNull();
    expect([lo, vw, vh, hi]).toEqual([17, 1.75, 3.5, 30]);
    expect(size(1280, 720) / base).toBeGreaterThanOrEqual(1.3);
    expect(size(1280, 720)).toBeCloseTo(22.4, 10);
    expect(size(1280, 800) / base).toBeGreaterThanOrEqual(1.3);
    expect(size(1366, 768) / base).toBeGreaterThanOrEqual(1.3);
    expect(size(1920, 1080)).toBe(30);
    expect(size(3840, 2160)).toBe(30); // capped
    expect(size(1714, 1080)).toBeLessThan(30); // 29.995: the cap is reached from 1715 px
    expect(size(1715, 1080)).toBe(30);
    expect(size(800, 600)).toBe(17); // never below the floor
    expect(size(2560, 600)).toBeLessThan(size(2560, 1440)); // a wide, short window gets smaller text
    // The floor is the normal page text: fullscreen text is never smaller than it, and it is
    // larger on every screen wider than 971 px that is not unusually short.
    for (const [w, hgt] of [[320, 480], [640, 480], [800, 600], [960, 720], [1024, 300]] as const) expect(size(w, hgt)).toBe(base);
    for (const [w, hgt] of [[972, 729], [1024, 768], [1100, 825], [1280, 720], [1920, 1080]] as const) expect(size(w, hgt)).toBeGreaterThan(base);
  });

  it('lecture mode on the usual projector and laptop screens: font size and columns', () => {
    expect(oneColumnRule, 'one-column rule for narrow fullscreen').not.toBeNull();
    // [width, height, font size in px, columns]
    const table = [
      [800, 600, 17, 1],
      [960, 720, 17, 1],
      [1024, 768, 17.92, 2],
      [1100, 825, 19.25, 2],
      [1280, 720, 22.4, 2],
      [1366, 768, 23.905, 2],
      [1536, 864, 26.88, 2],
      [1920, 1080, 30, 2],
    ] as const;
    for (const [w, hgt, font, cols] of table) {
      expect(size(w, hgt), `${w}×${hgt} font`).toBeCloseTo(font, 10);
      expect(columns(w), `${w}×${hgt} columns`).toBe(cols);
    }
  });

  it('two columns in fullscreen exactly where a row holds the em count verified at 1280 px', () => {
    // The two-column layout was checked for overflow at 1280 px: 1280 / 22.4 = 57.14 em per row.
    const verified = 1280 / size(1280, 720);
    expect(verified).toBeCloseTo(100 / 1.75, 10);
    const emPerRow = (w: number, hgt: number): number => w / size(w, hgt);
    // The breakpoint is the last whole pixel width at which 1.75vw is not above the 17px floor.
    expect(oneColumnUpTo).toBe(971);
    expect(oneColumnUpTo).toBe(Math.floor((lo * 100) / vw));
    expect((vw * oneColumnUpTo) / 100).toBeLessThanOrEqual(lo);
    expect((vw * (oneColumnUpTo + 1)) / 100).toBeGreaterThan(lo);
    // Two columns: every width above the breakpoint, whatever the height, has at least that many em.
    for (let w = oneColumnUpTo + 1; w <= 3840; w++) {
      for (const hgt of [300, w * 0.4, w * 0.5625, w * 0.625, w * 0.75, w]) {
        expect(columns(w)).toBe(2);
        expect(emPerRow(w, hgt), `${w}×${hgt}`).toBeGreaterThanOrEqual(verified - 1e-9);
      }
    }
    // One column: at the breakpoint and below, a screen of the usual shapes has fewer em than that.
    for (let w = 320; w <= oneColumnUpTo; w++) {
      expect(columns(w)).toBe(1);
      for (const hgt of [w * 0.5625, w * 0.625, w * 0.75]) expect(emPerRow(w, hgt), `${w}×${hgt}`).toBeLessThan(verified);
    }
    // Outside fullscreen the grid stacks at a smaller width; the fullscreen rule must lie above it.
    const normal = /@media \(max-width: (\d+)px\) \{\s*\.w-grid \{\s*grid-template-columns: 1fr;/.exec(css);
    expect(Number(normal?.[1])).toBe(820);
    expect(oneColumnUpTo).toBeGreaterThan(Number(normal?.[1]));
  });

  it('a full-width chart that scrolls sideways on a phone does not scroll in lecture mode', () => {
    // .w-scroll charts keep a minimum width in rem (root px, not fullscreen em). The room inside a
    // full-width panel is the screen minus a scrollbar (17px at most), the stage-body padding
    // (2 × 1.6em), the panel padding (2 × 0.9em) and the panel border (2 × 1px).
    const minRem = Number(/\.w-scroll > svg \{\s*min-width: var\(--chart-min, (\d+)rem\);/.exec(css)?.[1]);
    expect(css).toMatch(/\.stage:fullscreen \.stage-body,\s*\.stage\.fake-fullscreen \.stage-body \{\s*flex: 1;\s*padding: 1\.2em 1\.6em;/);
    expect(css).toMatch(/\.w-panel \{[^}]*border: 1px solid var\(--line\);[^}]*padding: 0\.7em 0\.9em;/);
    const room = (w: number, hgt: number): number => w - 17 - (2 * 1.6 + 2 * 0.9) * size(w, hgt) - 2;
    for (const [w, hgt] of [[821, 616], [972, 729], [1024, 768], [1280, 720], [1920, 1080]] as const) expect(room(w, hgt), `${w}×${hgt}`).toBeGreaterThan(minRem * base);
    expect(room(1024, 768)).toBeCloseTo(915.4, 10);
  });

  it('a wide chart can opt into sideways scrolling instead of shrinking its text', () => {
    expect(css).toMatch(/\.w-scroll \{\s*overflow-x: auto;\s*max-width: 100%;\s*\}/);
    const m = /\.w-scroll > svg \{\s*min-width: var\(--chart-min, (\d+)rem\);/.exec(css);
    expect(m, 'minimum chart width').not.toBeNull();
    // 11-unit labels of a 760-unit chart stay at about 10px or more: 11 × (rem × 17px) / 760
    expect((11 * Number(m![1]) * 17) / 760).toBeGreaterThanOrEqual(9.8);
  });

  it('tables: narrower on a phone, and a wrapper for those that are still wider than their panel', () => {
    expect(css).toMatch(/@media \(max-width: 480px\) \{\s*\.w-table \{\s*font-size: 0\.8em;\s*\}\s*\.w-table td,\s*\.w-table th \{\s*padding: 0\.2em 0\.3em;/);
    expect(css).toMatch(/\.w-table-scroll \{\s*overflow-x: auto;\s*max-width: 100%;/);
  });

  it('a readout never breaks between a number and its unit', () => {
    expect(css).toMatch(/\.w-readout dd \{[^}]*white-space: nowrap;/);
    // so on a phone the label column must be able to shrink, or the list runs over its panel
    expect(css).toMatch(/@media \(max-width: 480px\) \{\s*\.w-readout \{[^}]*\}\s*\.w-readout dt \{\s*overflow-wrap: anywhere;/);
  });

  it('the focus ring of a tab is drawn inside it (the tab bar clips) and is visible on the selected tab', () => {
    expect(css).toMatch(/\.w-tabs button:focus-visible \{\s*outline-offset: -\d+px;/);
    expect(css).toMatch(/\.w-tabs button\[aria-pressed='true'\]:focus-visible \{\s*outline-color: var\(--bg\);/);
  });

  it('fullscreen: the stage takes the keyboard focus, and nothing scrolls the page behind it', () => {
    const page = read('src/platform/components/Interactive.astro');
    expect(page).toContain('<div class="stage" id="stage" tabindex="-1">');
    expect(page).toMatch(/if \(!document\.activeElement\?\.closest\('\.stage-body'\)\) stage\.focus\(\{ preventScroll: true \}\);/);
    // after the real API as well as after the CSS fallback
    expect(page).toContain('stage.requestFullscreen().then(focusStage, fakeFull)');
    expect(page).toMatch(/const fakeFull = \(\): void => \{\s*stage\.classList\.add\('fake-fullscreen'\);\s*focusStage\(\);/);
    expect(css).toMatch(/\.stage:fullscreen,\s*\.stage\.fake-fullscreen \{\s*overscroll-behavior: contain;/);
    expect(css).toMatch(/html:has\(\.stage\.fake-fullscreen\) \{\s*overflow: hidden;/);
    expect(css).toMatch(/\.stage:focus \{\s*outline: none;/);
  });

  it('lecture mode keeps the main picture in view wherever it has two columns', () => {
    const m = /@media \(min-width: (\d+)px\) \{\s*\.stage:fullscreen \.w-grid > \.w-col\.sticky,\s*\.stage\.fake-fullscreen \.w-grid > \.w-col\.sticky \{\s*position: sticky;/.exec(css);
    expect(Number(m?.[1])).toBe(oneColumnUpTo + 1);
  });

  it('section titles are headings that keep the label look, and there is a skip link', () => {
    expect(read('src/platform/components/Section.astro')).toMatch(/<h2 class="sec-label">[\s\S]*<\/h2>/);
    expect(css).toMatch(/\.sec > \.sec-label \{[^}]*font-size: 1\.05rem;[^}]*line-height: inherit;[^}]*letter-spacing: normal;/);
    const base = read('src/platform/Base.astro');
    expect(base).toMatch(/<a class="skip" href="#main">/);
    expect(base).toMatch(/<main class="wrap" id="main" tabindex="-1">/);
    expect(css).toContain('.skip:focus {');
  });

  it('the key hint is hidden until a widget listens to the keys', () => {
    expect(css).toMatch(/\.stage-bar \.keys \{\s*display: none;/);
    expect(css).toMatch(/\.stage\[data-step-keys\] \.stage-bar \.keys \{\s*display: inline;/);
    expect(read('src/platform/ui/hooks.ts')).toContain("toggleAttribute('data-step-keys'");
  });
});

describe('interface strings', () => {
  it('every string exists in both languages', () => {
    for (const [name, entry] of Object.entries(ui)) {
      expect(entry.zh.trim().length, `${name}.zh`).toBeGreaterThan(0);
      expect(entry.en.trim().length, `${name}.en`).toBeGreaterThan(0);
    }
  });

  it('English strings contain no full-width punctuation', () => {
    for (const [name, entry] of Object.entries(ui)) expect(entry.en, name).not.toMatch(/[，。：；（）「」、　]/);
    expect(ui.presets.en).toBe('Presets:');
    expect(ui.presets.zh).toBe('預設情境：');
    expect(read('src/platform/components/Interactive.astro')).not.toContain('{ui.presets[lang]}：');
  });

  it('the key hint promises exactly the keys that work everywhere, and does not call R by the name of the Reset button', () => {
    expect(ui.keys.zh).not.toContain(ui.reset.zh);
    expect(ui.keys.en.toLowerCase()).not.toContain(ui.reset.en.toLowerCase());
    expect(ui.keys.en).toBe('Keyboard: → next, ← back, R back to start');
    expect(ui.keys.zh).toBe('鍵盤：→ 下一步　← 上一步　R 回到起點');
  });
});

describe('Curve: exponents of ticks and markers', () => {
  it('are drawn as raised digits, not as the tiny Unicode superscripts', () => {
    const html = render(h(Curve, { series: [{ points: [[0, 0], [1, 1]], color: 'red' }], xRange: [0, 1], yRange: [0, 1], xTicks: [[0, '10⁻³']], yTicks: [[0, '10⁻¹²']], markers: [{ x: 0.2, y: 0.5, color: 'red', label: '6.16×10⁻⁶' }] }));
    const drawn = html.replace(/aria-label="[^"]*"/, '');
    for (const e of ['−3', '−12', '−6']) expect(drawn).toContain(`<tspan dy="-0.45em" font-size="75%">${e}</tspan>`);
    expect(drawn).not.toMatch(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/);
  });
});
