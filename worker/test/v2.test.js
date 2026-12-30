// Version 2 routes: CORS, R2 media, reviews and rating, booking push, FCM tokens, app links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/index.js';
import { createBackend, createBucket, emulatorToken, ENV } from './_mock.js';
import { reviewerName } from '../src/routes/reviews.js';
import { sniffImage, mediaId } from '../src/routes/media.js';
import { fcmMessage, isValidFcmToken } from '../src/lib/fcm.js';
import { bookingPush } from '../src/lib/deliver.js';
import { cleanMultiline, parseMediaUrl } from '../src/lib/validate.js';

process.env.TZ = 'UTC';

function setup(extraEnv = {}) {
  const be = createBackend();
  const media = createBucket();
  const env = Object.assign({}, ENV, { MEDIA: media, ASSETS: { fetch: async req => new Response('asset:' + new URL(req.url).pathname) } }, extraEnv);
  const call = async (method, path, { uid, body, raw, headers = {}, origin } = {}) => {
    const h = Object.assign({}, headers);
    if (uid) h.authorization = 'Bearer ' + emulatorToken(uid);
    if (origin) h.origin = origin;
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const res = await handle(new Request('http://localhost:8787' + path, { method, headers: h, body: payload }), env, {}, { fetchImpl: be.fetchImpl });
    const buf = new Uint8Array(await res.arrayBuffer());
    const text = new TextDecoder().decode(buf);
    let json = null; try { json = JSON.parse(text); } catch (_) { /* not json */ }
    return { status: res.status, json, text, buf, headers: res.headers };
  };
  return { be, env, media, call };
}

function seedCafe(be, { id = 'cafe1', status = 'active' } = {}) {
  be.put('cafes/' + id, { name: 'Cafeneaua Ta', slug: 'cafeneaua-ta', status, program: { stamps: 9 }, offers: [] });
  for (const [uid, role] of [['own1', 'owner'], ['man1', 'manager'], ['bar1', 'barista']]) {
    be.put('cafes/' + id + '/staff/' + uid, { name: uid, email: uid + '@x.ro', role });
    be.put('staffIndex/' + uid, { cafeId: id, role });
  }
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

// ---------- CORS ----------
test('CORS: preflight and headers for the native origins and the same origin only', async () => {
  const { call } = setup();
  for (const origin of ['capacitor://localhost', 'https://localhost', 'http://localhost', 'http://localhost:8787']) {
    const r = await call('OPTIONS', '/api/reviews', { origin, headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' } });
    assert.equal(r.status, 204, origin);
    assert.equal(r.headers.get('access-control-allow-origin'), origin);
    assert.match(r.headers.get('access-control-allow-headers'), /Authorization/);
    assert.match(r.headers.get('access-control-allow-methods'), /DELETE/);
  }
  const evil = await call('OPTIONS', '/api/reviews', { origin: 'https://evil.example' });
  assert.equal(evil.status, 204);
  assert.equal(evil.headers.get('access-control-allow-origin'), null);

  const r = await call('GET', '/api/nope', { origin: 'capacitor://localhost' });
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  assert.match(r.headers.get('vary'), /Origin/);
  assert.equal((await call('GET', '/api/nope', { origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('GET', '/m/cafes/cafe1/abcdefghijkl.webp', { origin: 'https://localhost' })).headers.get('access-control-allow-origin'), 'https://localhost');
  // static files are not touched
  assert.equal((await call('GET', '/staff/', { origin: 'capacitor://localhost' })).headers.get('access-control-allow-origin'), null);
  assert.equal((await call('OPTIONS', '/staff/', { origin: 'capacitor://localhost' })).text, 'asset:/staff/');
});

// ---------- media ----------
test('media: helpers', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPG), 'image/jpeg');
  assert.equal(sniffImage(WEBP), 'image/webp');
  assert.equal(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.match(mediaId(), /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(parseMediaUrl('/m/cafes/cafe1/abcdefghij.webp'), { cafeId: 'cafe1', file: 'abcdefghij.webp' });
  for (const bad of ['/m/cafes/cafe1/short.webp', '/m/cafes/cafe1/abcdefghij.gif', '/m/cafes/../x/abcdefghij.png', 'https://x/m/cafes/c/abcdefghij.png', 5]) assert.equal(parseMediaUrl(bad), null, String(bad));
});

test('media: owner/manager upload, anyone reads with immutable caching, owner deletes', async () => {
  const s = setup();
  seedCafe(s.be);
  const up = (uid, bytes, type, kind = 'cover') => s.call('POST', '/api/media?kind=' + kind, { uid, raw: bytes, headers: { 'content-type': type } });

  assert.equal((await s.call('POST', '/api/media?kind=cover', { raw: PNG, headers: { 'content-type': 'image/png' } })).status, 401);
  assert.equal((await up('bar1', PNG, 'image/png')).status, 403);
  assert.equal((await up('stranger', PNG, 'image/png')).status, 403);

  const r = await up('own1', WEBP, 'image/webp');
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.url, /^\/m\/cafes\/cafe1\/[A-Za-z0-9_-]{10,40}\.webp$/);
  const key = r.json.url.slice(3);
  assert.equal(s.media.objects.get(key).httpMetadata.contentType, 'image/webp');
  assert.equal(s.media.objects.get(key).customMetadata.kind, 'cover');

  const j = await up('man1', JPG, 'image/jpeg; charset=binary', 'menu');
  assert.equal(j.status, 200, j.text);
  assert.match(j.json.url, /\.jpg$/);

  const g = await s.call('GET', r.json.url);
  assert.equal(g.status, 200);
  assert.deepEqual([...g.buf], [...WEBP]);
  assert.equal(g.headers.get('content-type'), 'image/webp');
  assert.equal(g.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(g.headers.get('x-content-type-options'), 'nosniff');
  const etag = g.headers.get('etag');
  assert.ok(etag);
  assert.equal((await s.call('GET', r.json.url, { headers: { 'if-none-match': etag } })).status, 304);
  assert.equal((await s.call('HEAD', r.json.url)).status, 200);

  assert.equal((await s.call('GET', '/m/cafes/cafe1/doesnotexist1.webp')).status, 404);
  assert.equal((await s.call('GET', '/m/cafes/cafe1/x.webp')).status, 404);
  assert.equal((await s.call('GET', '/m/cafes/cafe1/abcdefghijk.svg')).status, 404);
  assert.equal((await s.call('GET', '/m/other')).status, 404);

  // delete: only own café, only owner/manager
  assert.equal((await s.call('DELETE', '/api/media', { uid: 'bar1', body: { url: r.json.url } })).status, 403);
  assert.deepEqual((await s.call('DELETE', '/api/media', { uid: 'own1', body: { url: '/m/cafes/cafe2/abcdefghijk.webp' } })).json, { ok: false, error: 'forbidden' });
  assert.deepEqual((await s.call('DELETE', '/api/media', { uid: 'own1', body: { url: 'nope' } })).json, { ok: false, error: 'invalid', field: 'url' });
  assert.deepEqual((await s.call('DELETE', '/api/media', { uid: 'man1', body: { url: r.json.url } })).json, { ok: true });
  assert.equal(s.media.objects.has(key), false);
  assert.equal((await s.call('GET', r.json.url)).status, 404);
  assert.equal((await s.call('GET', '/api/media', { uid: 'own1' })).status, 405);
});

test('media: kind, type, magic bytes and size are checked; 300 files per café', async () => {
  const s = setup();
  seedCafe(s.be);
  const up = (bytes, type, kind = 'gallery', headers = {}) => s.call('POST', '/api/media?kind=' + kind, { uid: 'own1', raw: bytes, headers: Object.assign({ 'content-type': type }, headers) });
  assert.deepEqual((await up(PNG, 'image/png', 'avatar')).json, { ok: false, error: 'invalid', field: 'kind' });
  assert.deepEqual((await up(PNG, 'image/gif')).json, { ok: false, error: 'bad-type' });
  assert.deepEqual((await up(new TextEncoder().encode('<svg/>'), 'image/png')).json, { ok: false, error: 'bad-type' });
  assert.deepEqual((await up(PNG, 'image/webp')).json, { ok: false, error: 'bad-type' }, 'declared type must match the bytes');
  assert.equal((await up(new Uint8Array(0), 'image/png')).status, 400);
  const big = new Uint8Array(1.5 * 1024 * 1024 + 1); big.set(PNG);
  const tooBig = await up(big, 'image/png');
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.json.error, 'too-large');
  const exact = new Uint8Array(1.5 * 1024 * 1024); exact.set(PNG);
  assert.equal((await up(exact, 'image/png')).status, 200);

  for (let i = 0; i < 299; i++) s.media.objects.set('cafes/cafe1/file' + String(i).padStart(8, '0') + '.png', { bytes: PNG, httpMetadata: {}, customMetadata: {}, etag: 'x' });
  s.media.objects.set('cafes/cafe2/other000001.png', { bytes: PNG, httpMetadata: {}, customMetadata: {}, etag: 'x' });
  const full = await up(PNG, 'image/png');
  assert.equal(full.status, 409);
  assert.deepEqual(full.json, { ok: false, error: 'media-limit' });
});

test('media: no bucket bound gives 503 on upload and 404 on read', async () => {
  const s = setup({ MEDIA: undefined });
  seedCafe(s.be);
  assert.equal((await s.call('POST', '/api/media?kind=logo', { uid: 'own1', raw: PNG, headers: { 'content-type': 'image/png' } })).status, 503);
  assert.equal((await s.call('GET', '/m/cafes/cafe1/abcdefghijk.png')).status, 404);
});

// ---------- reviews ----------
test('reviewer name and multi-line text', () => {
  assert.equal(reviewerName('Maria Popescu'), 'Maria P.');
  assert.equal(reviewerName('  ana   maria ionescu '), 'ana I.');
  assert.equal(reviewerName('Maria'), 'Maria');
  assert.equal(reviewerName('Ion Ștefănescu'), 'Ion Ș.');
  assert.equal(reviewerName(''), 'Client');
  assert.equal(cleanMultiline(' a\r\nb\n\n\n\nc ', 0, 100), 'a\nb\n\nc');
  assert.equal(cleanMultiline('a\u0000b', 0, 100), null);
  assert.equal(cleanMultiline('x'.repeat(11), 0, 10), null);
  assert.equal(cleanMultiline(5, 0, 10), null);
});

test('reviews: eligibility, create/update, rating, reply, hide, delete', async () => {
  const s = setup();
  seedCafe(s.be);
  s.be.put('platformAdmins/adm', { email: 'adm@boabe.ro' });
  s.be.put('users/maria', { uid: 'maria', name: 'Maria Popescu', email: 'maria@x.ro' });
  s.be.put('cafes/cafe1/cards/maria', { uid: 'maria', name: 'Maria Popescu', stamps: 2, lastStampAt: new Date('2026-12-20T10:00:00Z') });
  s.be.put('users/ion', { uid: 'ion', name: 'Ion', email: 'ion@x.ro' });
  s.be.put('cafes/cafe1/cards/ion', { uid: 'ion', name: 'Ion', stamps: 1, lastStampAt: new Date('2026-12-21T10:00:00Z') });
  s.be.put('users/radu', { uid: 'radu', name: 'Radu Stan' });
  s.be.put('cafes/cafe1/cards/radu', { uid: 'radu', name: 'Radu Stan', stamps: 0 });

  const post = (uid, body) => s.call('POST', '/api/reviews', { uid, body });
  assert.equal((await s.call('POST', '/api/reviews', { body: { cafeId: 'cafe1', stars: 5 } })).status, 401);
  assert.deepEqual((await post('maria', { cafeId: 'cafe1', stars: 6 })).json, { ok: false, error: 'invalid', field: 'stars' });
  assert.deepEqual((await post('maria', { cafeId: 'cafe1', stars: 4.5 })).json, { ok: false, error: 'invalid', field: 'stars' });
  assert.deepEqual((await post('maria', { cafeId: 'cafe1', stars: 5, text: 'x'.repeat(1001) })).json, { ok: false, error: 'invalid', field: 'text' });
  assert.deepEqual((await post('maria', { cafeId: 'a/b', stars: 5 })).json, { ok: false, error: 'invalid', field: 'cafeId' });
  assert.deepEqual((await post('maria', { cafeId: 'nope', stars: 5 })).json, { ok: false, error: 'not-found' });
  const nv = await post('radu', { cafeId: 'cafe1', stars: 5 });
  assert.equal(nv.status, 403);
  assert.deepEqual(nv.json, { ok: false, error: 'no-visit' });
  assert.equal((await post('stranger', { cafeId: 'cafe1', stars: 5 })).json.error, 'no-visit');

  const r1 = await post('maria', { cafeId: 'cafe1', stars: 5, text: 'Cel mai bun flat white.\r\nRevin!' });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.json.review.name, 'Maria P.');
  assert.equal(r1.json.review.text, 'Cel mai bun flat white.\nRevin!');
  assert.deepEqual(r1.json.rating, { avg: 5, count: 1 });
  const stored = s.be.get('cafes/cafe1/reviews/maria');
  assert.equal(stored.uid, 'maria');
  assert.equal(stored.hidden, false);
  assert.equal(stored.reply, null);
  assert.ok(stored.createdAt instanceof Date);

  const r2 = await post('ion', { cafeId: 'cafe1', stars: 4 });
  assert.deepEqual(r2.json.rating, { avg: 4.5, count: 2 });
  assert.equal(r2.json.review.name, 'Ion');
  assert.equal(r2.json.review.text, '');

  // reply: owner/manager of this café only
  assert.equal((await s.call('POST', '/api/reviews/reply', { uid: 'bar1', body: { uid: 'maria', text: 'Mersi!' } })).status, 403);
  assert.equal((await s.call('POST', '/api/reviews/reply', { uid: 'maria', body: { uid: 'maria', text: 'Mersi!' } })).status, 403);
  assert.deepEqual((await s.call('POST', '/api/reviews/reply', { uid: 'own1', body: { uid: 'nobody', text: 'Mersi!' } })).json, { ok: false, error: 'not-found' });
  assert.deepEqual((await s.call('POST', '/api/reviews/reply', { uid: 'own1', body: { uid: 'maria', text: 'x'.repeat(601) } })).json, { ok: false, error: 'invalid', field: 'text' });
  const rep = await s.call('POST', '/api/reviews/reply', { uid: 'man1', body: { uid: 'maria', text: 'Mulțumim, Maria!' } });
  assert.equal(rep.status, 200, rep.text);
  assert.equal(rep.json.reply.text, 'Mulțumim, Maria!');
  assert.equal(rep.json.reply.by, 'man1');
  assert.equal(s.be.get('cafes/cafe1/reviews/maria').reply.text, 'Mulțumim, Maria!');
  assert.ok(s.be.get('cafes/cafe1/reviews/maria').reply.at instanceof Date);

  // editing the review keeps createdAt and the reply
  const createdAt = s.be.get('cafes/cafe1/reviews/maria').createdAt.toISOString();
  const r3 = await post('maria', { cafeId: 'cafe1', stars: 3, text: 'Mai lent azi' });
  assert.deepEqual(r3.json.rating, { avg: 3.5, count: 2 });
  assert.equal(r3.json.review.createdAt, createdAt);
  assert.equal(r3.json.review.reply.text, 'Mulțumim, Maria!');

  // admin hides: excluded from the rating
  assert.equal((await s.call('POST', '/api/admin/reviews/hide', { uid: 'own1', body: { cafeId: 'cafe1', uid: 'maria', hidden: true } })).status, 403);
  assert.deepEqual((await s.call('POST', '/api/admin/reviews/hide', { uid: 'adm', body: { cafeId: 'cafe1', uid: 'maria', hidden: 'da' } })).json, { ok: false, error: 'invalid', field: 'hidden' });
  assert.equal((await s.call('POST', '/api/admin/reviews/hide', { uid: 'adm', body: { cafeId: 'cafe1', uid: 'nobody', hidden: true } })).status, 404);
  const h = await s.call('POST', '/api/admin/reviews/hide', { uid: 'adm', body: { cafeId: 'cafe1', uid: 'maria', hidden: true } });
  assert.deepEqual(h.json, { ok: true, hidden: true, rating: { avg: 4, count: 1 } });
  assert.deepEqual(s.be.get('cafes/cafe1').rating, { avg: 4, count: 1 });
  // a hidden review stays hidden when its author edits it
  assert.equal((await post('maria', { cafeId: 'cafe1', stars: 5 })).json.review.hidden, true);
  assert.deepEqual(s.be.get('cafes/cafe1').rating, { avg: 4, count: 1 });

  // reply removed with ''
  assert.deepEqual((await s.call('POST', '/api/reviews/reply', { uid: 'own1', body: { uid: 'maria', text: '' } })).json, { ok: true, reply: null });
  assert.equal(s.be.get('cafes/cafe1/reviews/maria').reply, null);

  // delete
  const d = await s.call('DELETE', '/api/reviews', { uid: 'ion', body: { cafeId: 'cafe1' } });
  assert.deepEqual(d.json, { ok: true, deleted: true, rating: { avg: 0, count: 0 } });
  assert.equal(s.be.get('cafes/cafe1/reviews/ion'), null);
  assert.deepEqual((await s.call('DELETE', '/api/reviews', { uid: 'ion', body: { cafeId: 'cafe1' } })).json, { ok: true, deleted: false });
  assert.equal((await s.call('PATCH', '/api/reviews', { uid: 'ion', body: {} })).status, 405);
});

test('rating rounds to one decimal', async () => {
  const s = setup();
  seedCafe(s.be);
  for (const [uid, stars] of [['a1', 5], ['a2', 4], ['a3', 4]]) s.be.put('cafes/cafe1/reviews/' + uid, { uid, stars, hidden: false });
  s.be.put('cafes/cafe1/cards/a4', { uid: 'a4', lastStampAt: new Date() });
  const r = await s.call('POST', '/api/reviews', { uid: 'a4', body: { cafeId: 'cafe1', stars: 5 } });
  assert.deepEqual(r.json.rating, { avg: 4.5, count: 4 });
  s.be.put('cafes/cafe1/reviews/a5', { uid: 'a5', stars: 1, hidden: false });
  const r2 = await s.call('POST', '/api/reviews', { uid: 'a4', body: { cafeId: 'cafe1', stars: 5 } });
  assert.deepEqual(r2.json.rating, { avg: 3.8, count: 5 });   // 19 / 5
});

// ---------- booking push, FCM ----------
async function vapid(env) {
  const vk = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vk.publicKey)).toString('base64url');
  env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vk.privateKey)).d;
}
const subFor = endpoint => ({
  endpoint,
  keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.from('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5', 'hex')]).toString('base64url'), auth: Buffer.alloc(16, 7).toString('base64url') }
});
const TOKEN = 'dXk3bF9hYmM6APA91bH' + 'x'.repeat(120);

test('FCM tokens are saved (max 5) and removed, pushOn counts both channels', async () => {
  const s = setup();
  s.be.put('users/cust', { uid: 'cust', email: 'c@x.ro', pushSubs: [], pushOn: false });
  assert.deepEqual((await s.call('POST', '/api/push', { uid: 'cust', body: { fcmToken: 'bad token!' } })).json, { ok: false, error: 'invalid', field: 'fcmToken' });
  assert.equal((await s.call('POST', '/api/push', { uid: 'cust', body: { fcmToken: 42 } })).status, 400);
  for (let i = 1; i <= 6; i++) assert.equal((await s.call('POST', '/api/push', { uid: 'cust', body: { fcmToken: TOKEN + i } })).status, 200);
  let u = s.be.get('users/cust');
  assert.equal(u.fcmTokens.length, 5);
  assert.equal(u.fcmTokens[0], TOKEN + 2);
  assert.equal(u.pushOn, true);
  // re-registering moves it to the end, no duplicates
  await s.call('POST', '/api/push', { uid: 'cust', body: { fcmToken: TOKEN + 3 } });
  u = s.be.get('users/cust');
  assert.deepEqual(u.fcmTokens, [2, 4, 5, 6, 3].map(i => TOKEN + i));
  // a web subscription next to the tokens
  await s.call('POST', '/api/push', { uid: 'cust', body: { subscription: subFor('https://push.example/1') } });
  for (const i of [2, 4, 5, 6]) await s.call('DELETE', '/api/push', { uid: 'cust', body: { fcmToken: TOKEN + i } });
  const last = await s.call('DELETE', '/api/push', { uid: 'cust', body: { fcmToken: TOKEN + 3 } });
  assert.deepEqual(last.json, { ok: true, pushOn: true, count: 0 }, 'the web subscription keeps pushOn');
  const off = await s.call('DELETE', '/api/push', { uid: 'cust', body: { subscription: { endpoint: 'https://push.example/1' } } });
  assert.deepEqual(off.json, { ok: true, pushOn: false, count: 0 });
});

test('FCM message shape and token check', () => {
  assert.equal(isValidFcmToken(TOKEN), true);
  assert.equal(isValidFcmToken('short'), false);
  assert.equal(isValidFcmToken('a b'.repeat(10)), false);
  const m = fcmMessage('tok', { title: 'T', body: 'B', url: '/?cafe=c1', cafeId: 'c1', tag: 'stamp-c1' }, { ttl: 3600 });
  assert.equal(m.token, 'tok');
  assert.deepEqual(m.notification, { title: 'T', body: 'B' });
  assert.deepEqual(m.data, { title: 'T', body: 'B', url: '/?cafe=c1', cafeId: 'c1', tag: 'stamp-c1' });
  assert.equal(m.android.ttl, '3600s');
  assert.equal(m.android.notification.tag, 'stamp-c1');
  assert.equal(m.android.notification.channel_id, 'boabe');
  assert.equal(m.apns.headers['apns-collapse-id'], 'stamp-c1');
});

test('booking push text', () => {
  const ok = bookingPush('c1', { name: 'Jaded' }, 'bk1', { status: 'confirmed', type: 'Atelier', date: '2027-03-14', start: '18:00', guests: 20, reply: 'Vă așteptăm!' });
  assert.equal(ok.title, 'Jaded: rezervare confirmată');
  assert.match(ok.body, /Atelier · 14 martie, ora 18:00 · 20 persoane/);
  assert.match(ok.body, /Vă așteptăm!/);
  assert.equal(ok.url, '/?cafe=c1');
  assert.equal(ok.tag, 'booking-bk1');
  const no = bookingPush('c1', { name: 'Jaded' }, 'bk1', { status: 'declined', type: 'Eveniment privat', date: '2027-03-14', start: '10:00', guests: 1, reply: '' });
  assert.equal(no.title, 'Jaded: rezervare refuzată');
  assert.match(no.body, /1 persoană/);
});

test('notify booking: owner/manager, decided bookings only, Web Push and FCM, dead tokens pruned', async () => {
  const s = setup({ PUSH_ENABLED: 'true', FCM_ENABLED: 'true' });
  await vapid(s.env);
  seedCafe(s.be);
  s.be.put('users/maria', { uid: 'maria', name: 'Maria', pushSubs: [subFor('https://push.example/m')], fcmTokens: [TOKEN, 'gone' + TOKEN], pushOn: true });
  const bk = { uid: 'maria', name: 'Maria', type: 'Atelier', date: '2027-03-14', start: '18:00', hours: 2, guests: 20, status: 'pending', reply: '', decidedBy: '' };
  s.be.put('cafes/cafe1/bookings/bk1', bk);
  s.be.put('cafes/cafe1/bookings/bk2', Object.assign({}, bk, { status: 'declined', reply: 'Suntem închiși' }));

  const n = (uid, body) => s.call('POST', '/api/notify', { uid, body });
  assert.equal((await n('bar1', { type: 'booking', bookingId: 'bk1' })).status, 403);
  assert.deepEqual((await n('own1', { type: 'booking', bookingId: '../x' })).json, { ok: false, error: 'invalid', field: 'bookingId' });
  assert.deepEqual((await n('own1', { type: 'booking', bookingId: 'nope' })).json, { ok: false, error: 'not-found' });
  assert.deepEqual((await n('own1', { type: 'booking', bookingId: 'bk1' })).json, { ok: false, error: 'not-decided' });

  s.be.put('cafes/cafe1/bookings/bk1', Object.assign({}, bk, { status: 'confirmed', reply: 'Vă așteptăm!', decidedBy: 'own1' }));
  const r = await n('man1', { type: 'booking', bookingId: 'bk1' });
  assert.deepEqual(r.json, { ok: true, push: 2 }, r.text);
  assert.equal(s.be.pushes.length, 1);
  assert.equal(s.be.fcm.length, 2);
  assert.equal(s.be.fcm[0].body.message.notification.title, 'Cafeneaua Ta: rezervare confirmată');
  assert.equal(s.be.fcm[0].body.message.data.tag, 'booking-bk1');
  const u = s.be.get('users/maria');
  assert.deepEqual(u.fcmTokens, [TOKEN], 'the unregistered token was pruned');
  assert.equal(u.pushSubs.length, 1);
  assert.equal(u.pushOn, true);

  const r2 = await n('own1', { type: 'booking', bookingId: 'bk2' });
  assert.deepEqual(r2.json, { ok: true, push: 2 });
  assert.equal(s.be.fcm[2].body.message.notification.title, 'Cafeneaua Ta: rezervare refuzată');

  // FCM off: only Web Push
  s.env.FCM_ENABLED = 'false';
  assert.deepEqual((await n('own1', { type: 'booking', bookingId: 'bk2' })).json, { ok: true, push: 1 });
  // the customer has no channels
  s.be.put('users/maria', { uid: 'maria', name: 'Maria', pushSubs: [], fcmTokens: [], pushOn: false });
  assert.deepEqual((await n('own1', { type: 'booking', bookingId: 'bk2' })).json, { ok: true, push: 0 });
});

test('stamp push goes through FCM too', async () => {
  const s = setup({ PUSH_ENABLED: 'false', FCM_ENABLED: 'true' });
  seedCafe(s.be);
  s.be.put('users/c1', { uid: 'c1', name: 'Maria', pushSubs: [], fcmTokens: [TOKEN], pushOn: true });
  s.be.put('cafes/cafe1/cards/c1', { uid: 'c1', name: 'Maria', stamps: 3, history: [] });
  assert.deepEqual((await s.call('POST', '/api/notify', { uid: 'bar1', body: { type: 'stamp', uid: 'c1' } })).json, { ok: true, push: 1 });
  assert.equal(s.be.fcm[0].body.message.notification.title, 'Cafeneaua Ta: ștampilă nouă');
});

// ---------- app links ----------
test('app links: 404 when not configured, JSON from APPLE_TEAM_ID / ANDROID_SHA256', async () => {
  const s = setup();
  assert.equal((await s.call('GET', '/.well-known/apple-app-site-association')).status, 404);
  assert.equal((await s.call('GET', '/.well-known/assetlinks.json')).status, 404);
  assert.equal((await s.call('GET', '/.well-known/other.txt')).text, 'asset:/.well-known/other.txt');

  const fp1 = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join(':');
  const fp2 = Array.from({ length: 32 }, () => 'AB').join(':');
  const c = setup({ APPLE_TEAM_ID: 'ABCDE12345', ANDROID_SHA256: fp1 + ', ' + fp2 });
  const a = await c.call('GET', '/.well-known/apple-app-site-association');
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('content-type'), 'application/json');
  const [app, casa] = a.json.applinks.details;
  assert.deepEqual(app.appIDs, ['ABCDE12345.ro.portafiltru.app']);
  assert.deepEqual(app.components, [{ '/': '/j/*' }, { '/': '/', '?': { cafe: '*' } }]);
  assert.deepEqual(casa.appIDs, ['ABCDE12345.ro.portafiltru.casa']);
  assert.deepEqual(casa.components, [{ '/': '/staff/*' }]);

  const l = await c.call('GET', '/.well-known/assetlinks.json');
  assert.equal(l.status, 200);
  assert.equal(l.json.length, 2);
  assert.equal(l.json[0].target.package_name, 'ro.portafiltru.app');
  assert.deepEqual(l.json[0].target.sha256_cert_fingerprints, [fp1.toUpperCase(), fp2]);
  assert.equal(l.json[1].target.package_name, 'ro.portafiltru.casa');
  assert.deepEqual(l.json[1].target.sha256_cert_fingerprints, [fp1.toUpperCase(), fp2], 'casa falls back to ANDROID_SHA256');

  const d = setup({ ANDROID_SHA256: fp1, ANDROID_SHA256_CASA: fp2 });
  const l2 = await d.call('GET', '/.well-known/assetlinks.json');
  assert.deepEqual(l2.json[1].target.sha256_cert_fingerprints, [fp2]);
  assert.equal((await setup({ APPLE_TEAM_ID: 'bad' }).call('GET', '/.well-known/apple-app-site-association')).status, 404);
});

test('reviews: report (one per user, not the author, count kept on the review)', async () => {
  const s = setup();
  seedCafe(s.be);
  s.be.put('cafes/cafe1/reviews/maria', { uid: 'maria', name: 'Maria P.', stars: 1, text: 'x', hidden: false });
  const rep = (uid, body) => s.call('POST', '/api/reviews/report', { uid, body });
  assert.equal((await s.call('POST', '/api/reviews/report', { body: { cafeId: 'cafe1', uid: 'maria' } })).status, 401);
  assert.deepEqual((await rep('maria', { cafeId: 'cafe1', uid: 'maria' })).json, { ok: false, error: 'invalid', field: 'uid' });
  assert.deepEqual((await rep('ion', { cafeId: 'cafe1', uid: 'nobody' })).json, { ok: false, error: 'not-found' });
  assert.deepEqual((await rep('ion', { cafeId: 'cafe1', uid: 'maria', reason: 'Limbaj vulgar' })).json, { ok: true });
  assert.deepEqual((await rep('ion', { cafeId: 'cafe1', uid: 'maria' })).json, { ok: true });
  assert.equal(s.be.get('cafes/cafe1/reviews/maria').reportCount, 1);
  await rep('radu', { cafeId: 'cafe1', uid: 'maria' });
  assert.equal(s.be.get('cafes/cafe1/reviews/maria').reportCount, 2);
  assert.equal(s.be.get('cafes/cafe1/reviews/maria/reports/ion').reason, '');
});

test('account cleanup: bookings, reviews and reports at every café, ratings recomputed', async () => {
  const s = setup();
  seedCafe(s.be);
  s.be.put('cafes/cafe2', { name: 'Alta', status: 'active', rating: { avg: 3, count: 2 } });
  s.be.put('cafes/cafe1/bookings/b1', { uid: 'maria', status: 'pending' });
  s.be.put('cafes/cafe2/bookings/b2', { uid: 'maria', status: 'confirmed' });
  s.be.put('cafes/cafe2/bookings/b3', { uid: 'ion', status: 'pending' });
  s.be.put('cafes/cafe2/reviews/maria', { uid: 'maria', stars: 1, hidden: false });
  s.be.put('cafes/cafe2/reviews/ion', { uid: 'ion', stars: 5, hidden: false });
  s.be.put('cafes/cafe2/reviews/ion/reports/maria', { reporter: 'maria', reason: '' });
  assert.equal((await s.call('POST', '/api/account/cleanup', {})).status, 401);
  const r = await s.call('POST', '/api/account/cleanup', { uid: 'maria' });
  assert.deepEqual(r.json, { ok: true, bookings: 2, reviews: 1, reports: 1 });
  assert.equal(s.be.get('cafes/cafe1/bookings/b1'), null);
  assert.equal(s.be.get('cafes/cafe2/bookings/b2'), null);
  assert.ok(s.be.get('cafes/cafe2/bookings/b3'));
  assert.equal(s.be.get('cafes/cafe2/reviews/maria'), null);
  assert.ok(s.be.get('cafes/cafe2/reviews/ion'));
  assert.equal(s.be.get('cafes/cafe2/reviews/ion/reports/maria'), null);
  assert.deepEqual(s.be.get('cafes/cafe2').rating, { avg: 5, count: 1 });
});
