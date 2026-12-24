/**
 * Post-build step: write dist/sw.js, a service worker that precaches every built file so the
 * whole site works offline after the first visit (lecture rooms have unreliable networks).
 * Hand-written on purpose: no Workbox dependency, nothing fetched from other origins.
 * The logic lives in tools/sw-lib.mjs (tested); this file only reads dist/ and writes the result.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isPrecached, precacheList, swSource } from './sw-lib.mjs';

const dist = 'dist';
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(dist, p).replaceAll('\\', '/'));
  }
};
walk(dist);

// The version is a hash over the names and contents of everything that is precached:
// any change to the site gives a new worker and a new cache.
const hash = createHash('sha256');
for (const rel of files.filter(isPrecached).sort()) hash.update(rel).update(readFileSync(join(dist, rel)));
const version = hash.digest('hex').slice(0, 16);
const urls = precacheList(files);

writeFileSync(join(dist, 'sw.js'), swSource(version, urls));
console.log(`sw.js: ${urls.length} files precached, version ${version}`);
