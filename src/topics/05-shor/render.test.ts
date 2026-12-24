/**
 * What the widget actually prints (server-side render): every reachable state renders, the page's
 * tasks can be followed literally, and every sentence of the continued-fraction step is checked
 * against brute-force facts in both languages.
 */
import { readFileSync } from 'node:fs';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { orderFindingDistribution, qftCombDistribution } from '../../core';
import { type Facts, bruteFacts, bruteOrderFinding, gcdOf, orderOf, powMod } from './bruteforce';
import { type OutcomeKind, DRAW_MAX, SHOR_T_MAX, SHOR_T_MIN, aChoices, drawOutcome, explainOutcome, idealPeaks, probabilityText, qftStats, shorParams } from './logic';
import presets from './presets';
import { StemChart } from './StemChart';
import Widget, { DEFAULTS, QftView, ShorView, outcomeText } from './Widget';

type State = typeof DEFAULTS;
type Lang = 'zh' | 'en';
const LANGS = ['zh', 'en'] as const;

const set = (): void => {};
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const shor = (lang: Lang, st: Partial<State>): string => text(render(h(ShorView, { lang, s: { ...DEFAULTS, mode: 'shor', ...st }, set })));
const qft = (lang: Lang, st: Partial<State>): string => text(render(h(QftView, { lang, s: { ...DEFAULTS, ...st }, set })));
const presetState = (en: string): State => {
  const p = presets.find((q) => q.label.en === en);
  if (!p) throw new Error(`no preset "${en}"`);
  return { ...DEFAULTS, ...p.state } as State;
};
/** What pressing "Measure once" does to the state (Widget.tsx › measure). */
const measureOnce = (st: State): State => {
  const p = shorParams(st);
  const d = Math.min(DRAW_MAX, p.draw + 1);
  return { ...st, draw: d, y: drawOutcome(orderFindingDistribution(p.t, p.r), p.seed, d) };
};

// The two exhaustive sweeps render thousands of pages (2 to 3 s on a quiet machine). The default 5 s limit
// is too tight when the whole suite runs in parallel on a busy machine, so they get their own limit.
// The sweeps themselves are not reduced: every case is still rendered and checked.
const SWEEP_TIMEOUT_MS = 30_000;

describe('topic 5 · widget rendering', () => {
  it('default widget renders, and every preset uses known URL keys with values of the right type', () => {
    expect(render(h(Widget, { lang: 'zh' }))).toContain('<svg');
    expect(render(h(Widget, { lang: 'en' }))).toContain('<svg');
    expect(presets.length).toBe(5);
    for (const p of presets)
      for (const [k, v] of Object.entries(p.state)) {
        expect(Object.keys(DEFAULTS), `preset "${p.label.en}"`).toContain(k);
        expect(typeof v, `preset "${p.label.en}": ${k}`).toBe(typeof DEFAULTS[k as keyof State]);
      }
  });

  it('each preset opens the scenario its label names', () => {
    expect(presetState('QFT: r divides 2^t')).toMatchObject({ mode: 'qft', t: 6, r: 8, x0: 0 });
    expect(2 ** 6 % 8).toBe(0);
    expect(presetState('QFT: leakage')).toMatchObject({ mode: 'qft', t: 6, r: 6, x0: 0 });
    expect(2 ** 6 % 6).not.toBe(0);
    expect(shorParams(presetState('Shor: N=15, a=7'))).toMatchObject({ N: 15, a: 7, r: 4, t: 8, step: 0, seed: 1, draw: 0, y: -1 });
    expect(shorParams(presetState('Shor: N=15, a=14 (fails)'))).toMatchObject({ N: 15, a: 14, r: 2, step: 5 });
    expect(shorParams(presetState('Shor: N=21, a=2 distribution'))).toMatchObject({ N: 21, a: 2, r: 6, t: 10, step: 2, seed: 1, draw: 0, y: -1 });
    for (const p of presets) expect(p.label.zh.startsWith(p.state['mode'] === 'shor' ? 'Shor' : 'QFT')).toBe(true);
  });

  it('QFT explorer renders across its parameter range, including out-of-range URL values', () => {
    for (const lang of LANGS)
      for (const [t, r, x0] of [[6, 8, 0], [6, 6, 5], [10, 512, 3], [3, 1, 0], [10, 7, 0], [99, 99, 99], [-1, 0, -5], [Number.NaN, Infinity, -Infinity], [6.4, 6.4, 0.4]] as const)
        expect(render(h(QftView, { lang, s: { ...DEFAULTS, t, r, x0 }, set }))).toContain('<svg');
    expect(qft('en', { t: 99, r: 99, x0: 99 })).toContain('= 1024'); // t clamped to 10
    expect(qft('en', { t: 3, r: 1 })).toContain('exactly 1 peak at');
    // a probability axis never shows a tick above 1, and the charts carry a text alternative with values
    expect(qft('en', { t: 3, r: 1 })).not.toContain('1.12');
    expect(render(h(QftView, { lang: 'en', s: { ...DEFAULTS }, set }))).toContain('tallest bars: y=0 0.1250, y=8 0.1250');
    expect(render(h(ShorView, { lang: 'zh', s: { ...DEFAULTS, mode: 'shor', step: 2 }, set }))).toContain('最高的幾根長條: y=0 0.2500, y=64 0.2500, y=128 0.2500, y=192 0.2500');
  });

  it('Shor walkthrough renders for every N, a, step and a spread of t and y', { timeout: SWEEP_TIMEOUT_MS }, () => {
    for (const lang of LANGS)
      for (const N of [15, 21])
        for (let a = 2; a < N; a++)
          for (let step = 0; step <= 5; step++)
            for (const [tp, y] of [[0, -1], [0, 0], [0, 128], [0, 171], [3, 5], [5, 5], [11, 2047], [11, 663]] as const)
              expect(shor(lang, { N, a, step, tp, y }).length).toBeGreaterThan(100);
  });

  it('hand-edited links never break the walkthrough', () => {
    const junk = [Number.NaN, Infinity, -Infinity, -3.7, 1e305, 2.5, 1e12];
    for (const lang of LANGS)
      for (const v of junk)
        for (const step of [0, 3, 4, 5]) {
          expect(shor(lang, { N: 21, a: 2, step, seed: v, draw: v, y: 171 }).length).toBeGreaterThan(100);
          expect(shor(lang, { N: v, a: v, tp: v, y: v, step: v, seed: v, draw: v }).length).toBeGreaterThan(100);
        }
    // an out-of-range seed is shown clamped, exactly as it is used
    expect(render(h(ShorView, { lang: 'en', s: { ...DEFAULTS, mode: 'shor', step: 3, seed: -3.7 }, set }))).toMatch(/<input type="number"[^>]*value="0"/);
    expect(shor('en', { a: 6, step: 5 })).toContain('Lucky guess'); // clamped back to step 0
    expect(shor('en', { tp: 99, step: 4, y: 64 })).toContain('(t = 8)'); // t out of range → default
    expect(shor('en', { step: 4, y: 300 })).toContain('No measurement yet'); // y outside the register is dropped
  });

  it('shows the golden results on screen', () => {
    expect(shor('en', { step: 5 })).toContain('15 = 3 × 5');
    expect(shor('en', { step: 5 })).toContain('gcd(3, 15) = 3');
    expect(shor('en', { a: 14, step: 5 })).toContain('≡ −1 (mod 15)');
    expect(shor('en', { a: 14, step: 5 })).toContain('gcd(15, 15) = 15');
    expect(shor('en', { N: 21, a: 2, step: 5 })).toContain('21 = 7 × 3');
    expect(shor('en', { N: 21, a: 2, step: 4, y: 171 })).toContain('s′/r′ = 1/6');
    expect(shor('en', { N: 21, a: 2, step: 4, y: 512 })).toContain('s′/r′ = 1/2');
    expect(shor('en', { N: 21, a: 4, step: 5 })).toContain('r = 3 is odd');
    expect(shor('en', { step: 1 })).toContain('not simulated');
    expect(shor('zh', { step: 1 })).toContain('本頁沒有模擬');
  });
});

describe('topic 5 · the tasks of the page, followed literally', () => {
  it('task 1: preset "QFT: r divides 2^t", move x0, then r = 16', () => {
    const st = presetState('QFT: r divides 2^t');
    for (const lang of LANGS) {
      const base = qft(lang, st);
      expect(base).toContain('Q = 26 = 64'); // 2^6, the exponent is a <sup>
      expect(base).toContain('Q/r = 8');
      for (const cell of ['0.1250', '100.0%']) expect(base).toContain(cell);
      // moving x0 leaves every readout as it is (M stays 8); only the slider value changes
      const readouts = (s: string): string => s.slice(s.indexOf('Q = 26'));
      expect(readouts(base).length).toBeGreaterThan(50);
      for (let x0 = 1; x0 < 8; x0++) expect(readouts(qft(lang, { ...st, x0 }))).toBe(readouts(base));
      const r16 = qft(lang, { ...st, x0: 5, r: 16 });
      expect(r16).toContain('Q/r = 4');
      expect(r16).toContain('0.0625');
      expect(r16).toContain('100.0%');
    }
    expect(qft('en', st)).toContain('exactly 8 peaks at');
    expect(qft('en', { ...st, r: 16 })).toContain('exactly 16 peaks at');
    expect(qft('zh', { ...st, r: 16 })).toContain('恰好 16 個尖峰');
  });

  it('task 2: preset "QFT: leakage", then t = 10', () => {
    const st = presetState('QFT: leakage');
    for (const lang of LANGS) {
      const leak = qft(lang, st);
      for (const cell of ['Q/r = 10.67', '0.1667', '0.1719', '0.1150', '90.8%']) expect(leak, cell).toContain(cell);
      expect(qft(lang, { ...st, t: 10 })).toContain('90.3%');
      expect(qft(lang, { ...st, t: 10 })).toContain('Q/r = 170.67');
    }
    expect(qft('en', st)).toContain('some ideal positions');
    expect(qft('zh', st)).toContain('有些理想位置');
  });

  it('task 3: preset "Shor: N=15, a=7", step through, measure twice with seed 1', () => {
    let st = presetState('Shor: N=15, a=7');
    expect(shor('en', st)).toContain('gcd(a, N) = 1');
    expect(shor('en', { ...st, step: 1 })).toContain('r = 4');
    expect(shor('en', { ...st, step: 2 })).toContain('only 4 outcomes y = s·Q/r are possible, each with probability 1/4');
    expect(shor('zh', { ...st, step: 2 })).toContain('只有 4 個可能的結果 y = s·Q/r，各 1/4');
    st = { ...st, step: 3 };
    expect(shor('en', st)).toContain('No measurement yet');
    st = measureOnce(st);
    expect(st.y).toBe(128);
    expect(shor('en', st)).toContain('Measured y = 128　y/Q = 128/256 = 0.5000　P(y) = 0.2500');
    expect(shor('zh', st)).toContain('量到 y = 128　y/Q = 128/256 = 0.5000　P(y) = 0.2500');
    const first = shor('en', { ...st, step: 4 });
    expect(first).toContain('s′/r′ = 1/2');
    expect(first).toContain('72 mod 15 = 4 ✗'); // 7², the exponent is a <sup>
    expect(first).toContain('s/r = 2/4 reduces to 1/2');
    expect(first).toContain('50.0%');
    expect(shor('zh', { ...st, step: 4 })).toContain('s/r = 2/4 約分後是 1/2');
    st = measureOnce({ ...st, step: 3 });
    expect(st.y).toBe(64);
    const second = shor('en', { ...st, step: 4 });
    expect(second).toContain('s′/r′ = 1/4');
    expect(second).toContain('74 mod 15 = 1 ✓');
    expect(second).toContain('r′ = 4 is the true order r');
    expect(shor('zh', { ...st, step: 4 })).toContain('r′ = 4 就是真正的階 r');
    const fin = shor('en', { ...st, step: 5 });
    for (const line of ['72 = 49 ≡ 4 (mod 15)', 'gcd(3, 15) = 3', 'gcd(5, 15) = 5', '15 = 3 × 5']) expect(fin, line).toContain(line);
  });

  it('task 4: preset "Shor: N=15, a=14 (fails)", the verdict counts, then N = 21 and a = 4', () => {
    const st = presetState('Shor: N=15, a=14 (fails)');
    const en = shor('en', st);
    for (const line of ['r = 2', '141 = 14 ≡ −1 (mod 15)', 'gcd(13, 15) = 1', 'gcd(15, 15) = 15', 'Of 13 choices of a: 6 succeed, 6 give a factor by gcd alone, 1 has a^(r/2) ≡ −1, 0 have odd r.'])
      expect(en, line).toContain(line);
    expect(shor('zh', st)).toContain('13 個 a 之中：6 個成功、6 個 gcd 直接給因數、1 個 a^(r/2) ≡ −1、0 個 r 為奇數。');
    // switching to N = 21 puts a = 2 at step 0; clicking a = 4 keeps step 0
    const n21 = { ...st, N: 21, a: 4, tp: 0, y: -1, draw: 0, step: 0 };
    expect(shor('en', n21)).toContain('Of 19 choices of a: 6 succeed, 8 give a factor by gcd alone, 3 have a^(r/2) ≡ −1, 2 have odd r.');
    expect(shor('zh', n21)).toContain('19 個 a 之中：6 個成功、8 個 gcd 直接給因數、3 個 a^(r/2) ≡ −1、2 個 r 為奇數。');
    expect(shor('en', n21)).toContain('r=3 odd');
    expect(shor('zh', n21)).toContain('r=3 奇');
    expect(shor('en', { ...n21, step: 5 })).toContain('r = 3 is odd');
  });

  it('task 5: preset "Shor: N=21, a=2 distribution", measure twice with seed 1, then t = 5 at step 4', () => {
    let st = presetState('Shor: N=21, a=2 distribution');
    const dist = shor('en', st);
    expect(dist).toContain('90.3% of the probability lies within ±1 of an ideal position');
    expect(dist).toContain('170.67');
    expect(dist).toContain('1024');
    expect(shor('zh', st)).toContain('90.3% 的機率落在理想位置 ±1 內');
    st = measureOnce({ ...st, step: 3 });
    expect(st.y).toBe(512);
    expect(shor('en', st)).toContain('P(y) = 0.1667');
    const first = shor('en', { ...st, step: 4 });
    for (const line of ['s′/r′ = 1/2', '22 mod 21 = 4 ✗', 's/r = 3/6 reduces to 1/2', '32.7%']) expect(first, line).toContain(line);
    st = measureOnce({ ...st, step: 3 });
    expect(st.y).toBe(171);
    expect(shor('en', st)).toContain('P(y) = 0.1140');
    const second = shor('en', { ...st, step: 4 });
    for (const line of ['0/1', '1/5', '1/6', '85/509', '171/1024', 's′/r′ = 1/6', '26 mod 21 = 1 ✓', 'r′ = 6 is the true order r']) expect(second, line).toContain(line);
    const fin = shor('en', { ...st, step: 5 });
    for (const line of ['23 = 8 (mod 21)', 'gcd(7, 21) = 7', 'gcd(9, 21) = 3', '21 = 7 × 3']) expect(fin, line).toContain(line);
    // back at step 4, lowering t clears the outcome
    st = { ...st, step: 4, tp: 5, y: -1, draw: 0 };
    const coarse = shor('en', st);
    for (const line of ['No measurement yet', '(t = 5)', '0.0%', 'Q < N²: the condition Q ≥ N² fails, so there is no guarantee that the last convergent with denominator < N is s/r (it may still be). The condition holds from t = 9 on.']) expect(coarse, line).toContain(line);
    expect(shor('zh', st)).toContain('Q < N²：條件 Q ≥ N² 不成立，所以沒有保證「分母 < N 的最後一個漸近分數」就是 s/r（但仍可能是）。t ≥ 9 時條件成立。');
    // → (or the button) now measures: whatever comes out, the explanation must match the facts
    st = measureOnce(st);
    const f = bruteFacts(st.y, 5, 2, 21);
    expect(shor('en', st)).toContain(`s′/r′ = ${f.chosen.num}/${f.chosen.den}`);
    expect(f.relation).not.toBe('exact');
  });
});

describe('topic 5 · layout: what the lecturer clicks and reads stays in place', () => {
  const html = (lang: Lang, st: Partial<State>): string => render(h(ShorView, { lang, s: { ...DEFAULTS, mode: 'shor', ...st }, set }));
  const NEXT = { zh: '下一步 →', en: 'Next →' };
  const MEASURE = { zh: '量測一次', en: 'Measure once' };
  const DIST = { zh: '相位估計暫存器的量測分佈 P(y)', en: 'Measurement distribution P(y)' };
  const at = (s: string, part: string): number => {
    const i = s.indexOf(part);
    if (i < 0) throw new Error(`"${part}" not found`);
    return i;
  };

  it('nothing above Back / Next / Restart depends on y, so a click on them cannot miss', () => {
    for (const lang of LANGS)
      for (const N of [15, 21])
        for (const step of [3, 4]) {
          const above = [-1, 0, 192].map((y) => {
            const s = html(lang, { N, a: N === 21 ? 2 : 7, step, y });
            expect(at(s, NEXT[lang])).toBeLessThan(at(s, `<span>N = ${N} ·</span>`)); // the status line
            if (step === 3) expect(at(s, NEXT[lang])).toBeLessThan(at(s, y < 0 ? (lang === 'zh' ? '還沒有量測結果' : 'No measurement yet') : 'y/Q = '));
            return s.slice(0, at(s, NEXT[lang]));
          });
          expect(new Set(above).size).toBe(1);
        }
  });

  it('at step 3 the status line keeps a place for y before there is one', () => {
    for (const lang of LANGS) {
      const status = (y: number): string => { const s = html(lang, { step: 3, y }); return s.slice(at(s, '<span>N = 15 ·</span>'), at(s, MEASURE[lang])); };
      expect(text(status(-1))).toContain('y = —');
      expect(text(status(192))).toContain('y = 192');
      expect(status(-1).replace('—', '192')).toBe(status(192));
      // a wrapped line never starts with a dot: each dot ends the item before it, and the last item has none
      expect(status(192)).not.toMatch(/<span>\s*·/);
      expect(text(status(192)).replace(/\s+/g, ' ')).toContain('N = 15 ·');
    }
  });

  it('"Measure once" stands above the chart, and the check line above the table', () => {
    for (const lang of LANGS) {
      const s3 = html(lang, { step: 3 });
      expect(at(s3, MEASURE[lang])).toBeLessThan(at(s3, DIST[lang]));
      const s4 = html(lang, { N: 21, a: 2, step: 4, y: 171 });
      expect(at(s4, 's′/r′ = 1/6')).toBeLessThan(at(s4, '<table'));
      expect(s4).toContain('<div class="w-table-scroll"><table'); // scrolls inside its panel on a narrow phone
      expect(at(s4, lang === 'zh' ? '就是真正的階 r' : 'is the true order r')).toBeGreaterThan(at(s4, '</table>'));
      // the step before measuring shows the distribution only
      expect(html(lang, { step: 2 })).not.toContain(MEASURE[lang]);
    }
  });
});

describe('topic 5 · chart labels are not crossed by the dashed lines', () => {
  interface Line { x: number; top: number }
  /** The dashed lines of the ideal positions (colour --c1), in viewBox units. */
  const dashed = (svg: string): Line[] =>
    [...svg.matchAll(/<line x1="([\d.]+)" x2="[\d.]+" y1="([\d.]+)" y2="[\d.]+" stroke="var\(--c1\)"/g)].map((m) => ({ x: Number(m[1]), top: Number(m[2]) }));
  const PAD_T = 22;

  it('the line of the measured peak starts at the top of its bar; the other lines keep their full height', () => {
    const dist = orderFindingDistribution(10, 6);
    const marks = idealPeaks(1024, 6).map((x, k) => ({ x, label: `s=${k}` }));
    for (const [y, peak] of [[0, 0], [171, 1], [341, 2], [512, 3], [683, 4], [853, 5]] as const) {
      const svg = render(h(StemChart, { values: dist, height: 215, ariaLabel: '', marks, hLine: { y: 1 / 6, label: '1/r' }, selected: y, selectedLabel: `y = ${y}`, xLabel: 'y' }));
      const lines = dashed(svg);
      expect(lines.length).toBe(6);
      const barTop = Number(/<circle cx="[\d.]+" cy="([\d.]+)"/.exec(svg)![1]);
      lines.forEach((l, k) => expect(l.top, `y=${y}, line s=${k}`).toBe(k === peak ? barTop : PAD_T));
      expect(barTop).toBeGreaterThan(PAD_T);
    }
    // without a measured y every line has its full height
    const plain = dashed(render(h(StemChart, { values: dist, height: 215, ariaLabel: '', marks, hLine: { y: 1 / 6, label: '1/r' }, xLabel: 'y' })));
    expect(plain.map((l) => l.top)).toEqual(Array(6).fill(PAD_T));
  });

  it('a dashed line under the label "1/r" starts at the reference line', () => {
    for (const r of [16, 32]) {
      const svg = render(h(StemChart, { values: qftCombDistribution(6, r, 0), height: 215, ariaLabel: '', marks: idealPeaks(64, r).map((x) => ({ x })), hLine: { y: 1 / r, label: '1/r' }, xLabel: 'y' }));
      const ref = Number(/y1="([\d.]+)" y2="[\d.]+" stroke="var\(--ink-2\)"/.exec(svg)![1]);
      const lines = dashed(svg);
      expect(lines.length).toBe(r);
      expect(lines[r - 1]!.top).toBe(ref);
      for (const l of lines) expect(l.top).toBe(l.x > 460 - 10 - 24 ? ref : PAD_T);
    }
  });

  it('the rotated axis title keeps clear of tick labels with four decimals', () => {
    const svg = render(h(StemChart, { values: Array.from({ length: 1024 }, (_, i) => (i % 6 === 0 ? 1 / 171 : 0)), ariaLabel: '', yLabel: '|c|²' }));
    expect(svg).toContain('0.0025');
    expect(Number(/<text x="([\d.]+)"[^>]*rotate/.exec(svg)![1])).toBeLessThanOrEqual(7);
    // one more decimal (t = 10, r = 1) gets a wider margin: the labels still end 6 units left of the axis
    const wide = render(h(StemChart, { values: Array<number>(1024).fill(1 / 1024), ariaLabel: '', yLabel: '|c|²' }));
    const [, x, label] = /<text x="([\d.]+)"[^>]*text-anchor="end"[^>]*>(0\.\d{5})</.exec(wide)!;
    expect(label).toBe('0.00025');
    expect(Number(x)).toBe(60);
  });

  it('the label "1/r" is drawn after the bars, so that dense bars do not cover it', () => {
    for (const [t, r] of [[6, 16], [10, 200]] as const) {
      const svg = render(h(StemChart, { values: qftCombDistribution(t, r, 0), ariaLabel: '', hLine: { y: 1 / r, label: '1/r' } }));
      expect(svg.indexOf('>1/r<')).toBeGreaterThan(svg.lastIndexOf('var(--c0)'));
      expect(svg).toMatch(/<text class="halo"[^>]*>1\/r</);
    }
  });
});

describe('topic 5 · sentences of the page', () => {
  const page = (lang: Lang): string => readFileSync(new URL(`./${lang}.mdx`, import.meta.url), 'utf8');

  it('in the every-6th-cell example exactly 0 and 32 are integer bins', () => {
    const peaks = idealPeaks(64, 6);
    expect(peaks.filter((x) => Math.abs(x - Math.round(x)) < 1e-9)).toEqual([0, 32]);
    expect(peaks.filter((x) => Math.abs(x - Math.round(x)) > 1e-9).map((x) => x.toFixed(2))).toEqual(['10.67', '21.33', '42.67', '53.33']);
    expect(page('zh')).toContain('其中只有 0 與 32 剛好是整數格；其餘四根（10.67、21.33、42.67、53.33）不是');
    expect(page('en')).toContain('Only 0 and 32 are integer bins; the other four (10.67, 21.33, 42.67, 53.33) are not');
  });

  it('the x₀ note does not call the change slight, because for few teeth it is large', () => {
    expect([qftStats(5, 12, 0), qftStats(5, 12, 8)].map((s) => [s.M, s.tallest])).toEqual([[3, 3 / 32], [2, 2 / 32]]);
    expect(qft('zh', {})).toContain('（例外：平移後尾端少一根齒時，M 少 1，各長條的高度也跟著變；齒數越少，變化越明顯）');
    expect(qft('en', {})).toContain('(exception: when the shift drops a tooth off the end, M falls by 1 and the heights change too; the fewer the teeth, the larger the change)');
  });

  it('a peak gives r back exactly when s and r share no factor larger than 1', () => {
    for (const [N, a, t] of [[15, 7, 8], [21, 2, 10]] as const) {
      const r = orderOf(a, N)!;
      idealPeaks(2 ** t, r).forEach((x, s) => expect(bruteFacts(Math.round(x), t, a, N).relation === 'exact', `N=${N} s=${s}`).toBe(gcdOf(s, r) === 1));
    }
    expect(page('zh')).toContain('只要 s 與 r 沒有大於 1 的公因數，經過連分數就能還原出 r；抽到其他尖峰就重跑');
    expect(page('en')).toContain('whenever s and r share no factor larger than 1; any other peak means another run');
  });

  it('the row "Q ≥ N²" names the second condition, also where y misses every peak', () => {
    const st = { N: 21, a: 2, step: 4, y: 342 };
    expect(shor('en', st)).toContain('Q ≥ N² (guarantee for continued fractions, if y is nearest to a peak)yes');
    expect(shor('en', st)).toContain('nothing guarantees that s/r comes back');
    expect(shor('zh', st)).toContain('Q ≥ N²（y 最接近尖峰時，連分數保證成立的條件）是');
  });

  it('Q ≥ N² is sufficient, not necessary: for N = 15 the rule never fails at t = 7', () => {
    for (let r = 1; r < 15; r++)
      for (let s = 0; s < r; s++) {
        // last convergent of y/128 with denominator < 15, by the integer Euclid recursion
        const y = Math.round((s * 128) / r) % 128;
        let [n, d, p0, q0, p1, q1] = [y, 128, 0, 1, 1, 0];
        while (d > 0) {
          const k = Math.floor(n / d);
          const [p, q] = [k * p1 + p0, k * q1 + q0];
          if (q >= 15) break;
          [n, d, p0, q0, p1, q1] = [d, n - k * d, p1, q1, p, q];
        }
        const g = gcdOf(s, r);
        expect([p1, q1], `r=${r} s=${s}`).toEqual([s / g, r / g]);
      }
    const en = shor('en', { step: 4, tp: 7 });
    expect(en).toContain('50.0%');
    expect(en).toContain('(it may still be). The condition holds from t = 8 on.');
    expect(en).not.toContain('needs t');
    expect(shor('zh', { step: 4, tp: 7 })).toContain('（但仍可能是）。t ≥ 8 時條件成立。');
  });

  it('technical terms carry their English at first use on the zh page', () => {
    expect(qft('zh', {})).toContain('梳狀態（comb state）');
    expect(shor('zh', {})).toContain('相位估計（phase estimation）暫存器');
    expect(shor('zh', {})).toContain('互質（coprime）');
    const cf = shor('zh', { step: 4, y: 64 });
    expect(cf).toContain('部分商（quotient）');
    expect(cf).toContain('漸近分數（convergent）s′/r′');
    expect(shor('zh', { a: 14, step: 5 })).toContain('（平凡因數，trivial factor）');
    for (const term of ['平凡因數（trivial factor）', '離散對數（discrete logarithm）', '容錯（fault-tolerant）量子電腦']) {
      expect(page('zh')).toContain(term);
      expect(page('zh').indexOf(term.slice(0, term.indexOf('（')))).toBe(page('zh').indexOf(term));
    }
  });

  it('with the sign of an engineering FFT the comb inputs give the same P(y); a tone does not', () => {
    const power = (re: number[], im: number[], sign: 1 | -1): number[] =>
      re.map((_, y) => {
        let [a, b] = [0, 0];
        for (let x = 0; x < 64; x++) {
          const w = (sign * 2 * Math.PI * ((x * y) % 64)) / 64;
          a += re[x]! * Math.cos(w) - im[x]! * Math.sin(w);
          b += re[x]! * Math.sin(w) + im[x]! * Math.cos(w);
        }
        return (a * a + b * b) / 64;
      });
    const zero = Array<number>(64).fill(0);
    for (const x0 of [0, 4]) {
      const M = Math.ceil((64 - x0) / 6);
      const comb = zero.map((_, x) => (x >= x0 && (x - x0) % 6 === 0 ? 1 / Math.sqrt(M) : 0));
      const [plus, minus, page6] = [power(comb, zero, 1), power(comb, zero, -1), qftCombDistribution(6, 6, x0)];
      for (let y = 0; y < 64; y++) {
        expect(Math.abs(plus[y]! - minus[y]!)).toBeLessThan(1e-12);
        expect(Math.abs(plus[y]! - page6[y]!)).toBeLessThan(1e-12);
      }
    }
    const tone = (f: (w: number) => number): number[] => zero.map((_, x) => f((2 * Math.PI * 5 * x) / 64) / 8);
    const peak = (p: number[]): number => p.indexOf(Math.max(...p));
    expect(peak(power(tone(Math.cos), tone(Math.sin), -1))).toBe(5);
    expect(peak(power(tone(Math.cos), tone(Math.sin), 1))).toBe(59);
    expect(page('zh')).toContain('工程上的 FFT 通常取負號、不除');
    expect(page('en')).toContain('an engineering FFT usually has a negative exponent and no such factor');
  });

  it('C-4: the 2001 run is called an early example, not the whole record', () => {
    expect(page('zh')).toContain('早期的例子是 2001 年以核磁共振分解 15');
    expect(page('en')).toContain('an early example is factoring 15 with nuclear magnetic resonance in 2001');
  });
});

describe('topic 5 · the measured / chosen label and the sampled badge', () => {
  it('a drawn outcome is "measured" and carries the 1-shot badge; a typed one is "chosen" and carries none', () => {
    const drawn = { step: 3, draw: 1, y: 128 };
    expect(shor('en', drawn)).toContain('Measured y = 128');
    expect(shor('en', drawn)).toContain('Sampled (1 shot)');
    expect(shor('zh', drawn)).toContain('量到 y = 128');
    expect(shor('zh', drawn)).toContain('取樣結果（1 次）');
    const typed = { step: 3, draw: 1, y: 64 };
    expect(shor('en', typed)).toContain('Chosen y = 64');
    expect(shor('en', typed)).not.toContain('Sampled');
    expect(shor('zh', typed)).toContain('選定 y = 64');
    expect(shor('zh', typed)).not.toContain('取樣結果');
    // the shot count is never written with the letter N (N is the number being factored)
    for (const lang of LANGS) expect(shor(lang, drawn)).not.toMatch(/N = 1[^0-9]/);
  });

  it('an outcome of probability 0 is called impossible, at step 3 and at step 4', () => {
    for (const step of [3, 4]) {
      expect(shor('en', { step, y: 43 })).toContain('only multiples of Q/r = 64 can be measured. This y has probability 0');
      expect(shor('zh', { step, y: 43 })).toContain('只有 Q/r = 64 的整數倍量得到。這個 y 的機率是 0');
      expect(shor('en', { step, y: 64 })).not.toContain('probability 0');
    }
    expect(shor('en', { step: 3, y: 43 })).toContain('Chosen y = 43　y/Q = 43/256 = 0.1680　P(y) = 0');
    expect(shor('en', { step: 4, y: 43 })).toContain('(this y has probability 0)');
    // a tiny but non-zero probability is not rounded to 0.0000
    expect(shor('en', { N: 21, a: 2, step: 3, y: 1 })).toContain('P(y) = 1.3×10⁻⁶');
    expect(shor('en', { N: 21, a: 2, step: 4, y: 1 })).toContain('(this y has probability 1.3×10⁻⁶)');
  });

  it('the "no measurement yet" hint appears at steps 3 and 4 and names the → key, which measures there', () => {
    for (const step of [3, 4]) {
      expect(shor('en', { step })).toContain('No measurement yet. Press "Measure once" (or →).');
      expect(shor('zh', { step })).toContain('還沒有量測結果。按「量測一次」（或按 →）。');
    }
  });
});

describe('topic 5 · the sentence under the continued-fraction table', () => {
  const at = (lang: Lang, N: number, a: number, tp: number, y: number): string => shor(lang, { N, a, tp, y, step: 4 });

  it('one example of each kind, as rendered, in both languages', () => {
    // exact
    expect(at('en', 15, 7, 0, 64)).toContain('r′ = 4 is the true order r: this y gives r.');
    expect(at('zh', 15, 7, 0, 64)).toContain('r′ = 4 就是真正的階 r：這個 y 給出了 r。');
    // zero
    expect(at('en', 21, 2, 0, 0)).toContain('y = 0: 0/Q fits every r');
    expect(at('zh', 21, 2, 0, 0)).toContain('y = 0：0/Q 對任何 r 都成立');
    // shared factor
    expect(at('en', 15, 7, 0, 128)).toContain('y is the integer nearest to peak s = 2: s/r = 2/4 reduces to 1/2. Continued fractions can only return the reduced fraction, so you get the divisor r′ = 2 of r, and 7^2 mod 15 = 4 ≠ 1.');
    expect(at('zh', 21, 2, 0, 512)).toContain('y 是最接近第 s = 3 個尖峰的整數：s/r = 3/6 約分後是 1/2。連分數只能還原最簡分數，所以只拿到 r 的因數 r′ = 2，而 2^2 mod 21 = 4 ≠ 1。');
    // on a peak, register too coarse: never "not on a peak"
    const coarseEn = at('en', 21, 2, 5, 5);
    expect(coarseEn).toContain('y is the integer nearest to peak s = 1, but Q = 32 < N² = 441, so the register is too coarse: the last convergent with denominator < N is 2/13, not s/r = 1/6 (1/6 is row k = 1 of the table). 2^13 mod 21 = 2 ≠ 1, so the check fails.');
    expect(coarseEn).not.toContain('not the integer nearest');
    expect(at('zh', 21, 2, 5, 5)).toContain('y 是最接近第 s = 1 個尖峰的整數，但 Q = 32 < N² = 441，暫存器太粗：分母 < N 的最後一個漸近分數是 2/13，不是 s/r = 1/6（1/6 在表中 k = 1 那一列）。2^13 mod 21 = 2 ≠ 1，檢查不通過。');
    expect(at('en', 21, 2, 5, 27)).toContain('is 11/13, not s/r = 5/6 (5/6 is row k = 2 of the table)');
    expect(at('en', 21, 2, 3, 1)).toContain('is 1/8, not s/r = 1/6 (1/6 is not in the table)');
    expect(at('zh', 21, 2, 3, 1)).toContain('不是 s/r = 1/6（1/6 不在表中）');
    expect(at('en', 21, 2, 3, 3)).toContain('not s/r = 2/6 = 1/3');
    // off-peak
    expect(at('en', 21, 2, 0, 342)).toContain('y is not the integer nearest to any ideal position s·Q/r (this y has probability 0.0285), so nothing guarantees that s/r comes back. Here r′ = 3 and 2^3 mod 21 = 8 ≠ 1: the check fails');
    expect(at('zh', 21, 2, 0, 342)).toContain('y 不是最接近任何理想位置 s·Q/r 的整數（這個 y 的機率是 0.0285），沒有任何保證能還原出 s/r。這裡 r′ = 3，2^3 mod 21 = 8 ≠ 1，檢查不通過');
    // a neighbour of a peak can still give r: then the sentence says so and nothing else
    expect(at('en', 21, 2, 0, 170)).toContain('r′ = 6 is the true order r: this y gives r.');
    // proper multiples: what really happens with r′
    const odd = at('en', 21, 2, 0, 56);
    expect(odd).toContain('The check passes, but r′ = 18 is 3 times the true order r = 6, not the smallest exponent: this y does not give r.');
    expect(odd).toContain('r′/r is odd, so 2^9 mod 21 = 8, the same as a^(r/2), and the result is the same as with the true r: gcd(7, 21) = 7, gcd(9, 21) = 3.');
    expect(odd).not.toContain('fails');
    expect(at('zh', 21, 2, 0, 56)).toContain('r′ = 18 是真正的階 r = 6 的 3 倍，不是最小的指數：這個 y 沒有給出 r。若拿 r′ 去求因數：r′/r 是奇數，所以 2^9 mod 21 = 8，和 a^(r/2) 相同，結果與用真正的 r 一樣：gcd(7, 21) = 7、gcd(9, 21) = 3。');
    const even = at('en', 21, 2, 0, 82);
    expect(even).toContain('r′ = 12 is 2 times the true order r = 6');
    expect(even).toContain('r′/r is even, so 2^6 mod 21 = 1 and the two gcds are gcd(0, 21) = 21 and gcd(2, 21) = 1 — trivial factors only.');
    expect(at('zh', 21, 2, 0, 82)).toContain('r′/r 是偶數，所以 2^6 mod 21 = 1，兩個 gcd 是 gcd(0, 21) = 21 與 gcd(2, 21) = 1，只有平凡因數。');
    expect(at('en', 15, 14, 6, 11)).toContain('14^3 mod 15 = 14, the same as a^(r/2), and the result is the same as with the true r: gcd(13, 15) = 1, gcd(15, 15) = 15.');
    expect(at('en', 21, 4, 5, 7)).toContain('r′ = 9 is 3 times the true order r = 3, not the smallest exponent: this y does not give r. r′ is odd (and so is r = 3), so a^(r′/2) is meaningless');
    expect(at('zh', 21, 4, 5, 7)).toContain('r′ 是奇數（r = 3 也是），a^(r′/2) 沒有意義');
    // the check mark follows the check itself
    expect(odd).toContain('218 mod 21 = 1 ✓');
    expect(coarseEn).toContain('213 mod 21 = 2 ✗');
  });

  it('every (N, a, t, y), both languages: the numbers and claims in the sentence are the brute-force facts', { timeout: SWEEP_TIMEOUT_MS }, () => {
    const expectedKind = (y: number, f: Facts): OutcomeKind =>
      y === 0 ? 'zero' : f.relation === 'exact' || f.relation === 'multiple' ? f.relation : f.peak === null ? 'off' : f.chosen.num === f.reduced!.num && f.chosen.den === f.reduced!.den ? 'shared' : 'coarse';
    const need = (msg: string, part: string, ctx: string): void => {
      if (!msg.includes(part)) throw new Error(`"${part}" missing — ${ctx}: ${msg}`);
    };
    let cases = 0;
    for (const N of [15, 21])
      for (const a of aChoices(N)) {
        const r = orderOf(a, N);
        if (r === null) continue;
        for (let t = SHOR_T_MIN; t <= SHOR_T_MAX; t++) {
          const Q = 2 ** t;
          const p = bruteOrderFinding(t, a, N);
          for (let y = 0; y < Q; y++) {
            const f = bruteFacts(y, t, a, N);
            const kind = expectedKind(y, f);
            const prob = probabilityText(p[y]!, p[y]! > 1e-12);
            const rep = explainOutcome(y, t, a, N);
            const rg = f.chosen.den;
            const pw = f.check;
            const en = outcomeText('en', rep, a, N, r, prob);
            const zh = outcomeText('zh', rep, a, N, r, prob);
            const ctx = `N=${N} a=${a} t=${t} y=${y} (${kind})`;
            cases++;
            // a sentence may say "≠ 1" only when the check fails, and "passes" only when it passes
            if ((en.includes('≠ 1') || zh.includes('≠ 1')) && pw === 1) throw new Error(`claims ≠ 1 but the check passes — ${ctx}`);
            if ((en.includes('The check passes') || zh.includes('檢查通過')) && pw !== 1) throw new Error(`claims a passed check — ${ctx}`);
            if (kind === 'zero') {
              need(en, 'y = 0: 0/Q fits every r', ctx);
              need(zh, 'y = 0：0/Q 對任何 r 都成立', ctx);
            } else if (kind === 'exact') {
              need(en, `r′ = ${r} is the true order r`, ctx);
              need(zh, `r′ = ${r} 就是真正的階 r`, ctx);
            } else if (kind === 'multiple') {
              need(en, `r′ = ${rg} is ${rg / r} times the true order r = ${r}`, ctx);
              need(zh, `r′ = ${rg} 是真正的階 r = ${r} 的 ${rg / r} 倍`, ctx);
              if (rg % 2 === 1) {
                need(en, `r′ is odd (and so is r = ${r})`, ctx);
                need(zh, `r′ 是奇數（r = ${r} 也是）`, ctx);
              } else {
                const half = powMod(a, rg / 2, N);
                const g1 = gcdOf(half - 1, N);
                const g2 = gcdOf(half + 1, N);
                need(en, `${a}^${rg / 2} mod ${N} = ${half}`, ctx);
                need(zh, `${a}^${rg / 2} mod ${N} = ${half}`, ctx);
                if ((rg / r) % 2 === 0) {
                  need(en, `r′/r is even`, ctx);
                  need(en, `gcd(0, ${N}) = ${g1} and gcd(2, ${N}) = ${g2} — trivial factors only`, ctx);
                  need(zh, `gcd(0, ${N}) = ${g1} 與 gcd(2, ${N}) = ${g2}，只有平凡因數`, ctx);
                  if (half !== 1 || g1 !== N || g2 !== 1) throw new Error(`even ratio must give 1, N, 1 — ${ctx}`);
                } else {
                  need(en, `r′/r is odd`, ctx);
                  need(en, `gcd(${half - 1}, ${N}) = ${g1}, gcd(${half + 1}, ${N}) = ${g2}`, ctx);
                  need(zh, `gcd(${half - 1}, ${N}) = ${g1}、gcd(${half + 1}, ${N}) = ${g2}`, ctx);
                  if (half !== powMod(a, r / 2, N)) throw new Error(`odd ratio must give a^(r/2) — ${ctx}`);
                }
              }
            } else if (kind === 'shared') {
              const red = f.reduced!;
              need(en, `nearest to peak s = ${f.peak}: s/r = ${f.peak}/${r} reduces to ${red.num}/${red.den}`, ctx);
              need(en, `the divisor r′ = ${rg} of r, and ${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
              need(zh, `最接近第 s = ${f.peak} 個尖峰的整數：s/r = ${f.peak}/${r} 約分後是 ${red.num}/${red.den}`, ctx);
              need(zh, `r 的因數 r′ = ${rg}，而 ${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
            } else if (kind === 'coarse') {
              const red = `${f.reduced!.num}/${f.reduced!.den}`;
              const frac = f.reduced!.den === r ? red : `${f.peak}/${r} = ${red}`;
              need(en, `nearest to peak s = ${f.peak}, but Q = ${Q} < N² = ${N * N}`, ctx);
              need(en, `is ${f.chosen.num}/${rg}, not s/r = ${frac} (${f.reducedRow >= 0 ? `${red} is row k = ${f.reducedRow} of the table` : `${red} is not in the table`})`, ctx);
              need(en, `${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
              need(zh, `最接近第 s = ${f.peak} 個尖峰的整數，但 Q = ${Q} < N² = ${N * N}`, ctx);
              need(zh, `是 ${f.chosen.num}/${rg}，不是 s/r = ${frac}（${f.reducedRow >= 0 ? `${red} 在表中 k = ${f.reducedRow} 那一列` : `${red} 不在表中`}）`, ctx);
              need(zh, `${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
              if (Q >= N * N) throw new Error(`"too coarse" shown although Q ≥ N² — ${ctx}`);
            } else {
              need(en, `not the integer nearest to any ideal position s·Q/r (this y has probability ${prob})`, ctx);
              need(en, `r′ = ${rg} and ${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
              need(zh, `不是最接近任何理想位置 s·Q/r 的整數（這個 y 的機率是 ${prob}）`, ctx);
              need(zh, `r′ = ${rg}，${a}^${rg} mod ${N} = ${pw} ≠ 1`, ctx);
            }
          }
        }
      }
    expect(cases).toBe(18 * (2 ** (SHOR_T_MAX + 1) - 2 ** SHOR_T_MIN));
  });
});
