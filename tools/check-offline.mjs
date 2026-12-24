/**
 * Fails if the built site would load anything from another origin (CDN, fonts, analytics…),
 * contains an obvious tracker, or has an offline worker that could not install.
 * Links (<a href>) to other sites are fine; loaded resources are not.
 * The rules are in tools/offline-lib.mjs (tested); this file only walks dist/.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkFile, checkServiceWorker } from './offline-lib.mjs';

const dist = 'dist';
const problems = [];
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const rel = relative(dist, p).replaceAll('\\', '/');
      files.push(rel);
      if (/\.(html?|css|m?js)$/i.test(name)) for (const problem of checkFile(rel, readFileSync(p, 'utf8'))) problems.push(`${rel}: ${problem}`);
    }
  }
};
walk(dist);
const sw = files.includes('sw.js') ? readFileSync(join(dist, 'sw.js'), 'utf8') : undefined;
problems.push(...checkServiceWorker(sw, files));

if (problems.length) {
  console.error('Offline check failed:\n' + problems.join('\n'));
  process.exit(1);
}
console.log(`offline check: ${files.length} files, no external resources, no trackers, offline worker consistent`);
