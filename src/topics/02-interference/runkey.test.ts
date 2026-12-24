/**
 * One press on "Sample" right after typing a new seed samples that seed.
 *
 * A tap delivers the change of the seed and the click within a few milliseconds, before Preact has run
 * the effects of the render in between. The effect that clears old samples must then not cancel the run
 * the click has just started. The widget is mounted for real, on a minimal stand-in for the DOM, and
 * the test decides when effects run.
 */
import { h, options, render } from 'preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sampler } from '../../platform/ui/useSampler';
import type { SampleJob } from '../../platform/worker/jobs';

const log: string[] = [];
const seeds: number[] = [];
const sampler: Sampler = {
  counts: null,
  busy: false,
  progress: 0,
  error: false,
  run: (jobs: SampleJob[]) => {
    log.push('run');
    seeds.push(jobs[0]!.seed);
  },
  clear: () => {
    log.push('clear');
  },
};
vi.mock('../../platform/ui/useSampler', async (original) => ({ ...(await original<typeof import('../../platform/ui/useSampler')>()), useSampler: () => sampler }));

/** Just enough of a DOM node for Preact to build and update a tree. */
class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  attributes: Array<{ name: string; value: string }> = [];
  listeners = new Map<string, (this: FakeNode, e: object) => void>();
  style: Record<string, unknown> = { setProperty: () => {} };
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  data = '';
  value: unknown = '';
  constructor(
    readonly nodeType: number,
    readonly localName: string,
  ) {}
  get ownerDocument(): object {
    return fakeDocument;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get text(): string {
    return this.data + this.childNodes.map((c) => c.text).join('');
  }
  insertBefore(node: FakeNode, before: FakeNode | null): FakeNode {
    node.remove();
    const at = before ? this.childNodes.indexOf(before) : -1;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node: FakeNode): FakeNode {
    return this.insertBefore(node, null);
  }
  removeChild(node: FakeNode): FakeNode {
    node.remove();
    return node;
  }
  remove(): void {
    const all = this.parentNode?.childNodes;
    if (all) all.splice(all.indexOf(this), 1);
    this.parentNode = null;
  }
  contains(node: FakeNode | null): boolean {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  setAttribute(name: string, value: string): void {
    this.removeAttribute(name);
    this.attributes.push({ name, value: String(value) });
  }
  removeAttribute(name: string): void {
    this.attributes = this.attributes.filter((a) => a.name !== name);
  }
  addEventListener(type: string, fn: (this: FakeNode, e: object) => void): void {
    this.listeners.set(type, fn);
  }
  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }
  getContext(): null {
    return null; // the canvas is not drawn
  }
  all(): FakeNode[] {
    return [this, ...this.childNodes.flatMap((c) => c.all())];
  }
  fire(type: string): void {
    const name = [...this.listeners.keys()].find((k) => k.toLowerCase() === type);
    if (name === undefined) throw new Error(`<${this.localName}> has no ${type} listener`);
    this.listeners.get(name)!.call(this, { type: name, target: this, currentTarget: this });
  }
}

const events = { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true };
const fakeDocument = {
  ...events,
  createElement: (name: string) => new FakeNode(1, name),
  createElementNS: (_ns: string, name: string) => new FakeNode(1, name),
  createTextNode: (data: unknown) => Object.assign(new FakeNode(3, '#text'), { data: String(data) }),
};

/** Effects waiting for the next frame; they run only when the test says so. */
let waiting: Array<() => void> = [];
const runEffects = (): void => {
  while (waiting.length > 0) waiting.splice(0).forEach((f) => f());
};
/** Let Preact render what changed, without running the effects. */
const rendered = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', { ...events, devicePixelRatio: 1 });
  vi.stubGlobal('location', { hash: '', pathname: '/', search: '' });
  vi.stubGlobal('history', { replaceState: () => {} });
  options.requestAnimationFrame = (f) => {
    waiting.push(f as () => void);
  };
  log.length = 0;
  seeds.length = 0;
  waiting = [];
});

describe('topic 2 · "Sample" right after a change', () => {
  it('the run is not cancelled by the effect that clears the old samples; a later change still clears', async () => {
    const { default: Widget } = await import('./Widget');
    const page = new FakeNode(1, 'div');
    render(h(Widget, { lang: 'en' }), page as unknown as Element);
    runEffects();
    await rendered();
    runEffects();
    const seedField = (): FakeNode => page.all().find((e) => e.localName === 'input' && [e.attributes.find((a) => a.name === 'type')?.value, (e as { type?: unknown }).type].includes('number'))!;
    const button = (): FakeNode => page.all().find((e) => e.localName === 'button' && e.text.startsWith('Sample'))!;
    const typeSeed = async (seed: string): Promise<void> => {
      seedField().value = seed;
      seedField().fire('input');
      await rendered();
    };

    await typeSeed('7');
    log.length = 0;
    button().fire('click'); // the effects of the last render have not run yet
    await rendered();
    runEffects();
    expect(seeds).toEqual([7 * 1009]); // the seed that was typed
    expect(log.at(-1)).toBe('run');

    log.length = 0;
    await typeSeed('8');
    runEffects();
    expect(log).toEqual(['clear']);
    render(null, page as unknown as Element);
  });
});
