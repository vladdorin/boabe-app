// Portafiltru service worker (customer app). Makes the app open instantly and show the cards and QR with weak signal.
// - HTML and the app's own scripts/styles: network first (updates arrive right away), cached copy when offline.
// - /shared/vendor/, /shared/fonts/, /shared/brand/ and /icons/: cache first (they change only with a new VERSION).
// - /m/ (café pictures, immutable): cache first in a separate cache that survives VERSION bumps (trimmed to MEDIA_MAX).
// - /api/, /j/ (join links), /staff/, /admin/ and Firebase traffic are never touched. Firestore has its own offline cache.
// Bump VERSION when a vendor file, font or icon changes. The app shows an "update" banner when a new worker waits.
const VERSION = 'boabe-v4';
const SHELL = [
  '/',
  '/app.js',
  '/app.css',
  '/manifest.webmanifest',
  '/shared/config.js',
  '/shared/boabe.js',
  '/shared/page.js',
  '/shared/page.css',
  '/shared/native.js',
  '/shared/fonts.css',
  '/shared/fonts/Manrope-500-800-latin.woff2',
  '/shared/fonts/Manrope-500-800-latin-ext.woff2',
  '/shared/fonts/Fraunces-700-latin.woff2',
  '/shared/fonts/Fraunces-700-latin-ext.woff2',
  '/shared/fonts/SpaceGrotesk-300-700-latin.woff2',
  '/shared/fonts/SpaceGrotesk-300-700-latin-ext.woff2',
  '/shared/fonts/PlayfairDisplay-700-latin.woff2',
  '/shared/fonts/PlayfairDisplay-700-latin-ext.woff2',
  '/shared/fonts/Caveat-400-700-latin.woff2',
  '/shared/fonts/Caveat-400-700-latin-ext.woff2',
  '/shared/fonts/BebasNeue-400-latin.woff2',
  '/shared/fonts/BebasNeue-400-latin-ext.woff2',
  '/shared/fonts/DMSerifDisplay-400-latin.woff2',
  '/shared/fonts/DMSerifDisplay-400-latin-ext.woff2',
  '/shared/fonts/Lora-400-700-latin.woff2',
  '/shared/fonts/Lora-400-700-latin-ext.woff2',
  '/shared/fonts/Pacifico-400-latin.woff2',
  '/shared/fonts/Pacifico-400-latin-ext.woff2',
  '/shared/fonts/Quicksand-400-700-latin.woff2',
  '/shared/fonts/Quicksand-400-700-latin-ext.woff2',
  '/shared/vendor/firebase-app-compat.js',
  '/shared/vendor/firebase-auth-compat.js',
  '/shared/vendor/firebase-firestore-compat.js',
  '/shared/vendor/qrcode.min.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
  '/icons/badge-96.png',
  '/shared/brand/mark.svg',
  '/shared/brand/mark-cream.svg'
];
// /m/ = café pictures from R2: immutable (a new picture gets a new name), kept in their own cache.
const CACHE_FIRST = ['/shared/vendor/', '/shared/fonts/', '/shared/brand/', '/icons/'];
const MEDIA = '/m/';
const MEDIA_CACHE = 'boabe-media';
const MEDIA_MAX = 300;
const SKIP = ['/api/', '/j/', '/staff/', '/admin/', '/__/'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // One missing file must not block the install (the rest still makes the app work offline).
    await Promise.all(SHELL.map(u => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    // First install: take over right away. Updates wait for the app's "Actualizează" button.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('boabe-') && k !== VERSION && k !== MEDIA_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (SKIP.some(p => url.pathname.startsWith(p))) return;
  if (url.pathname.startsWith(MEDIA)) { event.respondWith(mediaFirst(req)); return; }
  if (CACHE_FIRST.some(p => url.pathname.startsWith(p))) { event.respondWith(cacheFirst(req)); return; }
  event.respondWith(networkFirst(req, url));
});

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function mediaFirst(req) {
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    const keys = await cache.keys();
    if (keys.length > MEDIA_MAX) await Promise.all(keys.slice(0, keys.length - MEDIA_MAX).map(k => cache.delete(k)));
  }
  return res;
}

async function networkFirst(req, url) {
  const cache = await caches.open(VERSION);
  // The app is one page: every navigation to / (with ?join=... or #/...) is stored under '/'.
  const key = req.mode === 'navigate' && url.pathname === '/' ? '/' : req;
  try {
    const res = await fetch(req);
    if (res.ok && !res.redirected && (req.mode !== 'navigate' || url.pathname === '/')) cache.put(key, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') { const shell = await cache.match('/'); if (shell) return shell; }
    throw e;
  }
}

// Push notifications (installed app): show what the Worker sent, open the app (or a card) when tapped.
// Payload: { title, body, tag?, url? } with url like '/#/card/{cafeId}'.
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Portafiltru', {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: d.tag || 'boabe',
    data: { url: d.url || '/' }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + '/';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      const u = new URL(c.url);
      if (u.origin !== self.location.origin || SKIP.some(p => u.pathname.startsWith(p))) continue;
      if ('navigate' in c && c.url !== url) { try { await c.navigate(url); } catch (_) {} }
      return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
