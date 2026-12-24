// Placeholder used by `npm run dev` only. `npm run build` replaces it with the real offline worker
// (tools/make-sw.mjs writes dist/sw.js after the build).
//
// Why it exists: `npm run preview` and `npm run dev` use the same address. A browser that visited
// the preview keeps the built site's service worker and would go on showing cached pages while you
// edit the sources. When that browser checks for an updated worker it gets this file instead,
// which deletes the offline caches of this copy of the site (the names tools/sw-lib.mjs gives
// them, old and new), unregisters itself and reloads the open pages.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const prefix = 'qubit-playground:' + new URL(self.registration.scope).pathname + ':';
      const legacy = /^qubit-playground-[0-9a-f]{16}$/;
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(prefix) || legacy.test(k)).map((k) => caches.delete(k)));
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: 'window' });
      await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => undefined)));
    })(),
  );
});
