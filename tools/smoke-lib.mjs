/**
 * Parts of tools/smoke.mjs that can be tested without a browser (tests/platform-tools.test.ts),
 * plus the three snippets it evaluates inside each page.
 */

/**
 * Does this request leave the site? `base` is the URL the smoke test was pointed at.
 * data:, about: and browser-internal URLs load nothing from a server; a blob: URL belongs to the
 * origin that created it.
 */
export function foreignRequest(url, base) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!['http:', 'https:', 'ws:', 'wss:', 'ftp:', 'blob:'].includes(u.protocol)) return false;
  return u.origin !== new URL(base).origin;
}

/**
 * Problems of one loaded page, from what PAGE_PROBE found.
 * `page` is the path relative to the site root without slashes at the ends ('' = home, 'topics/bloch').
 * A page that failed to load has no islands and no console errors either, so "nothing wrong was
 * seen" is not enough: the page must have its <main>, and a topic page a rendered widget.
 */
export function pageProblems(page, info) {
  if (!info.main) return ['the page did not load (no <main> element): is the preview server running at this address?'];
  const problems = [];
  if (info.notFound && !/(^|\/)404(\.html)?$/.test(page)) problems.push('got the "not found" page instead');
  if (info.pending > 0) problems.push(`${info.pending} island(s) did not hydrate`);
  if (info.flatScripts > 0) problems.push(`${info.flatScripts} sub-/superscript(s) as large as the text beside them: the KaTeX style sheet does not match the version that wrote the formulas`);
  if (info.external.length) problems.push(`external resources: ${info.external.join(', ')}`);
  if (/(^|\/)topics\//.test(`${page}/`)) {
    if (info.islands === 0) problems.push('no widget on a topic page (0 islands)');
    else if (info.w === 0) problems.push('the widget did not render (no .w element)');
  }
  return problems;
}

/** Evaluated in the page: true once it is loaded and no widget is still waiting to start. */
export const PAGE_SETTLED = `document.readyState === 'complete' && document.querySelector('astro-island[ssr]') === null`;

/** Evaluated in the page: returns a JSON string with the facts pageProblems() needs. */
export const PAGE_PROBE = `JSON.stringify({
  main: document.querySelector('main') !== null,
  notFound: document.title.startsWith('404'),
  islands: document.querySelectorAll('astro-island').length,
  pending: document.querySelectorAll('astro-island[ssr]').length,
  w: document.querySelectorAll('.w').length,
  flatScripts: [...document.querySelectorAll('.katex .sizing.reset-size6.size3')].filter((e) => parseFloat(getComputedStyle(e).fontSize) > 0.85 * parseFloat(getComputedStyle(e.parentElement).fontSize)).length,
  external: [...document.querySelectorAll('script[src],link[href],img[src]')].map((e) => e.src || e.href).filter((u) => /^https?:/.test(u) && !u.startsWith(location.origin)),
  h: document.documentElement.scrollHeight,
})`;

/**
 * Evaluated in a topic page while the stage is fullscreen: returns a JSON string
 * { font, columns, problems[] }. A problem is anything that sticks out of the stage sideways:
 * an element past the right edge of the stage body, a block whose content is wider than itself,
 * SVG text outside the stage, or a stage that scrolls horizontally.
 */
export const OVERFLOW_PROBE = `(() => {
  const stage = document.getElementById('stage');
  if (!stage) return JSON.stringify({ font: '', columns: '', problems: [] });
  const body = stage.querySelector('.stage-body');
  const box = body.getBoundingClientRect();
  const limit = box.right - parseFloat(getComputedStyle(body).paddingRight) + 1.5;
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + ' "' + (el.textContent || '').trim().slice(0, 30) + '"';
  const problems = new Set();
  for (const el of body.querySelectorAll('*')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (r.right > limit) problems.add('past the right edge: ' + name(el) + ' (' + Math.round(r.right) + ' > ' + Math.round(limit) + ')');
    else if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX === 'visible' && !cs.display.startsWith('inline') && el.clientWidth > 0) problems.add('content wider than its box: ' + name(el) + ' (' + el.scrollWidth + ' > ' + el.clientWidth + ')');
  }
  for (const t of body.querySelectorAll('svg text')) {
    const r = t.getBoundingClientRect();
    if (r.width && (r.right > limit + 2 || r.left < box.left - 2)) problems.add('chart text outside the stage: "' + (t.textContent || '').slice(0, 30) + '"');
  }
  if (stage.scrollWidth - stage.clientWidth > 1) problems.add('the stage scrolls sideways by ' + (stage.scrollWidth - stage.clientWidth) + 'px');
  return JSON.stringify({
    font: getComputedStyle(stage).fontSize,
    columns: [...new Set([...stage.querySelectorAll('.w-grid')].map((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length))].join('/'),
    problems: [...problems].slice(0, 8),
  });
})()`;
