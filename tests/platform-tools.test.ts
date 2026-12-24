/**
 * Build tools: the offline service worker (tools/sw-lib.mjs), the "nothing is loaded from another
 * origin" scan (tools/offline-lib.mjs) and the page verdicts of the smoke test (tools/smoke-lib.mjs).
 * The generated worker is RUN here against a fake cache and a fake network, so its behaviour
 * (pages network-first, assets cache-first, offline for every page) is tested without a browser.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRIPT_URL_HOSTS, checkCss, checkFile, checkHtml, checkJs, checkServiceWorker } from '../tools/offline-lib.mjs';
import { OVERFLOW_PROBE, PAGE_PROBE, foreignRequest, pageProblems } from '../tools/smoke-lib.mjs';
import { SW_BANNER, isPrecached, precacheList, precacheUrl, swSource } from '../tools/sw-lib.mjs';

const root = join(import.meta.dirname, '..');
const read = (rel: string): string => readFileSync(join(root, rel), 'utf8');

const ORIGIN = 'https://example.test';
const SCOPE = `${ORIGIN}/qubit-playground/`;
/** A small build: pages (as directory indexes), hashed assets, and files that must stay out. */
const BUILT = [
  '.nojekyll',
  '404.html',
  '_astro/Widget.B1x2.js',
  '_astro/index.C9d8.css',
  '_astro/KaTeX_Main-Regular.a1b2.woff2',
  '_astro/KaTeX_Main-Regular.a1b2.woff',
  '_astro/KaTeX_Main-Regular.a1b2.ttf',
  'about/index.html',
  'en/index.html',
  'en/topics/bloch/index.html',
  'favicon.svg',
  'index.html',
  'sw.js',
  'topics/bloch/index.html',
  'topics/shor/index.html',
];
const URLS: string[] = precacheList(BUILT);

describe('precache list', () => {
  it('leaves out the worker itself, dotfiles and the .ttf / .woff font copies', () => {
    expect(isPrecached('sw.js')).toBe(false);
    expect(isPrecached('.nojekyll')).toBe(false);
    expect(isPrecached('a/.well-known/x.txt')).toBe(false);
    expect(isPrecached('.git/config')).toBe(false);
    expect(isPrecached('_astro/f.ttf')).toBe(false);
    expect(isPrecached('_astro/f.woff')).toBe(false);
    expect(isPrecached('_astro/f.woff2')).toBe(true);
    expect(isPrecached('topics/sw.js')).toBe(true); // only the worker at the root is special
    expect(isPrecached('index.html')).toBe(true);
    expect(isPrecached('_astro/Widget.B1x2.js')).toBe(true);
  });

  it('addresses a directory index by its directory, and nothing else', () => {
    expect(precacheUrl('index.html')).toBe('');
    expect(precacheUrl('topics/bloch/index.html')).toBe('topics/bloch/');
    expect(precacheUrl('404.html')).toBe('404.html');
    expect(precacheUrl('topics/myindex.html')).toBe('topics/myindex.html');
    expect(precacheUrl('_astro/index.C9d8.css')).toBe('_astro/index.C9d8.css');
  });

  it('is sorted, without duplicates, and contains every page', () => {
    expect(URLS).toEqual([
      '',
      '404.html',
      '_astro/KaTeX_Main-Regular.a1b2.woff2',
      '_astro/Widget.B1x2.js',
      '_astro/index.C9d8.css',
      'about/',
      'en/',
      'en/topics/bloch/',
      'favicon.svg',
      'topics/bloch/',
      'topics/shor/',
    ]);
    expect(precacheList(['a.js', 'a.js', 'index.html'])).toEqual(['', 'a.js']);
    expect(URLS.some((u) => u.split('/').some((part) => part.startsWith('.')))).toBe(false);
  });
});

/* ── a fake browser for the worker ── */

interface FakeResponse {
  ok: boolean;
  status: number;
  body: string;
  /** Value of the response's Vary header, if the server sent one. */
  vary?: string;
}
const res = (body: string, status = 200): FakeResponse => ({ ok: status >= 200 && status < 300, status, body });
const urlOf = (key: unknown): string => (typeof key === 'string' ? key : key instanceof URL ? key.href : (key as { url: string }).url);
/** Value of a request header; a URL or string key has none (like the worker's own precache requests). */
const headerOf = (key: unknown, name: string): string | undefined =>
  typeof key === 'object' && key !== null && !(key instanceof URL) ? (key as { headers?: Record<string, string> }).headers?.[name] : undefined;
const noSearch = (u: string): string => u.split(/[?#]/)[0]!;

class FakeCaches {
  readonly stores = new Map<string, Map<string, FakeResponse>>();
  constructor(private readonly net: (url: string) => Promise<FakeResponse>) {}
  open(name: string): Promise<unknown> {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    const store = this.stores.get(name)!;
    return Promise.resolve({
      // Like the real addAll: all or nothing, and a non-2xx answer is a failure.
      addAll: async (requests: unknown[]): Promise<void> => {
        const got = await Promise.all(
          requests.map(async (r) => {
            const response = await this.net(urlOf(r));
            if (!response.ok) throw new TypeError(`addAll: ${urlOf(r)} answered ${response.status}`);
            return [urlOf(r), response] as const;
          }),
        );
        for (const [u, response] of got) store.set(u, response);
      },
      // Like the real match: same URL (optionally without the query), and - unless ignoreVary -
      // the same value for every request header the stored response names in Vary. The stored
      // request is the worker's own precache request, which carries no such header.
      match: (key: unknown, opts?: { ignoreSearch?: boolean; ignoreVary?: boolean }): Promise<FakeResponse | undefined> => {
        const u = urlOf(key);
        const hit = store.get(u) ?? (opts?.ignoreSearch ? store.get(noSearch(u)) : undefined);
        if (hit?.vary && !opts?.ignoreVary && hit.vary.split(',').some((h) => headerOf(key, h.trim().toLowerCase()) !== undefined)) return Promise.resolve(undefined);
        return Promise.resolve(hit);
      },
    });
  }
  keys(): Promise<string[]> {
    return Promise.resolve([...this.stores.keys()]);
  }
  delete(name: string): Promise<boolean> {
    return Promise.resolve(this.stores.delete(name));
  }
}

interface Browser {
  caches: FakeCaches;
  /** URLs asked from the network, in order. */
  asked: string[];
  /** What the network does: 'online' serves `site`, 'offline' rejects, 'hang' never answers. */
  net: { mode: 'online' | 'offline' | 'hang'; site: Map<string, FakeResponse> };
  install(): Promise<void>;
  activate(): Promise<void>;
  /** Dispatch a fetch event; resolves to the response, or null when the worker left the request alone. */
  request(url: string, opts?: { navigate?: boolean; method?: string; headers?: Record<string, string> }): Promise<FakeResponse | null>;
  skipped: number;
  claimed: number;
  unregistered: number;
  navigated: string[];
}

function boot(source: string, scope = SCOPE, existing?: FakeCaches): Browser {
  const net: Browser['net'] = { mode: 'online', site: new Map() };
  const asked: string[] = [];
  const network = (url: string): Promise<FakeResponse> => {
    asked.push(url);
    if (net.mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (net.mode === 'hang') return new Promise(() => {});
    return Promise.resolve(net.site.get(noSearch(url)) ?? res('not found', 404));
  };
  const caches = existing ?? new FakeCaches(network);
  const listeners = new Map<string, (event: unknown) => void>();
  const browser: Browser = {
    caches,
    asked,
    net,
    skipped: 0,
    claimed: 0,
    unregistered: 0,
    navigated: [],
    install: () => run('install'),
    activate: () => run('activate'),
    request: async (url, opts = {}) => {
      let answer: Promise<FakeResponse> | null = null;
      listeners.get('fetch')?.({
        request: { url, method: opts.method ?? 'GET', mode: opts.navigate ? 'navigate' : 'no-cors', headers: opts.headers ?? {} },
        respondWith: (p: Promise<FakeResponse>) => {
          answer = Promise.resolve(p);
        },
      });
      return answer;
    },
  };
  const run = async (type: string): Promise<void> => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
  };
  const self = {
    registration: { scope, unregister: () => Promise.resolve(Boolean(++browser.unregistered)) },
    location: { origin: new URL(scope).origin },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: () => Promise.resolve(void browser.skipped++),
    clients: {
      claim: () => Promise.resolve(void browser.claimed++),
      matchAll: () => Promise.resolve([{ url: `${scope}topics/bloch/`, navigate: (u: string) => Promise.resolve(void browser.navigated.push(u)) }]),
    },
  };
  // The generated worker is plain script text; running it is the point of the test.
  new Function('self', 'caches', 'fetch', source)(self, caches, (request: unknown) => network(urlOf(request)));
  return browser;
}

/** The site as the server holds it for a build (every precached URL answers with its own text). */
function serve(browser: Browser, urls: readonly string[], tag: string, scope = SCOPE): void {
  browser.net.site.clear();
  for (const u of urls) browser.net.site.set(new URL(u, scope).href, res(`${tag}:${u}`));
}

describe('generated service worker', () => {
  const source = swSource('1111111111111111', URLS);
  const cacheName = 'qubit-playground:/qubit-playground/:1111111111111111';

  it('is plain ASCII script text that starts with the banner and lists the files on one line', () => {
    expect(source.startsWith(SW_BANNER)).toBe(true);
    expect([...source].every((c) => c.charCodeAt(0) < 128)).toBe(true);
    expect(source).toContain(`const FILES = ${JSON.stringify(URLS)};`);
    expect(checkServiceWorker(source, BUILT)).toEqual([]);
  });

  it('install precaches every listed URL under the scope, then takes over', async () => {
    const b = boot(source);
    serve(b, URLS, 'v1');
    await b.install();
    expect(b.skipped).toBe(1);
    const store = b.caches.stores.get(cacheName)!;
    expect([...store.keys()].sort()).toEqual(URLS.map((u) => new URL(u, SCOPE).href).sort());
    expect(store.get(SCOPE)!.body).toBe('v1:');
    expect(store.get(`${SCOPE}topics/bloch/`)!.body).toBe('v1:topics/bloch/');
  });

  it('install is all-or-nothing: one URL the host does not serve and there is no offline copy at all', async () => {
    // This is why a dotfile must never be in the list (a host may refuse to serve it).
    const withDotfile = swSource('2222222222222222', [...URLS, '.nojekyll']);
    const b = boot(withDotfile);
    serve(b, URLS, 'v1'); // the server has everything except the dotfile
    await expect(b.install()).rejects.toThrow(/\.nojekyll/);
    expect(b.skipped).toBe(0);
    expect(b.caches.stores.get('qubit-playground:/qubit-playground/:2222222222222222')?.size ?? 0).toBe(0);
  });

  it('activate removes older caches of THIS copy only (and the pre-scope legacy name)', async () => {
    const b = boot(source);
    serve(b, URLS, 'v1');
    for (const name of [
      'qubit-playground:/qubit-playground/:0000000000000000', // older version, same copy
      'qubit-playground-0123456789abcdef', // name used before caches carried the scope
      'qubit-playground:/qubit-playground-staging/:0000000000000000', // another copy on the same origin
      'qubit-playground:/other/:1111111111111111',
      'something-else',
    ])
      await b.caches.open(name);
    await b.install();
    await b.activate();
    expect(b.claimed).toBe(1);
    expect([...b.caches.stores.keys()].sort()).toEqual(
      [cacheName, 'qubit-playground:/other/:1111111111111111', 'qubit-playground:/qubit-playground-staging/:0000000000000000', 'something-else'].sort(),
    );
  });

  it('two copies on one origin keep separate caches', async () => {
    const a = boot(source);
    serve(a, URLS, 'main');
    await a.install();
    const stagingScope = `${ORIGIN}/qubit-playground-staging/`;
    const b = boot(swSource('3333333333333333', URLS), stagingScope, a.caches);
    serve(a, URLS, 'staging', stagingScope);
    await b.install();
    await b.activate();
    await a.activate();
    expect([...a.caches.stores.keys()].sort()).toEqual([cacheName, 'qubit-playground:/qubit-playground-staging/:3333333333333333'].sort());
  });

  describe('pages (navigations)', () => {
    it('online: the network answer wins over the cached copy (a corrected page shows on the first reload)', async () => {
      const b = boot(source);
      serve(b, URLS, 'old');
      await b.install();
      serve(b, URLS, 'corrected'); // a deploy
      const page = await b.request(`${SCOPE}topics/bloch/`, { navigate: true });
      expect(page!.body).toBe('corrected:topics/bloch/');
      const home = await b.request(SCOPE, { navigate: true });
      expect(home!.body).toBe('corrected:');
    });

    it('offline: every precached page is served, also without the trailing slash, as index.html, and with a query', async () => {
      const b = boot(source);
      serve(b, URLS, 'v1');
      await b.install();
      await b.activate();
      b.net.mode = 'offline';
      const pages = URLS.filter((u) => u === '' || u.endsWith('/'));
      expect(pages.length).toBe(6);
      for (const u of pages) {
        const dir = new URL(u, SCOPE).href;
        const variants = [dir, `${dir}index.html`, `${dir}?utm=1`, ...(u === '' ? [] : [dir.replace(/\/$/, ''), `${dir.replace(/\/$/, '')}?x=1`])];
        for (const v of variants) {
          const page = await b.request(v, { navigate: true });
          expect(page, v).not.toBeNull();
          expect(page!.body, v).toBe(`v1:${u}`);
        }
      }
      expect((await b.request(`${SCOPE}404.html`, { navigate: true }))!.body).toBe('v1:404.html');
    });

    it('offline, unknown page: the cached "not found" page', async () => {
      const b = boot(source);
      serve(b, URLS, 'v1');
      await b.install();
      b.net.mode = 'offline';
      expect((await b.request(`${SCOPE}topics/nope/`, { navigate: true }))!.body).toBe('v1:404.html');
      expect((await b.request(`${SCOPE}nope.html`, { navigate: true }))!.body).toBe('v1:404.html');
    });

    it('offline with nothing cached: the failure is passed on, not hidden', async () => {
      const b = boot(source);
      b.net.mode = 'offline';
      await expect(b.request(`${SCOPE}topics/bloch/`, { navigate: true })).rejects.toThrow(/Failed to fetch/);
    });

    it('server answers: 404 and redirects are passed on, a 5xx falls back to the cached page', async () => {
      const b = boot(source);
      serve(b, URLS, 'v1');
      await b.install();
      b.net.site.delete(`${SCOPE}topics/shor/`); // the page was removed by a deploy
      expect((await b.request(`${SCOPE}topics/shor/`, { navigate: true }))!.status).toBe(404);
      b.net.site.set(`${SCOPE}topics/bloch`, { ok: false, status: 0, body: 'opaque redirect' });
      expect((await b.request(`${SCOPE}topics/bloch`, { navigate: true }))!.body).toBe('opaque redirect');
      b.net.site.set(`${SCOPE}about/`, res('bad gateway', 502));
      expect((await b.request(`${SCOPE}about/`, { navigate: true }))!.body).toBe('v1:about/');
      // a 5xx for a page that is not cached is what the reader gets
      b.net.site.set(`${SCOPE}new/`, res('bad gateway', 502));
      expect((await b.request(`${SCOPE}new/`, { navigate: true }))!.status).toBe(502);
    });

    describe('slow network', () => {
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      it('after 3 s without an answer the cached page is shown', async () => {
        const b = boot(source);
        serve(b, URLS, 'v1');
        await b.install();
        b.net.mode = 'hang';
        let page: FakeResponse | null | undefined;
        void b.request(`${SCOPE}topics/bloch/`, { navigate: true }).then((r) => (page = r));
        await vi.advanceTimersByTimeAsync(2900);
        expect(page).toBeUndefined();
        await vi.advanceTimersByTimeAsync(200);
        expect(page!.body).toBe('v1:topics/bloch/');
      });
    });
  });

  describe('assets', () => {
    it('are served from the cache without asking the network', async () => {
      const b = boot(source);
      serve(b, URLS, 'v1');
      await b.install();
      b.asked.length = 0;
      expect((await b.request(`${SCOPE}_astro/Widget.B1x2.js`))!.body).toBe('v1:_astro/Widget.B1x2.js');
      expect((await b.request(`${SCOPE}favicon.svg?v=2`))!.body).toBe('v1:favicon.svg');
      expect(b.asked).toEqual([]);
      b.net.mode = 'offline';
      expect((await b.request(`${SCOPE}_astro/index.C9d8.css`))!.body).toBe('v1:_astro/index.C9d8.css');
    });

    it('a server that sends "Vary: Origin" does not break offline scripts and fonts', async () => {
      // Module scripts and fonts are requested with an Origin header; the precached copies were not.
      const b = boot(source);
      serve(b, URLS, 'v1');
      for (const response of b.net.site.values()) response.vary = 'Origin';
      await b.install();
      b.net.mode = 'offline';
      const origin = { origin: ORIGIN };
      expect((await b.request(`${SCOPE}_astro/Widget.B1x2.js`, { headers: origin }))!.body).toBe('v1:_astro/Widget.B1x2.js');
      expect((await b.request(`${SCOPE}_astro/Widget.B1x2.js?astro-retry=1`, { headers: origin }))!.body).toBe('v1:_astro/Widget.B1x2.js');
      expect((await b.request(`${SCOPE}_astro/KaTeX_Main-Regular.a1b2.woff2`, { headers: origin }))!.body).toBe('v1:_astro/KaTeX_Main-Regular.a1b2.woff2');
      expect((await b.request(`${SCOPE}topics/bloch/`, { navigate: true, headers: origin }))!.body).toBe('v1:topics/bloch/');
    });

    it('that are not in the offline copy come from the network', async () => {
      const b = boot(source);
      serve(b, URLS, 'v1');
      await b.install();
      b.net.site.set(`${SCOPE}_astro/KaTeX_Main-Regular.a1b2.ttf`, res('font'));
      b.net.site.set(`${SCOPE}_astro/Widget.NEW.js`, res('new chunk'));
      expect((await b.request(`${SCOPE}_astro/KaTeX_Main-Regular.a1b2.ttf`))!.body).toBe('font');
      // a page from a newer deploy asks for a chunk the old cache does not have
      expect((await b.request(`${SCOPE}_astro/Widget.NEW.js`))!.body).toBe('new chunk');
    });
  });

  it('leaves alone: other origins, paths outside the scope, and anything that is not a GET', async () => {
    const b = boot(source);
    serve(b, URLS, 'v1');
    await b.install();
    expect(await b.request('https://doi.org/10.1000/x', { navigate: true })).toBeNull();
    expect(await b.request(`${ORIGIN}/another-site/`, { navigate: true })).toBeNull();
    expect(await b.request(`${ORIGIN}/qubit-playground-staging/`, { navigate: true })).toBeNull();
    expect(await b.request(`${SCOPE}topics/bloch/`, { method: 'POST' })).toBeNull();
  });
});

describe('development placeholder public/sw.js', () => {
  const placeholder = read('public/sw.js');

  it('cannot be mistaken for the generated worker, and never answers a request', () => {
    expect(placeholder.startsWith(SW_BANNER)).toBe(false);
    expect(checkServiceWorker(placeholder, BUILT)).toEqual([expect.stringMatching(/not the generated offline worker/)]);
    expect(placeholder).not.toMatch(/addEventListener\(\s*['"]fetch['"]/);
    expect(checkJs(placeholder)).toEqual([]);
  });

  it('on activation deletes this site\'s offline caches, unregisters itself and reloads the open pages', async () => {
    const b = boot(placeholder);
    const names = ['qubit-playground:/qubit-playground/:1111111111111111', 'qubit-playground-0123456789abcdef', 'qubit-playground:/another-copy/:2222222222222222', 'something-else'];
    for (const name of names) await b.caches.open(name);
    await b.install();
    expect(b.skipped).toBe(1);
    await b.activate();
    // another copy of the site on the same origin keeps its offline copy
    expect([...b.caches.stores.keys()]).toEqual(['qubit-playground:/another-copy/:2222222222222222', 'something-else']);
    expect(b.unregistered).toBe(1);
    expect(b.navigated).toEqual([`${SCOPE}topics/bloch/`]);
    expect(await b.request(`${SCOPE}topics/bloch/`, { navigate: true })).toBeNull();
  });

  it('the build replaces it and the page script removes a leftover worker in development', () => {
    expect(read('package.json')).toContain('"build": "astro build && node tools/make-sw.mjs && node tools/check-offline.mjs"');
    const base = read('src/platform/Base.astro');
    expect(base).toMatch(/if \(import\.meta\.env\.PROD\) \{\s*navigator\.serviceWorker\s*\.register\(/);
    expect(base).toMatch(/getRegistrations\(\)/);
    expect(base).toMatch(/\.unregister\(\)/);
    // both clean-ups use the cache names the generated worker uses
    const worker = swSource('1111111111111111', URLS);
    expect(worker).toContain("const PREFIX = 'qubit-playground:' + SCOPE.pathname + ':';");
    expect(worker).toContain('const LEGACY = /^qubit-playground-[0-9a-f]{16}$/;');
    expect(base).toContain('k.startsWith(`qubit-playground:${scope}:`) || /^qubit-playground-[0-9a-f]{16}$/.test(k)');
    expect(placeholder).toContain("const prefix = 'qubit-playground:' + new URL(self.registration.scope).pathname + ':';");
    expect(placeholder).toContain('const legacy = /^qubit-playground-[0-9a-f]{16}$/;');
  });
});

describe('offline check of a build', () => {
  const good = swSource('1111111111111111', URLS);

  it('accepts a consistent worker', () => {
    expect(checkServiceWorker(good, BUILT)).toEqual([]);
  });

  it('reports a missing or foreign worker, a dotfile, a precached file that does not exist, and a page left out', () => {
    expect(checkServiceWorker(undefined, BUILT)).toEqual([expect.stringMatching(/missing/)]);
    expect(checkServiceWorker('self.addEventListener("fetch", () => {});', BUILT)).toEqual([expect.stringMatching(/not the generated/)]);
    expect(checkServiceWorker(`${SW_BANNER}\nconst nothing = 1;\n`, BUILT)).toEqual([expect.stringMatching(/precache list not found/)]);
    expect(checkServiceWorker(swSource('x', [...URLS, '.nojekyll']), BUILT).join('\n')).toMatch(/dotfile "\.nojekyll"/);
    expect(checkServiceWorker(swSource('x', [...URLS, 'gone.js']), BUILT)).toEqual([expect.stringMatching(/"gone\.js", which is not in dist/)]);
    expect(checkServiceWorker(swSource('x', URLS.filter((u) => u !== 'topics/shor/')), BUILT)).toEqual([expect.stringMatching(/page topics\/shor\/index\.html is not precached/)]);
    expect(checkServiceWorker(swSource('x', URLS.filter((u) => u !== '')), BUILT)).toEqual([expect.stringMatching(/page index\.html is not precached/)]);
  });
});

describe('external-resource scan', () => {
  it('HTML: anything a page would load from another origin is reported', () => {
    const bad = [
      '<script src="https://cdn.example.com/x.js"></script>',
      '<script src=https://cdn.example.com/x.js></script>', // unquoted
      "<img src='//cdn.example.com/a.png'>", // protocol-relative
      '<img srcset="a.png 1x, https://cdn.example.com/a2.png 2x">',
      '<link href="https://fonts.example.com/css" rel="stylesheet">', // href before rel
      '<link rel=stylesheet href=https://fonts.example.com/css>',
      '<link rel="preload" as="font" href="https://fonts.example.com/f.woff2">',
      '<link rel="preconnect" href="https://fonts.example.com">',
      '<iframe src="https://example.com/"></iframe>',
      '<video poster="https://example.com/p.jpg"></video>',
      '<object data="https://example.com/o.swf"></object>',
      '<form action="https://example.com/collect"></form>',
      '<a href="page/" ping="https://example.com/ping">x</a>',
      '<div style="background:url(https://example.com/bg.png)"></div>',
      '<style>@import "https://example.com/a.css";</style>',
      '<style>.a{background:url("//example.com/b.png")}</style>',
      '<meta http-equiv="refresh" content="0; url=https://example.com/">',
      '<script>fetch("https://api.example.com/v1")</script>',
      '<script>import("https://esm.example.com/mod.js")</script>',
      '<script>new Worker("https://example.com/w.js")</script>',
      '<script>new Image().src = "//example.com/pixel.gif"</script>',
      '<script>navigator.sendBeacon("/log", data)</script>',
      '<script>new WebSocket("wss://example.com/socket")</script>',
      '<svg><image xlink:href="https://example.com/i.png"/></svg>',
    ];
    for (const html of bad) expect(checkHtml(html).length, html).toBeGreaterThan(0);
  });

  it('HTML: links the reader may follow, local resources and descriptive <link>s are fine', () => {
    const good = [
      '<a href="https://doi.org/10.1103/PhysRevLett.23.880">paper</a>',
      '<a href="https://github.com/someone/repo">source</a>',
      '<link rel="canonical" href="https://example.github.io/qubit-playground/">',
      '<link rel="stylesheet" href="/qubit-playground/_astro/index.C9d8.css">',
      '<link rel="icon" type="image/svg+xml" href="/qubit-playground/favicon.svg">',
      '<script type="module" src="/qubit-playground/_astro/hoisted.A1.js"></script>',
      '<img src="data:image/png;base64,AAAA">',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0"/></svg>',
      '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>',
      '<script>const ns = "http://www.w3.org/2000/svg"; fetch("/qubit-playground/data.json")</script>',
      '<script>const link = "https://doi.org/10.1000/x";</script>',
      '<p>See https://example.com/ for more (plain text, not loaded).</p>',
      '<style>.a{background:url(/qubit-playground/_astro/bg.svg)}</style>',
    ];
    for (const html of good) expect(checkHtml(html), html).toEqual([]);
  });

  it('CSS and scripts on their own', () => {
    expect(checkCss('@font-face{src:url(https://fonts.example.com/f.woff2)}').length).toBe(1);
    expect(checkCss("@import url('//example.com/a.css');").length).toBeGreaterThan(0);
    expect(checkCss('@font-face{src:url(/qubit-playground/_astro/KaTeX.woff2) format("woff2")}')).toEqual([]);
    expect(checkCss('a{background:url(data:image/svg+xml;base64,AAAA)}')).toEqual([]);
    expect(checkJs('const u = "https://unknown.example.org/x.js";')).toEqual([expect.stringMatching(/host unknown\.example\.org/)]);
    expect(checkJs('const s = `//cdn.example.com/lib.js`;').length).toBe(1);
    expect(checkJs('const a = 1; // a comment with two slashes\nconst re = /\\/\\//;')).toEqual([]);
    expect(checkJs('new XMLHttpRequest()').length).toBe(1);
    expect(checkJs('new EventSource("/events")').length).toBe(1);
    for (const host of SCRIPT_URL_HOSTS) expect(checkJs(`const u = "https://${host}/x";`), host).toEqual([]);
  });

  it('checks a file by its extension and looks for tracker names everywhere', () => {
    expect(checkFile('a/index.html', '<img src="https://example.com/a.png">').length).toBe(1);
    expect(checkFile('a.css', 'a{background:url(https://example.com/a.png)}').length).toBe(1);
    expect(checkFile('a.js', 'fetch("https://example.com/a")').length).toBe(1);
    expect(checkFile('a.mjs', 'fetch("https://example.com/a")').length).toBe(1);
    expect(checkFile('a.txt', 'https://example.com/a')).toEqual([]);
    expect(checkFile('a.js', 'window.dataLayer = []; gtag("js", new Date());')).toEqual(['tracker-like string']);
    expect(checkFile('index.html', '<script async src="/x.js"></script><!-- plausible.io -->')).toEqual(['tracker-like string']);
    expect(checkFile('index.html', '<p>Hello</p>')).toEqual([]);
  });

  it('the hosts allowed inside scripts are only the reference links the site shows', () => {
    expect([...SCRIPT_URL_HOSTS].sort()).toEqual(['arxiv.org', 'creativecommons.org', 'csrc.nist.gov', 'doi.org', 'github.com', 'www.w3.org']);
  });
});

describe('smoke-test verdicts', () => {
  const base = 'http://localhost:4321/qubit-playground/';

  it('a request that leaves the site is foreign; the site itself, data: and blob: are not', () => {
    expect(foreignRequest('http://localhost:4321/qubit-playground/_astro/a.js', base)).toBe(false);
    expect(foreignRequest('http://localhost:4321/favicon.ico', base)).toBe(false);
    expect(foreignRequest('data:image/png;base64,AAAA', base)).toBe(false);
    expect(foreignRequest('blob:http://localhost:4321/1234', base)).toBe(false);
    expect(foreignRequest('about:blank', base)).toBe(false);
    expect(foreignRequest('https://fonts.example.com/css', base)).toBe(true);
    expect(foreignRequest('http://localhost:9999/x.js', base)).toBe(true);
    expect(foreignRequest('https://localhost:4321/x.js', base)).toBe(true);
    expect(foreignRequest('wss://example.com/socket', base)).toBe(true);
    expect(foreignRequest('blob:https://example.com/1234', base)).toBe(true);
    expect(foreignRequest('not a url', base)).toBe(false);
  });

  it('the snippets evaluated in the page are valid script text without stray escape characters', () => {
    for (const probe of [PAGE_PROBE, OVERFLOW_PROBE]) {
      // A "\b" or "\s" lost inside a template literal would show up as a control character.
      expect(probe).not.toMatch(/[\u0000-\u0008\u000b-\u001f]/);
      // Parse only, never called.
      expect(() => new Function(`return ${probe};`)).not.toThrow();
    }
    expect(PAGE_PROBE).toContain("document.title.startsWith('404')");
    expect(OVERFLOW_PROBE).toContain('split(/\\s+/)');
  });

  it('a page that did not load, or a topic page without a working widget, is a failure', () => {
    const ok = { main: true, notFound: false, islands: 1, pending: 0, w: 1, external: [] as string[] };
    expect(pageProblems('topics/bloch', ok)).toEqual([]);
    expect(pageProblems('en/topics/bloch', ok)).toEqual([]);
    expect(pageProblems('', { ...ok, islands: 0, w: 0 })).toEqual([]); // the home page has no widget
    expect(pageProblems('about', { ...ok, islands: 0, w: 0 })).toEqual([]);
    expect(pageProblems('', { ...ok, main: false, islands: 0, w: 0 })).toEqual([expect.stringMatching(/did not load/)]);
    expect(pageProblems('topics/bloch', { ...ok, islands: 0, w: 0 }).join('\n')).toMatch(/no widget/);
    expect(pageProblems('topics/bloch', { ...ok, w: 0 }).join('\n')).toMatch(/did not render/);
    expect(pageProblems('topics/bloch', { ...ok, pending: 1 })).toEqual([expect.stringMatching(/1 island\(s\) did not hydrate/)]);
    expect(pageProblems('about', { ...ok, external: ['https://example.com/x.js'] })).toEqual([expect.stringMatching(/external resources: https:\/\/example\.com\/x\.js/)]);
    // the style sheet of another KaTeX version leaves sub- and superscripts at full size
    expect(pageProblems('topics/bloch', { ...ok, flatScripts: 0 })).toEqual([]);
    expect(pageProblems('topics/bloch', { ...ok, flatScripts: 51 })).toEqual([expect.stringMatching(/^51 sub-\/superscript/)]);
    // the "not found" page has a <main> too: it must not pass for the page that was asked for
    expect(pageProblems('about', { ...ok, notFound: true, islands: 0, w: 0 })).toEqual([expect.stringMatching(/not found/)]);
    expect(pageProblems('404', { ...ok, notFound: true, islands: 0, w: 0 })).toEqual([]);
  });
});

/* What the site ships of other people's work: one KaTeX for the formulas and their style sheet, and the licence texts. */
describe('third-party components', () => {
  it('the KaTeX style sheet and the KaTeX that writes the formulas are the same version', () => {
    // Base.astro imports the CSS from the project root; rehype-katex resolves its own copy of katex.
    const versionFrom = (file: string): string => (createRequire(join(root, file))('katex/package.json') as { version: string }).version;
    expect(read('src/platform/Base.astro')).toContain("import 'katex/dist/katex.min.css';");
    expect(versionFrom('node_modules/rehype-katex/package.json')).toBe(versionFrom('package.json'));
    expect((JSON.parse(read('package.json')) as { dependencies: Record<string, string> }).dependencies['katex']).toBe(versionFrom('package.json'));
  });

  it('public/THIRD-PARTY-LICENSES.txt holds the unaltered licence texts, and both About pages link to it', () => {
    const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
    const all = flat(read('public/THIRD-PARTY-LICENSES.txt'));
    for (const pkg of ['katex', 'preact', '@preact/signals', '@preact/signals-core', 'astro', '@astrojs/preact', '@babel/helpers']) {
      const text = flat(read(`node_modules/${pkg}/LICENSE`));
      expect(text.length, pkg).toBeGreaterThan(900);
      expect(all, pkg).toContain(text);
    }
    // Vite's file also lists the packages inside Vite itself; only its own licence covers what is shipped here.
    const vite = read('node_modules/vite/LICENSE.md');
    const own = flat(vite.slice(vite.indexOf('MIT License'), vite.indexOf('# Licenses of bundled dependencies')));
    expect(own.length).toBeGreaterThan(900);
    expect(all).toContain(own);
    // the fonts: their copyright lines, every reserved font name, and the OFL from its title to its last clause
    expect(all).toContain('Copyright (c) 2009-2010, Design Science, Inc.');
    expect(all).toContain('Copyright (c) 2014-2018 Khan Academy');
    const names = new Set(readdirSync(join(root, 'node_modules/katex/dist/fonts')).map((f) => f.split('-')[0]!));
    expect(names.size).toBeGreaterThanOrEqual(12);
    const reserved = /with Reserved Font Names ([^.]*)\./.exec(all)?.[1]?.split(', ') ?? [];
    expect(reserved.sort()).toEqual([...names].sort());
    expect(all).toContain('SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007');
    expect(all).toContain('5) The Font Software, modified or unmodified, in part or in whole, must be distributed entirely under this license');
    expect(all.endsWith('OTHER DEALINGS IN THE FONT SOFTWARE.')).toBe(true);
    for (const page of ['AboutZh', 'AboutEn']) expect(read(`src/platform/components/${page}.astro`), page).toContain("href={asset('THIRD-PARTY-LICENSES.txt')}");
    expect(isPrecached('THIRD-PARTY-LICENSES.txt')).toBe(true); // readable offline too
  });
});
