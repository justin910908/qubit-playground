/**
 * Renders the widget (server-side, no browser) in the states the page text sends the reader to,
 * and checks that the screen shows what the <Expect> blocks, the Predict answer and the self-checks say.
 */
import { h, options, render as mount } from 'preact';
import { render } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { groverOptimal } from '../../core';
import type { Lang } from '../../platform/i18n';
import { DEFAULT_SHOTS, N_QUBITS_MAX, N_QUBITS_MIN, clampParams, kMax, kStatus, oracleMeanMove, stepNext } from './logic';
import presets from './presets';
import Widget, { DEFAULTS, GroverView, type GroverState, type SamplerView, T } from './Widget';

const LANGS: readonly Lang[] = ['zh', 'en'];
const idle: SamplerView = { counts: null, busy: false, error: false, run: () => {}, clear: () => {} };
const html = (lang: Lang, st: Partial<GroverState>, sampler: SamplerView = idle): string =>
  render(h(GroverView, { lang, s: { ...DEFAULTS, ...st }, set: () => {}, sampler }));
const plain = (markup: string): string =>
  markup
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
/** Value (<dd>) of the readout row whose label (<dt>) starts with `label`. */
function row(markup: string, label: string): string {
  const at = markup.indexOf(`<dt>${label}`);
  expect(at, `readout row "${label}"`).toBeGreaterThanOrEqual(0);
  const m = /<dd>(.*?)<\/dd>/.exec(markup.slice(at));
  return plain(m?.[1] ?? '');
}
/** The headline: the success probability and the angle it comes from. */
const headline = (markup: string): string => plain(/<div class="w-big"[^>]*>(.*?)<\/div>/.exec(markup)?.[1] ?? '');
/** The explanation box under the readout. */
const explain = (markup: string): string => plain(/<div class="w-explain">(.*?)<\/div>/.exec(markup)?.[1] ?? '');
const preset = (i: number): Partial<GroverState> => presets[i]!.state as Partial<GroverState>;

describe('topic 6 · the screen shows what the page text says', () => {
  it('the default widget renders, and DEFAULTS agree with the logic', () => {
    expect(render(h(Widget, { lang: 'zh' }))).toContain('<svg');
    expect(DEFAULTS.shots).toBe(DEFAULT_SHOTS);
    expect(clampParams(DEFAULTS.n, DEFAULTS.M, DEFAULTS.k, DEFAULTS.half)).toMatchObject({ n: 3, N: 8, M: 1, k: 0, half: false });
    for (const p of presets) for (const key of Object.keys(p.state)) expect(Object.keys(DEFAULTS)).toContain(key);
  });

  it('the mean line never touches a number: no dash beside the digits that could be read as a minus sign', () => {
    for (const [lang, st] of [['zh', { k: 1 }], ['en', { k: 1 }], ['zh', { k: 5 }], ['zh', { k: 6 }], ['zh', { k: 10 }], ['zh', { k: 2, half: true }], ['zh', { n: 10, k: 24, zoom: true }]] as const) {
      const m = html(lang, st);
      const chart = [...m.matchAll(/<svg.*?<\/svg>/gs)].map((x) => x[0]).find((x) => x.includes('value-plate'))!;
      const mean = Number(/y1="([^"]+)"[^>]*stroke-dasharray="7 4"/.exec(chart)![1]);
      const plates = [...chart.matchAll(/<rect class="value-plate" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"[^>]*><\/rect><text x="([^"]+)" y="([^"]+)"[^>]*font-size="([^"]+)">(−?\d\.\d{4})</g)];
      expect(plates).toHaveLength('n' in st ? 2 : 8);
      for (const q of plates) {
        const [x, y, w, hgt, tx, ty, size] = q.slice(1, 8).map(Number) as [number, number, number, number, number, number, number];
        expect(w).toBeGreaterThanOrEqual(q[8]!.length * 0.6 * size);
        expect(x + w / 2).toBeCloseTo(tx, 9);
        expect(y).toBeLessThan(ty - 0.75 * size); // digits are about 0.72 em tall
        expect(y + hgt).toBeGreaterThanOrEqual(ty);
        expect(mean < y - 1.9 || mean > y + hgt + 1.9, `${lang} ${JSON.stringify(st)}`).toBe(true);
      }
    }
  });

  it('task 1: defaults, → (oracle), → (diffusion)', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      let st = { k: 0, half: false };
      const start = html(lang, st);
      expect(headline(start)).toBe('12.50% = sin²(20.705°)');
      expect(row(start, t.theta)).toBe('20.704811°');
      expect(row(start, t.angle)).toBe('20.705°');
      expect(plain(start)).toContain(`${t.eachMarked} 0.3536`);
      expect(plain(start)).toContain(`${t.mean} 0.3536`);
      expect(explain(start)).toBe(t.start('20.705°', '0.1250'));

      st = stepNext(st, kMax(8, 1)); // first →
      expect(st).toEqual({ k: 0, half: true });
      const oracle = html(lang, st);
      expect(headline(oracle)).toBe('12.50% = sin²(−20.705°)'); // no probability has changed
      expect(plain(oracle)).toContain(`${t.eachMarked} −0.3536`);
      expect(plain(oracle)).toContain(`${t.mean} 0.2652`);
      expect(row(oracle, t.angleHalf)).toBe('−20.705°');
      expect(oracle).not.toContain(`<dt>${t.angle}</dt>`);
      expect(explain(oracle)).toBe(t.halfMsg(1, '0.3536', '−0.3536', t.meanMove.down('0.3536', '0.2652'), '0.8839', '0.1768'));
      expect(oracle).toMatch(/aria-label="[^"]*k = 0 \+ ½, −20\.705°/);
      expect(plain(oracle)).toContain(`${t.projection} = −0.3536`);

      st = stepNext(st, kMax(8, 1)); // second →
      expect(st).toEqual({ k: 1, half: false });
      const one = html(lang, st);
      expect(headline(one)).toBe('78.13% = sin²(62.114°)');
      expect(plain(one)).toContain(`${t.eachMarked} 0.8839`);
      // the line under the circle names the square in words: rounded numbers must not be printed as an equation
      expect(plain(one)).toContain(`${t.projection} = 0.8839　→　P = ${t.squared} = 0.7813`);
      expect(plain(one)).not.toMatch(/0\.8839\)?²/);
      // that line fits the drawing (460 units, starts at 8): full-width characters 13 units, others at most 7.4 at font size 13
      const line = `▍${t.projection} = −0.8839　→　P = ${t.squared} = 0.7813`;
      const width = [...line].reduce((s, c) => s + (/[　→▍\u4e00-\u9fff]/.test(c) ? 13 : 7.4), 8);
      expect(width).toBeLessThan(455);
      expect(plain(one)).toContain(`${t.eachUnmarked} 0.1768`);
      expect(row(one, t.angle)).toBe('62.114°');
      expect(explain(one)).toBe(`${t.afterK(1, '62.114°', '0.7813')}${t.sep}${t.before(2)}`);
    }
  });

  it('task 2 and the Predict answer: N = 8, k = 2, 3, 4, with the like-for-like classical value in the readout', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const want: Array<[number, string, string, string]> = [
        [0, '12.50%', '12.50%', 'var(--accent)'], // no query yet: both sides are one blind guess, M/N
        [2, '94.53%', '37.50%', 'var(--accent)'],
        [3, '33.01%', '50.00%', 'var(--warn)'],
        [4, '1.22%', '62.50%', 'var(--warn)'],
      ];
      for (const [k, grover, classical, colour] of want) {
        const m = html(lang, { k });
        expect(headline(m).startsWith(`${grover} = sin²(`)).toBe(true);
        expect(row(m, t.cNow)).toBe(classical);
        expect(m).toContain(`color:${colour}`);
      }
      expect(html(lang, { k: 2 })).toContain(T[lang].peak);
      expect(row(html(lang, { k: 2 }), t.kopt)).toBe('2');
      expect(explain(html(lang, { k: 4 }))).toBe(`${t.afterK(4, '186.343°', '0.0122')}${t.sep}${t.past(2, '94.53%', t.next.up)}`);
      expect(row(html(lang, { k: 2 }), t.cMean)).toBe('4.50');
      expect(row(html(lang, { k: 2 }), t.ratio)).toBe('2.3×');
      // the curve's legend names the rule
      expect(plain(html(lang, { k: 2 }))).toContain(t.classical);
    }
  });

  it('task 3: N = 4 preset (k = 1), then k = 2', () => {
    expect(preset(0)).toEqual({ n: 2, M: 1, k: 1 });
    for (const lang of LANGS) {
      const t = T[lang];
      const one = html(lang, preset(0));
      expect(headline(one)).toBe('100.00% = sin²(90.000°)');
      expect(row(one, t.theta)).toBe('30.000000°');
      expect(plain(one)).toContain(`${t.eachMarked} 1.0000`);
      expect(plain(one)).toContain(`${t.eachUnmarked} 0.0000`);
      expect(one).toContain(t.peak);
      const two = html(lang, { ...preset(0), k: 2 });
      expect(headline(two)).toBe('25.00% = sin²(150.000°)');
      expect(explain(two)).toBe(`${t.afterK(2, '150.000°', '0.2500')}${t.sep}${t.past(1, '100.00%', t.next.same)}`);
      // k = 4 is back at 100 %: no warning colour, and the next iteration lowers it
      const four = html(lang, { ...preset(0), k: 4 });
      expect(headline(four)).toBe('100.00% = sin²(270.000°)');
      expect(four).toContain('color:var(--accent)');
      expect(four).not.toContain('color:var(--warn)');
      expect(explain(four).endsWith(t.next.down)).toBe(true);
    }
  });

  it('task 4: N = 1024 at k = 25, 50, 75', () => {
    expect(preset(2)).toEqual({ n: 10, M: 1, k: 25 });
    expect(preset(3)).toEqual({ n: 10, M: 1, k: 50 });
    for (const lang of LANGS) {
      const t = T[lang];
      const a = html(lang, preset(2));
      expect(headline(a)).toBe('99.95% = sin²(91.330°)');
      expect(row(a, t.theta)).toBe('1.790785°');
      expect(row(a, t.cNow)).toBe('2.54%');
      expect(row(a, t.cMean)).toBe('512.50');
      expect(row(a, t.ratio)).toBe('20.5×');
      expect(row(a, t.kopt)).toBe('25');
      expect(a).toContain(t.peak);

      const b = html(lang, preset(3));
      expect(headline(b)).toBe('0.02% = sin²(180.869°)');
      expect(explain(b)).toBe(`${t.afterK(50, '180.869°', '0.0002')}${t.sep}${t.past(25, '99.95%', t.next.up)}`);
      expect(explain(b)).not.toMatch(/lower|下降/); // the old sentence claimed further iterations lower it
      expect(b).toContain('color:var(--warn)');
      expect(headline(html(lang, { n: 10, M: 1, k: 0 })).startsWith('0.10% ')).toBe(true);

      const c = html(lang, { ...preset(3), k: 75 });
      expect(headline(c)).toBe('99.99% = sin²(270.408°)');
      expect(c).toContain('color:var(--accent)'); // higher than the first peak: not a warning
      expect(c).not.toContain('color:var(--warn)');
      expect(explain(c)).toBe(`${t.afterK(75, '270.408°', '0.9999')}${t.sep}${t.past(25, '99.95%', t.next.down)}`);
      // the value label of the −1.0000 bar is above the category label
      const label = /<text x="[^"]*" y="([\d.]+)"[^>]*>−1\.0000<\/text>/.exec(c);
      expect(Number(label?.[1])).toBeLessThanOrEqual(244);
      expect(c).toMatch(new RegExp(`<text x="[^"]*" y="262"[^>]*>${t.eachMarked}</text>`));
    }
  });

  it('task 5: N = 64 with M = 4, then M = 1 (k is reset to 0), then M = 32', () => {
    expect(preset(4)).toEqual({ n: 6, M: 4, k: 3 });
    for (const lang of LANGS) {
      const t = T[lang];
      const a = html(lang, preset(4));
      expect(row(a, t.kopt)).toBe('3');
      expect(headline(a).startsWith('96.13% ')).toBe(true);
      const b = html(lang, { n: 6, M: 1, k: 0 }); // the M slider sets k = 0
      expect(row(b, t.kopt)).toBe('6');
      expect(row(b, t.pPeak)).toBe('99.66%');
      for (let k = 0; k <= kMax(64, 32); k++) {
        const c = html(lang, { n: 6, M: 32, k });
        expect(headline(c).startsWith('50.00% ')).toBe(true);
        expect(explain(c).endsWith(t.constant)).toBe(true);
        expect(c).not.toContain('color:var(--warn)');
        expect(plain(c)).toContain(t.curveFlat);
        expect(plain(c)).not.toContain(t.curveOsc);
      }
      expect(row(html(lang, { n: 6, M: 32 }), t.theta)).toBe('45.000000°');
      expect(row(html(lang, { n: 6, M: 32 }), t.ratio)).toBe('—');
    }
  });

  it('self-check 1: N = 16', () => {
    const t = T.en;
    expect(row(html('en', { n: 4 }), t.theta)).toBe('14.477512°');
    expect(row(html('en', { n: 4 }), t.kopt)).toBe('3');
    expect(headline(html('en', { n: 4, k: 3 }))).toBe('96.13% = sin²(101.343°)');
    expect(headline(html('en', { n: 4, k: 4 }))).toBe('58.17% = sin²(130.298°)');
  });
});

describe('topic 6 · every reachable state renders, and its explanation matches its classification', () => {
  /** The (N, M) pairs of the sweep: every M up to N = 16, a spread of M for larger N. */
  const pairs: Array<{ n: number; N: number; M: number }> = [];
  for (let n = N_QUBITS_MIN; n <= N_QUBITS_MAX; n++) {
    const N = 2 ** n;
    const Ms = n <= 4 ? Array.from({ length: N / 2 }, (_, i) => i + 1) : [...new Set([1, 2, 3, N / 4, N / 2 - 1, N / 2])];
    for (const M of Ms) pairs.push({ n, N, M });
  }
  /** Every k from 0 to kmax, each with and without the oracle half-step. */
  const statesInSweep = pairs.reduce((sum, { N, M }) => sum + 2 * (kMax(N, M) + 1), 0);
  /** The fixed pieces of a two-number template, e.g. ['drops from', 'to']. */
  const pieces = (f: (a: string, b: string) => string): string[] => f('\u0001', '\u0001').split('\u0001').map((x) => x.trim()).filter((x) => x.length > 0);

  it('the sweep covers every n, and more than 2000 states per language', () => {
    expect([...new Set(pairs.map((p) => p.n))]).toEqual(Array.from({ length: N_QUBITS_MAX - N_QUBITS_MIN + 1 }, (_, i) => N_QUBITS_MIN + i));
    expect(pairs.filter((p) => p.n <= 4).map((p) => `${p.N}/${p.M}`)).toEqual(['4/1', '4/2', '8/1', '8/2', '8/3', '8/4', '16/1', '16/2', '16/3', '16/4', '16/5', '16/6', '16/7', '16/8']);
    expect(pairs.filter((p) => p.n === 10).map((p) => p.M)).toEqual([1, 2, 3, 256, 511, 512]);
    expect(pairs).toHaveLength(14 + 6 * 6);
    expect(statesInSweep).toBeGreaterThan(2000);
  });

  // About 2400 full renders of the widget per language (roughly 0.5 ms and 20 kB of markup each, so 1 to 2 s
  // on an idle machine). One test per language, and a generous limit: with the whole suite running in
  // parallel on a busy machine the two languages together once ran past vitest's default 5 s.
  const SWEEP_TIMEOUT_MS = 30_000;
  for (const lang of LANGS)
    it(`[${lang}] every k and half-step; every M up to N = 16 and a spread of M for larger N`, { timeout: SWEEP_TIMEOUT_MS }, () => {
      let seen = 0;
      const t = T[lang];
      const upOnly = pieces(t.meanMove.up).filter((x) => !pieces(t.meanMove.down).includes(x));
      const downOnly = pieces(t.meanMove.down).filter((x) => !pieces(t.meanMove.up).includes(x));
      expect(upOnly.length).toBeGreaterThan(0);
      expect(downOnly.length).toBeGreaterThan(0);
      for (const { n, N, M } of pairs) {
        const kmax = kMax(N, M);
        const kopt = groverOptimal(N, M);
        for (let k = 0; k <= kmax; k++)
          for (const half of [false, true]) {
            const m = html(lang, { n, M, k, half });
            const text = plain(m);
            seen++;
            expect(text).not.toMatch(/NaN|undefined|Infinity|null/);
            expect(m).not.toMatch(/="[^"]*NaN/);
            const st = kStatus(N, M, k);
            const ex = explain(m);
            expect(m.includes('color:var(--warn)')).toBe(st.worseThanFirstPeak);
            if (half && k < kmax) {
              expect(ex.startsWith(t.halfMsg(k + 1, '', '', '', '', '').slice(0, 6))).toBe(true);
              const move = oracleMeanMove(N, M, k);
              expect(move).not.toBe('same');
              // the words for "drops" / "rises" appear only in the direction that is true
              const right = move === 'down' ? downOnly : upOnly;
              const wrong = move === 'down' ? upOnly : downOnly;
              for (const w of wrong) expect(ex.includes(w), `${lang} N=${N} M=${M} k=${k}: ${ex}`).toBe(false);
              for (const w of right) expect(ex.includes(w), `${lang} N=${N} M=${M} k=${k}: ${ex}`).toBe(true);
              expect(ex.includes(t.meanSame('\u0001').split('\u0001')[0]!)).toBe(false); // the fallback wording is never needed
              continue;
            }
            for (const c of ['up', 'down', 'same'] as const) expect(ex.endsWith(t.next[c]), `${lang} N=${N} M=${M} k=${k}`).toBe(st.place === 'past' && st.next === c);
            expect(ex.endsWith(t.constant)).toBe(st.place === 'constant');
            expect(ex.endsWith(t.peak)).toBe(st.place === 'peak');
            expect(ex.endsWith(t.before(kopt))).toBe(st.place === 'before' && k > 0);
          }
      }
      expect(seen).toBe(statesInSweep); // nothing was skipped
    });

  it('N = 1024, k = 100: the two means agree to four decimals, so six are printed', () => {
    expect(explain(html('en', { n: 10, k: 100, half: true }))).toContain(T.en.meanMove.up('0.031234', '0.031236'));
  });
});

describe('topic 6 · labels that are true in every state', () => {
  it('with zoom on, the marked bar runs off the scale only in some states, so the label says "may"', () => {
    const axisTop = (m: string): number => Math.max(...[...m.slice(m.indexOf(T.en.ampAria)).matchAll(/<text x="40"[^>]*text-anchor="end"[^>]*>([\d.]+)<\/text>/g)].slice(0, 3).map((x) => Number(x[1])));
    expect(axisTop(html('en', { zoom: true }))).toBeGreaterThan(0.3536); // default state: the bar is well inside
    expect(axisTop(html('en', { zoom: true, k: 2 }))).toBeLessThan(0.9723); // k = 2: it runs off
    expect(T.zh.zoom).toContain('可能超出刻度');
    expect(T.en.zoom).toContain('may run off the scale');
  });
});

describe('topic 6 · sampling panel', () => {
  const panel = (lang: Lang, markup: string): string => markup.slice(markup.indexOf(`<h3>${T[lang].sampling}`), markup.indexOf(`<h3>${T[lang].table}`));
  const fills = (svg: string): string[] => [...svg.matchAll(/<rect [^>]*fill="(var\(--c\d\))"/g)].map((m) => m[1]!);

  it('marked = --c1 and unmarked = --c0, before and after sampling, as in the amplitude chart', () => {
    for (const lang of LANGS)
      for (const s of [idle, { ...idle, counts: [[29, 71]] }]) expect(fills(panel(lang, html(lang, { k: 3, shots: 100 }, s)))).toEqual(['var(--c1)', 'var(--c0)']);
  });

  it('a sampled frequency is printed with all its digits, so the two labels add up to 1', () => {
    const labels = (shots: number, counts: number[]): string[] =>
      [...panel('en', html('en', { shots }, { ...idle, counts: [counts] })).matchAll(/<text class="halo"[^>]*>([\d.]+)<\/text>/g)].map((m) => m[1]!);
    expect(labels(10000, [1245, 8755])).toEqual(['0.1245', '0.8755']);
    expect(labels(100000, [12505, 87495])).toEqual(['0.12505', '0.87495']);
    expect(labels(100, [13, 87])).toEqual(['0.130', '0.870']);
  });
});

/** The few DOM operations Preact needs, so that effects and event handlers run without a browser. */
class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  attributes: unknown[] = [];
  style = { cssText: '', setProperty: (): void => {} };
  data = '';
  onclick: unknown = null;
  readonly listeners = new Map<string, unknown>();
  constructor(readonly nodeType: number, readonly localName: string, readonly namespaceURI = 'http://www.w3.org/1999/xhtml') {}
  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get nextSibling(): FakeNode | null { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get text(): string { return this.data + this.childNodes.map((c) => c.text).join(''); }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode): FakeNode { return this.insertBefore(node, null); }
  removeChild(node: FakeNode): FakeNode {
    this.childNodes = this.childNodes.filter((c) => c !== node);
    node.parentNode = null;
    return node;
  }
  remove(): void { this.parentNode?.removeChild(this); }
  setAttribute(): void {}
  removeAttribute(): void {}
  addEventListener(type: string, f: unknown): void { this.listeners.set(type, f); }
  removeEventListener(): void {}
  find(ok: (n: FakeNode) => boolean): FakeNode | undefined {
    if (ok(this)) return this;
    for (const c of this.childNodes) {
      const hit = c.find(ok);
      if (hit) return hit;
    }
    return undefined;
  }
}

describe('topic 6 · one press on the sample button is enough after a change', () => {
  const oldSchedule = options.requestAnimationFrame;
  afterEach(() => {
    if (oldSchedule) options.requestAnimationFrame = oldSchedule;
    else delete options.requestAnimationFrame;
    vi.unstubAllGlobals();
  });

  it('the clear-on-change effect that runs after the press does not cancel the new run; a later change does clear it', () => {
    vi.stubGlobal('document', {
      createElementNS: (ns: string, name: string) => new FakeNode(1, name, ns),
      createTextNode: (text: string) => Object.assign(new FakeNode(3, '#text'), { data: text }),
      querySelectorAll: () => [],
    });
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    // Effects wait here until the test lets them run, like in a browser between two frames.
    const waiting: Array<() => void> = [];
    options.requestAnimationFrame = (f) => void waiting.push(f);
    const effects = (): void => waiting.splice(0).forEach((f) => f());

    const log: string[] = [];
    const sampler: SamplerView = { ...idle, run: (jobs) => log.push(`run ${jobs[0]!.seed}`), clear: () => log.push('clear') };
    const root = new FakeNode(1, 'div');
    const show = (seed: number): void => mount(h(GroverView, { lang: 'en', s: { ...DEFAULTS, seed }, set: () => {}, sampler }), root as unknown as Element);
    const press = (): void => {
      const button = root.find((n) => n.localName === 'button' && n.text === T.en.run)!;
      const click = button.listeners.get('click') as (this: FakeNode, e: unknown) => void; // Preact's own event proxy
      click.call(button, { type: 'click' });
    };

    show(1);
    effects();
    log.length = 0;
    show(80); // a new seed was typed …
    press(); // … and the button pressed before the effects of that change ran
    effects();
    expect(log).toEqual(['run 80']); // was ['run 80', 'clear']: the sample never appeared
    show(81);
    effects();
    expect(log).toEqual(['run 80', 'clear']);
    mount(null, root as unknown as Element);
  });
});

describe('topic 6 · values from a hand-edited link are validated before use', () => {
  const done = (counts: number[]): SamplerView => ({ ...idle, counts: [counts] });

  it('shots: only the offered counts are used, for the badge, the divisor and the select', () => {
    for (const lang of LANGS)
      for (const bad of [0, -5, 2.5, 1e9, Number.NaN, Number.POSITIVE_INFINITY]) {
        const m = html(lang, { shots: bad }, done([130, 870]));
        const text = plain(m);
        expect(text).not.toMatch(/NaN|Infinity/);
        expect(text).toContain(T[lang].sampledLine(130, 1000, '13.00%', '12.50%', '1.05'));
        expect(text).toContain(lang === 'zh' ? '取樣結果（1000 次）' : 'Sampled (1000 shots)');
        expect(m).toMatch(/<option[^>]*selected[^>]*value="1000"|<option[^>]*value="1000"[^>]*selected/);
      }
    const ok = html('en', { shots: 100 }, done([13, 87]));
    expect(plain(ok)).toContain(T.en.sampledLine(13, 100, '13.00%', '12.50%', '3.31'));
    expect(plain(ok)).toContain('Sampled (100 shots)');
    // the letter N is kept for the number of items
    expect(plain(ok)).not.toMatch(/N_s|N = 100\b/);
  });

  it('seed, n, M, k, half, zoom: out-of-range values fall back to something valid', () => {
    for (const lang of LANGS) {
      const m = html(lang, { n: 99, M: -3, k: 1e9, half: true, seed: -3.7, zoom: 'yes' as unknown as boolean });
      const text = plain(m);
      expect(text).not.toMatch(/NaN|undefined|Infinity/);
      expect(text).toContain('10 → N = 1024');
      expect(text).toContain('M = 1');
      expect(text).toContain(`k = ${kMax(1024, 1)}`);
      expect(text).not.toContain('+ ½'); // no half-step at the last k
      expect(m).toMatch(/<input[^>]*type="number"[^>]*value="0"/); // seed −3.7 → 0
    }
    expect(html('en', { seed: 1e305 })).toMatch(/<input[^>]*type="number"[^>]*value="4294967295"/);
  });

  it('exact, sampled and failed states are labelled', () => {
    for (const lang of LANGS) {
      const exact = plain(html(lang, {}));
      expect(exact).toContain(T[lang].exactNote);
      expect(exact).toContain(lang === 'zh' ? '精確機率（Born rule）' : 'Exact probability (Born rule)');
      expect(exact).toContain(lang === 'zh' ? '公式值（未取樣）' : 'Formula value (not sampled)'); // the classical row
      expect(exact).not.toContain(T[lang].sampleError);
      const failed = plain(html(lang, {}, { ...idle, error: true }));
      expect(failed).toContain(T[lang].sampleError);
      expect(failed).toContain(T[lang].exactNote); // no stale counts are shown
      const busy = plain(html(lang, {}, { ...idle, busy: true }));
      expect(busy).toContain(T[lang].busy);
    }
  });
});
