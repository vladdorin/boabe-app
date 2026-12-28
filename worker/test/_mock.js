// Test helper (no tests here): an in-memory fake of the Firestore REST API and the Identity Toolkit
// admin endpoints, enough for the Worker's calls, plus unsigned emulator-style ID tokens.
import { encodeFields, decodeFields, encodeValue, decodeValue } from '../src/lib/firestore.js';

const b64u = s => Buffer.from(s).toString('base64url');
export function emulatorToken(uid, { project = 'demo-boabe', exp = Math.floor(Date.now() / 1000) + 3600, email = uid + '@test.ro', aud } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return b64u(JSON.stringify({ alg: 'none', typ: 'JWT' })) + '.' +
    b64u(JSON.stringify({ iss: 'https://securetoken.google.com/' + project, aud: aud || project, sub: uid, user_id: uid, email, iat: now - 10, auth_time: now - 10, exp })) + '.';
}

export const ENV = {
  EMULATOR: '1', FIREBASE_PROJECT_ID: 'demo-boabe', FIRESTORE_EMULATOR_HOST: 'fs.test', AUTH_EMULATOR_HOST: 'auth.test',
  PUSH_ENABLED: 'false', EMAIL_ENABLED: 'false', SUBREQUEST_BUDGET: '500'
};

export function createBackend({ project = 'demo-boabe' } = {}) {
  const root = 'projects/' + project + '/databases/(default)/documents';
  const docs = new Map();   // path -> { fields, updateTime, createTime }
  const users = new Map();  // uid -> { email, password, displayName }
  const calls = [];
  const pushes = [];
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + (++clock)).toISOString().replace('Z', '000Z');
  const failNext = {};      // e.g. failNext.commit = true

  const nameOf = p => root + '/' + p;
  const docJson = p => { const d = docs.get(p); return { name: nameOf(p), fields: d.fields, updateTime: d.updateTime, createTime: d.createTime }; };
  const reply = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const err = (status, code, message = code) => reply(status, { error: { code: status, status: code, message } });

  function checkPre(p, pre) {
    if (!pre) return null;
    const d = docs.get(p);
    if (pre.exists === true && !d) return 'NOT_FOUND';
    if (pre.exists === false && d) return 'ALREADY_EXISTS';
    if (pre.updateTime && (!d || d.updateTime !== pre.updateTime)) return 'FAILED_PRECONDITION';
    return null;
  }
  function applyUpdate(p, fields, mask, transforms) {
    const now = stamp();
    const cur = docs.get(p);
    let next;
    if (mask) {
      next = Object.assign({}, cur ? cur.fields : {});
      for (const f of mask) { if (f in fields) next[f] = fields[f]; else delete next[f]; }
    } else next = fields || {};
    for (const t of transforms || []) next[t.fieldPath] = { timestampValue: new Date().toISOString() };
    docs.set(p, { fields: next, updateTime: now, createTime: cur ? cur.createTime : now });
  }

  function matches(d, where) {
    if (!where) return true;
    const filters = where.compositeFilter ? where.compositeFilter.filters : [where];
    return filters.every(f => {
      const ff = f.fieldFilter;
      const val = ff.field.fieldPath.split('.').reduce((o, k) => o && o[k], decodeFields(d.fields));
      const want = decodeValue(ff.value);
      if (ff.op === 'EQUAL') return val === want;
      throw new Error('mock: op ' + ff.op);
    });
  }
  function runQuery(parentPath, q) {
    const coll = q.from[0].collectionId;
    const prefix = parentPath ? parentPath + '/' + coll + '/' : coll + '/';
    let list = [...docs.keys()].filter(p => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).sort();
    list = list.filter(p => matches(docs.get(p), q.where));
    if (q.startAt) {
      const after = q.startAt.values[0].referenceValue.slice(root.length + 1);
      list = list.filter(p => q.startAt.before ? p >= after : p > after);
    }
    if (q.limit) list = list.slice(0, q.limit);
    return list;
  }

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = init.method || 'GET';
    const body = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ method, url, body, headers: init.headers || {} });

    if (u.host === 'auth.test') {
      const p = u.pathname.replace('/identitytoolkit.googleapis.com/v1/projects/' + project, '');
      if (p === '/accounts') {
        if (failNext.createUser) { delete failNext.createUser; return err(500, 'INTERNAL'); }
        if ([...users.values()].some(x => x.email === body.email)) return reply(400, { error: { code: 400, message: 'EMAIL_EXISTS' } });
        const uid = 'u' + (users.size + 1) + Math.random().toString(36).slice(2, 8);
        users.set(uid, { email: body.email, password: body.password, displayName: body.displayName });
        return reply(200, { localId: uid, email: body.email });
      }
      if (p === '/accounts:delete') {
        if (!users.has(body.localId)) return reply(400, { error: { code: 400, message: 'USER_NOT_FOUND' } });
        users.delete(body.localId);
        return reply(200, {});
      }
      return err(404, 'NOT_FOUND');
    }

    if (u.host === 'fs.test') {
      const base = '/v1/' + root;
      let p = decodeURIComponent(u.pathname);
      if (p === base.replace(/\/documents$/, '/documents:batchGet')) {
        return reply(200, body.documents.map(n => { const path = n.slice(root.length + 1); return docs.has(path) ? { found: docJson(path) } : { missing: n }; }));
      }
      if (p === base.replace(/\/documents$/, '/documents:commit')) {
        if (failNext.commit) { delete failNext.commit; return err(500, 'INTERNAL'); }
        for (const w of body.writes) {
          const path = (w.update ? w.update.name : w.delete).slice(root.length + 1);
          const bad = checkPre(path, w.currentDocument);
          if (bad) return err(bad === 'FAILED_PRECONDITION' ? 400 : bad === 'NOT_FOUND' ? 404 : 409, bad);
        }
        for (const w of body.writes) {
          if (w.delete) docs.delete(w.delete.slice(root.length + 1));
          else applyUpdate(w.update.name.slice(root.length + 1), w.update.fields, w.updateMask && w.updateMask.fieldPaths, w.updateTransforms);
        }
        return reply(200, { writeResults: body.writes.map(() => ({})), commitTime: stamp() });
      }
      if (p.endsWith(':runQuery') || p.endsWith(':runAggregationQuery')) {
        const agg = p.endsWith(':runAggregationQuery');
        const parentPath = p.slice(base.length + 1).replace(/:run(Aggregation)?Query$/, '').replace(/^\/?/, '');
        const q = agg ? body.structuredAggregationQuery.structuredQuery : body.structuredQuery;
        const list = runQuery(p.startsWith(base + ':') ? '' : parentPath, q);
        if (agg) return reply(200, [{ result: { aggregateFields: { n: { integerValue: String(list.length) } } }, readTime: stamp() }]);
        return reply(200, list.length ? list.map(x => ({ document: docJson(x), readTime: stamp() })) : [{ readTime: stamp() }]);
      }
      const path = p.slice(base.length + 1);
      if (method === 'GET') return docs.has(path) ? reply(200, docJson(path)) : err(404, 'NOT_FOUND');
      if (method === 'DELETE') { docs.delete(path); return reply(200, {}); }
      if (method === 'POST') {
        const id = u.searchParams.get('documentId');
        const full = path + '/' + id;
        if (docs.has(full)) return err(409, 'ALREADY_EXISTS');
        applyUpdate(full, body.fields);
        return reply(200, docJson(full));
      }
      if (method === 'PATCH') {
        const pre = u.searchParams.has('currentDocument.exists') ? { exists: u.searchParams.get('currentDocument.exists') === 'true' }
          : u.searchParams.has('currentDocument.updateTime') ? { updateTime: u.searchParams.get('currentDocument.updateTime') } : null;
        const bad = checkPre(path, pre);
        if (bad) return err(bad === 'FAILED_PRECONDITION' ? 400 : bad === 'NOT_FOUND' ? 404 : 409, bad);
        const mask = u.searchParams.getAll('updateMask.fieldPaths');
        applyUpdate(path, body.fields, mask.length ? mask : null);
        return reply(200, docJson(path));
      }
    }

    // anything else is a push service
    pushes.push({ url, headers: init.headers, body: init.body });
    if (url.includes('/gone')) return new Response('', { status: 410 });
    return new Response('', { status: 201 });
  }

  return {
    fetchImpl, calls, pushes, users, docs, failNext,
    put(path, data) { applyUpdate(path, encodeFields(data)); },
    get(path) { const d = docs.get(path); return d ? decodeFields(d.fields) : null; },
    encodeValue
  };
}
