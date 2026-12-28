import test from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../src/lib/validate.js';
import { isValidSubscription } from '../src/lib/webpush.js';
import { defaultCafe, onColor } from '../src/lib/defaults.js';
import { todayBucharest, dayString } from '../src/lib/dates.js';

test('slugs', () => {
  assert.equal(v.cleanSlug('cafeneaua-ta'), 'cafeneaua-ta');
  for (const bad of ['ab', 'Cafe', 'a b c', 'x'.repeat(41), 'ăăă', '../etc', 7, null]) assert.equal(v.cleanSlug(bad), null, String(bad));
});

test('emails, names, passwords, roles, plans, ids', () => {
  assert.equal(v.cleanEmail(' Ana@Cafenea.RO '), 'ana@cafenea.ro');
  for (const bad of ['ana', 'ana@', '@x.ro', 'a b@x.ro', 'a@x', 'a@-x.ro', 5]) assert.equal(v.cleanEmail(bad), null, String(bad));
  assert.equal(v.cleanPersonName('  Ana Popescu '), 'Ana Popescu');
  assert.equal(v.cleanPersonName(''), null);
  assert.equal(v.cleanPersonName('a\nb'), null);
  assert.equal(v.cleanCafeName('x'.repeat(41)), null);
  assert.equal(v.cleanPassword('1234567'), null);
  assert.equal(v.cleanPassword('12345678'), '12345678');
  assert.equal(v.cleanStaffRole('owner'), null);
  assert.equal(v.cleanStaffRole('barista'), 'barista');
  assert.equal(v.cleanPlan('retea'), 'retea');
  assert.equal(v.cleanPlan('gold'), null);
  assert.equal(v.cleanStatus('paused'), 'paused');
  assert.equal(v.cleanUid('a/b'), null);
  assert.equal(v.cleanUid('Xy_9-'), 'Xy_9-');
  assert.equal(v.cleanOfferId('k3x9a1'), 'k3x9a1');
  assert.equal(v.cleanOfferId('K3'), null);
});

test('push subscriptions', () => {
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
  const auth = Buffer.alloc(16, 2).toString('base64url');
  assert.equal(isValidSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh, auth } }), true);
  assert.equal(isValidSubscription({ endpoint: 'http://x.ro/a', keys: { p256dh, auth } }), false);
  assert.equal(isValidSubscription({ endpoint: 'https://x.ro/a', keys: { p256dh: 'abc', auth } }), false);
  assert.equal(isValidSubscription(null), false);
});

test('defaults and Bucharest dates', () => {
  const c = defaultCafe('  Cafeneaua Ta ');
  assert.equal(c.name, 'Cafeneaua Ta');
  assert.equal(c.brand.ini, 'CT');
  assert.equal(c.program.stamps, 9);
  assert.equal(onColor('#ffffff'), '#1b1714');
  assert.equal(onColor('#0e4a43'), '#ffffff');
  // 22:30 UTC on 31 Dec is already 1 Jan in Bucharest (UTC+2)
  assert.equal(todayBucharest(new Date('2026-12-31T22:30:00Z')), '2027-01-01');
  assert.equal(dayString(new Date('2026-07-15T20:59:00Z')), '2026-07-15');
  assert.equal(dayString(new Date('2026-07-15T21:00:00Z')), '2026-07-16');   // UTC+3 in summer
});
