/**
 * Static checks behind tools/check-offline.mjs, as pure functions (tested in tests/platform-tools.test.ts).
 *
 * The promise being checked: a visitor's browser never contacts another origin. Links the reader
 * may click (<a href>) are fine; anything the page would LOAD from elsewhere is not.
 * This is a static scan: it reads the built text, it does not run it. tools/smoke.mjs adds the
 * runtime half (it fails on any request that leaves the site while the pages are open).
 */
import { SW_BANNER } from './sw-lib.mjs';

/** Starts with a scheme and host, or is protocol-relative. */
const EXTERNAL = /^\s*(?:(?:https?|wss?|ftp):)?\/\//i;

/** Attributes that make a browser fetch something. */
const LOADING_ATTRS = ['src', 'href', 'xlink:href', 'srcset', 'imagesrcset', 'poster', 'data', 'action', 'formaction', 'manifest', 'background', 'ping'];
/** <link rel> values that only describe a relation and load nothing. */
const PASSIVE_RELS = new Set(['canonical', 'alternate', 'author', 'license', 'help', 'me', 'next', 'prev', 'bookmark', 'tag', 'external', 'nofollow', 'noopener', 'noreferrer']);

/**
 * Hosts that may appear as absolute URLs inside scripts without being loaded:
 *  - www.w3.org: XML namespace names (SVG, MathML, XLink) used by the UI library and KaTeX;
 *  - the others: links to sources that a widget shows to the reader (same hosts as the <a href>
 *    links in the pages).
 * A script cannot be told apart statically from one that fetches such a URL, so a new host has to be
 * added here on purpose, after checking that it is only ever a link.
 */
export const SCRIPT_URL_HOSTS = new Set(['www.w3.org', 'doi.org', 'arxiv.org', 'github.com', 'creativecommons.org', 'csrc.nist.gov']);

const TRACKERS = /googletagmanager|google-analytics|gtag\(|plausible\.io|hotjar|segment\.com|facebook\.net|clarity\.ms|mixpanel|matomo|umami\.is|cloudflareinsights/i;
/** Browser APIs that send data somewhere without loading a resource; nothing on this site needs them. */
const BEACONS = /navigator\.sendBeacon|new\s+WebSocket\s*\(|new\s+EventSource\s*\(|new\s+XMLHttpRequest\b/;

const short = (s) => s.replace(/\s+/g, ' ').slice(0, 120);

function attrs(tagBody) {
  const out = new Map();
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of tagBody.matchAll(re)) out.set(m[1].toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

/** Problems in a stylesheet (or the text of a <style> element / style attribute). */
export function checkCss(text) {
  const problems = [];
  for (const m of text.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)) if (EXTERNAL.test(m[2])) problems.push(`external url(): ${short(m[0])}`);
  for (const m of text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"');\s]+)/gi)) if (EXTERNAL.test(m[1])) problems.push(`external @import: ${short(m[0])}`);
  return problems;
}

/** Problems in a script (or the text of an inline <script>). */
export function checkJs(text) {
  const problems = [];
  const urls = [
    ...[...text.matchAll(/\b(?:https?|wss?|ftp):\/\/([A-Za-z0-9.-]+)[^\s"'`<>\\)]*/g)].map((m) => [m[0], m[1]]),
    ...[...text.matchAll(/["'`]\/\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)[^"'`\s]*/g)].map((m) => [m[0], m[1]]),
  ];
  for (const [url, host] of urls) if (!SCRIPT_URL_HOSTS.has(host.toLowerCase())) problems.push(`absolute URL in script (host ${host}): ${short(url)}`);
  const beacon = BEACONS.exec(text);
  if (beacon) problems.push(`network API in script: ${beacon[0]}`);
  return problems;
}

/** Problems in an HTML page: external resources in any tag, inline scripts and styles included. */
export function checkHtml(text) {
  const problems = [];
  // Inline scripts and styles first, then blank them so their text is not parsed as tags.
  let rest = text.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_, head, body) => {
    problems.push(...checkJs(body));
    return `<script${head}></script>`;
  });
  rest = rest.replace(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi, (_, head, body) => {
    problems.push(...checkCss(body));
    return `<style${head}></style>`;
  });
  for (const m of rest.matchAll(/<([A-Za-z][A-Za-z0-9:-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
    const tag = m[1].toLowerCase();
    const a = attrs(m[2]);
    const anchor = tag === 'a' || tag === 'area';
    if (tag === 'link') {
      const rels = (a.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const passive = rels.length > 0 && rels.every((r) => PASSIVE_RELS.has(r));
      if (!passive && EXTERNAL.test(a.get('href') ?? '')) problems.push(`external <link>: ${short(m[0])}`);
      if (EXTERNAL.test(a.get('imagesrcset') ?? '')) problems.push(`external <link>: ${short(m[0])}`);
      continue;
    }
    if (tag === 'meta' && (a.get('http-equiv') ?? '').toLowerCase() === 'refresh' && /url\s*=\s*["']?\s*(?:https?:)?\/\//i.test(a.get('content') ?? '')) {
      problems.push(`redirect to another site: ${short(m[0])}`);
    }
    for (const name of LOADING_ATTRS) {
      const value = a.get(name);
      if (value === undefined) continue;
      if (anchor && name !== 'ping') continue; // a link the reader may follow
      const candidates = name === 'srcset' || name === 'imagesrcset' || name === 'ping' ? value.split(/[\s,]+/) : [value];
      if (candidates.some((c) => EXTERNAL.test(c))) problems.push(`external ${name} on <${tag}>: ${short(m[0])}`);
    }
    const style = a.get('style');
    if (style) problems.push(...checkCss(style));
  }
  return problems;
}

/** Problems in one built file, by extension. */
export function checkFile(name, text) {
  const problems = /\.html?$/i.test(name) ? checkHtml(text) : /\.css$/i.test(name) ? checkCss(text) : /\.m?js$/i.test(name) ? checkJs(text) : [];
  if (TRACKERS.test(text)) problems.push('tracker-like string');
  return problems;
}

/**
 * Problems with the offline worker of a build. `files` are all paths in dist/ (relative, forward slashes).
 * Installation is all-or-nothing, so every precached URL must be a file that exists and that any
 * static host serves (no dotfiles), and every page must be in the list.
 */
export function checkServiceWorker(swText, files) {
  if (swText === undefined) return ['dist/sw.js is missing (run node tools/make-sw.mjs after the build)'];
  if (!swText.startsWith(SW_BANNER)) return ['dist/sw.js is not the generated offline worker (run node tools/make-sw.mjs after the build)'];
  const list = /^const FILES = (\[.*\]);$/m.exec(swText);
  if (!list) return ['dist/sw.js: precache list not found'];
  const urls = JSON.parse(list[1]);
  const present = new Set(files);
  const problems = [];
  for (const url of urls) {
    const file = url === '' || url.endsWith('/') ? `${url}index.html` : url;
    if (!present.has(file)) problems.push(`sw.js precaches "${url}", which is not in dist/`);
    if (url.split('/').some((part) => part.startsWith('.'))) problems.push(`sw.js precaches the dotfile "${url}"; a host that does not serve it would break offline use`);
  }
  const listed = new Set(urls);
  for (const file of files) {
    if (!/(^|\/)index\.html$/.test(file)) continue;
    if (!listed.has(file.replace(/index\.html$/, ''))) problems.push(`page ${file} is not precached by sw.js`);
  }
  return problems;
}
