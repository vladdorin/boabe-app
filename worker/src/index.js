// Portafiltru Worker: static apps from public/ (env.ASSETS), the API under /api/*, join links /j/{slug},
// café images from R2 under /m/*, app links under /.well-known/*, and the daily cron. Contract: ARCHITECTURE.md.
import { createIO } from './lib/io.js';
import { json, errorResponse } from './lib/http.js';
import { joinRoute } from './routes/join.js';
import { pushRoute } from './routes/push.js';
import { createStaffRoute, deleteStaffRoute } from './routes/staff.js';
import { notifyRoute } from './routes/notify.js';
import { uploadMediaRoute, deleteMediaRoute, serveMediaRoute } from './routes/media.js';
import { accountCleanupRoute } from './routes/account.js';
import { postReviewRoute, deleteReviewRoute, replyReviewRoute, hideReviewRoute, reportReviewRoute } from './routes/reviews.js';
import { wellKnownRoute } from './routes/wellknown.js';
import { isCorsPath, preflight, withCors } from './lib/cors.js';
import { listCafesRoute, createCafeRoute, patchCafeRoute } from './routes/admin.js';
import { runCron } from './cron.js';

const methodNotAllowed = allow => new Response(JSON.stringify({ ok: false, error: 'method-not-allowed' }), {
  status: 405, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', allow }
});

async function api(io, request, path, url) {
  const m = request.method;
  if (path === '/api/push') {
    if (m === 'POST' || m === 'DELETE') return pushRoute(io, request);
    return methodNotAllowed('POST, DELETE');
  }
  if (path === '/api/staff') return m === 'POST' ? createStaffRoute(io, request) : methodNotAllowed('POST');
  let r = /^\/api\/staff\/([^/]+)$/.exec(path);
  if (r) return m === 'DELETE' ? deleteStaffRoute(io, request, decodeURIComponent(r[1])) : methodNotAllowed('DELETE');
  if (path === '/api/notify') return m === 'POST' ? notifyRoute(io, request) : methodNotAllowed('POST');
  if (path === '/api/media') {
    if (m === 'POST') return uploadMediaRoute(io, request, url);
    if (m === 'DELETE') return deleteMediaRoute(io, request);
    return methodNotAllowed('POST, DELETE');
  }
  if (path === '/api/reviews') {
    if (m === 'POST') return postReviewRoute(io, request);
    if (m === 'DELETE') return deleteReviewRoute(io, request);
    return methodNotAllowed('POST, DELETE');
  }
  if (path === '/api/account/cleanup') return m === 'POST' ? accountCleanupRoute(io, request) : methodNotAllowed('POST');
  if (path === '/api/reviews/report') return m === 'POST' ? reportReviewRoute(io, request) : methodNotAllowed('POST');
  if (path === '/api/reviews/reply') return m === 'POST' ? replyReviewRoute(io, request) : methodNotAllowed('POST');
  if (path === '/api/admin/reviews/hide') return m === 'POST' ? hideReviewRoute(io, request) : methodNotAllowed('POST');
  if (path === '/api/admin/cafes') {
    if (m === 'GET') return listCafesRoute(io, request);
    if (m === 'POST') return createCafeRoute(io, request);
    return methodNotAllowed('GET, POST');
  }
  r = /^\/api\/admin\/cafes\/([^/]+)$/.exec(path);
  if (r) return m === 'PATCH' ? patchCafeRoute(io, request, decodeURIComponent(r[1])) : methodNotAllowed('PATCH');
  return json(404, { ok: false, error: 'not-found' });
}

// Firebase Auth helper pages (/__/auth/*, /__/firebase/*) served from our own domain, so Google sign-in by
// redirect keeps working where the browser partitions storage between sites (iOS home-screen app, Safari ITP).
// The browser apps set authDomain to this host; Google's OAuth client lists https://{host}/__/auth/handler.
async function authProxy(request, env, url) {
  const target = 'https://' + env.FIREBASE_PROJECT_ID + '.firebaseapp.com' + url.pathname + url.search;
  const init = { method: request.method, headers: new Headers(request.headers), redirect: 'manual' };
  init.headers.delete('host');
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.arrayBuffer();
  return fetch(target, init);
}

// opts.fetchImpl lets tests replace the network.
export async function handle(request, env, ctx, opts = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (isCorsPath(path)) {
    if (request.method === 'OPTIONS') return preflight(request, url);
    return withCors(await route(request, env, url, path, opts), request, url);
  }
  return route(request, env, url, path, opts);
}

async function route(request, env, url, path, opts) {
  const io = createIO(env, { fetchImpl: opts.fetchImpl });
  try {
    if (path.startsWith('/__/auth/') || path.startsWith('/__/firebase/')) return await authProxy(request, env, url);
    if (path.startsWith('/j/')) return await joinRoute(io, request, path.slice(3));
    if (path === '/api' || path.startsWith('/api/')) return await api(io, request, path.replace(/\/+$/, '') || '/api', url);
    if (path.startsWith('/m/')) return await serveMediaRoute(io, request, path);
    if (path.startsWith('/.well-known/')) { const r = wellKnownRoute(env, request, path); if (r) return r; }
  } catch (e) {
    if (path.startsWith('/j/')) { console.error('[join] ' + (e && e.stack || e)); return new Response('Eroare temporară', { status: 503 }); }
    if (path.startsWith('/m/')) { console.error('[media] ' + (e && e.stack || e)); return new Response('Eroare temporară', { status: 503 }); }
    return errorResponse(e);
  }
  if (env.ASSETS) return env.ASSETS.fetch(request);
  return new Response('Not found', { status: 404 });
}

export default {
  fetch(request, env, ctx) { return handle(request, env, ctx); },
  scheduled(controller, env, ctx) { ctx.waitUntil(runCron(env, { now: new Date(controller.scheduledTime || Date.now()) })); }
};
