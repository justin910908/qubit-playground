/** Renders the widget (server-side, no browser) in the states the lecture uses and checks what is on screen. */
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { thermalPhotons } from '../../core';
import type { Lang } from '../../platform/i18n';
import { exponentParts } from '../../platform/ui/format';
import { DEFAULTS, STAGES, fmtPhotons, fmtTemp } from './logic';
import Widget, { FridgeView, T } from './Widget';

const LANGS: readonly Lang[] = ['zh', 'en'];
const html = (lang: Lang, f: number, tK: number): string => render(h(FridgeView, { lang, s: { f, T: tK }, set: () => {} }));
const plain = (markup: string): string =>
  markup
    .replace(/<[^>]+>/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
/** What is left of "6.16×10⁻⁶" when its exponent is drawn with ordinary raised digits. */
const drawn = (text: string): string => exponentParts(text).map((p) => p.text).join('');
const svgs = (markup: string): string[] => [...markup.matchAll(/<svg.*?<\/svg>/gs)].map((m) => m[0]);
const rows = (markup: string): string[] => [.../<tbody>(.*?)<\/tbody>/s.exec(markup)![1]!.matchAll(/<tr.*?<\/tr>/gs)].map((m) => m[0]);

describe('topic 7 · what the screen shows', () => {
  it('Widget shows the default state', () => {
    for (const lang of LANGS) expect(render(h(Widget, { lang }))).toBe(html(lang, DEFAULTS.f, DEFAULTS.T));
  });

  it('schematic: the current temperature is drawn after every plate, above the arrow, and lets clicks through', () => {
    for (const lang of LANGS)
      for (const s of STAGES) {
        const svg = svgs(html(lang, 5, s.tK))[0]!;
        const texts = [...svg.matchAll(/<text([^>]*)>(.*?)<\/text>/gs)];
        const [, attrs, content] = texts[texts.length - 1]!;
        expect(content).toBe(`T = ${fmtTemp(s.tK)}`);
        expect(svg.lastIndexOf('<rect')).toBeLessThan(svg.lastIndexOf('<text')); // no plate is painted over it
        expect(attrs).toContain('pointer-events:none');
        const y = (a: string): number => Number(/ y="([^"]+)"/.exec(a)![1]);
        const arrow = Number(/<path d="M 62 (\S+) l -9 -6/.exec(svg)![1]);
        expect(y(attrs!)).toBeCloseTo(arrow - 10, 9);
        // and it stays clear of the axis title above it (12-unit text, baseline to baseline)
        expect(texts[0]![2]).toBe(T[lang].axis);
        expect(y(attrs!) - y(texts[0]![1]!)).toBeGreaterThan(14);
      }
  });

  it('the schematic keeps its readable sizes: plate lines 13 units, width 545, a halo on the current temperature', () => {
    for (const lang of LANGS) {
      const svg = svgs(html(lang, 5, 0.02))[0]!;
      expect(svg).toMatch(/^<svg viewBox="0 0 545 /);
      const lines = [...svg.matchAll(/<text([^>]*)>(.*?)<\/text>/gs)].filter((x) => plain(x[2]!).includes('· n̄ '));
      expect(lines).toHaveLength(STAGES.length);
      for (const [, attrs] of lines) expect(attrs).toContain('font-size="13"');
      expect(svg).toMatch(new RegExp(`<text class="halo"[^>]*>T = ${fmtTemp(0.02)}<`));
    }
  });

  it('exponents are ordinary raised digits in the schematic, the result, the readout and the table', () => {
    for (const lang of LANGS) {
      const page = html(lang, 5, 0.02);
      const svg = svgs(page)[0]!;
      for (const s of STAGES) expect(plain(svg)).toContain(`${fmtTemp(s.tK)} · n̄ ${drawn(fmtPhotons(thermalPhotons(5e9, s.tK)))}`);
      expect(svg).toContain('4.28×10</tspan><tspan dy="-0.45em" font-size="75%">−18</tspan>');
      const outsideSvg = page.replace(/<svg.*?<\/svg>/gs, '');
      expect(outsideSvg).toMatch(/<div class="w-big"[^>]*>n̄ = 6\.16×10<sup>−6<\/sup><\/div>/);
      expect(outsideSvg).toContain('<dd>6.16×10<sup>−6</sup></dd>');
      expect(outsideSvg).toContain('<strong>6.16×10<sup>−6</sup></strong>');
      expect(html(lang, 5, 300)).toContain('<dd>8.00×10<sup>−4</sup></dd>');
      for (const text of [svg.replace(/aria-label="[^"]*"/g, ''), outsideSvg]) expect(text).not.toMatch(/[⁻⁰¹²³⁴-⁹]/);
    }
  });

  it('n̄ in running text is set in the monospace font, which puts the bar over the n', () => {
    const mono = '<span class="mono">n̄</span>';
    for (const lang of LANGS)
      for (const tK of [0.02, 0.1, 4]) {
        const page = html(lang, 5, tK);
        const title = [...page.matchAll(/<h3[^>]*>(.*?)<\/h3>/gs)].map((m) => m[1]!).find((x) => x.includes('log–log'))!;
        expect(title.startsWith(mono)).toBe(true);
        const boxes = [...page.matchAll(/<(?:p|div) class="(?:w-note|w-explain)"[^>]*>(.*?)<\/(?:p|div)>/gs)].map((m) => m[1]!);
        expect(boxes.filter((b) => b.includes(mono)).length).toBeGreaterThanOrEqual(tK === 0.1 ? 1 : 2); // the note, and the regime box
        for (const text of [title, ...boxes]) expect(text.replaceAll(mono, '')).not.toContain('n̄');
      }
  });

  it('a row outside its range is grey but not faded, and keeps its mark', () => {
    for (const lang of LANGS)
      for (const [tK, off] of [[4, 1], [0.02, 2]] as const) {
        const page = html(lang, 5, tK);
        expect(page).not.toContain('opacity:0.45');
        rows(page).forEach((r, i) => {
          expect(r.includes('style="color:var(--ink-2);background:var(--surface-2)"')).toBe(i === off);
          expect(r.includes(`✗ ${T[lang].outRange}`)).toBe(i === off);
        });
      }
  });

  it('the full formula is said to hold for every x; the current x is marked as such', () => {
    const cell = (lang: Lang, tK: number): string => plain(rows(html(lang, 5, tK))[0]!);
    expect(cell('zh', 0.02)).toContain('所有 x > 0（目前 x = 12）');
    expect(cell('en', 0.02)).toContain('all x > 0 (now x = 12)');
    expect(cell('zh', 4)).toContain('所有 x > 0（目前 x = 0.06）');
    expect(cell('en', 4)).toContain('all x > 0 (now x = 0.06)');
    for (const lang of LANGS) expect(html(lang, 5, 4)).toContain('<div class="w-table-scroll"><table');
  });

  it('the chart note describes the lines that are drawn: 8 dashed ones, and a covered curve at 1 and 10 GHz', () => {
    for (const lang of LANGS) {
      const chart = (f: number): string => svgs(html(lang, f, 0.02))[1]!;
      expect(chart(5).match(/stroke-dasharray="6 4"/g)).toHaveLength(8);
      expect(chart(5).match(/<polyline/g)).toHaveLength(3);
      const curves = (f: number): string[] => [...chart(f).matchAll(/<polyline[^>]* points="([^"]*)"/g)].map((m) => m[1]!);
      expect(new Set(curves(5)).size).toBe(3);
      expect(curves(1)[2]).toBe(curves(1)[0]); // the blue curve is drawn last, over the 1 GHz one
      expect(curves(10)[2]).toBe(curves(10)[1]);
    }
    expect(T.zh.chartNote).toContain('兩條虛線曲線');
    expect(T.zh.chartNote).toContain('目前的 f 剛好是 1 GHz 或 10 GHz 時，藍線會蓋住對應的那一條。');
    expect(T.zh.chartNote).toContain('灰色垂直虛線');
    expect(T.zh.chartNote).toContain('紅色水平虛線');
    expect(T.en.chartNote).toContain('when the selected f is exactly 1 GHz or 10 GHz, the blue curve covers the matching one.');
    expect(T.en.chartNote).toContain('grey dashed vertical lines');
    expect(T.en.chartNote).toContain('red dashed horizontal line');
  });

  it('nothing crosses the name of the red line, over both sliders', () => {
    for (const f of [0.1, 0.2, 0.5, 1, 5, 50, 672, 1000, 1320, 2000, 4000, 5000])
      for (const tK of [0.001, 0.002, 0.003, 0.005, 0.02, 1, 11.8, 100, 250, 300]) {
        const svg = svgs(html('en', f, tK))[1]!;
        const name = /<text x="([\d.]+)" y="([\d.]+)" text-anchor="start"[^>]*>n̄ = 1</.exec(svg)!;
        const box = { x0: Number(name[1]), x1: Number(name[1]) + 38, y0: Number(name[2]) - 9, y1: Number(name[2]) + 1 };
        const inBox = (x: number, y: number): boolean => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
        for (const line of svg.matchAll(/<polyline[^>]* points="([^"]*)"/g)) for (const pt of line[1]!.split(' ')) { const [x, y] = pt.split(',').map(Number) as [number, number]; expect(inBox(x, y), `curve, f=${f} T=${tK}`).toBe(false); }
        const plate = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="13" fill="var\(--surface\)"/.exec(svg);
        if (plate) {
          const [x, y, w] = plate.slice(1).map(Number) as [number, number, number];
          expect(x < box.x1 && x + w > box.x0 && y < box.y1 && y + 13 > box.y0, `value, f=${f} T=${tK}`).toBe(false);
        }
      }
  });

  it('only the height of the plates is said to encode temperature', () => {
    expect(T.zh.caption).toContain('六塊板子的高度代表溫度（對數軸），樣品與外殼畫在哪個高度不代表它們的溫度。');
    expect(T.en.caption).toContain('the height of the six plates encodes temperature on a log axis, while the positions of the sample and the shields do not.');
    expect(STAGES).toHaveLength(6);
  });
});
