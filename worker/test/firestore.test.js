import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeValue, decodeValue, encodeFields, decodeFields, fieldPath, firestore, autoId } from '../src/lib/firestore.js';
import { createIO } from '../src/lib/io.js';

test('value encoding', () => {
  assert.deepEqual(encodeValue('x'), { stringValue: 'x' });
  assert.deepEqual(encodeValue(7), { integerValue: '7' });
  assert.deepEqual(encodeValue(-3), { integerValue: '-3' });
  assert.deepEqual(encodeValue(2.5), { doubleValue: 2.5 });
  assert.deepEqual(encodeValue(true), { booleanValue: true });
  assert.deepEqual(encodeValue(null), { nullValue: null });
  assert.deepEqual(encodeValue(new Date('2026-01-05T09:12:00.000Z')), { timestampValue: '2026-01-05T09:12:00.000Z' });
  assert.deepEqual(encodeValue([]), { arrayValue: {} });
  assert.deepEqual(encodeValue([1, 'a']), { arrayValue: { values: [{ integerValue: '1' }, { stringValue: 'a' }] } });
  assert.deepEqual(encodeValue({ a: { b: 1 } }), { mapValue: { fields: { a: { mapValue: { fields: { b: { integerValue: '1' } } } } } } });
  assert.deepEqual(encodeFields({ a: 1, skip: undefined }), { a: { integerValue: '1' } });
});

test('value decoding and round trip', () => {
  assert.equal(decodeValue({ integerValue: '42' }), 42);
  assert.equal(decodeValue({ doubleValue: 1.5 }), 1.5);
  assert.equal(decodeValue({ doubleValue: 'NaN' }).toString(), 'NaN');
  assert.equal(decodeValue({ nullValue: null }), null);
  assert.deepEqual(decodeValue({ arrayValue: {} }), []);
  assert.deepEqual(decodeValue({ mapValue: {} }), {});
  const t = decodeValue({ timestampValue: '2026-01-05T09:12:00.123456Z' });
  assert.ok(t instanceof Date);
  assert.equal(t.toISOString(), '2026-01-05T09:12:00.123Z');
  const doc = {
    name: 'Cafe', stamps: 3, ratio: 0.25, active: false, none: null, at: new Date('2026-02-01T00:00:00.000Z'),
    offers: [{ id: 'abcd', days: 14, tags: ['a', 'b'] }], brand: { c1: '#000000', nested: { deep: [1, [2]] } }
  };
  assert.deepEqual(decodeFields(encodeFields(doc)), doc);
});

test('field paths are quoted only when needed', () => {
  assert.equal(fieldPath('brand.c1'), 'brand.c1');
  assert.equal(fieldPath('a-b'), '`a-b`');
  assert.equal(fieldPath('__name__'), '__name__');
});

test('client builds the right REST calls', async () => {
  const seen = [];
  const io = createIO({ EMULATOR: '1', FIREBASE_PROJECT_ID: 'demo-boabe', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, {
    fetchImpl: async (url, init) => {
      seen.push({ url, init });
      if (url.endsWith(':runQuery')) return new Response(JSON.stringify([{ readTime: 'x' }]));
      if (init.method === 'GET') return new Response('{"error":{"status":"NOT_FOUND"}}', { status: 404 });
      return new Response(JSON.stringify({ name: 'projects/demo-boabe/databases/(default)/documents/cafes/a', fields: {}, updateTime: 't' }));
    }
  });
  const db = firestore(io);
  assert.equal(await db.get('cafes/a'), null);
  assert.equal(seen[0].url, 'http://127.0.0.1:8080/v1/projects/demo-boabe/databases/(default)/documents/cafes/a');
  assert.equal(seen[0].init.headers.authorization, 'Bearer owner');
  await db.update('cafes/a', { status: 'paused', plan: 'pro' }, { updateTime: '2026-01-01T00:00:00Z' });
  assert.ok(seen[1].url.endsWith('/documents:commit'));
  const w = JSON.parse(seen[1].init.body).writes[0];
  assert.equal(w.update.name, 'projects/demo-boabe/databases/(default)/documents/cafes/a');
  assert.deepEqual(w.updateMask.fieldPaths, ['status', 'plan']);
  assert.deepEqual(w.currentDocument, { updateTime: '2026-01-01T00:00:00Z' });
  assert.deepEqual(await db.query('cafes/a/cards', { where: [['slug', '==', 'x']], limit: 5, startAfter: 'cafes/a/cards/z' }), []);
  const q = JSON.parse(seen[2].init.body).structuredQuery;
  assert.ok(seen[2].url.endsWith('/documents/cafes/a:runQuery'));
  assert.deepEqual(q.from, [{ collectionId: 'cards' }]);
  assert.equal(q.where.fieldFilter.op, 'EQUAL');
  assert.equal(q.orderBy[0].field.fieldPath, '__name__');
  assert.equal(q.startAt.values[0].referenceValue, 'projects/demo-boabe/databases/(default)/documents/cafes/a/cards/z');
  assert.equal(q.limit, 5);
  assert.equal(io.used, 3);
});

test('autoId', () => {
  const id = autoId();
  assert.match(id, /^[A-Za-z0-9]{20}$/);
  assert.notEqual(id, autoId());
});
