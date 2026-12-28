import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/index.js';
import { runCron, dueCampaigns } from '../src/cron.js';
import { createBackend, emulatorToken, ENV } from './_mock.js';

process.env.TZ = 'UTC';   // the Worker must not depend on the machine's zone

function setup() {
  const be = createBackend();
  const env = Object.assign({}, ENV, { ASSETS: { fetch: async req => new Response('asset:' + new URL(req.url).pathname) } });
  const call = async (method, path, { uid, body, token } = {}) => {
    const headers = {};
    if (uid || token) headers.authorization = 'Bearer ' + (token || emulatorToken(uid));
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await handle(new Request('http://localhost:8787' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, {}, { fetchImpl: be.fetchImpl });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (_) { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  return { be, env, call };
}

function seedCafe(be, { id = 'cafe1', status = 'active', offers = [] } = {}) {
  be.put('cafes/' + id, { name: 'Cafeneaua Ta', slug: 'cafeneaua-ta', status, plan: 'start', brand: { c1: '#0e4a43', c2: '#ffb347', ini: 'CT' }, program: { stamps: 9, reward: 'A 10-a cafea e din partea casei' }, info: {}, legal: {}, offers });
  for (const [uid, role] of [['own1', 'owner'], ['man1', 'manager'], ['bar1', 'barista']]) {
    be.put('cafes/' + id + '/staff/' + uid, { name: uid, email: uid + '@x.ro', role });
    be.put('staffIndex/' + uid, { cafeId: id, role });
    be.users.set(uid, { email: uid + '@x.ro' });
  }
}

test('non-API paths go to the static assets, unknown API paths are JSON 404', async () => {
  const { call } = setup();
  assert.equal((await call('GET', '/staff/')).text, 'asset:/staff/');
  const r = await call('GET', '/api/nope');
  assert.equal(r.status, 404);
  assert.deepEqual(r.json, { ok: false, error: 'not-found' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await call('GET', '/api/staff')).status, 405);
});

test('authentication is required and checked', async () => {
  const { call } = setup();
  assert.deepEqual((await call('GET', '/api/admin/cafes')).json, { ok: false, error: 'unauthenticated' });
  assert.equal((await call('GET', '/api/admin/cafes', { token: 'not.a.jwt' })).status, 401);
  assert.equal((await call('GET', '/api/admin/cafes', { token: emulatorToken('x', { aud: 'other' }) })).status, 401);
  assert.equal((await call('GET', '/api/admin/cafes', { token: emulatorToken('x', { exp: 1 }) })).status, 401);
  assert.deepEqual((await call('GET', '/api/admin/cafes', { uid: 'random' })).json, { ok: false, error: 'forbidden' });
});

test('admin: create café, list it, reject duplicate slug and email, patch status', async () => {
  const { be, call } = setup();
  be.put('platformAdmins/adm', { email: 'adm@boabe.ro' });
  const body = { name: 'Cafeneaua Ta', slug: 'cafeneaua-ta', ownerName: 'Ana Pop', ownerEmail: 'Ana@Cafe.ro', ownerPassword: 'secret123', plan: 'pro' };
  for (const [field, bad] of [['slug', 'Bad Slug'], ['ownerPassword', 'short'], ['plan', 'gold'], ['ownerEmail', 'x'], ['name', '']]) {
    const r = await call('POST', '/api/admin/cafes', { uid: 'adm', body: Object.assign({}, body, { [field]: bad }) });
    assert.equal(r.status, 400, field);
    assert.deepEqual(r.json, { ok: false, error: 'invalid', field });
  }
  const r = await call('POST', '/api/admin/cafes', { uid: 'adm', body });
  assert.equal(r.status, 200, r.text);
  const { cafeId, ownerUid } = r.json;
  assert.equal(r.json.joinPath, '/j/cafeneaua-ta');
  const cafe = be.get('cafes/' + cafeId);
  assert.equal(cafe.slug, 'cafeneaua-ta');
  assert.equal(cafe.plan, 'pro');
  assert.equal(cafe.status, 'active');
  assert.equal(cafe.program.stamps, 9);
  assert.ok(cafe.createdAt instanceof Date);
  assert.deepEqual(be.get('staffIndex/' + ownerUid), { cafeId, role: 'owner' });
  assert.equal(be.get('cafes/' + cafeId + '/staff/' + ownerUid).email, 'ana@cafe.ro');

  assert.deepEqual((await call('POST', '/api/admin/cafes', { uid: 'adm', body })).json, { ok: false, error: 'slug-taken' });
  const dupEmail = await call('POST', '/api/admin/cafes', { uid: 'adm', body: Object.assign({}, body, { slug: 'alta-cafenea' }) });
  assert.deepEqual(dupEmail.json, { ok: false, error: 'email-exists' });
  assert.equal([...be.docs.keys()].filter(k => /^cafes\/[^/]+$/.test(k)).length, 1, 'the café created before EMAIL_EXISTS was removed');

  const list = await call('GET', '/api/admin/cafes', { uid: 'adm' });
  assert.equal(list.json.cafes.length, 1);
  assert.equal(list.json.cafes[0].cards, 0);
  assert.equal(list.json.cafes[0].slug, 'cafeneaua-ta');

  assert.deepEqual((await call('PATCH', '/api/admin/cafes/' + cafeId, { uid: 'adm', body: { status: 'paused' } })).json, { ok: true, cafeId, status: 'paused' });
  assert.equal(be.get('cafes/' + cafeId).status, 'paused');
  assert.equal((await call('PATCH', '/api/admin/cafes/' + cafeId, { uid: 'adm', body: {} })).status, 400);
  assert.equal((await call('PATCH', '/api/admin/cafes/nope', { uid: 'adm', body: { plan: 'pro' } })).status, 404);
  assert.equal((await call('PATCH', '/api/admin/cafes/' + cafeId, { uid: ownerUid, body: { plan: 'retea' } })).status, 403);
});

test('admin: a failing staff write removes the owner account and the café', async () => {
  const { be, call } = setup();
  be.put('platformAdmins/adm', {});
  be.failNext.commit = true;
  const r = await call('POST', '/api/admin/cafes', { uid: 'adm', body: { name: 'X Cafe', slug: 'x-cafe', ownerName: 'X', ownerEmail: 'x@x.ro', ownerPassword: 'secret123' } });
  assert.equal(r.status, 500);
  assert.equal(be.users.size, 0);
  assert.equal([...be.docs.keys()].filter(k => k.startsWith('cafes/')).length, 0);
});

test('staff: roles decide who may add and remove whom', async () => {
  const { be, call } = setup();
  seedCafe(be);
  const nb = { name: 'Ion', email: 'ion@x.ro', password: 'parola123', role: 'barista' };
  assert.equal((await call('POST', '/api/staff', { uid: 'bar1', body: nb })).status, 403);
  assert.equal((await call('POST', '/api/staff', { uid: 'stranger', body: nb })).status, 403);
  assert.deepEqual((await call('POST', '/api/staff', { uid: 'man1', body: Object.assign({}, nb, { role: 'manager' }) })).json, { ok: false, error: 'forbidden' });
  assert.deepEqual((await call('POST', '/api/staff', { uid: 'own1', body: Object.assign({}, nb, { role: 'owner' }) })).json, { ok: false, error: 'invalid', field: 'role' });
  assert.deepEqual((await call('POST', '/api/staff', { uid: 'own1', body: Object.assign({}, nb, { password: '1234567' }) })).json, { ok: false, error: 'invalid', field: 'password' });

  const ok = await call('POST', '/api/staff', { uid: 'man1', body: nb });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.staff.role, 'barista');
  assert.deepEqual(be.get('staffIndex/' + ok.json.uid), { cafeId: 'cafe1', role: 'barista' });
  assert.deepEqual((await call('POST', '/api/staff', { uid: 'own1', body: nb })).json, { ok: false, error: 'email-exists' });
  const mgr = await call('POST', '/api/staff', { uid: 'own1', body: { name: 'M', email: 'm2@x.ro', password: 'parola123', role: 'manager' } });
  assert.equal(mgr.status, 200);

  assert.equal((await call('DELETE', '/api/staff/own1', { uid: 'man1' })).status, 403, 'nobody deletes the owner');
  assert.equal((await call('DELETE', '/api/staff/' + mgr.json.uid, { uid: 'man1' })).status, 403, 'manager deletes only baristas');
  assert.equal((await call('DELETE', '/api/staff/' + ok.json.uid, { uid: 'bar1' })).status, 403);
  assert.equal((await call('DELETE', '/api/staff/nobody', { uid: 'own1' })).status, 404);
  assert.deepEqual((await call('DELETE', '/api/staff/' + ok.json.uid, { uid: 'man1' })).json, { ok: true, uid: ok.json.uid });
  assert.equal(be.get('staffIndex/' + ok.json.uid), null);
  assert.equal(be.get('cafes/cafe1/staff/' + ok.json.uid), null);
  assert.equal(be.users.has(ok.json.uid), false);
  assert.equal((await call('DELETE', '/api/staff/' + mgr.json.uid, { uid: 'own1' })).status, 200);
});

test('staff of another café cannot be deleted', async () => {
  const { be, call } = setup();
  seedCafe(be);
  be.put('cafes/cafe2/staff/b2', { role: 'barista' });
  be.put('staffIndex/b2', { cafeId: 'cafe2', role: 'barista' });
  assert.equal((await call('DELETE', '/api/staff/b2', { uid: 'own1' })).status, 404);
});

test('join links redirect by slug', async () => {
  const { be, call } = setup();
  seedCafe(be);
  const r = await call('GET', '/j/cafeneaua-ta');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'http://localhost:8787/?join=cafe1');
  assert.equal((await call('GET', '/j/nu-exista')).status, 404);
  assert.equal((await call('GET', '/j/BAD!')).status, 404);
});

const subFor = endpoint => ({
  endpoint,
  keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.from('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5', 'hex')]).toString('base64url'), auth: Buffer.alloc(16, 7).toString('base64url') }
});

test('push subscriptions are saved (max 5) and removed', async () => {
  const { be, call } = setup();
  assert.deepEqual((await call('POST', '/api/push', { uid: 'cust', body: { subscription: subFor('https://push.example/1') } })).json, { ok: false, error: 'no-user' });
  be.put('users/cust', { uid: 'cust', email: 'c@x.ro', pushSubs: [], pushOn: false });
  assert.equal((await call('POST', '/api/push', { uid: 'cust', body: { subscription: { endpoint: 'http://insecure' } } })).status, 400);
  for (let i = 1; i <= 6; i++) assert.equal((await call('POST', '/api/push', { uid: 'cust', body: { subscription: subFor('https://push.example/' + i) } })).status, 200);
  let u = be.get('users/cust');
  assert.equal(u.pushSubs.length, 5);
  assert.equal(u.pushSubs[0].endpoint, 'https://push.example/2');
  assert.equal(u.pushOn, true);
  const r = await call('DELETE', '/api/push', { uid: 'cust', body: { subscription: { endpoint: 'https://push.example/2' } } });
  assert.deepEqual(r.json, { ok: true, pushOn: true, count: 4 });
});

test('notify: campaign roles, validation and sending', async () => {
  const { be, env, call } = setup();
  const camp = { id: 'camp01', name: 'Toamna', active: true, trigger: 'campaign', start: '2026-12-01', end: '2027-01-15', notifyOn: '', reward: 'percent', value: 15, product: 'latte', title: '', notifiedAt: '' };
  seedCafe(be, { offers: [camp, { id: 'back01', active: true, trigger: 'inactive', days: 14, validDays: 7, reward: 'free', value: 0 }] });
  be.put('users/c1', { uid: 'c1', email: 'c1@x.ro', name: 'Maria', pushSubs: [subFor('https://push.example/c1'), subFor('https://push.example/gone')], pushOn: true });
  be.put('cafes/cafe1/cards/c1', { uid: 'c1', name: 'Maria', stamps: 2, history: [], consentMarketing: true });
  be.put('users/c2', { uid: 'c2', email: 'c2@x.ro', name: 'Ion', pushSubs: [], pushOn: false });
  be.put('cafes/cafe1/cards/c2', { uid: 'c2', name: 'Ion', stamps: 0, history: [], consentMarketing: false });

  assert.equal((await call('POST', '/api/notify', { uid: 'bar1', body: { type: 'campaign', offerId: 'camp01' } })).status, 403);
  assert.deepEqual((await call('POST', '/api/notify', { uid: 'own1', body: { type: 'campaign', offerId: 'back01' } })).json, { ok: false, error: 'offer-not-found' });
  assert.deepEqual((await call('POST', '/api/notify', { uid: 'own1', body: { type: 'nope' } })).json, { ok: false, error: 'invalid', field: 'type' });

  env.PUSH_ENABLED = 'true';
  const vk = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vk.publicKey)).toString('base64url');
  env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vk.privateKey)).d;
  const r = await call('POST', '/api/notify', { uid: 'man1', body: { type: 'campaign', offerId: 'camp01' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.done, true);
  assert.equal(r.json.push, 1);
  assert.ok(r.json.notifiedAt);
  assert.equal(be.get('cafes/cafe1').offers[0].notifiedAt, r.json.notifiedAt);
  assert.equal(be.get('users/c1').pushSubs.length, 1, 'the 410 subscription was pruned');
  assert.ok(be.get('cafes/cafe1/sends/c1_camp01'));
  assert.deepEqual((await call('POST', '/api/notify', { uid: 'own1', body: { type: 'campaign', offerId: 'camp01' } })).json, { ok: false, error: 'already-sent' });

  const s = await call('POST', '/api/notify', { uid: 'bar1', body: { type: 'stamp', uid: 'c1' } });
  assert.deepEqual(s.json, { ok: true, push: 1 });
  assert.equal((await call('POST', '/api/notify', { uid: 'bar1', body: { type: 'stamp', uid: 'nobody' } })).status, 404);
});

test('dueCampaigns: notifyOn day, or first day when empty; not before, not after the end, not twice', () => {
  const base = { active: true, trigger: 'campaign', start: '2026-12-20', end: '2027-01-05', notifyOn: '' };
  const ids = (offers, today) => dueCampaigns(offers, today).map(o => o.id);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base)], '2026-12-19'), []);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base)], '2026-12-20'), ['a']);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base, { notifyOn: '2026-12-18' })], '2026-12-18'), ['a']);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base, { notifyOn: '2026-12-22' })], '2026-12-21'), []);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base, { notifiedAt: '2026-12-20T07:00:00Z' })], '2026-12-21'), []);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base)], '2027-01-06'), []);
  assert.deepEqual(ids([Object.assign({ id: 'a' }, base, { active: false })], '2026-12-20'), []);
});

test('cron: win-back once per pause, campaigns once, paused cafés skipped, stops at the budget', async () => {
  const { be, env } = setup();
  env.PUSH_ENABLED = 'true';
  const vk = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  env.VAPID_PUBLIC_KEY = Buffer.from(await crypto.subtle.exportKey('raw', vk.publicKey)).toString('base64url');
  env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vk.privateKey)).d;
  const now = new Date('2026-12-28T07:00:00Z');
  const back = { id: 'back01', active: true, trigger: 'inactive', days: 14, validDays: 7, reward: 'percent', value: 20, product: 'espresso' };
  const camp = { id: 'camp01', active: true, trigger: 'campaign', start: '2026-12-28', end: '2027-01-03', notifyOn: '', reward: 'free', product: 'cornul', notifiedAt: '' };
  seedCafe(be, { offers: [back, camp] });
  be.put('cafes/paused1', { name: 'Pauză', slug: 'pauza', status: 'paused', offers: [camp] });
  be.put('cafes/paused1/cards/c1', { uid: 'c1', history: [] });
  be.put('users/c1', { uid: 'c1', name: 'Maria', email: 'c1@x.ro', pushSubs: [subFor('https://push.example/c1')], pushOn: true });
  be.put('cafes/cafe1/cards/c1', { uid: 'c1', name: 'Maria', stamps: 4, consentMarketing: true, history: [{ type: 'stamp', n: 1, at: '2026-12-10T10:00:00.000Z' }] });

  const s1 = await runCron(env, { now, fetchImpl: be.fetchImpl });
  assert.equal(s1.cafes, 1, 'only the active café');
  assert.equal(s1.push, 2, 'one win-back and one campaign push');
  assert.deepEqual(s1.campaignsDone, ['cafe1/camp01']);
  assert.ok(be.get('cafes/cafe1/sends/c1_back01'));
  assert.equal(be.get('cafes/cafe1/sends/c1_back01').lastVisit, '2026-12-10T10:00:00.000Z');
  assert.ok(be.get('cafes/cafe1').offers[1].notifiedAt);

  const s2 = await runCron(env, { now: new Date('2026-12-29T07:00:00Z'), fetchImpl: be.fetchImpl });
  assert.equal(s2.push, 0, 'nothing twice');

  // a new visit starts a new pause: after 14 more days the win-back goes out again
  be.put('cafes/cafe1/cards/c1', { uid: 'c1', name: 'Maria', stamps: 5, consentMarketing: true, history: [{ type: 'stamp', n: 1, at: '2027-01-02T10:00:00.000Z' }] });
  const s3 = await runCron(env, { now: new Date('2027-01-17T07:00:00Z'), fetchImpl: be.fetchImpl });
  assert.equal(s3.push, 1);

  // a tiny budget stops early instead of crashing
  const s4 = await runCron(env, { now: new Date('2027-01-17T07:00:00Z'), fetchImpl: be.fetchImpl, limit: 2 });
  assert.equal(s4.stoppedEarly, true);
  assert.ok(s4.used <= 2);
});
