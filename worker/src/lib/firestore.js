// Small Firestore REST client (v1) for the Worker: get, batchGet, create, set, update with updateMask and
// preconditions, delete, structured queries, count, and commit (several writes in one atomic request).
// Values are plain JS: strings, numbers (integers become integerValue, others doubleValue), booleans,
// null, Date (timestampValue), arrays and plain objects (mapValue). Paths are "col/doc/col/doc".
// In emulator mode (EMULATOR=1) it talks to FIRESTORE_EMULATOR_HOST with "Bearer owner", which bypasses
// the security rules (the Worker is trusted, exactly like the Admin SDK).
import { accessToken, isEmulator } from './google.js';

export class FirestoreError extends Error {
  constructor(status, code, message) {
    super('Firestore ' + status + ' ' + code + (message ? ': ' + message : ''));
    this.status = status;
    this.code = code;   // gRPC status name, e.g. NOT_FOUND, ALREADY_EXISTS, FAILED_PRECONDITION
  }
}

// ---------- value encoding ----------
export function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER) return { integerValue: String(v) };
    return { doubleValue: v };
  }
  if (typeof v === 'bigint') return { integerValue: v.toString() };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: v.length ? { values: v.map(encodeValue) } : {} };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v) } };
  throw new TypeError('cannot encode ' + typeof v);
}

export function encodeFields(obj) {
  const fields = {};
  for (const [k, val] of Object.entries(obj || {})) if (val !== undefined) fields[k] = encodeValue(val);
  return fields;
}

export function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return !!v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields((v.mapValue && v.mapValue.fields) || {});
  if ('referenceValue' in v) return v.referenceValue;
  if ('bytesValue' in v) return v.bytesValue;
  if ('geoPointValue' in v) return { latitude: v.geoPointValue.latitude || 0, longitude: v.geoPointValue.longitude || 0 };
  return null;
}

export function decodeFields(fields) {
  const out = {};
  for (const [k, val] of Object.entries(fields || {})) out[k] = decodeValue(val);
  return out;
}

// Field path segment quoting for updateMask (simple names stay as they are).
export function fieldPath(name) {
  return String(name).split('.').map(s => /^[A-Za-z_][A-Za-z_0-9]*$/.test(s) ? s : '`' + s.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`').join('.');
}

const OPS = {
  '==': 'EQUAL', '!=': 'NOT_EQUAL', '<': 'LESS_THAN', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL', 'array-contains': 'ARRAY_CONTAINS', 'in': 'IN', 'array-contains-any': 'ARRAY_CONTAINS_ANY'
};

// ---------- client ----------
export function firestore(io) {
  const env = io.env;
  const project = env.FIREBASE_PROJECT_ID;
  if (!project) throw new Error('FIREBASE_PROJECT_ID is not set');
  const dbName = 'projects/' + project + '/databases/(default)';
  const root = dbName + '/documents';
  const origin = isEmulator(env) ? 'http://' + (env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080') : 'https://firestore.googleapis.com';
  const base = origin + '/v1/' + root;

  const segs = path => String(path).split('/').filter(Boolean);
  const urlOf = path => base + '/' + segs(path).map(encodeURIComponent).join('/');
  const nameOf = path => root + '/' + segs(path).join('/');
  const pathOf = name => String(name).slice(root.length + 1);

  function toDoc(d) {
    if (!d || !d.name) return null;
    const path = pathOf(d.name);
    return { id: path.split('/').pop(), path, data: decodeFields(d.fields), updateTime: d.updateTime, createTime: d.createTime };
  }

  async function call(method, url, body, { allow404 = false } = {}) {
    const token = await accessToken(io);
    const res = await io.fetch(url, {
      method,
      headers: Object.assign({ authorization: 'Bearer ' + token }, body !== undefined ? { 'content-type': 'application/json' } : {}),
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    if (allow404 && res.status === 404) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { raw: text }; }
    if (!res.ok) {
      const err = (Array.isArray(data) ? data[0] && data[0].error : data && data.error) || {};
      throw new FirestoreError(res.status, err.status || String(res.status), (err.message || text || '').slice(0, 300));
    }
    return data;
  }

  function precondition(opts) {
    if (!opts) return null;
    if (opts.updateTime) return { updateTime: opts.updateTime };
    if (opts.exists === true || opts.exists === false) return { exists: opts.exists };
    return null;
  }
  function preconditionQs(opts) {
    const p = precondition(opts);
    if (!p) return '';
    return p.updateTime ? 'currentDocument.updateTime=' + encodeURIComponent(p.updateTime) : 'currentDocument.exists=' + p.exists;
  }
  const qs = (...parts) => { const s = parts.filter(Boolean).join('&'); return s ? '?' + s : ''; };

  function buildWhere(where) {
    const filters = (where || []).map(([field, op, value]) => {
      if (!OPS[op]) throw new Error('unsupported operator ' + op);
      return { fieldFilter: { field: { fieldPath: fieldPath(field) }, op: OPS[op], value: encodeValue(value) } };
    });
    if (!filters.length) return undefined;
    return filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } };
  }

  // collectionPath: "cafes" or "cafes/{id}/cards". Options: where [[field, op, value]], orderBy [[field, dir]],
  // limit, startAfter (a document path; requires ordering by __name__, which is added automatically).
  function structuredQuery(collectionPath, opts = {}) {
    const s = segs(collectionPath);
    const collectionId = s.pop();
    const parent = s.length ? base + '/' + s.map(encodeURIComponent).join('/') : base;
    const q = { from: [{ collectionId }] };
    const where = buildWhere(opts.where);
    if (where) q.where = where;
    const orderBy = (opts.orderBy || []).map(([f, dir]) => ({ field: { fieldPath: fieldPath(f) }, direction: dir === 'desc' ? 'DESCENDING' : 'ASCENDING' }));
    if (opts.startAfter && !orderBy.some(o => o.field.fieldPath === '__name__')) orderBy.push({ field: { fieldPath: '__name__' }, direction: 'ASCENDING' });
    if (orderBy.length) q.orderBy = orderBy;
    if (opts.startAfter) q.startAt = { values: [{ referenceValue: nameOf(opts.startAfter) }], before: false };
    if (opts.limit) q.limit = opts.limit;
    if (opts.select) q.select = { fields: opts.select.map(f => ({ fieldPath: fieldPath(f) })) };
    return { parent, q };
  }

  function writeOf(w) {
    if (w.op === 'delete') {
      const out = { delete: nameOf(w.path) };
      const p = precondition(w.opts); if (p) out.currentDocument = p;
      return out;
    }
    const out = { update: { name: nameOf(w.path), fields: encodeFields(w.data) } };
    if (w.op === 'update') out.updateMask = { fieldPaths: (w.opts && w.opts.mask ? w.opts.mask : Object.keys(w.data)).map(fieldPath) };
    const p = w.op === 'create' ? { exists: false } : precondition(w.opts);
    if (p) out.currentDocument = p;
    if (w.opts && w.opts.serverTime && w.opts.serverTime.length) {
      out.updateTransforms = w.opts.serverTime.map(f => ({ fieldPath: fieldPath(f), setToServerValue: 'REQUEST_TIME' }));
    }
    return out;
  }

  return {
    nameOf, pathOf,

    async get(path) {
      const d = await call('GET', urlOf(path), undefined, { allow404: true });
      return d ? toDoc(d) : null;
    },

    // Returns a Map path -> doc (or null when missing). One request per 100 documents.
    async batchGet(paths, { select } = {}) {
      const out = new Map();
      const uniq = [...new Set(paths)];
      for (let i = 0; i < uniq.length; i += 100) {
        const chunk = uniq.slice(i, i + 100);
        const body = { documents: chunk.map(nameOf) };
        if (select) body.mask = { fieldPaths: select.map(fieldPath) };
        const res = await call('POST', base.replace(/\/documents$/, '/documents:batchGet'), body);
        for (const r of res || []) {
          if (r.found) { const doc = toDoc(r.found); out.set(doc.path, doc); }
          else if (r.missing) out.set(pathOf(r.missing), null);
        }
      }
      for (const p of uniq) if (!out.has(p)) out.set(p, null);
      return out;
    },

    // Fails with ALREADY_EXISTS (409) when the document exists.
    async create(collectionPath, id, data) {
      const d = await call('POST', urlOf(collectionPath) + '?documentId=' + encodeURIComponent(id), { fields: encodeFields(data) });
      return toDoc(d);
    },

    // Replaces the whole document (creates it if missing).
    async set(path, data) {
      return toDoc(await call('PATCH', urlOf(path), { fields: encodeFields(data) }));
    },

    // Updates only the given fields (or opts.mask). opts.exists (default true) / opts.updateTime are
    // preconditions: a failed one throws FirestoreError with code NOT_FOUND or FAILED_PRECONDITION.
    // Sent as a one-write commit: the emulator ignores currentDocument.updateTime given as a URL parameter.
    async update(path, data, opts = {}) {
      const res = await call('POST', base.replace(/\/documents$/, '/documents:commit'), {
        writes: [writeOf({ op: 'update', path, data, opts: Object.assign({ exists: true }, opts) })]
      });
      const r = res && res.writeResults && res.writeResults[0];
      return { path, updateTime: (r && r.updateTime) || (res && res.commitTime) || null };
    },

    async delete(path, opts) {
      await call('DELETE', urlOf(path) + qs(preconditionQs(opts)));
    },

    async query(collectionPath, opts = {}) {
      const { parent, q } = structuredQuery(collectionPath, opts);
      const res = await call('POST', parent + ':runQuery', { structuredQuery: q });
      return (res || []).filter(r => r.document).map(r => toDoc(r.document));
    },

    // Collection group query: every collection named collectionId, at any depth.
    async queryGroup(collectionId, opts = {}) {
      const { q } = structuredQuery(collectionId, opts);
      q.from = [{ collectionId, allDescendants: true }];
      const res = await call('POST', base + ':runQuery', { structuredQuery: q });
      return (res || []).filter(r => r.document).map(r => toDoc(r.document));
    },

    async count(collectionPath, opts = {}) {
      const { parent, q } = structuredQuery(collectionPath, opts);
      const res = await call('POST', parent + ':runAggregationQuery', {
        structuredAggregationQuery: { structuredQuery: q, aggregations: [{ alias: 'n', count: {} }] }
      });
      const row = (res || []).find(r => r.result);
      const v = row && row.result.aggregateFields && row.result.aggregateFields.n;
      return v ? Number(decodeValue(v)) : 0;
    },

    // Aggregations in one request: aggs = { alias: 'count' | ['avg', field] | ['sum', field] }.
    // Returns { alias: number } (avg is null when nothing matches).
    async aggregate(collectionPath, opts, aggs) {
      const { parent, q } = structuredQuery(collectionPath, opts || {});
      const aggregations = Object.entries(aggs).map(([alias, a]) => a === 'count'
        ? { alias, count: {} }
        : { alias, [a[0]]: { field: { fieldPath: fieldPath(a[1]) } } });
      const res = await call('POST', parent + ':runAggregationQuery', { structuredAggregationQuery: { structuredQuery: q, aggregations } });
      const row = (res || []).find(r => r.result);
      const fields = (row && row.result.aggregateFields) || {};
      const out = {};
      for (const alias of Object.keys(aggs)) { const v = fields[alias] ? decodeValue(fields[alias]) : null; out[alias] = v === null ? null : Number(v); }
      return out;
    },

    // writes: [{ op: 'set'|'create'|'update'|'delete', path, data?, opts? }]. All or nothing.
    async commit(writes) {
      if (!writes.length) return null;
      return call('POST', base.replace(/\/documents$/, '/documents:commit'), { writes: writes.map(writeOf) });
    }
  };
}

// Random document id like the client SDKs (20 chars, [A-Za-z0-9]).
export function autoId(len = 20) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len * 2));
  let out = '';
  for (const b of bytes) { if (b < 248) out += chars[b % 62]; if (out.length === len) break; }
  while (out.length < len) out += chars[crypto.getRandomValues(new Uint8Array(1))[0] % 62];
  return out;
}
