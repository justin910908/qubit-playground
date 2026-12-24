/**
 * Browser smoke test without extra dependencies: drives headless Chrome/Edge over the DevTools protocol.
 * Loads every built page from a running `npm run preview` and fails on
 *   - console errors or uncaught exceptions,
 *   - a page that did not load, or a topic page whose widget did not render,
 *   - any request that leaves the site (the runtime half of "no external resources";
 *     tools/check-offline.mjs is the static half).
 * It can also save screenshots.
 *
 *   npm run build && npm run preview &        (serves http://localhost:4321/qubit-playground/)
 *   node tools/smoke.mjs [--url <base>] [--only <substring>] [--shots <dir>] [--full] [--suffix <text>]
 *                        [--width 1280] [--height 900] [--hash <state>] [--eval <js>]
 *                        [--fullscreen] [--offline]
 *
 *   --fullscreen   lecture mode: put each widget stage into (CSS) fullscreen before measuring and
 *                  taking the screenshot, and fail if anything sticks out sideways. Use it with the
 *                  projector size, e.g. --fullscreen --width 1280 --height 720.
 *   --offline      afterwards wait for the service worker, cut the network (every request that
 *                  would leave the browser is failed) and load every page again from the offline
 *                  copy: with and without the trailing slash, and as .../index.html.
 *   --sw <file>    with --offline: answer the request for sw.js with this file instead of the
 *                  server's, to try a new worker against a preview that is already running.
 *
 * Set CHROME to the browser executable if it is not in a default location.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { OVERFLOW_PROBE, PAGE_PROBE, PAGE_SETTLED, foreignRequest, pageProblems } from './smoke-lib.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = opt('--url', 'http://localhost:4321/qubit-playground/');
const shots = opt('--shots', '');
const only = opt('--only', '');
const hash = opt('--hash', '');
const evalJs = opt('--eval', '');
const width = Number(opt('--width', '1280'));
const height = Number(opt('--height', '900'));
const fullscreen = args.includes('--fullscreen');
const offline = args.includes('--offline');
const swFile = opt('--sw', '');

const candidates = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const chrome = candidates.find((p) => existsSync(p));
if (!chrome) throw new Error('No Chrome/Edge found; set CHROME');

// Pages = every index.html in dist/.
const pages = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f === 'index.html') pages.push(relative('dist', dir).replaceAll('\\', '/'));
  }
};
walk('dist');
const targets = pages.filter((p) => p.includes(only)).sort();

const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'qp-smoke-'));
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
  } catch { /* not up yet */ }
}
if (!wsUrl) throw new Error('could not connect to the browser');
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
let problems = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result ?? msg);
    pending.delete(msg.id);
  } else if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
  else if (msg.method === 'Network.requestWillBeSent' && foreignRequest(msg.params.request.url, base)) problems.push(`request to another origin: ${msg.params.request.url}`);
  else if (msg.method === 'Network.webSocketCreated' && foreignRequest(msg.params.url, base)) problems.push(`WebSocket to another origin: ${msg.params.url}`);
};
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++seq;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
if (shots) mkdirSync(shots, { recursive: true });

// --offline needs a second connection, to the browser itself: the service worker is a separate
// target, and only from here can the requests of the page AND of the worker be intercepted.
// (Network.emulateNetworkConditions is not enough: a page request that the worker passes on to
// the network is not stopped by it, so a network-first worker would look fine while online.)
let sendBrowser = null;
let networkCut = false;
let cutRequests = 0;
if (offline) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => (browser.onopen = r));
  const waiting = new Map();
  const swBody = swFile ? readFileSync(swFile).toString('base64') : '';
  sendBrowser = (method, params = {}, sessionId) => new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    browser.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  browser.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg.result ?? msg);
      waiting.delete(msg.id);
    } else if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params;
      if (networkCut) {
        cutRequests++;
        void sendBrowser('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }, msg.sessionId);
      } else if (swBody && request.url.split('?')[0] === `${base}sw.js`) {
        void sendBrowser('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }, { name: 'Cache-Control', value: 'no-cache' }], body: swBody }, msg.sessionId);
      } else void sendBrowser('Fetch.continueRequest', { requestId }, msg.sessionId);
    }
  };
  if (swBody) {
    const pageTarget = ((await sendBrowser('Target.getTargets')).targetInfos ?? []).find((t) => t.type === 'page');
    const { sessionId } = await sendBrowser('Target.attachToTarget', { targetId: pageTarget.targetId, flatten: true });
    for (const session of [undefined, sessionId]) await sendBrowser('Fetch.enable', { patterns: [{ urlPattern: `${base}sw.js*` }] }, session);
  }
}

/**
 * Wait until the page has loaded and every widget has started, at most 20 s, then `extra` ms more for
 * late errors. On a busy computer a fixed wait reported healthy pages as broken; a page that never
 * gets there is still reported, because the checks run in any case. A page whose script never returns
 * does not answer at all: the test ends there with an error, since that tab is of no further use.
 */
async function settled(extra) {
  const until = Date.now() + 20000;
  await sleep(200);
  while (Date.now() < until) {
    const r = await Promise.race([send('Runtime.evaluate', { expression: PAGE_SETTLED, returnByValue: true }), sleep(20000).then(() => null)]);
    if (r === null) {
      console.log('FAIL the page does not respond: a script on it never returns');
      ws.close();
      proc.kill();
      process.exit(1);
    }
    if (r.result?.value === true) break;
    await sleep(150);
  }
  await sleep(extra);
}

let failed = 0;
for (const page of targets) {
  problems = [];
  const url = base + (page ? `${page}/` : '') + (hash ? `#${hash}` : '');
  await send('Page.navigate', { url });
  await settled(1000);
  if (evalJs) {
    const r = await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
    if (r.result?.value !== undefined) console.log('  eval →', JSON.stringify(r.result.value));
    if (r.exceptionDetails) problems.push(`eval: ${r.exceptionDetails.exception?.description}`);
    await sleep(1200);
  }
  const info = await send('Runtime.evaluate', { expression: PAGE_PROBE, returnByValue: true });
  const d = JSON.parse(info.result.value);
  problems.push(...pageProblems(page, d));
  let lecture = '';
  if (fullscreen && d.w > 0) {
    // The CSS fallback gives the same layout as the Fullscreen API, which needs a user gesture.
    await send('Runtime.evaluate', { expression: `document.getElementById('stage')?.classList.add('fake-fullscreen')` });
    await sleep(500);
    const probe = await send('Runtime.evaluate', { expression: OVERFLOW_PROBE, returnByValue: true });
    const o = JSON.parse(probe.result.value);
    lecture = `, fullscreen text ${o.font}, columns ${o.columns || '-'}`;
    for (const p of o.problems) problems.push(`fullscreen ${width}x${height}: ${p}`);
  }
  if (shots) {
    const full = args.includes('--full');
    if (full) await send('Emulation.setDeviceMetricsOverride', { width, height: Math.min(d.h, 12000), deviceScaleFactor: 1, mobile: false });
    const img = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shots, `${(page || 'home').replaceAll('/', '_')}${opt('--suffix', '')}.png`), Buffer.from(img.data, 'base64'));
    if (full) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} /${page}  (islands: ${d.islands}${lecture})`);
  for (const p of problems) console.log(`     ${p}`);
  if (problems.length) failed++;
}

if (offline) {
  // The offline copy: wait until the service worker controls a page, cut the network, load every page again.
  await send('Page.navigate', { url: base });
  await settled(1000);
  const ready = await send('Runtime.evaluate', {
    expression: `(async () => {
      if (!('serviceWorker' in navigator)) return 'this browser has no service workers';
      const timeout = new Promise((r) => setTimeout(() => r('no active service worker after 20 s'), 20000));
      const active = navigator.serviceWorker.ready.then(async (reg) => {
        for (let i = 0; i < 100 && reg.active?.state !== 'activated'; i++) await new Promise((r) => setTimeout(r, 100));
        return reg.active?.state === 'activated' ? '' : 'the service worker did not reach "activated"';
      });
      return Promise.race([active, timeout]);
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  const notReady = ready.result?.value ?? 'could not ask the page about its service worker';
  if (notReady) {
    console.log(`FAIL offline: ${notReady}`);
    failed++;
  } else {
    // Cut the network: from now on every request that reaches the network layer is failed,
    // whoever makes it (browser, page, worker). What the worker answers from its cache never gets there.
    const all = (await sendBrowser('Target.getTargets')).targetInfos ?? [];
    const origin = new URL(base).origin;
    const sessions = [undefined];
    for (const t of all.filter((x) => (x.type === 'page' || x.type === 'service_worker') && x.url.startsWith(origin))) {
      sessions.push((await sendBrowser('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId);
    }
    networkCut = true;
    for (const session of sessions) {
      await sendBrowser('Fetch.disable', {}, session);
      await sendBrowser('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, session);
    }
    let bad = 0;
    if (!all.some((x) => x.type === 'service_worker' && x.url.startsWith(origin))) {
      console.log('FAIL offline: the service worker was not found among the browser targets');
      bad++;
    }
    // Proof that the network is really cut: an address that is not in the offline copy must come
    // back as the cached "not found" page, and the cut must have stopped at least that request.
    await send('Page.navigate', { url: `${base}smoke-test-no-such-page/` });
    await settled(1000);
    const probe = await send('Runtime.evaluate', { expression: PAGE_PROBE, returnByValue: true });
    if (!(probe.result?.value && JSON.parse(probe.result.value).notFound) || cutRequests === 0) {
      console.log(`FAIL offline: an unknown address did not give the cached "not found" page (is the network really cut?)`);
      bad++;
    }
    const offlinePages = targets.flatMap((p) => (p ? [`${p}/`, p, `${p}/index.html`] : ['', 'index.html']));
    for (const path of offlinePages) {
      problems = [];
      await send('Page.navigate', { url: base + path });
      await settled(700);
      const info = await send('Runtime.evaluate', { expression: PAGE_PROBE, returnByValue: true });
      const page = path.replace(/(^|\/)index\.html$/, '').replace(/\/$/, '');
      const found = info.result?.value ? pageProblems(page, JSON.parse(info.result.value)) : ['the page could not be read'];
      // The .ttf / .woff copies of the fonts are left out of the offline copy on purpose (every browser reads .woff2).
      const all2 = [...found, ...problems.filter((p) => !/\.(ttf|woff)(\s|\?|$)/.test(p) && !/\/favicon\.ico/.test(p))];
      if (all2.length) {
        bad++;
        console.log(`FAIL offline /${path}`);
        for (const p of all2) console.log(`     ${p}`);
      }
    }
    console.log(bad ? `offline: ${bad} problem(s) in ${offlinePages.length} addresses` : `offline: all ${offlinePages.length} addresses load from the offline copy (${cutRequests} network requests were refused)`);
    failed += bad;
  }
}
ws.close();
proc.kill();
console.log(failed ? `${failed} page(s) with problems` : `all ${targets.length} pages clean`);
process.exit(failed ? 1 : 0);
