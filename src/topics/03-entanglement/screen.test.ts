/**
 * Renders the widget (server-side, no browser) in the states the page text sends the reader to, and
 * checks that the screen shows what the <Expect> blocks and the myths say.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { makeRng, sampleCounts } from '../../core';
import type { Lang } from '../../platform/i18n';
import { decodeState, encodeState } from '../../platform/urlstate';
import {
  ANGLE_STEP, CLAIM_SIGMAS, DEFAULTS, OPTIMAL, SHOT_OPTIONS, type WidgetState, chshPlacements, chshRows, estimateE, optimalAngles, pairSeeds, prepare, sanitizeState, swapAngles,
} from './logic';
import presets from './presets';
import Widget, { Directions, EntanglementView, Gauge, type SamplerView, T } from './Widget';

const LANGS: readonly Lang[] = ['zh', 'en'];
const H = Math.PI / 2;
const Q = Math.PI / 4;
const idle: SamplerView = { counts: null, busy: false, error: false, run: () => {}, clear: () => {} };
const BASE = sanitizeState(DEFAULTS);

const plain = (markup: string): string =>
  markup
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
const html = (lang: Lang, st: Partial<WidgetState>, sampler: SamplerView = idle): string =>
  render(h(EntanglementView, { lang, s: { ...BASE, ...st }, set: () => {}, sampler }));
const screen = (lang: Lang, st: Partial<WidgetState>, sampler: SamplerView = idle): string => plain(html(lang, st, sampler));
/** The counts the page's sampler produces for these settings (same seeds, same generator). */
const sampleOf = (st: Partial<WidgetState>): SamplerView => {
  const s = { ...BASE, ...st };
  const rows = chshRows(prepare(s.step, s.alpha), s.a, s.a2, s.b, s.b2);
  const seeds = pairSeeds(s.seed);
  return { ...idle, counts: rows.map((r, k) => Array.from(sampleCounts(r.probs, s.shots, makeRng(seeds[k]!)))) };
};
/** A state as the page reads it from a link. */
const fromLink = (hash: string): WidgetState => sanitizeState(decodeState(hash, DEFAULTS));
const preset = (i: number): WidgetState => fromLink(`#${encodeState(presets[i]!.state)}`);
/** Texts of the cells of the table row that starts with `label` (first table that has it). */
const rowCells = (markup: string, label: string): string[] => {
  const at = markup.indexOf(`>${label}</th>`);
  expect(at, `table row "${label}"`).toBeGreaterThanOrEqual(0);
  const end = markup.indexOf('</tr>', at);
  return [...markup.slice(at, end).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => plain(m[1]!));
};
/** The four slider read-outs a, a′, b, b′. */
const angleOutputs = (markup: string): string[] => [...markup.matchAll(/<output>(.*?)<\/output>/g)].map((m) => plain(m[1]!)).slice(1);
const BELL: Partial<WidgetState> = { step: 2, alpha: H, ...OPTIMAL };
const count = (text: string, part: string): number => text.split(part).length - 1;

describe('topic 3 · the screen shows what the page text says', () => {
  it('the widget renders as first opened: |00⟩, a product state, exact badges only', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const first = plain(render(h(Widget, { lang })));
      expect(first).toBe(screen(lang, {}));
      expect(first).toContain(`${t.stateIs} |ψ⟩ = 1.000 |00⟩`);
      expect(first).toContain(t.product);
      expect(first).toContain(lang === 'zh' ? '精確機率（Born rule）' : 'Exact probability (Born rule)');
      expect(first).not.toContain(lang === 'zh' ? '取樣結果' : 'Sampled (');
      expect(first).toContain(t.thresholdNote(CLAIM_SIGMAS));
    }
  });

  it('task 1: stage 0 → 1 → 2 at α = π/2', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const s0 = screen(lang, { step: 0 });
      expect(count(s0, `${t.len} = 1.000`)).toBe(2);
      expect(count(s0, `${t.purity} = 1.000`)).toBe(2);
      expect(count(s0, 'r = (0.00, 0.00, 1.00)')).toBe(2); // both arrows at the north pole
      const s1 = screen(lang, { step: 1 });
      expect(s1).toContain('r = (1.00, 0.00, 0.00)'); // q0 turned to +x
      expect(count(s1, `${t.len} = 1.000`)).toBe(2);
      expect(s1).toContain(t.product);
      const m2 = html(lang, { step: 2 });
      const s2 = plain(m2);
      expect(s2).toContain(`${t.stateIs} |ψ⟩ = 0.707 |00⟩ + 0.707 |11⟩`);
      expect(s2).toContain(t.entangled);
      expect(count(s2, `${t.len} = 0.000`)).toBe(2);
      expect(count(s2, `${t.purity} = 0.500`)).toBe(2);
      expect(rowCells(m2, 'q0 = 0')).toEqual(['0.500', '0.000', '0.500']);
      expect(rowCells(m2, 'q0 = 1')).toEqual(['0.000', '0.500', '0.500']);
      expect(rowCells(m2, `${t.marg} q1`)).toEqual(['0.500', '0.500', '1']);
    }
  });

  it('task 2: at stage 2 with the first angles E(a,b) = +1; b = 90° gives 0; P(+) stays 0.500', () => {
    for (const lang of LANGS) {
      const start = html(lang, { step: 2 });
      expect(angleOutputs(start)).toEqual(['0.000π = 0.0°', '0.500π = 90.0°', '0.000π = 0.0°', '0.500π = 90.0°']);
      expect(rowCells(start, 'E(a, b)').at(-1)).toBe('+1.000');
      const moved = html(lang, { step: 2, b: H });
      expect(rowCells(moved, 'E(a, b)').at(-1)).toBe('+0.000');
      for (const b of [-2.4, 0.3, H]) {
        const m = html(lang, { step: 2, b, b2: 1.1 });
        for (const label of ['P(+) @ a', 'P(+) @ a′', 'P(+) @ b', 'P(+) @ b′']) expect(rowCells(m, label)).toEqual(['0.500 / 0.500']);
      }
    }
  });

  it('task 3: the button at the Bell state gives the golden angles, S = 2.828, and the exact verdict', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const st = { step: 2 as const, alpha: H, ...optimalAngles(prepare(2, H)) };
      const m = html(lang, st);
      expect(angleOutputs(m)).toEqual(['0.000π = 0.0°', '0.500π = 90.0°', '0.250π = 45.0°', '-0.250π = -45.0°']);
      expect(['E(a, b)', 'E(a, b′)', 'E(a′, b)', 'E(a′, b′)'].map((l) => rowCells(m, l).at(-1))).toEqual(['+0.707', '+0.707', '+0.707', '−0.707']);
      const text = plain(m);
      expect(text).toContain('S = 2.828');
      expect(text).toContain(t.violate('2.828'));
      expect(text).toContain('Smax = 2.828');
    }
  });

  it('task 4: stage 1 with the old angles, the button, then stage 2 with α = π/4 and the button again', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const back = screen(lang, { ...BELL, step: 1 });
      expect(back).toContain('S = 0.000');
      expect(back).toContain('Smax = 2.000');
      const o1 = optimalAngles(prepare(1, H));
      const m1 = html(lang, { step: 1, alpha: H, ...o1 });
      expect(angleOutputs(m1)).toEqual(['0.500π = 90.0°', '0.500π = 90.0°', '0.000π = 0.0°', '0.000π = 0.0°']);
      expect(plain(m1)).toContain('S = 2.000');
      expect(plain(m1)).toContain(t.classical('2.000', '2.000'));
      // stage 2 with α = π/4, before and after the button
      expect(screen(lang, { step: 2, alpha: Q, ...o1 })).toContain('S = 0.000');
      const o2 = optimalAngles(prepare(2, Q));
      const m2 = html(lang, { step: 2, alpha: Q, ...o2 });
      expect(angleOutputs(m2)).toEqual(['0.000π = 0.0°', '0.500π = 90.0°', '0.196π = 35.3°', '-0.196π = -35.3°']);
      expect(plain(m2)).toContain('S = 2.449');
      expect(plain(m2)).toContain('Smax = 2.449');
      expect(plain(m2)).toContain(t.violate('2.449'));
      // the "partly entangled" preset keeps the Bell-state angles: 2.414, below S_max = 2.449
      const p = screen(lang, preset(3));
      expect(p).toContain('S = 2.414');
      expect(p).toContain('Smax = 2.449');
    }
  });

  it('task 5: 10 / 100 / 10000 shots, seeds 0 to 5: the sampled verdict printed for each', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const said = (shots: number, seed: number): string => {
        const st = { ...BELL, shots, seed };
        return screen(lang, st, sampleOf(st));
      };
      const n = CLAIM_SIGMAS;
      const ten = [0, 1, 2, 3, 4, 5].map((seed) => said(10, seed));
      ['2.400', '2.800', '2.600', '3.000', '2.800', '3.400'].forEach((v, i) => expect(ten[i]).toContain(`Ŝ = ${v} ± 0.447`));
      expect(ten[0]).toContain(t.notEnough('0.9', n));
      expect(ten[1]).toContain(t.notEnough('1.8', n));
      expect(ten[2]).toContain(t.notEnough('1.3', n));
      expect(ten[3]).toContain(t.claim('2.2', n));
      expect(ten[4]).toContain(t.notEnough('1.8', n));
      expect(ten[5]).toContain(t.claim('3.1', n));
      const hundred = [0, 1, 2, 3, 4, 5].map((seed) => said(100, seed));
      ['6.5', '6.9', '5.2', '4.2', '5.7', '7.4'].forEach((k, i) => expect(hundred[i]).toContain(t.claim(k, n)));
      hundred.forEach((text) => expect(text).toContain('± 0.141'));
      const many = [0, 1, 2, 3, 4, 5].map((seed) => said(10000, seed));
      ['58.1', '59.4', '58.3', '57.5', '58.8', '60.0'].forEach((k, i) => expect(many[i]).toContain(t.claim(k, n)));
      many.forEach((text) => expect(text).toContain('± 0.014'));
      // the preset "only 10 shots" starts with a sample that is not enough
      const p = preset(4);
      expect(screen(lang, p, sampleOf(p))).toContain(t.notEnough('0.9', n));
    }
  });

  it('myth 3 and self-check 2: all four angles equal gives E = 1 four times and S = 2, which shared randomness can produce', () => {
    for (const lang of LANGS) {
      const m = html(lang, preset(2));
      expect(['E(a, b)', 'E(a, b′)', 'E(a′, b)', 'E(a′, b′)'].map((l) => rowCells(m, l).at(-1))).toEqual(['+1.000', '+1.000', '+1.000', '+1.000']);
      expect(plain(m)).toContain('S = 2.000');
      expect(plain(m)).toContain(T[lang].classical('2.000', '2.000'));
    }
  });
});

describe('topic 3 · verdicts and labels on the screen', () => {
  it('the sampled verdict is honest in every case', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const n = CLAIM_SIGMAS;
      // exact S = 2 (product state), sample 2.4 standard errors above 2: a false alarm, said so
      const fluke = fromLink('#step=1&a=1.570796327&shots=1000&seed=3');
      const f = screen(lang, fluke, sampleOf(fluke));
      expect(f).toContain('Ŝ = 2.106 ± 0.045');
      expect(f).toContain(t.fluctuation('2.4', n, '2.000'));
      expect(f).not.toContain(t.claim('2.4', n));
      // the page as first opened (exact S = 1): the sample is below 2, and no negative "standard errors above 2" is printed
      const low = screen(lang, { shots: 100, seed: 1 }, sampleOf({ shots: 100, seed: 1 }));
      expect(low).toContain(t.notAbove('0.920'));
      expect(low).not.toContain(t.notAboveHidden);
      expect(low).not.toMatch(/-\d+\.\d (standard errors|個標準誤差)/);
      // a Bell-state sample that lands below 2 although the exact S is 2.828
      let below = -1;
      for (let seed = 0; seed < 400 && below < 0; seed++) if (screen(lang, { ...BELL, shots: 10, seed }, sampleOf({ ...BELL, shots: 10, seed })).includes(t.notAboveHidden)) below = seed;
      expect(below).toBeGreaterThanOrEqual(0);
      // the threshold is stated on the screen as a teaching threshold, and "far from 2" is gone
      const all = screen(lang, BELL, sampleOf(BELL));
      expect(all).toContain(t.thresholdNote(n));
      expect(t.thresholdNote(n)).toMatch(lang === 'zh' ? /教學/ : /teaching/);
      for (const text of [f, low, all]) expect(text).not.toMatch(/far from 2|很遠/);
      // product state whose exact S is 2 and a sample slightly above it: "scatter", never "more shots would help"
      let scatter = '';
      for (let seed = 0; seed < 200 && !scatter; seed++) {
        const st = { ...fluke, seed };
        const text = screen(lang, st, sampleOf(st));
        if (/Ŝ = 2\.0[1-8]\d/.test(text)) scatter = text;
      }
      expect(scatter).toMatch(lang === 'zh' ? /這只是統計起伏，取樣再多次也不會變成違反/ : /this is statistical scatter, and more shots will not turn it into a violation/);
    }
  });

  it('the false-alarm note next to a false alarm: Bell state, a′ one slider step from a = b = b′ = 0, 100 shots, seed 10', () => {
    const st = fromLink('#step=2&a2=0.06544984695&b2=0&shots=100&seed=10');
    for (const lang of LANGS) {
      const t = T[lang];
      const text = screen(lang, st, sampleOf(st));
      expect(text).toContain('S = 2.000');
      expect(text).toContain('Ŝ = 2.020 ± 0.009');
      expect(text).toContain(t.fluctuation('2.2', CLAIM_SIGMAS, '2.000'));
      expect(text).toContain(t.thresholdNote(CLAIM_SIGMAS));
    }
    // The note must not give "about 2 %" as an upper bound for every setting (at these settings the
    // false-alarm rate is 9.2 %, see entanglement.test.ts); widget and page say the same in both languages.
    const en = 'Where the normal approximation holds (many shots) that happens in at most about 2 % of runs; with few shots and correlations close to ±1 the approximation fails, and it can happen several times more often.';
    const zh = '常態分佈近似成立時（取樣次數多），機率最高約 2%；取樣次數少、關聯值又接近 ±1 時這個近似不成立，機率可以高出好幾倍。';
    const pageEn = readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8');
    const pageZh = readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8');
    expect(T.en.thresholdNote(CLAIM_SIGMAS)).toContain(`chance alone can pass it. ${en}`);
    expect(pageEn).toContain(`chance alone can pass it. ${en}`);
    expect(T.zh.thresholdNote(CLAIM_SIGMAS)).toContain(`光靠統計起伏也可能過關。${zh}`);
    expect(pageZh).toContain(`光靠統計起伏也可能過關。${zh}`);
    for (const text of [T.en.thresholdNote(CLAIM_SIGMAS), T.zh.thresholdNote(CLAIM_SIGMAS), pageEn, pageZh]) {
      expect(text).not.toMatch(/up to about 2 %|good for large shot counts|取樣次數多時成立/);
      expect(count(text, '%')).toBe(1); // the percentage is stated once, with its condition
    }
  });

  it('Bell state with b and b′ exchanged is not called "producible with shared random numbers"', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const st = fromLink('#step=2&b=-0.7853981634&b2=0.7853981634');
      const text = screen(lang, st);
      expect(text).toContain('S = 0.000');
      expect(text).toContain(t.otherSign('0.000', 'a′, b', '2.828'));
      expect(text).toContain(t.swapRight);
      expect(text).not.toContain(t.classical('0.000', '2.828'));
      // pressing the offered button puts 2.828 on the gauge
      const after = screen(lang, { ...st, ...swapAngles(st, { left: false, right: true }) });
      expect(after).toContain('S = 2.828');
      expect(after).toContain(t.violate('2.828'));
      // a ↔ a′ exchanged instead
      const st2 = { ...BASE, step: 2 as const, a: H, a2: 0, b: Q, b2: -Q };
      const text2 = screen(lang, st2);
      expect(text2).toContain(t.otherSign('0.000', 'a, b′', '2.828'));
      expect(text2).toContain(t.swapLeft);
      expect(screen(lang, { ...st2, ...swapAngles(st2, { left: true, right: false }) })).toContain(t.violate('2.828'));
    }
  });

  it('with a sample on screen, exact and sampled numbers carry their own labels', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const p = preset(4);
      const m = html(lang, p, sampleOf(p));
      const text = plain(m);
      const exactBadge = lang === 'zh' ? '精確機率（Born rule）' : 'Exact probability (Born rule)';
      const sampledBadge = lang === 'zh' ? '取樣結果（10 次）' : 'Sampled (10 shots)';
      // the S panel: heading with the exact badge, the big exact number, then (later) the sampling heading with its badge
      const iGauge = text.indexOf(`${t.gauge} ${exactBadge}`);
      const iBig = text.indexOf(`${t.exactTag}S = 2.828`);
      const iVerdict = text.indexOf(t.violate('2.828'));
      const iSampling = text.indexOf(`${t.sampling} ${sampledBadge}`);
      const iHat = text.indexOf('Ŝ = 2.400 ± 0.447', iSampling);
      expect(iGauge).toBeGreaterThanOrEqual(0);
      expect(iBig).toBeGreaterThan(iGauge);
      expect(iVerdict).toBeGreaterThan(iBig);
      expect(iSampling).toBeGreaterThan(iVerdict);
      expect(iHat).toBeGreaterThan(iSampling);
      // the table of exact probabilities stays exact; the frequencies are a second table with the sampled badge
      expect(text).toContain(`${t.table} ${exactBadge}`);
      expect(text).toContain(`${t.freqTable} ${sampledBadge}`);
      expect(rowCells(m, 'E(a, b)')).toEqual(['0.427', '0.073', '0.073', '0.427', '+0.707']);
      expect(rowCells(m, 'Ê(a, b)').slice(0, 4).map(Number).reduce((x, y) => x + y, 0)).toBeCloseTo(1, 9);
      expect(rowCells(m, 'Ê(a, b)').at(-1)).toMatch(/^[+−]\d\.\d{3} ± 0\.224$/);
      // the error is on a line of its own (cut off at the panel edge, "± 0.224" would read "± 0"), and both tables have narrow cells
      const tables = [...m.matchAll(/<table class="w-table">.*?<\/table>/gs)].map((x) => x[0]).filter((x) => /[EÊ]\(a, b\)/.test(x));
      expect(tables).toHaveLength(2);
      expect(tables[1]!.match(/<\/strong> <br\s*\/?><span[^>]*>± 0\.\d{3}<\/span><\/td>/g)).toHaveLength(4);
      for (const table of tables) for (const cell of table.match(/<t[hd][^>]*>/g)!) if (cell !== '<thead>') expect(cell).toContain('padding:0.2em 0.3em');
      // without a sample there is no sampled badge anywhere
      expect(screen(lang, p)).not.toContain(lang === 'zh' ? '取樣結果' : 'Sampled (');
      // counts that do not add up to the shot count (another run) are not shown
      const stale = screen(lang, { ...p, shots: 100 }, sampleOf(p));
      expect(stale).not.toContain(lang === 'zh' ? '取樣結果' : 'Sampled (');
      expect(stale).not.toContain('Ŝ =');
    }
  });

  it('an excess below 0.1 standard errors is worded as a sentence of its own; a long σ is set smaller', () => {
    expect(T.en.barely(2)).toContain('above 2 by less than 0.1 standard errors, far fewer than the 2 this page asks for: not enough to claim a violation');
    expect(T.zh.barely(2)).toContain('比 2 高出不到 0.1 個標準誤差，遠低於本頁要求的 2 個：還不足以宣稱違反古典上限');
    expect(T.zh.scatter(T.zh.lessThan, '2.000')).toContain('比 2 高出不到 0.1 個標準誤差');
    expect(T.zh.scatter('1.8', '2.000')).toContain('比 2 高出 1.8 個標準誤差');
    const p = { step: 2 as const, alpha: 0.0654498469, b: 0.0654498469, b2: -0.0654498469, shots: 10000, seed: 9 };
    for (const lang of LANGS) expect(screen(lang, p, sampleOf(p))).toContain(T[lang].barely(2));
    const tiny = { step: 2 as const, alpha: 0.0654498469, a: -3.1415926536, a2: 0.9817477042, b: -3.1415926536, b2: -3.0761428067, shots: 100000 };
    expect(html('en', tiny, sampleOf(tiny))).toMatch(/<span style="font-size:0\.75em;?">± 0\.\d{4,}<\/span>/);
  });

  it('numbers to be compared stay on one line: the marginals and the vector r', () => {
    for (const lang of LANGS) {
      const m = html(lang, preset(4));
      expect(m.match(/<td style="padding:0\.2em 0\.3em;white-space:nowrap;?">0\.\d{3} \/ 0\.\d{3}<\/td>/g)).toHaveLength(4);
      expect(m.match(/white-space:nowrap;?">r = \(/g)).toHaveLength(2);
    }
  });

  it('purity and the tensor sign are explained where they appear', () => {
    expect(T.zh.purity).toBe('純度 Tr ρ²');
    expect(T.zh.blochRule).toContain('純度（purity）等於 (1 + |r|²)/2');
    expect(T.en.blochRule).toContain('The purity equals (1 + |r|²)/2');
    for (const lang of LANGS) for (const text of [T[lang].product, T[lang].entangled]) expect(text).toMatch(/Kronecker/);
  });

  it('a link at α = π shows a single term', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      for (const digits of ['3.141592654', '3.141593']) {
        const two = screen(lang, fromLink(`#step=2&alpha=${digits}`));
        expect(two).toContain(`${t.stateIs} |ψ⟩ = 1.000 |11⟩`);
        expect(two).not.toContain('0.000 |00⟩');
        expect(screen(lang, fromLink(`#step=1&alpha=${digits}`))).toContain(`${t.stateIs} |ψ⟩ = 1.000 |10⟩`);
      }
    }
  });

  it('shot counts are written out, never as "N = …"; a failed run is reported', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const p = preset(4);
      const text = screen(lang, p, sampleOf(p));
      expect(text).not.toMatch(/N\s*=/);
      expect(screen(lang, p)).not.toContain(t.sampleError);
      const failed = screen(lang, p, { ...idle, error: true });
      expect(failed).toContain(t.sampleError);
      expect(failed).not.toContain('Ŝ =');
    }
  });

  it('values from a hostile link never reach the screen unchecked', () => {
    for (const lang of LANGS) {
      const text = screen(lang, fromLink('#step=7&alpha=99&a=1e300&a2=-1e300&b=NaN&b2=abc&shots=1e12&seed=-5'));
      expect(text).not.toMatch(/NaN|Infinity|undefined/);
      expect(text).toContain('1.000π = 180.0°');
      expect(text).toContain(`${T[lang].stateIs} |ψ⟩ = 1.000 |11⟩`);
    }
  });
});

describe('topic 3 · every sentence under the sampling panel is true', () => {
  const k = ANGLE_STEP;
  const SETTINGS: ReadonlyArray<Partial<WidgetState>> = [
    { ...BELL }, // violation on the gauge
    { ...BELL, alpha: Q }, // partly entangled
    { ...BELL, a: 0, a2: -16 * k, b: 0, b2: 16 * k }, // S = 2.5
    { step: 2, alpha: H, a: 0, a2: k, b: k, b2: 0 }, // correlations close to 1
    { step: 2, alpha: k, a: -48 * k, a2: 15 * k, b: -48 * k, b2: -47 * k }, // S = 2.0002
    { step: 2, alpha: H, a: 0, a2: H, b: -Q, b2: Q }, // swap b: exact 0
    { step: 2, alpha: H, a: 0, a2: H, b: -k, b2: k }, // swap b: exact 1.865
    { step: 2, alpha: H, a: H, a2: 0, b: Q, b2: -Q }, // swap a
    { step: 2, alpha: H, a: H, a2: 0, b: -Q, b2: Q }, // swap both
    { step: 2, alpha: H, a: H, a2: 0, b: -k, b2: k },
    { step: 2, alpha: H, a: 0, a2: k, b: 0, b2: 0 }, // exact 2, false alarms
    { step: 1, alpha: H, a: H, a2: H, b: 0, b2: H },
    { step: 2, alpha: H, a: 0, a2: 20 * k, b: 16 * k, b2: 8 * k },
    { step: 2, alpha: H, a: Q, a2: Q, b: Q, b2: Q }, // four times E = 1: no error at all
    { step: 1, alpha: H, a: H, a2: H, b: 0, b2: 0 },
    { step: 0 },
  ];
  /** The exact correlations by the closed forms, not by the widget's simulation. */
  const closedE = (s: WidgetState): number[] => {
    const E = (a: number, b: number): number =>
      s.step === 2 ? Math.cos(a) * Math.cos(b) + Math.sin(s.alpha) * Math.sin(a) * Math.sin(b) : (s.step === 1 ? Math.cos(a - s.alpha) : Math.cos(a)) * Math.cos(b);
    return [E(s.a, s.b), E(s.a, s.b2), E(s.a2, s.b), E(s.a2, s.b2)];
  };

  it('all combinations of (exact |S| above 2?, swap button?, |Ŝ| above 2?, error zero?) that can occur', () => {
    const seen = new Set<string>();
    const kinds = new Set<string>();
    for (const setting of SETTINGS)
      for (const shots of SHOT_OPTIONS)
        for (let seed = 0; seed < (shots <= 100 ? 30 : shots === 1000 ? 12 : 3); seed++) {
          const s = { ...BASE, ...setting, shots, seed };
          const sampler = sampleOf(s);
          const E = closedE(s);
          const [p0, p1, p2, exact] = chshPlacements(E).map(Math.abs) as [number, number, number, number];
          const others = Math.max(p0, p1, p2);
          const above = exact > 2 + 1e-9;
          const swap = !above && others > 2 + 1e-9;
          const eHat = sampler.counts!.map((c) => estimateE(c));
          const sHat = Math.abs(eHat[0]! + eHat[1]! + eHat[2]! - eHat[3]!);
          const sampleAbove = sHat > 2 + 1e-9;
          const variance = E.reduce((sum, e) => sum + Math.max(0, 1 - e * e), 0) / shots;
          const zero = variance < 1e-12;
          const sigmas = (sHat - 2) / Math.sqrt(variance);
          seen.add([above, swap, sampleAbove, zero].join());
          for (const lang of LANGS) {
            const t = T[lang];
            const m = html(lang, s, sampler);
            const text = plain(m);
            const said = text.slice(text.lastIndexOf('Ŝ = ', text.indexOf(t.sampNote.slice(0, 20))));
            const buttons = [t.swapLeft, t.swapRight, t.swapBoth].filter((label) => m.includes(`>${label}</button>`));
            expect(buttons.length).toBe(swap ? 1 : 0);
            const has = {
              other: /減號放在 E\(a′, b′\) 的組合|the combination with the minus sign on E\(a′, b′\)/.test(said),
              notAbove: /看不出違反古典上限|this Ŝ shows no violation/.test(said),
              hidden: said.includes(t.notAboveHidden),
              notEnough: /還不足以宣稱違反|not enough to claim a violation/.test(said),
              scatter: /取樣再多次也不會變成違反|more shots will not turn it into a violation/.test(said),
              claim: /可以宣稱違反了古典上限|a violation of the classical bound can be claimed/.test(said),
              alarm: /假警報，不是違反|false alarm/.test(said),
            };
            const where = `${lang} ${JSON.stringify(s)}: ${said.slice(0, 260)}`;
            // exactly one sentence, and what it says holds
            expect([has.other, has.notAbove, has.notEnough, has.scatter, has.claim, has.alarm].filter(Boolean).length, where).toBe(1);
            expect(has.other, where).toBe(swap);
            if (has.notAbove) expect(!sampleAbove && !swap, where).toBe(true);
            if (has.hidden) expect(above && !sampleAbove, where).toBe(true);
            if (has.notEnough) expect(above && sampleAbove && sigmas < 2, where).toBe(true);
            if (has.scatter) expect(!above && others <= 2 + 1e-9 && sampleAbove && sigmas < 2, where).toBe(true);
            if (has.claim) expect(above && sampleAbove && sigmas >= 2 - 1e-6, where).toBe(true);
            if (has.alarm) expect(!above && others <= 2 + 1e-9 && sampleAbove && sigmas >= 2 - 1e-6, where).toBe(true);
            // the number of standard errors in the sentence is the rounded true one
            const kShown = /(\d+(?:\.\d+)?) (?:個標準誤差|standard errors above 2)/.exec(said.slice(said.indexOf('|Ŝ|')));
            if (kShown && sigmas >= 0.1 && !has.other && !has.notAbove) expect(Math.abs(Number(kShown[1]) - sigmas), where).toBeLessThanOrEqual(0.0501);
            // no printed line contradicts itself
            expect(text, where).not.toMatch(/2\.000 > 2/);
            if (!zero) expect(said, where).not.toMatch(/± 0\.000(?!\d)/);
            else expect(said, where).toContain('Ŝ = 2.000 ± 0.000');
            kinds.add(Object.entries(has).filter(([, v]) => v).map(([name]) => name).join('+'));
          }
        }
    expect([...seen].sort()).toEqual([
      'false,false,false,false', 'false,false,false,true', 'false,false,true,false', 'false,true,false,false', 'false,true,true,false',
      'true,false,false,false', 'true,false,true,false',
    ]);
    expect([...kinds].sort()).toEqual(['alarm', 'claim', 'notAbove', 'notAbove+hidden', 'notEnough', 'other', 'scatter']);
  }, 60_000);

  it('the combinations missing above cannot occur: without any error all four |S| are exactly 2', () => {
    // error zero means every E is ±1; the swap button is offered only when the exact |S| is not above 2, by construction
    let found = 0;
    const grid = Array.from({ length: 9 }, (_, i) => (i - 4) * Q);
    for (const step of [0, 1, 2] as const)
      for (const alpha of [0, Q, H, 3 * Q, Math.PI])
        for (const a of grid) for (const a2 of grid) for (const b of grid) for (const b2 of grid) {
          const E = closedE({ ...BASE, step, alpha, a, a2, b, b2 });
          if (E.some((e) => Math.abs(e) < 1 - 1e-12)) continue;
          found++;
          for (const v of chshPlacements(E)) if (Math.abs(Math.abs(v) - 2) > 1e-9) throw new Error(`${step} ${alpha} ${a} ${a2} ${b} ${b2}`);
        }
    expect(found).toBeGreaterThan(100);
  });

  it('the verdict warns when another placement of the minus sign exceeds 2', () => {
    for (const lang of LANGS) {
      const t = T[lang];
      const cases: Array<[string, string]> = [
        ['#step=2&b=-0.7853981634&b2=0.7853981634&shots=10000&seed=1', '0.016'],
        ['#step=2&b=-0.7853981634&b2=0.7853981634&shots=100&seed=1', '0.100'],
        ['#step=2&b=-0.06544984695&b2=0.06544984695&shots=100&seed=17', '2.260'],
        ['#step=2&b=-0.06544984695&b2=0.06544984695&shots=100&seed=481', '2.320'],
      ];
      for (const [link, v] of cases) {
        const text = screen(lang, fromLink(link), sampleOf(fromLink(link)));
        expect(text).toContain(t.otherPlacement(v));
        expect(text).toContain(t.swapRight);
        expect(text).not.toMatch(/看不出違反|不會變成違反|假警報，不是違反|shows no violation|will not turn it into|false alarm/);
      }
    }
  });

  it('an exact S of 2.000226 is not printed as "2.000 > 2"', () => {
    const st = fromLink('#step=2&alpha=0.0654498469&a=-3.1415926536&a2=0.9817477042&b=-3.1415926536&b2=-3.0761428067');
    for (const lang of LANGS) {
      const t = T[lang];
      const text = screen(lang, st);
      expect(text).toContain('|S| = 2.0002 > 2');
      expect(text).toContain(`${t.exactTag}S = 2.0002`);
      expect(text).toContain(`${t.exactS} = 2.0002`);
      expect(text).not.toContain('2.000 > 2');
      const swapped = screen(lang, { ...st, ...swapAngles(st, { left: true, right: false }) });
      expect(swapped).toContain('|S| = 2.0002 > 2');
    }
  });
});

describe('topic 3 · drawings', () => {
  interface Box { text: string; x0: number; x1: number; y0: number; y1: number }
  /** Estimated boxes of the texts of a drawing (monospace: 0.6 em per character, 1 em per CJK character). */
  const boxes = (markup: string): Box[] => {
    const out: Box[] = [];
    let shift = 0;
    let groupSize = 0;
    for (const m of markup.matchAll(/<g font-size="(\d+)"(?: transform="translate\((-?\d+) 0\)")?>|<text ([^>]*)>(.*?)<\/text>/g)) {
      if (m[1]) {
        groupSize = Number(m[1]);
        shift = Number(m[2] ?? 0);
        continue;
      }
      const attr = (name: string): string | undefined => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(m[3]!)?.[1];
      const size = Number(attr('font-size') ?? groupSize);
      const text = plain(m[4]!);
      const w = [...text].reduce((sum, c) => sum + (c === '\u0302' ? 0 : c > '\u2e7f' ? size : 0.6 * size), 0);
      const x = Number(attr('x')) + shift;
      const y = Number(attr('y'));
      const anchor = attr('text-anchor');
      const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      out.push({ text, x0, x1: x0 + w, y0: y - 0.8 * size, y1: y + 0.2 * size });
    }
    return out;
  };
  const clash = (list: Box[]): string[] =>
    list.flatMap((p, i) => list.slice(i + 1).filter((q) => Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.5 && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > 0.5).map((q) => `${p.text} x ${q.text}`));
  const directions = (lang: Lang, a: number, a2: number, b: number, b2: number): string =>
    render(h(Directions, { a, a2, b, b2, left: T[lang].left, right: T[lang].right }));

  it('no two labels of the direction diagram touch, at any angle, and all stay inside', () => {
    const cases = [[0, H, 0, H], ...presets.map((_, i) => [preset(i).a, preset(i).a2, preset(i).b, preset(i).b2]), [4 * ANGLE_STEP, 27 * ANGLE_STEP, Q, -Q]];
    const rng = makeRng(77);
    const angle = (): number => (rng.int(97) - 48) * ANGLE_STEP;
    for (let i = 0; i < 1500; i++) cases.push([angle(), angle(), angle(), angle()]);
    for (let i = -48; i <= 48; i++) cases.push([i, i, i, i].map((v) => v * ANGLE_STEP), [i, i + 1, i, i + 1].map((v) => v * ANGLE_STEP));
    for (const lang of LANGS)
      for (const [a, a2, b, b2] of cases) {
        const list = boxes(directions(lang, a!, a2!, b!, b2!));
        expect(list.map((p) => p.text)).toEqual(expect.arrayContaining(['a', 'a′', 'b', 'b′', '+z (Z)', '+x', '(X)']));
        expect(clash(list), `${lang} ${[a, a2, b, b2].map((v) => v! / ANGLE_STEP).join()}`).toEqual([]);
        for (const p of list) expect(p.x0 >= 0 && p.x1 <= 460 && p.y0 >= -14 && p.y1 <= 264, p.text).toBe(true);
      }
  });

  it('the labels of the gauge stay inside the drawing for every S and Ŝ', () => {
    for (const lang of LANGS)
      for (const S of [-2.828, -2.0002261, 0, 1, 2.0002261, 2.828])
        for (const sHat of [4, 3.4, 2.98, 2.00002, 2, 1.9, 0, -0.016, -1.9, -2.00002, -3.4, -4])
          for (const sigma of [0.447, 0.00029]) {
            const m = render(h(Gauge, { S, est: { S: sHat, sigma }, t: T[lang] }));
            const label = boxes(m).find((p) => p.text.includes('Ŝ'))!;
            expect(label.text).toMatch(/^(取樣估計|sampled estimate) Ŝ = -?\d\.\d+ ± 0\.\d+$/);
            for (const p of boxes(m)) expect(p.x0 >= 0 && p.x1 <= 720, `${lang} ${sHat} ${p.text}`).toBe(true);
          }
  });

  it('no line of the gauge crosses a band caption', () => {
    for (const lang of LANGS)
      for (const S of [-2.6, -1, 0, 1, 2.414, 2.449, 2.828]) {
        const m = render(h(Gauge, { S, t: T[lang] }));
        const captions = boxes(m).filter((p) => p.y1 < 86 && p.y0 > 38);
        expect(captions.map((p) => p.text)).toEqual(lang === 'en' ? [T.en.bandC, 'quantum', 'only', 'quantum', 'only'] : [T.zh.bandC, '只有量子', '只有量子']);
        const lines = [...m.matchAll(/<line x1="([^"]*)" x2="([^"]*)" y1="([^"]*)" y2="([^"]*)"/g)].map((l) => l.slice(1, 5).map(Number) as [number, number, number, number]);
        expect(lines.length).toBe(8); // seven ticks and the pointer
        for (const c of captions) for (const [x1, , y1, y2] of lines) expect(x1 > c.x0 && x1 < c.x1 && y1 < c.y1 && y2 > c.y0, `${lang} S=${S} "${c.text}" x=${x1}`).toBe(false);
      }
  });

  it('P2-10: gates not applied yet are drawn in the grey text colour with dashed outlines, not faded', () => {
    for (const lang of LANGS) {
      const circuit = (step: 0 | 1 | 2): string => /<svg[^>]*aria-label="circuit.*?<\/svg>/s.exec(html(lang, { step }))![0];
      for (const step of [0, 1, 2] as const) expect(circuit(step)).not.toContain('opacity');
      const box = (m: string): string => /<rect x="118".*?<\/text>/s.exec(m)![0];
      expect(box(circuit(0))).toMatch(/fill="var\(--surface\)" stroke="var\(--ink-2\)".*stroke-dasharray="5 4".*fill:var\(--ink-2\)/s);
      expect(box(circuit(1))).not.toMatch(/dasharray|ink-2/);
      expect(circuit(1)).toMatch(/<circle cx="318" cy="100"[^>]*stroke-dasharray="5 4"/);
      expect(circuit(2)).not.toMatch(/<circle[^>]*dasharray/);
    }
  });
});

describe('topic 3 · texts of the page', () => {
  const page = { zh: readFileSync(join(import.meta.dirname, 'zh.mdx'), 'utf8'), en: readFileSync(join(import.meta.dirname, 'en.mdx'), 'utf8') };
  it('the page text says what the widget and the derivation say', () => {
    expect(page.zh).toContain('高出 4.2 到 7.4 個標準誤差；10000 次時是 57.5 到 60.0 個');
    expect(page.en).toContain('4.2 to 7.4 standard errors above 2; with 10000 they are 57.5 to 60.0');
    for (const lang of LANGS) {
      expect(page[lang]).toMatch(/\$\|\\hat S\|>2\$(，而且| and) \$\|\\hat S\|-2\\ge2\\sigma_S\$/); // |Ŝ| = 2 with no error does not pass
      expect(page[lang]).toMatch(/不能由同一個 seed 決定|not from the same seed/); // the settings are independent of the answers
      expect(page[lang]).not.toMatch(/就會有一組事先決定好的答案|a set of answers fixed in advance would exist/);
      // |+⟩ is defined where it first appears
      expect(page[lang]).toMatch(/\$\|\{\+\}\\rangle\$ (的那一端，也就是 \$|on the sphere; \$\|\{\+\}\\rangle=)\(\|0\\rangle\+\|1\\rangle\)\/\\sqrt2\$/);
      expect(T[lang].eNote).toMatch(/算 S 時，E\(a′, b′\) 是減的|E\(a′, b′\) is subtracted/);
    }
  });
  it('zh: the central terms carry their English name', () => {
    const all = [T.zh.product, T.zh.blochRule, T.zh.nosig, T.zh.violate('2.828'), T.zh.sampNote].join('\n');
    for (const term of ['乘積態（product state', '約化態（reduced state', '純態（pure state', '邊際機率，marginal probability', '局域隱變數（local hidden variable', '標準誤差（standard error']) expect(all).toContain(term);
    for (const term of ['乘積態，product state', '約化態（reduced state', '「局域隱變數」（local hidden variable', '標準誤差（standard error']) expect(page.zh).toContain(term);
  });
});
