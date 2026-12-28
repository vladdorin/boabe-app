// Parity: worker/src/lib/offers.js must decide exactly like public/shared/boabe.js on a phone in Romania,
// whatever the time zone of the machine running the Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as W from '../src/lib/offers.js';
import { defaultCafe } from '../src/lib/defaults.js';

function loadBrowser() {
  const src = readFileSync(new URL('../../public/shared/boabe.js', import.meta.url), 'utf8');
  const ctx = { window: {}, location: { hostname: 'boabe.ro' }, crypto: globalThis.crypto, console };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.window.Boabe;
}

const DAY = 86400000;
const visit = (type, at, extra) => Object.assign({ type, at: new Date(at).toISOString() }, extra || {});
const OFFERS = [
  { id: 'back14', active: true, trigger: 'inactive', days: 14, validDays: 7, reward: 'percent', value: 20, product: 'espresso', title: '' },
  { id: 'back30', active: true, trigger: 'inactive', days: 30, validDays: 0, reward: 'free', value: 0, product: '', title: 'Revino!' },
  { id: 'welc', active: true, trigger: 'welcome', validDays: 3, reward: 'stamp', value: 2, product: '', title: '' },
  { id: 'camp1', active: true, trigger: 'campaign', start: '2026-03-28', end: '2026-03-30', reward: 'amount', value: 5, product: 'latte', notifyOn: '' },
  { id: 'camp2', active: true, trigger: 'campaign', start: '2026-10-24', end: '2026-10-25', reward: 'percent', value: 10, product: '' },
  { id: 'off', active: false, trigger: 'inactive', days: 1, validDays: 0, reward: 'percent', value: 50, product: '' }
];
// Late-evening and just-after-midnight visits (Bucharest), around both DST changes.
const CARDS = [
  { createdAt: new Date('2026-03-01T10:00:00Z'), history: [visit('stamp', '2026-03-13T21:30:00Z')] },          // 23:30 local
  { createdAt: new Date('2026-03-01T10:00:00Z'), history: [visit('stamp', '2026-03-13T22:30:00Z')] },          // 00:30 next day local
  { createdAt: new Date('2026-03-01T10:00:00Z'), history: [visit('redeem', '2026-10-10T21:10:00Z'), visit('offer', '2026-10-20T08:00:00Z', { offerId: 'back14' })] },
  { createdAt: new Date('2026-03-27T22:15:00Z'), history: [visit('join', '2026-03-27T22:15:00Z')] },           // new card, welcome
  { createdAt: new Date('2026-03-01T10:00:00Z'), history: [visit('stamp', '2026-02-20T12:00:00Z'), visit('offer', '2026-03-29T09:00:00Z', { offerId: 'camp1' })] },
  { createdAt: new Date('2026-09-01T10:00:00Z'), history: [visit('stamp', '2026-09-25T20:59:00Z'), visit('bonus', '2026-10-01T10:00:00Z', { n: 1 })] },
  { createdAt: null, history: [] }
];
function nows() {
  const out = [];
  for (const [from, to] of [['2026-03-25T00:00:00Z', '2026-04-20T00:00:00Z'], ['2026-10-08T00:00:00Z', '2026-11-05T00:00:00Z']]) {
    for (let t = Date.parse(from); t < Date.parse(to); t += 5 * 3600000 + 17 * 60000) out.push(new Date(t));
  }
  out.push(new Date('2026-03-27T21:59:59.999Z'), new Date('2026-03-27T22:00:00.000Z'), new Date('2026-03-30T20:59:59.999Z'), new Date('2026-03-30T21:00:00.000Z'));
  return out;
}
const summarize = list => list.map(o => o.id + '@' + (o.until ? o.until.getTime() : '-')).join(',');

test('eligibleOffers matches boabe.js (phone in Bucharest) even when the Worker runs in another zone', () => {
  process.env.TZ = 'Europe/Bucharest';
  const B = loadBrowser();
  const expected = [];
  for (const card of CARDS) for (const now of nows()) expected.push(summarize(B.eligibleOffers(OFFERS, card, now)));
  const lastVisits = CARDS.map(c => { const d = B.lastVisit(c); return d ? d.getTime() : null; });

  for (const tz of ['UTC', 'America/New_York', 'Europe/Bucharest']) {
    process.env.TZ = tz;
    const got = [];
    for (const card of CARDS) for (const now of nows()) got.push(summarize(W.eligibleOffers(OFFERS, card, now)));
    assert.equal(got.length, expected.length);
    for (let i = 0; i < got.length; i++) assert.equal(got[i], expected[i], tz + ' case ' + i);
    assert.deepEqual(CARDS.map(c => { const d = W.lastVisit(c); return d ? d.getTime() : null; }), lastVisits);
  }
  assert.ok(expected.some(s => s.includes('back14')) && expected.some(s => s.includes('welc')) && expected.some(s => s.includes('camp1')), 'cases cover the triggers');
  process.env.TZ = 'Europe/Bucharest';
});

test('texts and defaults match boabe.js', () => {
  process.env.TZ = 'Europe/Bucharest';
  const B = loadBrowser();
  for (const o of OFFERS) {
    assert.equal(W.offerRewardText(o), B.offerRewardText(o));
    assert.equal(W.offerTitle(o), B.offerTitle(o));
  }
  const until = new Date('2026-03-30T20:59:59.999Z');
  assert.equal(W.offerUntilText({ until }), B.offerUntilText({ until }));
  for (const n of ['Cafeneaua Ta', '  x ', '', 'O cafenea cu un nume foarte foarte foarte lung de tot']) {
    assert.deepEqual(JSON.parse(JSON.stringify(B.defaultCafe(n))), defaultCafe(n));
  }
  assert.deepEqual([...B.VISIT_TYPES], W.VISIT_TYPES);
});
