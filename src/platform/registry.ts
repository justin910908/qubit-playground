/**
 * Topic discovery. A topic is a folder under src/topics/ with meta.ts, presets.ts, zh.mdx, en.mdx
 * and a widget. Nothing here needs editing when a topic is added (see MODULE_GUIDE.md).
 */
import type { MDXInstance } from 'astro';
import type { L10n, Lang } from './i18n';

export interface TopicMeta {
  /** URL slug; must equal the folder name without its numeric prefix. */
  readonly id: string;
  /** Position in the topic list. */
  readonly order: number;
  readonly level: 'basic' | 'advanced';
  readonly title: L10n;
  readonly summary: L10n;
  /** True when the widget is a stepper that listens to ← → R. */
  readonly stepper?: boolean;
}

export interface Preset {
  readonly label: L10n;
  /** Widget state, encoded into the URL hash (same keys the widget passes to useUrlState). */
  readonly state: Readonly<Record<string, string | number | boolean>>;
}

const metas = import.meta.glob<{ default: TopicMeta }>('../topics/*/meta.ts', { eager: true });
const presets = import.meta.glob<{ default: readonly Preset[] }>('../topics/*/presets.ts', { eager: true });
const contents = import.meta.glob<MDXInstance<Record<string, unknown>>>('../topics/*/{zh,en}.mdx');

function folderOf(path: string): string {
  return path.split('/').at(-2)!;
}

export interface Topic {
  readonly meta: TopicMeta;
  readonly folder: string;
  readonly presets: readonly Preset[];
  load(lang: Lang): Promise<MDXInstance<Record<string, unknown>>>;
}

export const topics: readonly Topic[] = Object.entries(metas)
  .map(([path, mod]) => {
    const folder = folderOf(path);
    const presetMod = Object.entries(presets).find(([p]) => folderOf(p) === folder)?.[1];
    return {
      meta: mod.default,
      folder,
      presets: presetMod?.default ?? [],
      load: (lang: Lang) => {
        const loader = Object.entries(contents).find(([p]) => folderOf(p) === folder && p.endsWith(`/${lang}.mdx`))?.[1];
        if (!loader) throw new Error(`Topic ${folder} is missing ${lang}.mdx`);
        return loader();
      },
    };
  })
  .sort((a, b) => a.meta.order - b.meta.order);
