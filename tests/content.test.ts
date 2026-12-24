/**
 * Platform-level checks that every topic folder follows the fixed page structure and house rules.
 * Topics are discovered from the file system; adding a topic needs no change here.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Preset } from '../src/platform/registry';
import { decodeState, encodeState } from '../src/platform/urlstate';

const root = join(import.meta.dirname, '..', 'src', 'topics');
const folders = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const ORDER = ['<Goal>', '<Predict>', '<Interactive', '<Tasks>', '<Analogy>', '<Misconceptions>', '<SelfCheck>', '<MathDetails>', '<References>'];
const count = (text: string, re: RegExp): number => (text.match(re) ?? []).length;

/**
 * Keys of the widget's URL-state defaults: the top-level keys of the object literal in
 * `const DEFAULTS = { … }`. Returns null when the text has no such declaration.
 */
function defaultKeysIn(text: string): string[] | null {
  const start = /\bconst DEFAULTS(?:\s*:[^=]+)?\s*=\s*\{/.exec(text);
  if (!start) return null;
  const keys: string[] = [];
  let depth = 0;
  for (let i = start.index + start[0].length - 1; i < text.length; i++) {
    const c = text[i]!;
    if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    if (depth === 0) break;
    if (depth !== 1 || (c !== '{' && c !== ',')) continue;
    const key = /^\s*(?:(['"])([^'"]+)\1|([A-Za-z_$][\w$]*))\s*:/.exec(text.slice(i + 1));
    if (key) keys.push(key[2] ?? key[3]!);
  }
  return keys;
}

/** The same, looked for in a topic's own .ts / .tsx files (tests excluded). */
function defaultKeys(dir: string): string[] | null {
  for (const f of readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !name.endsWith('.test.ts')).sort()) {
    const keys = defaultKeysIn(readFileSync(join(dir, f), 'utf8'));
    if (keys) return keys;
  }
  return null;
}

describe('the DEFAULTS reader used by the preset check', () => {
  it('finds the top-level keys only', () => {
    expect(defaultKeysIn("const DEFAULTS = { th: 0, ph: 0, basis: 'z' as string, anti: false };")).toEqual(['th', 'ph', 'basis', 'anti']);
    expect(defaultKeysIn('export const DEFAULTS = {\n  a: Math.max(1, 2),\n  b: [1, 2].length,\n  "c-d": { x: 1 }.x,\n};\nconst other = { z: 1 };')).toEqual(['a', 'b', 'c-d']);
    expect(defaultKeysIn('const DEFAULTS: Record<string, number> = { n: 3 };')).toEqual(['n']);
    expect(defaultKeysIn('const defaults = { n: 3 };')).toBeNull();
  });
});

describe('topic folders', () => {
  it('there is at least one topic', () => expect(folders.length).toBeGreaterThan(0));

  for (const folder of folders) {
    describe(folder, () => {
      const dir = join(root, folder);
      it('has the required files', () => {
        for (const f of ['meta.ts', 'presets.ts', 'zh.mdx', 'en.mdx', 'Widget.tsx']) expect(existsSync(join(dir, f)), f).toBe(true);
        expect(readdirSync(dir).some((f) => f.endsWith('.test.ts')), 'a *.test.ts file').toBe(true);
      });
      it('folder name is NN-<id> and matches meta.id', () => {
        const meta = readFileSync(join(dir, 'meta.ts'), 'utf8');
        const id = /id:\s*'([a-z0-9-]+)'/.exec(meta)?.[1];
        expect(folder).toMatch(/^\d\d-[a-z0-9-]+$/);
        expect(folder.slice(3)).toBe(id);
      });

      for (const lang of ['zh', 'en'] as const) {
        const file = join(dir, `${lang}.mdx`);
        if (!existsSync(file)) continue;
        const text = readFileSync(file, 'utf8');
        it(`${lang}.mdx has the nine sections in order`, () => {
          let pos = -1;
          for (const tag of ORDER) {
            const next = text.indexOf(tag, pos + 1);
            expect(next, `${tag} missing or out of order`).toBeGreaterThan(pos);
            pos = next;
          }
        });
        it(`${lang}.mdx: 3–5 tasks each with an <Expect>, ≥1 myth, exactly 3 questions with answers, a <Limit>`, () => {
          const tasks = count(text, /<Task>/g);
          expect(tasks).toBeGreaterThanOrEqual(3);
          expect(tasks).toBeLessThanOrEqual(5);
          expect(count(text, /<Expect>/g)).toBe(tasks);
          expect(count(text, /<Myth /g)).toBeGreaterThanOrEqual(1);
          expect(count(text, /<Q>/g)).toBe(3);
          expect(count(text, /<A>/g)).toBe(3);
          expect(count(text, /<Limit>/g)).toBeGreaterThanOrEqual(1);
          expect(text).toContain('slot="answer"');
        });
        it(`${lang}.mdx hydrates the widget in the right language and cites N&C plus a DOI`, () => {
          expect(text).toMatch(new RegExp(`<Widget client:(load|visible|idle) lang="${lang}"`));
          expect(text).toMatch(/Nielsen/);
          expect(text).toMatch(/§\d/);
          expect(text).toMatch(/https:\/\/doi\.org\/10\./);
        });
        it(`${lang}.mdx follows the wording rules`, () => {
          // "ECC" on this site means Error Correction Code only; never elliptic curves.
          expect(text).not.toMatch(/(橢圓曲線|elliptic[- ]curve)[^。.\n]{0,40}\bECC\b/i);
          expect(text).not.toMatch(/\bECC\b[^。.\n]{0,40}(橢圓曲線|elliptic[- ]curve)/i);
          // No external assets.
          expect(text).not.toMatch(/<(img|script|iframe)[^>]+src=["']https?:/);
        });
      }

      it('every preset sets only keys of the widget\'s URL state, with plain values', async () => {
        const keys = defaultKeys(dir);
        expect(keys, 'a module-level `const DEFAULTS = { … }` passed to useUrlState').not.toBeNull();
        expect(keys!.length).toBeGreaterThan(0);
        const presets = ((await import(join(dir, 'presets.ts'))) as { default: readonly Preset[] }).default;
        for (const p of presets) {
          expect(p.label.zh.trim().length, 'preset label (zh)').toBeGreaterThan(0);
          expect(p.label.en.trim().length, 'preset label (en)').toBeGreaterThan(0);
          for (const [k, v] of Object.entries(p.state)) {
            // A key the widget does not know is dropped by decodeState: the preset would silently do less than it says.
            expect(keys, `preset "${p.label.en}" sets "${k}", which is not in DEFAULTS`).toContain(k);
            expect(['number', 'string', 'boolean']).toContain(typeof v);
            if (typeof v === 'number') expect(Number.isFinite(v), `preset "${p.label.en}": ${k}`).toBe(true);
          }
        }
      });

      it('zh and en have the same number of tasks and myths', () => {
        const zh = readFileSync(join(dir, 'zh.mdx'), 'utf8');
        const en = readFileSync(join(dir, 'en.mdx'), 'utf8');
        expect(count(zh, /<Task>/g)).toBe(count(en, /<Task>/g));
        expect(count(zh, /<Myth /g)).toBe(count(en, /<Myth /g));
      });
    });
  }
});

describe('URL state', () => {
  const defaults = { a: 1.5, mode: 'x', on: false };
  it('round-trips and omits defaults', () => {
    expect(encodeState({ a: 1.5, mode: 'x', on: false }, defaults)).toBe('');
    const hash = encodeState({ a: Math.PI, mode: 'y', on: true }, defaults);
    // non-integers are written with 10 significant digits (details in tests/platform.test.ts)
    expect(hash).toBe('a=3.141592654&mode=y&on=1');
    const back = decodeState(`#${hash}`, defaults);
    expect(Math.abs(back.a - Math.PI)).toBeLessThan(5e-10);
    expect(back.mode).toBe('y');
    expect(back.on).toBe(true);
  });
  it('writes integers exactly, so a copied link keeps its seed', () => {
    const d = { seed: 1, a: 1.5 };
    expect(encodeState({ seed: 12345678, a: 1.5 }, d)).toBe('seed=12345678');
    expect(decodeState('#seed=12345678', d).seed).toBe(12345678);
  });
  it('ignores unknown keys and bad numbers', () => {
    expect(decodeState('#zzz=1&a=abc&mode=q', defaults)).toEqual({ a: 1.5, mode: 'q', on: false });
  });
});
