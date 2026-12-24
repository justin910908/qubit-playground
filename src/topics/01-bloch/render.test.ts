/** What the widget puts on screen for a given URL state (server-side render: no browser needed). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { render } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { decodeState, encodeState } from '../../platform/urlstate';
import type { Sampler } from '../../platform/ui/useSampler';
import { runJob } from '../../platform/worker/jobs';
import Widget, { BlochView, sampleLineText } from './Widget';
import { DEFAULTS, SHOT_OPTIONS, degToRad, measureProbs, sampleKey, sanitize, vecFromAngles } from './logic';
import presets from './presets';

type Lang = 'zh' | 'en';
const set = (): void => {};
const html = (lang: Lang, st: Partial<typeof DEFAULTS> = {}): string => render(h(BlochView, { lang, s: { ...DEFAULTS, ...st }, set }));
const text = (markup: string): string =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
/** A stand-in for the sampling worker in a given condition. */
const fakeSampler = (over: Partial<Sampler>): Sampler => ({ counts: null, busy: false, progress: 0, error: false, run: () => {}, clear: () => {}, ...over });
/** The widget as it looks after "Sample" was pressed in state `st` and the worker answered with `sampler`. */
const sampledHtml = (lang: Lang, st: Partial<typeof DEFAULTS>, sampler: Sampler, sampledIn: Partial<typeof DEFAULTS> = st): string =>
  render(h(BlochView, { lang, s: { ...DEFAULTS, ...st }, set, sampler, sampledFor: sampleKey(sanitize({ ...DEFAULTS, ...sampledIn })) }));
const shown = (lang: Lang, st: Partial<typeof DEFAULTS> = {}): string => text(html(lang, st));
const viaUrl = (state: Readonly<Record<string, string | number | boolean>>): typeof DEFAULTS => decodeState(`#${encodeState(state)}`, DEFAULTS);
const langs: Lang[] = ['zh', 'en'];

/** The slider with this label: where its handle sits (degrees) and the text printed next to it. */
const slider = (page: string, label: string): { value: number; shown: string } => {
  const part = page.split('<label class="w-slider">').find((piece) => piece.startsWith(`<span>${label}</span>`)) ?? '';
  const value = /<input[^>]*value="([^"]*)"/.exec(part)?.[1];
  const printed = /<output>([^<]*)<\/output>/.exec(part)?.[1];
  if (value === undefined || printed === undefined) throw new Error(`no slider labelled "${label}"`);
  return { value: Number(value), shown: printed };
};
/**
 * The error bars of the measurement chart as they are DRAWN: centre and half-length of each, in
 * probability units. The scale is read off the chart's own grid lines "0.00" and "1.00".
 */
const errorBars = (page: string): Array<{ centre: number; half: number }> => {
  const svg = page.split('<svg').find((piece) => /aria-label="[^"]*(?:in the [ZXY] basis|[ZXY] 基底的)/.test(piece)) ?? '';
  const grid = new Map<string, number>();
  for (const m of svg.matchAll(/<line[^>]*y1="([^"]+)"[^>]*stroke="var\(--grid\)"[^>]*><\/line><text[^>]*>([^<]+)<\/text>/g)) grid.set(m[2]!, Number(m[1]));
  const y0 = grid.get('0.00');
  const y1 = grid.get('1.00');
  if (y0 === undefined || y1 === undefined) throw new Error('measurement chart: grid lines 0.00 and 1.00 not found');
  const unit = y0 - y1;
  return [...svg.matchAll(/<line[^>]*y1="([^"]+)" y2="([^"]+)" stroke="var\(--ink\)" stroke-width="1\.5"/g)].map((m) => {
    const top = Number(m[1]);
    const bottom = Number(m[2]);
    return { centre: (y0 - (top + bottom) / 2) / unit, half: (bottom - top) / (2 * unit) };
  });
};

describe('topic 1 · widget rendering', () => {
  it('the default widget renders, with both probability displays labelled as exact', () => {
    const page = render(h(Widget, { lang: 'zh' }));
    expect(page).toContain('<canvas');
    expect(page).toContain('<svg');
    expect((page.match(/精確機率（Born rule）/g) ?? []).length).toBe(2); // measurement panel and amplitude panel
    const en = shown('en');
    expect((en.match(/Exact probability \(Born rule\)/g) ?? []).length).toBe(2);
    expect(en).toContain('P(0) = |c₀|² 1.0000');
    expect(en).toContain('P(1) = |c₁|² 0.0000');
    expect(en).toContain('r = (x, y, z) (0.000, 0.000, 1.000)');
    expect(en).not.toContain('Sampled'); // nothing is sampled until the button is pressed
  });

  it('on the equator stop of the θ slider the screen says 90.0° and exactly 0.5000', () => {
    for (const lang of langs) {
      const page = html(lang, { th: degToRad(90) });
      expect(page).toMatch(/<input[^>]*type="range"[^>]*min="0"[^>]*max="180"[^>]*step="0.5"[^>]*value="90"/);
      const t = text(page);
      expect(t).toContain('0.500π = 90.0°');
      expect(t).toContain('P(0) = |c₀|² 0.5000');
      expect(t).toContain('P(1) = |c₁|² 0.5000');
    }
    // the ends of the sliders are the poles and the full turn
    const south = shown('en', { th: degToRad(180), ph: degToRad(360), g: degToRad(360) });
    expect(south).toContain('1.000π = 180.0°');
    expect(south).toContain('2.000π = 360.0°');
    expect(south).toContain('P(0) = |c₀|² 0.0000');
    expect(south).toContain('P(1) = |c₁|² 1.0000');
  });

  it('every preset shows what its label says, in both languages', () => {
    for (const lang of langs) {
      const zero = shown(lang, viaUrl(presets[0]!.state));
      expect(zero).toContain('P(0) = |c₀|² 1.0000');

      const plus = html(lang, viaUrl(presets[1]!.state)); // |+⟩, measure Z
      expect(text(plus)).toContain('0.500π = 90.0°');
      expect(text(plus)).toContain('P(0) = |c₀|² 0.5000');
      expect(text(plus)).toContain('r = (x, y, z) (1.000, 0.000, 0.000)');
      expect(plus).toMatch(/aria-label="[^"]*\|0⟩ 0\.500, \|1⟩ 0\.500"/); // the measurement bars

      const minus = html(lang, viaUrl(presets[2]!.state)); // |−⟩, measure X
      expect(text(minus)).toContain('r = (x, y, z) (-1.000, 0.000, 0.000)');
      expect(text(minus)).toContain('1.000π = 180.0°'); // φ = π
      expect(minus).toMatch(/aria-label="[^"]*\|\+⟩ 0\.000, \|−⟩ 1\.000"/);
      expect(minus).toMatch(/<button[^>]*aria-pressed="true"[^>]*>X<\/button>/);

      const anti = html(lang, viaUrl(presets[3]!.state)); // orthogonal = antipodal
      expect(anti).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    }
  });

  it('charts and controls carry names for assistive technology, in the page language', () => {
    const zh = html('zh', { th: degToRad(90), ph: degToRad(45) });
    expect(zh).toContain('aria-label="Bloch 球：θ = 90.0°，φ = 45.0°"');
    expect(zh).toMatch(/aria-label="振幅的大小與相位: \|0⟩ 0\.707 ∠ 0°, \|1⟩ 0\.707 ∠ 45°"/);
    expect(zh).toMatch(/aria-label="Z 基底的精確機率: \|0⟩ 0\.500, \|1⟩ 0\.500"/);
    expect(zh).toMatch(/role="group"[^>]*aria-label="量測基底"/);
    expect(zh).toContain('aria-label="取樣次數"');
    const en = html('en', { th: degToRad(90), ph: degToRad(45), basis: 'y' });
    expect(en).toContain('aria-label="Bloch sphere: θ = 90.0°, φ = 45.0°"');
    expect(en).toMatch(/aria-label="Exact probabilities in the Y basis: \|\+i⟩ 0\.854, \|−i⟩ 0\.146"/);
    expect(en).toMatch(/role="group"[^>]*aria-label="Basis"/);
    expect(en).toContain('aria-label="Number of shots"');
  });

  it('shot counts are written as "100 shots" / 「100 次」, never with the letter N', () => {
    for (const lang of langs) {
      const page = html(lang);
      for (const n of SHOT_OPTIONS) expect(page).toContain(lang === 'zh' ? `>${n} 次</option>` : `>${n} shots</option>`);
      expect(page).toMatch(/<option[^>]*selected[^>]*value="100"|<option[^>]*value="100"[^>]*selected/);
      expect(text(page)).not.toMatch(/\bN\b/);
      expect(text(page)).not.toContain('σ');
    }
    expect(shown('zh')).not.toMatch(/Sampling|Sampled|Exact|exact|Measure|Basis|Sample|shots|rotate/); // no untranslated fragments
  });

  it('the line under the sampled bars: count / shots, exact probability, standard error in percentage points', () => {
    // Task 5 as the reader does it: preset "|+⟩, measure Z", default seed, 100 shots and then 10000
    const s = sanitize(viaUrl(presets[1]!.state));
    const probs = measureProbs(vecFromAngles(s.th, s.ph), s.basis);
    const k100 = runJob({ probs: [probs[0], probs[1]], shots: 100, seed: s.seed })[0]!;
    const k10000 = runJob({ probs: [probs[0], probs[1]], shots: 10000, seed: s.seed })[0]!;
    expect([k100, k10000]).toEqual([47, 5032]); // pinned: the same seed always gives the same counts
    expect(sampleLineText('en', '|0⟩', k100, 100, probs[0])).toBe('|0⟩: 47 / 100 = 47.00% (exact probability 50.00%, standard error 5.00 percentage points)');
    expect(sampleLineText('zh', '|0⟩', k100, 100, probs[0])).toBe('|0⟩：47 / 100 = 47.00%（精確機率 50.00%，標準誤差 5.00 個百分點）');
    expect(sampleLineText('en', '|0⟩', k10000, 10000, probs[0])).toBe('|0⟩: 5032 / 10000 = 50.32% (exact probability 50.00%, standard error 0.50 percentage points)');
    expect(sampleLineText('zh', '|0⟩', k10000, 10000, probs[0])).toBe('|0⟩：5032 / 10000 = 50.32%（精確機率 50.00%，標準誤差 0.50 個百分點）');
    expect(sampleLineText('en', '|+⟩', 10, 10, 1)).toBe('|+⟩: 10 / 10 = 100.00% (exact probability 100.00%, standard error 0.00 percentage points)');
  });

  it('sampled results are labelled as sampled, next to the exact values, and only for the state they were drawn from', () => {
    const st = viaUrl(presets[1]!.state); // |+⟩, measure Z, 100 shots, seed 1
    const s = sanitize(st);
    const probs = measureProbs(vecFromAngles(s.th, s.ph), s.basis);
    const counts = runJob({ probs: [probs[0], probs[1]], shots: s.shots, seed: s.seed });
    const done = fakeSampler({ counts: [counts], progress: 1 });

    const en = sampledHtml('en', st, done);
    expect(text(en)).toContain('Measurement Sampled (100 shots)');
    expect((text(en).match(/Exact probability \(Born rule\)/g) ?? []).length).toBe(1); // the amplitude panel stays exact
    expect(en).toMatch(/aria-label="Sampled frequencies in the Z basis: \|0⟩ 0\.470, \|1⟩ 0\.530"/);
    expect(text(en)).toContain('|0⟩: 47 / 100 = 47.00% (exact probability 50.00%, standard error 5.00 percentage points)');
    expect(text(en)).toContain('Dashed lines: exact probabilities; error bars: ±1 standard error.');
    expect(text(en)).toContain('Back to exact probabilities');
    expect(text(en)).toContain('P(0) = |c₀|² 0.5000'); // the exact readout is still there

    const zh = sampledHtml('zh', st, done);
    expect(text(zh)).toContain('量測 取樣結果（100 次）');
    expect(zh).toMatch(/aria-label="Z 基底的取樣頻率: \|0⟩ 0\.470, \|1⟩ 0\.530"/);
    expect(text(zh)).toContain('|0⟩：47 / 100 = 47.00%（精確機率 50.00%，標準誤差 5.00 個百分點）');
    expect(text(zh)).toContain('回到精確機率');

    // The same counts must NOT be shown once the state, basis, shot count or seed is different
    // (before the effect that clears them has run): the screen falls back to the exact values.
    for (const now of [{ ...st, th: degToRad(60) }, { ...st, ph: degToRad(10) }, { ...st, basis: 'x' }, { ...st, shots: 1000 }, { ...st, seed: 2 }]) {
      const stale = sampledHtml('en', now, done, st);
      expect(text(stale), JSON.stringify(now)).not.toContain('Sampled');
      expect(text(stale)).not.toContain('47 / ');
      expect((text(stale).match(/Exact probability \(Born rule\)/g) ?? []).length).toBe(2);
    }
    // γ does not change any probability: the samples stay
    expect(text(sampledHtml('en', { ...st, g: degToRad(45) }, done, st))).toContain('Sampled (100 shots)');
  });

  it('sampled bars print k/N exactly at every shot count, so the two labels add up to 1', () => {
    const base = viaUrl(presets[1]!.state); // |+⟩, measure Z
    const barLabels = (page: string): string[] => {
      const svg = page.split('<svg').find((piece) => /aria-label="(?:Sampled frequencies|Exact probabilities) in the/.test(piece)) ?? '';
      return [...svg.matchAll(/<text class="halo"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
    };
    const labelsFor = (shots: number, k: number, seed = 1): string[] =>
      barLabels(sampledHtml('en', { ...base, shots, seed }, fakeSampler({ counts: [[k, shots - k]], progress: 1 })));
    // seed 2 at 10000 shots really gives 4995: with 3 decimals the bars said 0.499 and 0.500
    expect(Array.from(runJob({ probs: [0.5, 0.5], shots: 10000, seed: 2 }))).toEqual([4995, 5005]);
    expect(labelsFor(10000, 4995, 2)).toEqual(['0.4995', '0.5005']);
    expect(labelsFor(100000, 49995)).toEqual(['0.49995', '0.50005']);
    expect(labelsFor(100, 47)).toEqual(['0.470', '0.530']);
    for (const shots of SHOT_OPTIONS)
      for (const k of [0, 1, Math.floor(shots / 3), shots / 2 - 1, shots]) {
        const [a, b] = labelsFor(shots, k).map(Number) as [number, number];
        expect(a * shots, `${k} of ${shots}`).toBeCloseTo(k, 6);
        expect(a + b).toBeCloseTo(1, 12);
      }
    expect(barLabels(html('en', { ...base, shots: 10000 }))).toEqual(['0.500', '0.500']); // exact values keep 3
  });

  it('the measurement panel comes directly after the sliders; both charts are drawn 300 units wide so their text is large', () => {
    for (const lang of langs) {
      const page = html(lang);
      const at = (piece: string): number => {
        expect(page, piece).toContain(piece);
        return page.indexOf(piece);
      };
      const order = lang === 'zh'
        ? ['γ（全域相位）', '<h3>量測 ', '<h3>兩個振幅', '<h3>閘＝旋轉']
        : ['γ (global phase)', '<h3>Measurement ', '<h3>The two amplitudes', '<h3>Gates are rotations'];
      const places = order.map(at);
      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect([...page.matchAll(/<svg viewBox="([^"]*)"/g)].map((m) => m[1])).toEqual(['0 0 300 125', '0 0 300 150']);
    }
  });

  it('a failed or running sampling job is shown as such, never as numbers', () => {
    const st = viaUrl(presets[1]!.state);
    const failed = sampledHtml('en', st, fakeSampler({ error: true }));
    expect(failed).toMatch(/<p[^>]*role="alert"[^>]*>Sampling failed/);
    expect(text(failed)).toContain('Sampling failed, so there is no result to show. Press "Sample" again.');
    expect(text(failed)).not.toContain('Sampled (');
    expect(sampledHtml('zh', st, fakeSampler({ error: true }))).toMatch(/<p[^>]*role="alert"[^>]*>取樣失敗/);
    const busy = sampledHtml('en', st, fakeSampler({ busy: true }));
    expect(busy).toMatch(/<button[^>]*disabled[^>]*>Sampling…<\/button>/);
    expect(text(busy)).not.toContain('Sampled (');
    expect(html('en')).not.toContain('role="alert"');
  });

  it('hand-edited URL values never reach the screen as NaN, ∞ or an out-of-range setting', () => {
    const wild: Array<Partial<typeof DEFAULTS>> = [
      { shots: 0 }, { shots: -5 }, { shots: 2.5 }, { shots: 1e9 }, { th: 10 }, { th: -3 }, { ph: -1 }, { ph: 99 }, { g: 1e9 }, { ang: 50 }, { ang: -50 },
      { basis: 'w' }, { seed: -3.7 }, { seed: 1e305 },
      { th: 9, ph: -1, g: 1e9, ang: -99, basis: 'w', shots: 1e12, seed: -3.7, anti: true },
    ];
    for (const lang of langs)
      for (const st of wild) {
        const page = html(lang, st);
        const t = text(page);
        expect(t, JSON.stringify(st)).not.toMatch(/NaN|Infinity|∞|undefined/);
        expect(page).toMatch(/<option[^>]*selected/); // the shot menu always shows one of its options
        expect(page).toMatch(/<button[^>]*aria-pressed="true"/); // and one basis tab is always active
      }
    expect(shown('en', { th: 10 })).toContain('1.000π = 180.0°'); // θ clamped to the south pole
    expect(shown('en', { ph: -Math.PI / 2 })).toContain('1.500π = 270.0°'); // −90° is 270°
    expect(html('en', { shots: 1e9 })).toMatch(/<option[^>]*selected[^>]*value="100"|<option[^>]*value="100"[^>]*selected/);
    expect(html('en', { seed: -3.7 })).toMatch(/<input[^>]*type="number"[^>]*value="0"/);
  });

  it('sampled results with a hand-edited shot count: badge, bars, count line and error bars all use the checked count', () => {
    // #shots=0, -5, 2.5, 1e9 are not in the menu, so the widget samples 100 times (the default):
    // 100 must then be the divisor and the number shown everywhere, never the value in the URL.
    const base = viaUrl(presets[1]!.state); // |+⟩, measure Z, seed 1
    for (const shots of [0, -5, 2.5, 1e9]) {
      const st = { ...base, shots };
      const s = sanitize(st);
      expect(s.shots, String(shots)).toBe(100);
      const probs = measureProbs(vecFromAngles(s.th, s.ph), s.basis);
      const counts = runJob({ probs: [probs[0], probs[1]], shots: s.shots, seed: s.seed }); // what "Sample" asks the worker for
      expect(Array.from(counts)).toEqual([47, 53]);
      const done = fakeSampler({ counts: [counts], progress: 1 });

      const en = sampledHtml('en', st, done);
      expect(text(en), String(shots)).toContain('Measurement Sampled (100 shots)');
      expect(en).toMatch(/aria-label="Sampled frequencies in the Z basis: \|0⟩ 0\.470, \|1⟩ 0\.530"/); // 47/100 and 53/100
      expect(text(en)).toContain('|0⟩: 47 / 100 = 47.00% (exact probability 50.00%, standard error 5.00 percentage points)');
      expect(en).toMatch(/<option[^>]*selected[^>]*value="100"|<option[^>]*value="100"[^>]*selected/);
      // drawn error bars: ±√(0.5·0.5/100) = ±0.05 around each sampled frequency
      const bars = errorBars(en);
      expect(bars.length).toBe(2);
      expect(bars[0]!.centre).toBeCloseTo(0.47, 9);
      expect(bars[1]!.centre).toBeCloseTo(0.53, 9);
      for (const bar of bars) expect(bar.half).toBeCloseTo(0.05, 9);

      const zh = sampledHtml('zh', st, done);
      expect(text(zh), String(shots)).toContain('量測 取樣結果（100 次）');
      expect(zh).toMatch(/aria-label="Z 基底的取樣頻率: \|0⟩ 0\.470, \|1⟩ 0\.530"/);
      expect(text(zh)).toContain('|0⟩：47 / 100 = 47.00%（精確機率 50.00%，標準誤差 5.00 個百分點）');
      for (const bar of errorBars(zh)) expect(bar.half).toBeCloseTo(0.05, 9);
    }

    // a count from the menu: the error bars shrink with it, ±√(0.25/10000) = ±0.005
    const st = { ...base, shots: 10000 };
    const s = sanitize(st);
    const probs = measureProbs(vecFromAngles(s.th, s.ph), s.basis);
    const counts = runJob({ probs: [probs[0], probs[1]], shots: s.shots, seed: s.seed });
    expect(Array.from(counts)).toEqual([5032, 4968]);
    const en = sampledHtml('en', st, fakeSampler({ counts: [counts], progress: 1 }));
    expect(text(en)).toContain('Measurement Sampled (10000 shots)');
    expect(text(en)).toContain('|0⟩: 5032 / 10000 = 50.32% (exact probability 50.00%, standard error 0.50 percentage points)');
    const bars = errorBars(en);
    expect(bars.length).toBe(2);
    expect(bars[0]!.centre).toBeCloseTo(0.5032, 9);
    expect(bars[1]!.centre).toBeCloseTo(0.4968, 9);
    for (const bar of bars) expect(bar.half).toBeCloseTo(0.005, 9);
    expect(errorBars(html('en', base))).toEqual([]); // exact values carry no error bars
  });

  it('hand-edited angles: the arrow, the readout, the probabilities and the sliders all show the clamped or wrapped value', () => {
    // θ = 10 rad is clamped to π (south pole): r = (0, 0, −1), P(1) = 1
    const south = html('en', { th: 10 });
    expect(text(south)).toContain('r = (x, y, z) (0.000, 0.000, -1.000)');
    expect(text(south)).toContain('P(0) = |c₀|² 0.0000');
    expect(text(south)).toContain('P(1) = |c₁|² 1.0000');
    expect(south).toMatch(/aria-label="Exact probabilities in the Z basis: \|0⟩ 0\.000, \|1⟩ 1\.000"/);
    expect(south).toContain('aria-label="Bloch sphere: θ = 180.0°, φ = 0.0°"');
    expect(slider(south, 'θ (polar angle)')).toEqual({ value: 180, shown: '1.000π = 180.0°' });
    // on a pole the X measurement is 50/50
    expect(html('en', { th: 10, basis: 'x' })).toMatch(/aria-label="Exact probabilities in the X basis: \|\+⟩ 0\.500, \|−⟩ 0\.500"/);
    expect(slider(html('zh', { th: 10 }), 'θ（極角）')).toEqual({ value: 180, shown: '1.000π = 180.0°' });
    expect(shown('zh', { th: 10 })).toContain('r = (x, y, z) (0.000, 0.000, -1.000)');

    // θ = −3 rad is clamped to 0 (north pole)
    const north = html('en', { th: -3 });
    expect(text(north)).toContain('r = (x, y, z) (0.000, 0.000, 1.000)');
    expect(north).toMatch(/aria-label="Exact probabilities in the Z basis: \|0⟩ 1\.000, \|1⟩ 0\.000"/);
    expect(slider(north, 'θ (polar angle)')).toEqual({ value: 0, shown: '0.000π = 0.0°' });

    // φ = 99 rad on the equator: 99 − 15·2π = 4.75222 rad = 272.28°, r = (cos, sin, 0) = (0.040, −0.999, 0)
    const phase = html('en', { th: Math.PI / 2, ph: 99 });
    expect(slider(phase, 'φ (relative phase)').shown).toBe('1.513π = 272.3°');
    expect(slider(phase, 'φ (relative phase)').value).toBeCloseTo(272.2822, 3);
    expect(text(phase)).toContain('relative phase φ 1.513π = 272.3°');
    expect(text(phase)).toContain('r = (x, y, z) (0.040, -0.999, 0.000)');

    // γ = 10⁹ rad: 10⁹/2π = 159154943.0919 turns, the fraction 0.0919 of a turn is 33.08°
    const turns = html('en', { g: 1e9 });
    expect(slider(turns, 'γ (global phase)').shown).toBe('0.184π = 33.1°');
    expect(slider(turns, 'γ (global phase)').value).toBeCloseTo(33.0823, 3);
    expect(turns).toMatch(/aria-label="Magnitude and phase of the amplitudes: \|0⟩ 1\.000 ∠ 33°, \|1⟩ 0"/);
    expect(slider(html('zh', { g: 1e9 }), 'γ（全域相位）').shown).toBe('0.184π = 33.1°');
    // γ = −1 rad is 2π − 1 = 5.28319 rad = 302.70°
    const back = html('en', { g: -1 });
    expect(slider(back, 'γ (global phase)').shown).toBe('1.682π = 302.7°');
    expect(slider(back, 'γ (global phase)').value).toBeCloseTo(302.7042, 3);
    // the other sliders are untouched by γ
    expect(slider(turns, 'θ (polar angle)')).toEqual({ value: 0, shown: '0.000π = 0.0°' });
    expect(slider(turns, 'φ (relative phase)')).toEqual({ value: 0, shown: '0.000π = 0.0°' });

    // α = ±50 rad is clamped to ±π, the ends of its slider
    expect(slider(html('en', { ang: 50 }), 'α (rotation angle)')).toEqual({ value: 180, shown: '1.000π = 180.0°' });
    expect(slider(html('en', { ang: -50 }), 'α (rotation angle)')).toEqual({ value: -180, shown: '-1.000π = -180.0°' });
    expect(slider(html('zh', { ang: 50 }), 'α（旋轉角）')).toEqual({ value: 180, shown: '1.000π = 180.0°' });
    expect(slider(html('en'), 'α (rotation angle)')).toEqual({ value: 90, shown: '0.500π = 90.0°' }); // the default, for comparison
  });

  it('the hint under the sphere says that an arrow on the far side cannot be grabbed (MODULE_GUIDE §3 rule 10)', () => {
    const zh = html('zh');
    const en = html('en');
    expect(zh).toContain('<p class="w-note" style="text-align:center">拖曳箭頭尖端：移動狀態　拖曳其他地方：旋轉視角（箭頭在球的背面時抓不到，先把球轉過來）</p>');
    expect(en).toContain(
      '<p class="w-note" style="text-align:center">Drag the arrow tip to move the state; drag elsewhere to rotate the view (an arrow on the far side cannot be grabbed: rotate the view first)</p>',
    );
    // the hint does not depend on the state (here |−⟩, measure X)
    expect(shown('zh', viaUrl(presets[2]!.state))).toContain('箭頭在球的背面時抓不到，先把球轉過來');
    expect(shown('en', viaUrl(presets[2]!.state))).toContain('an arrow on the far side cannot be grabbed: rotate the view first');
  });

  it('the page text quotes the widget controls by the names the widget shows', () => {
    const dir = import.meta.dirname;
    const zh = readFileSync(join(dir, 'zh.mdx'), 'utf8');
    const en = readFileSync(join(dir, 'en.mdx'), 'utf8');
    for (const label of ['顯示正交態（球的正對面）', '取樣']) {
      expect(zh).toContain(`「${label}」`);
      expect(shown('zh')).toContain(label);
    }
    for (const label of ['Show the orthogonal state (opposite point)', 'Sample']) {
      expect(en).toContain(`"${label}"`);
      expect(shown('en')).toContain(label);
    }
    // names that appear on the screen are introduced in the text
    for (const [lang, page] of [['zh', zh], ['en', en]] as const) {
      expect(shown(lang)).toContain('Born rule');
      const task1 = page.slice(page.indexOf('<Tasks>'), page.indexOf('<Expect>'));
      for (const name of ['Born rule', '|\\psi\\rangle', '⟂']) expect(task1, `${lang}: ${name}`).toContain(name);
    }
    // the gate buttons and basis tabs named in the tasks exist
    for (const lang of langs) {
      const page = html(lang);
      for (const gate of ['X', 'Y', 'Z', 'H', 'S', 'T']) expect(page).toContain(`>${gate}</button>`);
      for (const gate of ['Rx', 'Ry', 'Rz']) expect(text(page)).toContain(`${gate} (α)`.replace(' ', ''));
    }
    expect(shown('zh')).toContain('θ（極角）');
    expect(shown('zh')).toContain('γ（全域相位）');
    expect(shown('en')).toContain('γ (global phase)');
  });
});
