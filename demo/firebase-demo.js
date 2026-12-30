// Portafiltru DEMO: a stand-in for the Firebase compat SDK (app, auth, firestore) that keeps everything
// in this browser's localStorage, plus fake answers for the Worker's /api/* routes.
// Used only by the demo build (scripts/build-demo.sh), which puts this file in place of
// /shared/vendor/firebase-app-compat.js and injects demo/seed.json (exported from the real seed).
// Limits: data lives in one browser; tabs of the same browser stay in sync, other devices don't.
(function () {
  'use strict';

  const SEED = /*__BOABE_SEED__*/null;
  if (!SEED || !SEED.docs) { console.error('demo: seed missing (build with scripts/build-demo.sh)'); }

  const DB_KEY = 'boabe-demo-db-v2';
  const MEDIA_PREFIX = 'boabe-demo-media:';
  const APP = location.pathname.startsWith('/staff') ? 'staff' : location.pathname.startsWith('/admin') ? 'admin' : 'client';
  const AUTH_KEY = 'boabe-demo-auth:' + APP;
  const PASSWORD = (SEED && SEED.password) || 'parola123';
  const EMBED = /[?&]embed=1(&|$)/.test(location.search) || (function () { try { return window.top !== window; } catch (_) { return true; } })();
  const DAY = 86400000;
  const tick = (v, ms) => new Promise(r => setTimeout(() => r(v), ms == null ? 30 : ms));
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const rid = (n = 20, abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => abc[b % abc.length]).join('');

  // ---------- Timestamp and FieldValue ----------
  class Timestamp {
    constructor(seconds, nanoseconds) { this.seconds = seconds; this.nanoseconds = nanoseconds || 0; }
    static fromMillis(ms) { return new Timestamp(Math.floor(ms / 1000), (((ms % 1000) + 1000) % 1000) * 1e6); }
    static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
    static now() { return Timestamp.fromMillis(Date.now()); }
    toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
    toDate() { return new Date(this.toMillis()); }
    isEqual(o) { return !!o && typeof o.toMillis === 'function' && o.toMillis() === this.toMillis(); }
    valueOf() { return String(this.toMillis()).padStart(15, '0'); }
    toJSON() { return { seconds: this.seconds, nanoseconds: this.nanoseconds }; }
    toString() { return 'Timestamp(seconds=' + this.seconds + ', nanoseconds=' + this.nanoseconds + ')'; }
  }
  class Sentinel { constructor(kind, arg) { this.kind = kind; this.arg = arg; } isEqual(o) { return o instanceof Sentinel && o.kind === this.kind; } }
  const FieldValue = {
    serverTimestamp: () => new Sentinel('ts'),
    arrayUnion: (...a) => new Sentinel('union', a),
    arrayRemove: (...a) => new Sentinel('remove', a),
    increment: n => new Sentinel('inc', n),
    delete: () => new Sentinel('del')
  };
  const isTs = v => v && typeof v === 'object' && typeof v.__ts === 'number' && Object.keys(v).length === 1;
  // Stored JSON -> live values (timestamps revived).
  function revive(v) {
    if (Array.isArray(v)) return v.map(revive);
    if (v && typeof v === 'object') {
      if (isTs(v)) return Timestamp.fromMillis(v.__ts);
      const o = {}; for (const k of Object.keys(v)) o[k] = revive(v[k]); return o;
    }
    return v;
  }
  // Live values -> stored JSON (Date and Timestamp become {__ts}).
  function store(v) {
    if (v instanceof Date) return { __ts: v.getTime() };
    if (v instanceof Timestamp) return { __ts: v.toMillis() };
    if (Array.isArray(v)) return v.map(store);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (v[k] !== undefined) o[k] = store(v[k]); return o; }
    return v;
  }
  const same = (a, b) => JSON.stringify(store(a)) === JSON.stringify(store(b));
  function applySentinel(old, s) {
    switch (s.kind) {
      case 'ts': return { __ts: Date.now() };
      case 'union': { const arr = Array.isArray(old) ? old.slice() : []; for (const x of s.arg) if (!arr.some(y => same(y, x))) arr.push(store(x)); return arr; }
      case 'remove': return (Array.isArray(old) ? old : []).filter(y => !s.arg.some(x => same(y, x)));
      case 'inc': return (typeof old === 'number' ? old : 0) + s.arg;
    }
  }
  // Resolves sentinels anywhere inside a value (nested maps included). `old` is the value being replaced.
  function resolveDeep(v, old) {
    if (v instanceof Sentinel) return v.kind === 'del' ? undefined : applySentinel(old, v);
    if (v instanceof Date || v instanceof Timestamp) return store(v);
    if (Array.isArray(v)) return v.map(x => resolveDeep(x));
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v)) { const r = resolveDeep(v[k], old && typeof old === 'object' ? old[k] : undefined); if (r !== undefined) o[k] = r; }
      return o;
    }
    return v;
  }
  const plainObj = v => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Sentinel) && !(v instanceof Timestamp) && !(v instanceof Date);
  // Writes `value` at a dotted path inside obj. merge = deep-merge plain maps (set with {merge:true}).
  function setPath(obj, path, value, merge) {
    const keys = Array.isArray(path) ? path : String(path).split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) { if (!o[keys[i]] || typeof o[keys[i]] !== 'object' || Array.isArray(o[keys[i]])) o[keys[i]] = {}; o = o[keys[i]]; }
    const last = keys[keys.length - 1];
    if (value instanceof Sentinel && value.kind === 'del') { delete o[last]; return; }
    if (merge && plainObj(value) && o[last] && typeof o[last] === 'object' && !Array.isArray(o[last]) && !isTs(o[last])) {
      for (const k of Object.keys(value)) setPath(o[last], [k], value[k], true);
      return;
    }
    const r = resolveDeep(value, o[last]);
    if (r === undefined) delete o[last]; else o[last] = r;
  }

  // ---------- the store ----------
  let state = null;
  // Dates in the seed are relative to the export day: shift them so the demo always looks "current".
  function shiftSeed(seed) {
    const day = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const days = Math.round((day(Date.now()) - day(seed.exportedAt || Date.now())) / DAY);
    const ms = days * DAY;
    const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/, YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
    const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const walk = v => {
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') { if (isTs(v)) return { __ts: v.__ts + ms }; const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k]); return o; }
      if (typeof v === 'string' && days) {
        if (ISO.test(v)) return new Date(Date.parse(v) + ms).toISOString();
        const m = YMD.exec(v); if (m) return ymd(new Date(+m[1], +m[2] - 1, +m[3] + days));
      }
      return v;
    };
    return walk(clone(seed.docs || {}));
  }
  function fresh() {
    const s = { seedId: SEED ? SEED.id : 'none', docs: SEED ? shiftSeed(SEED) : {}, users: {} };
    for (const a of (SEED && SEED.accounts) || []) s.users[a.uid] = { email: a.email, password: a.password || PASSWORD, name: a.name || '', provider: 'password', createdAt: a.createdAt || Date.now() };
    return s;
  }
  // keepUsers: auth keys that point at an account of `keepUsers` survive (the showcase signs in before the seed loads).
  function clearDemoStorage(keepUsers) {
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('boabe-demo-auth:') && keepUsers && keepUsers[localStorage.getItem(k)]) continue;
        if (k.startsWith(MEDIA_PREFIX) || k.startsWith('boabe-demo-auth:') || k === 'boabe-demo-db-v1') drop.push(k);
      }
      drop.forEach(k => localStorage.removeItem(k));
    } catch (_) {}
    mediaCache.clear();
  }
  function load() {
    try { state = JSON.parse(localStorage.getItem(DB_KEY) || 'null'); } catch (_) { state = null; }
    if (!state || !state.docs || state.seedId !== (SEED ? SEED.id : 'none')) { state = fresh(); clearDemoStorage(state.users); save(); }
  }
  function save() {
    try { localStorage.setItem(DB_KEY, JSON.stringify(state)); return true; }
    catch (e) { console.warn('demo: storage full', e && e.name); toast('Spațiul demo din acest browser e plin. Șterge câteva poze sau resetează demo-ul.'); return false; }
  }
  const getDoc = path => state.docs[path];
  function writeDoc(path, data) { if (data === null) delete state.docs[path]; else state.docs[path] = data; }

  // ---------- listeners ----------
  const listeners = new Set();
  function notifyAll() { for (const l of [...listeners]) { try { l(); } catch (e) { console.error(e); } } }
  function commit(fn) { fn(); save(); setTimeout(notifyAll, 0); }
  window.addEventListener('storage', e => {
    if (e.key === DB_KEY) { load(); notifyAll(); }
    if (e.key === AUTH_KEY) authSync();
    if (e.key && e.key.startsWith(MEDIA_PREFIX)) mediaCache.delete(e.key.slice(MEDIA_PREFIX.length));
  });

  // ---------- snapshots ----------
  const fieldOf = (raw, field, path) => field === '__name__' ? path : String(field).split('.').reduce((o, k) => o == null ? undefined : o[k], raw);
  class DocSnapshot {
    constructor(ref, raw) { this.ref = ref; this.id = ref.id; this._raw = raw; this.exists = raw !== undefined; this.metadata = { hasPendingWrites: false, fromCache: false, isEqual: () => true }; }
    data() { return this._raw === undefined ? undefined : revive(clone(this._raw)); }
    get(field) { return revive(clone(fieldOf(this._raw, field, this.ref.path))); }
    isEqual(o) { return o && o.ref && o.ref.path === this.ref.path && same(o._raw, this._raw); }
  }
  class QuerySnapshot {
    constructor(query, docs, prev) {
      this.query = query; this.docs = docs; this.size = docs.length; this.empty = docs.length === 0;
      this.metadata = { hasPendingWrites: false, fromCache: false };
      this._prev = prev || null;
    }
    forEach(fn, thisArg) { this.docs.forEach(fn, thisArg); }
    docChanges() {
      const prev = this._prev, out = [];
      if (!prev) return this.docs.map((d, i) => ({ type: 'added', doc: d, oldIndex: -1, newIndex: i }));
      const before = new Map(prev.map((p, i) => [p.path, { i, key: p.key }]));
      const now = new Set(this.docs.map(d => d.ref.path));
      prev.forEach((p, i) => { if (!now.has(p.path)) out.push({ type: 'removed', doc: new DocSnapshot(new DocRef(p.path), p.raw), oldIndex: i, newIndex: -1 }); });
      this.docs.forEach((d, i) => {
        const b = before.get(d.ref.path);
        if (!b) out.push({ type: 'added', doc: d, oldIndex: -1, newIndex: i });
        else if (b.key !== JSON.stringify(d._raw)) out.push({ type: 'modified', doc: d, oldIndex: b.i, newIndex: i });
      });
      return out;
    }
  }

  // ---------- refs and queries ----------
  const segs = p => String(p).split('/').filter(Boolean);
  function listenArgs(a, b, c, d) {
    // onSnapshot(next, error) | onSnapshot({next, error}) | onSnapshot(options, next, error) | onSnapshot(options, {next, error})
    if (a && typeof a === 'object' && typeof a.next !== 'function' && typeof a.error !== 'function') { a = b; b = c; c = d; }
    const next = typeof a === 'function' ? a : a && a.next && a.next.bind(a);
    const err = typeof a === 'function' ? b : a && a.error && a.error.bind(a);
    return { next: next || (() => {}), err };
  }
  class DocRef {
    constructor(path) { this.path = segs(path).join('/'); this.id = segs(path).pop(); this.firestore = db; this.type = 'document'; }
    get parent() { return new CollectionRef(segs(this.path).slice(0, -1).join('/')); }
    collection(sub) { return new CollectionRef(this.path + '/' + sub); }
    isEqual(o) { return !!o && o.path === this.path; }
    async get() { await tick(); return new DocSnapshot(this, getDoc(this.path)); }
    async set(data, opts) { await tick(); commit(() => setNow(this, data, opts)); }
    async update(a, ...rest) { await tick(); commit(() => updateNow(this, a, rest)); }
    async delete() { await tick(); commit(() => writeDoc(this.path, null)); }
    onSnapshot(a, b, c, d) {
      const { next, err } = listenArgs(a, b, c, d);
      let last = null, live = true;
      const run = () => {
        if (!live) return;
        const raw = getDoc(this.path); const key = JSON.stringify(raw === undefined ? null : raw);
        if (key === last) return; last = key;
        try { next(new DocSnapshot(this, raw)); } catch (e) { if (err) err(e); else console.error(e); }
      };
      listeners.add(run); setTimeout(run, 0);
      return () => { live = false; listeners.delete(run); };
    }
  }
  function setNow(ref, data, opts) {
    const merge = !!(opts && (opts.merge || opts.mergeFields));
    const base = merge ? clone(getDoc(ref.path) || {}) : {};
    for (const k of Object.keys(data || {})) setPath(base, [k], data[k], merge);
    writeDoc(ref.path, base);
  }
  function updateNow(ref, a, rest) {
    const cur = getDoc(ref.path);
    if (cur === undefined) { const e = new Error('No document to update: ' + ref.path); e.code = 'not-found'; throw e; }
    let pairs;
    if (typeof a === 'string' || a instanceof FieldPath) { pairs = [[a, rest[0]]]; for (let i = 1; i + 1 < rest.length + 1; i += 2) if (rest[i] !== undefined) pairs.push([rest[i], rest[i + 1]]); }
    else pairs = Object.keys(a).map(k => [k, a[k]]);
    const next = clone(cur);
    for (const [k, v] of pairs) setPath(next, k instanceof FieldPath ? k.segments : String(k).split('.'), v, false);
    writeDoc(ref.path, next);
  }
  const cmpVal = v => isTs(v) ? v.__ts : (v instanceof Timestamp ? v.toMillis() : (v instanceof Date ? v.getTime() : (v instanceof DocRef ? v.path : v)));
  // Firestore ordering across types: null < booleans < numbers < strings < others.
  const typeRank = v => v === null || v === undefined ? 0 : typeof v === 'boolean' ? 1 : typeof v === 'number' ? 2 : typeof v === 'string' ? 3 : 4;
  function compare(a, b) {
    a = cmpVal(a); b = cmpVal(b);
    const ra = typeRank(a), rb = typeRank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 4) { const x = JSON.stringify(a), y = JSON.stringify(b); return x < y ? -1 : x > y ? 1 : 0; }
    return a === b ? 0 : a < b ? -1 : 1;
  }
  function matches(path, raw, f) {
    let val = fieldOf(raw, f.field, path);
    let want = f.value;
    if (f.field === '__name__') { // documentId(): compare against ids or full paths
      const id = segs(path).pop();
      const norm = w => w instanceof DocRef ? w.path : String(w).includes('/') ? w : null;
      if (Array.isArray(want)) return (f.op === 'in') === want.some(w => (norm(w) || id) === (norm(w) ? path : id));
      const full = norm(want); val = full ? path : id; want = full || want;
    }
    const v = cmpVal(val), w = Array.isArray(want) ? want.map(cmpVal) : cmpVal(want);
    switch (f.op) {
      case '==': return same(v, w);
      case '!=': return val !== undefined && val !== null && !same(v, w);
      case '<': return val !== undefined && typeRank(v) === typeRank(w) && compare(v, w) < 0;
      case '<=': return val !== undefined && typeRank(v) === typeRank(w) && compare(v, w) <= 0;
      case '>': return val !== undefined && typeRank(v) === typeRank(w) && compare(v, w) > 0;
      case '>=': return val !== undefined && typeRank(v) === typeRank(w) && compare(v, w) >= 0;
      case 'in': return w.some(x => same(v, x));
      case 'not-in': return val !== undefined && !w.some(x => same(v, x));
      case 'array-contains': return Array.isArray(val) && val.some(x => same(cmpVal(x), w));
      case 'array-contains-any': return Array.isArray(val) && val.some(x => w.some(y => same(cmpVal(x), y)));
    }
    return false;
  }
  class Query {
    constructor(path, o) {
      o = o || {};
      this.path = path; this._f = o.f || []; this._o = o.o || []; this._l = o.l || 0; this._last = !!o.last; this._g = !!o.g; this._c = o.c || {};
      this.firestore = db;
    }
    _with(ch) { return new Query(this.path, Object.assign({ f: this._f, o: this._o, l: this._l, last: this._last, g: this._g, c: this._c }, ch)); }
    where(field, op, value) {
      const f = field instanceof FieldPath ? field.segments.join('.') : String(field);
      if (op === 'array-contains' || op === 'in' || op === 'not-in' || op === 'array-contains-any') { if ((op !== 'array-contains') && !Array.isArray(value)) throw Object.assign(new Error('invalid-argument'), { code: 'invalid-argument' }); }
      return this._with({ f: [...this._f, { field: f, op, value }] });
    }
    orderBy(field, dir) { return this._with({ o: [...this._o, { field: field instanceof FieldPath ? field.segments.join('.') : String(field), dir: dir === 'desc' ? 'desc' : 'asc' }] }); }
    limit(n) { return this._with({ l: n, last: false }); }
    limitToLast(n) { return this._with({ l: n, last: true }); }
    startAt(...v) { return this._with({ c: Object.assign({}, this._c, { start: { v, incl: true } }) }); }
    startAfter(...v) { return this._with({ c: Object.assign({}, this._c, { start: { v, incl: false } }) }); }
    endAt(...v) { return this._with({ c: Object.assign({}, this._c, { end: { v, incl: true } }) }); }
    endBefore(...v) { return this._with({ c: Object.assign({}, this._c, { end: { v, incl: false } }) }); }
    isEqual(o) { return !!o && JSON.stringify([o.path, o._f, o._o, o._l, o._g]) === JSON.stringify([this.path, this._f, this._o, this._l, this._g]); }
    _rows() {
      const depth = segs(this.path).length + 1;
      let rows = Object.keys(state.docs).filter(p => {
        const s = segs(p);
        if (this._g) return s.length % 2 === 0 && s[s.length - 2] === this.path;
        return s.length === depth && p.startsWith(this.path + '/');
      }).map(p => [p, state.docs[p]]).filter(([p, raw]) => this._f.every(f => matches(p, raw, f)));
      // Firestore leaves out documents that lack an orderBy field.
      for (const o of this._o) if (o.field !== '__name__') rows = rows.filter(([p, raw]) => fieldOf(raw, o.field, p) !== undefined);
      const order = this._o.length && this._o[this._o.length - 1].field === '__name__' ? this._o : [...this._o, { field: '__name__', dir: this._o.length ? this._o[this._o.length - 1].dir : 'asc' }];
      rows.sort((x, y) => {
        for (const o of order) {
          const r = o.field === '__name__' ? (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0) : compare(fieldOf(x[1], o.field, x[0]), fieldOf(y[1], o.field, y[0]));
          if (r) return o.dir === 'desc' ? -r : r;
        }
        return 0;
      });
      // Cursors: a DocSnapshot or values in orderBy order.
      const cursorCmp = (row, cur) => {
        const vals = cur.v.length === 1 && cur.v[0] instanceof DocSnapshot ? order.map(o => fieldOf(cur.v[0]._raw, o.field, cur.v[0].ref.path)) : cur.v;
        for (let i = 0; i < vals.length && i < order.length; i++) {
          const o = order[i];
          const v = vals[i] instanceof DocRef ? vals[i].path : vals[i];
          const r = o.field === '__name__' ? compare(String(v).includes('/') ? row[0] : row[0].split('/').pop(), v) : compare(fieldOf(row[1], o.field, row[0]), v);
          if (r) return o.dir === 'desc' ? -r : r;
        }
        return 0;
      };
      if (this._c.start) rows = rows.filter(r => { const c = cursorCmp(r, this._c.start); return this._c.start.incl ? c >= 0 : c > 0; });
      if (this._c.end) rows = rows.filter(r => { const c = cursorCmp(r, this._c.end); return this._c.end.incl ? c <= 0 : c < 0; });
      if (this._l) rows = this._last ? rows.slice(-this._l) : rows.slice(0, this._l);
      return rows;
    }
    _run(prev) { return new QuerySnapshot(this, this._rows().map(([p, raw]) => new DocSnapshot(new DocRef(p), raw)), prev); }
    async get() { await tick(); return this._run(); }
    onSnapshot(a, b, c, d) {
      const { next, err } = listenArgs(a, b, c, d);
      let last = null, prev = null, live = true;
      const run = () => {
        if (!live) return;
        const snap = this._run(prev);
        const key = JSON.stringify(snap.docs.map(x => [x.ref.path, x._raw]));
        if (key === last) return; last = key;
        prev = snap.docs.map(x => ({ path: x.ref.path, raw: x._raw, key: JSON.stringify(x._raw) }));
        try { next(snap); } catch (e) { if (err) err(e); else console.error(e); }
      };
      listeners.add(run); setTimeout(run, 0);
      return () => { live = false; listeners.delete(run); };
    }
    count() { return { get: async () => { await tick(); const n = this._rows().length; return { data: () => ({ count: n }) }; } }; }
  }
  class CollectionRef extends Query {
    constructor(path) { super(segs(path).join('/')); this.id = segs(path).pop(); this.type = 'collection'; }
    get parent() { const s = segs(this.path); return s.length > 1 ? new DocRef(s.slice(0, -1).join('/')) : null; }
    doc(id) { return new DocRef(this.path + '/' + (id || rid())); }
    async add(data) { const ref = this.doc(); await ref.set(data); return ref; }
  }
  class FieldPath { constructor(...s) { this.segments = s; } static documentId() { return '__name__'; } isEqual(o) { return o && o.segments && o.segments.join('.') === this.segments.join('.'); } }

  // ---------- transactions and batches ----------
  class Transaction {
    constructor() { this.ops = []; }
    async get(ref) { return ref instanceof DocRef ? new DocSnapshot(ref, getDoc(ref.path)) : ref._run(); }
    set(ref, data, opts) { this.ops.push(() => setNow(ref, data, opts)); return this; }
    update(ref, a, ...rest) { this.ops.push(() => updateNow(ref, a, rest)); return this; }
    delete(ref) { this.ops.push(() => writeDoc(ref.path, null)); return this; }
  }
  function applyOps(ops) {
    const snapshot = JSON.stringify(state.docs);
    try { commit(() => ops.forEach(op => op())); }
    catch (e) { state.docs = JSON.parse(snapshot); throw e; }
  }
  class WriteBatch extends Transaction { async commit() { await tick(); applyOps(this.ops); } }

  const db = {
    collection: p => new CollectionRef(p),
    collectionGroup: id => new Query(id, { g: true }),
    doc: p => new DocRef(p),
    batch: () => new WriteBatch(),
    async runTransaction(fn) {
      await tick();
      const tx = new Transaction();
      const result = await fn(tx);
      applyOps(tx.ops);
      return result;
    },
    enablePersistence: () => Promise.resolve(), clearPersistence: () => Promise.resolve(), waitForPendingWrites: () => Promise.resolve(),
    useEmulator() {}, settings() {}, enableNetwork: () => Promise.resolve(), disableNetwork: () => Promise.resolve(), terminate: () => Promise.resolve()
  };

  // ---------- auth ----------
  const authListeners = new Set();
  function authErr(code, message) { const e = new Error(message || code); e.code = code; return e; }
  function makeUser(uid) {
    const u = state.users[uid];
    if (!u) return null;
    return {
      uid, email: u.email, displayName: u.name || null, emailVerified: true, isAnonymous: false, phoneNumber: null, photoURL: null,
      providerData: [{ providerId: u.provider || 'password', email: u.email, uid: u.email }],
      metadata: { creationTime: new Date(u.createdAt || Date.now()).toUTCString(), lastSignInTime: new Date().toUTCString() },
      getIdToken: async () => 'demo.' + uid,
      getIdTokenResult: async () => ({ token: 'demo.' + uid, claims: {}, signInProvider: u.provider || 'password' }),
      reload: async () => {},
      updateProfile: async p => commit(() => { if (p && p.displayName) state.users[uid].name = p.displayName; }),
      updatePassword: async pw => commit(() => { state.users[uid].password = pw; }),
      reauthenticateWithCredential: async cred => { if (cred && cred.password !== undefined && cred.password !== state.users[uid].password) throw authErr('auth/wrong-password'); return { user: auth.currentUser }; },
      reauthenticateWithPopup: async () => ({ user: auth.currentUser }),
      delete: async () => { await tick(); commit(() => { delete state.users[uid]; }); setSession(null); },
      toJSON: () => ({ uid, email: u.email })
    };
  }
  function setSession(uid) {
    try { uid ? localStorage.setItem(AUTH_KEY, uid) : localStorage.removeItem(AUTH_KEY); } catch (_) {}
    authSync();
  }
  let lastAuthUid;
  function authSync() {
    let uid = null; try { uid = localStorage.getItem(AUTH_KEY); } catch (_) {}
    if (uid && !state.users[uid]) uid = null;
    auth.currentUser = uid ? makeUser(uid) : null;
    if (uid === lastAuthUid) return;
    lastAuthUid = uid;
    for (const cb of [...authListeners]) setTimeout(() => cb(auth.currentUser), 0);
  }
  const findByEmail = email => Object.keys(state.users).find(id => state.users[id].email === String(email || '').trim().toLowerCase());
  function createAuthUser(email, password, name, provider) {
    const e = String(email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw authErr('auth/invalid-email');
    if (findByEmail(e)) throw authErr('auth/email-already-in-use');
    if (!password || password.length < 6) throw authErr('auth/weak-password');
    const uid = rid(28);
    state.users[uid] = { email: e, password, name: name || '', provider: provider || 'password', createdAt: Date.now() };
    return uid;
  }
  async function providerSignIn(p) {
    await tick(300);
    const apple = p && p.providerId === 'apple.com';
    const email = apple ? 'ana.apple@icloud.test' : 'ion.google@gmail.test';
    let uid = findByEmail(email);
    if (!uid) commit(() => { uid = createAuthUser(email, rid(12), apple ? 'Ana Apple' : 'Ion Google', apple ? 'apple.com' : 'google.com'); });
    setSession(uid);
    return { user: auth.currentUser, credential: null, additionalUserInfo: { isNewUser: false, providerId: p && p.providerId } };
  }
  const auth = {
    currentUser: null, languageCode: 'ro',
    onAuthStateChanged(cb) { const f = typeof cb === 'function' ? cb : cb && cb.next && cb.next.bind(cb); authListeners.add(f); setTimeout(() => f(auth.currentUser), 0); return () => authListeners.delete(f); },
    onIdTokenChanged(cb) { return auth.onAuthStateChanged(cb); },
    async signInWithEmailAndPassword(email, password) {
      await tick(150);
      const uid = findByEmail(email);
      if (!uid || state.users[uid].password !== password) throw authErr('auth/invalid-credential');
      setSession(uid);
      return { user: auth.currentUser };
    },
    async createUserWithEmailAndPassword(email, password) {
      await tick(150);
      let uid; commit(() => { uid = createAuthUser(email, password); });
      setSession(uid);
      return { user: auth.currentUser };
    },
    // "Continue with Google/Apple" signs in as a fixed demo account.
    signInWithPopup: p => providerSignIn(p),
    async signInWithRedirect(p) { await providerSignIn(p); },
    async signInWithCredential(c) { return providerSignIn(c); },
    async getRedirectResult() { return { user: null }; },
    async sendPasswordResetEmail() { await tick(200); },
    async signOut() { await tick(); setSession(null); },
    setPersistence: () => Promise.resolve(), useDeviceLanguage() {}, useEmulator() {}
  };
  function GoogleAuthProvider() { this.providerId = 'google.com'; }
  GoogleAuthProvider.prototype.setCustomParameters = function () { return this; };
  GoogleAuthProvider.prototype.addScope = function () { return this; };
  GoogleAuthProvider.PROVIDER_ID = 'google.com';
  GoogleAuthProvider.credential = () => ({ providerId: 'google.com' });
  function OAuthProvider(id) { this.providerId = id; }
  OAuthProvider.prototype.setCustomParameters = function () { return this; };
  OAuthProvider.prototype.addScope = function () { return this; };
  OAuthProvider.prototype.credential = function () { return { providerId: this.providerId }; };
  const EmailAuthProvider = { credential: (email, password) => ({ providerId: 'password', email, password }), PROVIDER_ID: 'password' };

  // ---------- demo media (uploads kept as data URLs in localStorage) ----------
  const MEDIA_RE = /^\/m\/cafes\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{10,40}[.](webp|jpg|png))$/;
  const DATA_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const mediaCache = new Map();
  // An uploaded picture's data URL for its R2-style path, or '' (seeded pictures are real static files).
  function demoMedia(path) {
    const p = String(path || '');
    if (!MEDIA_RE.test(p)) return '';
    if (mediaCache.has(p)) return mediaCache.get(p);
    let v = ''; try { v = localStorage.getItem(MEDIA_PREFIX + p) || ''; } catch (_) {}
    if (v) mediaCache.set(p, v);
    return v;
  }
  window.BOABE_DEMO_MEDIA = demoMedia;
  // boabe.js assigns window.Boabe: wrap mediaUrl/safeUrl as soon as it does (build-demo.sh also hooks the internal calls).
  let boabe;
  Object.defineProperty(window, 'Boabe', {
    configurable: true, enumerable: true,
    get() { return boabe; },
    set(v) {
      boabe = v;
      if (!v || v.__demo) return;
      const mu = v.mediaUrl, su = v.safeUrl;
      if (typeof mu === 'function') v.mediaUrl = p => demoMedia(p) || (DATA_RE.test(String(p || '')) ? String(p) : mu(p));
      if (typeof su === 'function') v.safeUrl = u => demoMedia(u) || (DATA_RE.test(String(u || '').trim()) ? String(u).trim() : su(u));
      v.__demo = true;
    }
  });
  const blobToDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  // Keeps demo uploads small: long side 1280 px, WebP ~0.78, so a few dozen pictures fit in localStorage.
  async function shrink(blob, kind) {
    const max = kind === 'logo' ? 320 : kind === 'menu' ? 800 : 1280;
    try {
      const img = await createImageBitmap(blob);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      if (scale === 1 && blob.size < 300000) { img.close && img.close(); return blobToDataUrl(blob); }
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      img.close && img.close();
      for (const q of [0.78, 0.65, 0.5]) { const d = c.toDataURL('image/webp', q); if (d.length < 450000 || q === 0.5) return d.startsWith('data:image/webp') ? d : c.toDataURL('image/jpeg', q); }
    } catch (_) { /* fall through */ }
    return blobToDataUrl(blob);
  }

  // ---------- fake Worker API ----------
  const realFetch = window.fetch.bind(window);
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  class ApiError extends Error { constructor(status, code, field) { super(code); this.status = status; this.code = code; this.field = field; } }
  const fail = (status, code, field) => { throw new ApiError(status, code, field); };
  const bad = field => fail(400, 'invalid', field);
  const now = () => ({ __ts: Date.now() });
  const isoOf = v => isTs(v) ? new Date(v.__ts).toISOString() : (v || null);
  const staffOf = uid => { const ix = getDoc('staffIndex/' + uid); return ix && getDoc('cafes/' + ix.cafeId + '/staff/' + uid) ? Object.assign({ uid }, ix) : null; };
  const requireStaff = (uid, roles) => { const me = staffOf(uid); if (!me || !roles.includes(me.role)) fail(403, 'forbidden'); return me; };
  const requireAdmin = uid => { if (!getDoc('platformAdmins/' + uid)) fail(403, 'forbidden'); };
  const docId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
  const uidOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null;
  function multiline(v, min, max) {
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') return null;
    const s = v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (s.length < min || s.length > max) return null;
    return /[\u0000-\u0009\u000b-\u001f\u007f]/.test(s) ? null : s;
  }
  const childPaths = (prefix, depthAfter = 1) => Object.keys(state.docs).filter(p => p.startsWith(prefix + '/') && segs(p).length === segs(prefix).length + depthAfter);
  function reviewerName(full) {
    const w = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return 'Client';
    return w.length > 1 ? w[0].slice(0, 40) + ' ' + Array.from(w[w.length - 1])[0].toUpperCase() + '.' : w[0].slice(0, 40);
  }
  const reviewOut = r => ({ uid: r.uid, name: r.name, stars: r.stars, text: r.text || '', createdAt: isoOf(r.createdAt), updatedAt: isoOf(r.updatedAt),
    reply: r.reply ? { text: r.reply.text || '', at: isoOf(r.reply.at), by: r.reply.by || '' } : null, hidden: !!r.hidden });
  // cafes/{id}.rating from the visible reviews (same as the Worker).
  function recomputeRating(cafeId) {
    const list = childPaths('cafes/' + cafeId + '/reviews').map(p => state.docs[p]).filter(r => r && r.hidden === false);
    const rating = { avg: list.length ? Math.round(list.reduce((t, r) => t + r.stars, 0) / list.length * 10) / 10 : 0, count: list.length };
    const cafe = getDoc('cafes/' + cafeId); if (cafe) cafe.rating = rating;
    return rating;
  }
  function defaultCafe(name) {
    if (boabe && boabe.defaultCafe) return boabe.defaultCafe(name);
    return { name, status: 'active', plan: 'start', brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: 'CN', logo: '', c1b: '', text: '', layout: 'clasic', stampIcon: 'cana', stampShape: 'cerc', radius: 'mare', bgImage: '', bgDim: 40, showName: true },
      program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
      info: { address: '', city: '', hours: '', instagram: '', phone: '' }, legal: { company: '', cui: '', address: '', email: '' }, offers: [] };
  }

  const ROUTES = [];
  const on = (method, re, fn) => ROUTES.push({ method, re, fn });

  on('POST', /^\/api\/push$/, ({ uid, body }) => pushRoute(uid, body, true));
  on('DELETE', /^\/api\/push$/, ({ uid, body }) => pushRoute(uid, body, false));
  function pushRoute(uid, body, adding) {
    const u = getDoc('users/' + uid); if (!u) fail(404, 'no-user');
    const fcm = body.fcmToken !== undefined;
    let subs = (u.pushSubs || []).filter(s => s && s.endpoint), tokens = (u.fcmTokens || []).filter(Boolean);
    if (fcm) { if (typeof body.fcmToken !== 'string' || !body.fcmToken) bad('fcmToken'); tokens = tokens.filter(t => t !== body.fcmToken); if (adding) tokens.push(body.fcmToken); tokens = tokens.slice(-5); }
    else {
      const ep = body.subscription && typeof body.subscription.endpoint === 'string' ? body.subscription.endpoint : '';
      if (!ep) bad('subscription');
      subs = subs.filter(s => s.endpoint !== ep);
      if (adding) subs.push({ endpoint: ep, keys: (body.subscription.keys || {}), at: new Date().toISOString() });
      subs = subs.slice(-5);
    }
    const pushOn = subs.length + tokens.length > 0;
    commit(() => { u.pushSubs = subs; if (fcm || u.fcmTokens) u.fcmTokens = tokens; u.pushOn = pushOn; });
    return { ok: true, pushOn, count: fcm ? tokens.length : subs.length };
  }

  on('POST', /^\/api\/notify$/, ({ uid, body }) => {
    if (body.type === 'campaign') {
      const me = requireStaff(uid, ['owner', 'manager']);
      if (typeof body.offerId !== 'string' || !/^[a-z0-9]{4,20}$/.test(body.offerId)) bad('offerId');
      const cafe = getDoc('cafes/' + me.cafeId); if (!cafe) fail(404, 'not-found');
      if (cafe.status !== 'active') fail(409, 'cafe-paused');
      const offer = (cafe.offers || []).find(o => o && o.id === body.offerId);
      if (!offer || offer.trigger !== 'campaign') fail(404, 'offer-not-found');
      if (!offer.active) fail(409, 'offer-inactive');
      if (offer.notifiedAt) fail(409, 'already-sent');
      const cards = childPaths('cafes/' + me.cafeId + '/cards').map(p => state.docs[p]);
      const notifiedAt = new Date().toISOString();
      commit(() => { offer.notifiedAt = notifiedAt; });
      const email = cards.filter(c => c.consentMarketing).length;
      return { ok: true, notifiedAt, done: true, checked: cards.length, candidates: cards.length, push: 0, email, delivered: email, already: 0, noChannel: cards.length - email };
    }
    if (body.type === 'stamp') {
      const me = requireStaff(uid, ['owner', 'manager', 'barista']);
      if (!uidOk(body.uid)) bad('uid');
      if (!getDoc('cafes/' + me.cafeId + '/cards/' + body.uid)) fail(404, 'not-found');
      return { ok: true, push: 0 };
    }
    if (body.type === 'booking') {
      const me = requireStaff(uid, ['owner', 'manager']);
      if (!docId(body.bookingId)) bad('bookingId');
      const b = getDoc('cafes/' + me.cafeId + '/bookings/' + body.bookingId); if (!b) fail(404, 'not-found');
      if (b.status !== 'confirmed' && b.status !== 'declined') fail(409, 'not-decided');
      return { ok: true, push: 0 };
    }
    bad('type');
  });

  on('POST', /^\/api\/staff$/, ({ uid, body }) => {
    const me = requireStaff(uid, ['owner', 'manager']);
    const role = body.role;
    if (role !== 'manager' && role !== 'barista') bad('role');
    if (me.role === 'manager' && role !== 'barista') fail(403, 'forbidden');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) bad('name');
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 128) bad('password');
    let newUid;
    try { commit(() => { newUid = createAuthUser(body.email, body.password, name); }); }
    catch (e) { if (e.code === 'auth/email-already-in-use') fail(409, 'email-exists'); bad('email'); }
    const staff = { name, email: state.users[newUid].email, role, createdAt: now() };
    commit(() => { writeDoc('cafes/' + me.cafeId + '/staff/' + newUid, staff); writeDoc('staffIndex/' + newUid, { cafeId: me.cafeId, role }); });
    return { ok: true, uid: newUid, staff: Object.assign({ uid: newUid }, staff, { createdAt: new Date().toISOString() }) };
  });
  on('DELETE', /^\/api\/staff\/([^/]+)$/, ({ uid, m }) => {
    const me = requireStaff(uid, ['owner', 'manager']), target = decodeURIComponent(m[1]);
    const doc = getDoc('cafes/' + me.cafeId + '/staff/' + target);
    if (!doc) fail(404, 'not-found');
    if (target === uid || doc.role === 'owner' || (me.role === 'manager' && doc.role !== 'barista')) fail(403, 'forbidden');
    commit(() => { writeDoc('cafes/' + me.cafeId + '/staff/' + target, null); writeDoc('staffIndex/' + target, null); delete state.users[target]; });
    return { ok: true, uid: target };
  });

  // Reviews (written only by the "Worker"): eligibility = a card with lastStampAt.
  on('POST', /^\/api\/reviews$/, ({ uid, body }) => {
    const cafeId = docId(body.cafeId); if (!cafeId) bad('cafeId');
    if (!Number.isInteger(body.stars) || body.stars < 1 || body.stars > 5) bad('stars');
    const text = multiline(body.text, 0, 1000); if (text === null) bad('text');
    if (!getDoc('cafes/' + cafeId)) fail(404, 'not-found');
    const card = getDoc('cafes/' + cafeId + '/cards/' + uid);
    if (!card || !card.lastStampAt) fail(403, 'no-visit');
    const u = getDoc('users/' + uid), path = 'cafes/' + cafeId + '/reviews/' + uid, old = getDoc(path);
    const review = { uid, name: reviewerName((u && u.name) || card.name), stars: body.stars, text,
      createdAt: (old && old.createdAt) || now(), updatedAt: now(), reply: (old && old.reply) || null, hidden: !!(old && old.hidden), reportCount: (old && old.reportCount) || 0 };
    let rating;
    commit(() => { writeDoc(path, review); rating = recomputeRating(cafeId); });
    return { ok: true, review: reviewOut(review), rating };
  });
  on('DELETE', /^\/api\/reviews$/, ({ uid, body }) => {
    const cafeId = docId(body.cafeId); if (!cafeId) bad('cafeId');
    const path = 'cafes/' + cafeId + '/reviews/' + uid;
    if (!getDoc(path)) return { ok: true, deleted: false };
    let rating;
    commit(() => { writeDoc(path, null); rating = recomputeRating(cafeId); });
    return { ok: true, deleted: true, rating };
  });
  on('POST', /^\/api\/reviews\/reply$/, ({ uid, body }) => {
    const me = requireStaff(uid, ['owner', 'manager']);
    const target = uidOk(body.uid); if (!target) bad('uid');
    const text = multiline(body.text, 0, 600); if (text === null) bad('text');
    const r = getDoc('cafes/' + me.cafeId + '/reviews/' + target); if (!r) fail(404, 'not-found');
    const reply = text ? { text, at: now(), by: uid } : null;
    commit(() => { r.reply = reply; });
    return { ok: true, reply: reply ? { text, at: isoOf(reply.at), by: uid } : null };
  });
  on('POST', /^\/api\/reviews\/report$/, ({ uid, body }) => {
    const cafeId = docId(body.cafeId); if (!cafeId) bad('cafeId');
    const target = uidOk(body.uid); if (!target || target === uid) bad('uid');
    const reason = multiline(body.reason, 0, 300); if (reason === null) bad('reason');
    const path = 'cafes/' + cafeId + '/reviews/' + target, r = getDoc(path); if (!r) fail(404, 'not-found');
    commit(() => { writeDoc(path + '/reports/' + uid, { reporter: uid, reason, at: now() }); r.reportCount = childPaths(path + '/reports').length; });
    return { ok: true };
  });
  on('POST', /^\/api\/admin\/reviews\/hide$/, ({ uid, body }) => {
    requireAdmin(uid);
    const cafeId = docId(body.cafeId); if (!cafeId) bad('cafeId');
    const target = uidOk(body.uid); if (!target) bad('uid');
    if (typeof body.hidden !== 'boolean') bad('hidden');
    const r = getDoc('cafes/' + cafeId + '/reviews/' + target); if (!r) fail(404, 'not-found');
    let rating;
    commit(() => { r.hidden = body.hidden; rating = recomputeRating(cafeId); });
    return { ok: true, hidden: body.hidden, rating };
  });

  on('POST', /^\/api\/account\/cleanup$/, ({ uid }) => {
    const all = Object.keys(state.docs);
    const bookings = all.filter(p => /^cafes\/[^/]+\/bookings\/[^/]+$/.test(p) && state.docs[p].uid === uid);
    const reviews = all.filter(p => /^cafes\/[^/]+\/reviews\/[^/]+$/.test(p) && state.docs[p].uid === uid);
    const reports = all.filter(p => /\/reports\/[^/]+$/.test(p) && state.docs[p].reporter === uid);
    commit(() => {
      [...bookings, ...reviews, ...reports].forEach(p => writeDoc(p, null));
      [...new Set(reviews.map(p => p.split('/')[1]))].forEach(recomputeRating);
    });
    return { ok: true, bookings: bookings.length, reviews: reviews.length, reports: reports.length };
  });

  on('GET', /^\/api\/admin\/cafes$/, ({ uid }) => {
    requireAdmin(uid);
    const cafes = Object.keys(state.docs).filter(p => /^cafes\/[^/]+$/.test(p)).map(p => {
      const id = p.split('/')[1], c = state.docs[p], b = c.brand || {};
      return { id, name: c.name || '', slug: c.slug || '', status: c.status || 'active', plan: c.plan || 'start', createdAt: isoOf(c.createdAt), city: (c.info || {}).city || '',
        brand: { c1: b.c1 || '', c2: b.c2 || '', ini: b.ini || '' }, cards: childPaths(p + '/cards').length };
    });
    cafes.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return { ok: true, cafes, partial: false };
  });
  on('POST', /^\/api\/admin\/cafes$/, ({ uid, body }) => {
    requireAdmin(uid);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 40) bad('name');
    const slug = typeof body.slug === 'string' && /^[a-z0-9-]{3,40}$/.test(body.slug) ? body.slug : null; if (!slug) bad('slug');
    const ownerName = typeof body.ownerName === 'string' ? body.ownerName.trim() : ''; if (!ownerName || ownerName.length > 80) bad('ownerName');
    if (typeof body.ownerPassword !== 'string' || body.ownerPassword.length < 8) bad('ownerPassword');
    const plan = body.plan === undefined || body.plan === '' ? 'start' : body.plan;
    if (!['start', 'pro', 'retea'].includes(plan)) bad('plan');
    if (Object.keys(state.docs).some(p => /^cafes\/[^/]+$/.test(p) && state.docs[p].slug === slug)) fail(409, 'slug-taken');
    if (findByEmail(body.ownerEmail)) fail(409, 'email-exists');
    const cafeId = rid(20);
    let ownerUid;
    try { commit(() => { ownerUid = createAuthUser(body.ownerEmail, body.ownerPassword, ownerName); }); } catch (e) { bad('ownerEmail'); }
    commit(() => {
      writeDoc('cafes/' + cafeId, store(Object.assign(defaultCafe(name), { slug, plan, status: 'active', createdAt: now() })));
      writeDoc('cafes/' + cafeId + '/staff/' + ownerUid, { name: ownerName, email: state.users[ownerUid].email, role: 'owner', createdAt: now() });
      writeDoc('staffIndex/' + ownerUid, { cafeId, role: 'owner' });
    });
    return { ok: true, cafeId, slug, ownerUid, joinPath: '/j/' + slug };
  });
  on('PATCH', /^\/api\/admin\/cafes\/([^/]+)$/, ({ uid, body, m }) => {
    requireAdmin(uid);
    const cafeId = docId(decodeURIComponent(m[1])); if (!cafeId) bad('cafeId');
    const data = {};
    if (body.status !== undefined) { if (!['active', 'paused'].includes(body.status)) bad('status'); data.status = body.status; }
    if (body.plan !== undefined) { if (!['start', 'pro', 'retea'].includes(body.plan)) bad('plan'); data.plan = body.plan; }
    if (!Object.keys(data).length) bad();
    const c = getDoc('cafes/' + cafeId); if (!c) fail(404, 'not-found');
    commit(() => Object.assign(c, data));
    return Object.assign({ ok: true, cafeId }, data);
  });

  on('POST', /^\/api\/media$/, async ({ uid, url, raw, headers }) => {
    const me = requireStaff(uid, ['owner', 'manager']);
    const kind = url.searchParams.get('kind') || '';
    if (!['cover', 'gallery', 'menu', 'card', 'logo', 'section'].includes(kind)) bad('kind');
    const type = String(headers['content-type'] || (raw && raw.type) || '').split(';')[0].trim().toLowerCase();
    if (!['image/webp', 'image/jpeg', 'image/png'].includes(type) || !(raw instanceof Blob)) fail(400, 'bad-type');
    if (raw.size > 1.5 * 1024 * 1024) fail(413, 'too-large');
    if (!raw.size) bad('body');
    const prefix = MEDIA_PREFIX + '/m/cafes/' + me.cafeId + '/';
    let n = 0; for (let i = 0; i < localStorage.length; i++) if ((localStorage.key(i) || '').startsWith(prefix)) n++;
    if (n >= 300) fail(409, 'media-limit');
    const data = await shrink(raw, kind);
    if (!DATA_RE.test(data)) fail(400, 'bad-type');
    if (data.length > 900000) fail(413, 'too-large');
    const ext = data.startsWith('data:image/webp') ? 'webp' : data.startsWith('data:image/png') ? 'png' : 'jpg';
    const path = '/m/cafes/' + me.cafeId + '/' + rid(22, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-') + '.' + ext;
    try { localStorage.setItem(MEDIA_PREFIX + path, data); }
    catch (e) {
      toast('Spațiul pentru poze din demo (în acest browser) e plin. Șterge câteva poze sau apasă „Resetează demo-ul”.');
      fail(507, 'demo-storage-full');
    }
    mediaCache.set(path, data);
    return { ok: true, url: path };
  });
  on('DELETE', /^\/api\/media$/, ({ uid, body }) => {
    const me = requireStaff(uid, ['owner', 'manager']);
    const m = MEDIA_RE.exec(String(body.url || '')); if (!m) bad('url');
    if (m[1] !== me.cafeId) fail(403, 'forbidden');
    try { localStorage.removeItem(MEDIA_PREFIX + body.url); } catch (_) {}
    mediaCache.delete(body.url);
    return { ok: true };
  });

  async function api(method, url, body, raw, headers, uid) {
    await tick(180);
    const path = url.pathname.replace(/\/+$/, '');
    const matching = ROUTES.filter(r => r.re.test(path));
    if (!matching.length) return json(404, { ok: false, error: 'not-found' });
    const route = matching.find(r => r.method === method);
    if (!route) return json(405, { ok: false, error: 'method-not-allowed' });
    if (!uid || !state.users[uid]) return json(401, { ok: false, error: 'unauthenticated' });
    try {
      const out = await route.fn({ uid, body: body || {}, raw, url, headers, m: route.re.exec(path) });
      return json(200, out);
    } catch (e) {
      if (e instanceof ApiError) return json(e.status, Object.assign({ ok: false, error: e.code }, e.field ? { field: e.field } : {}));
      console.error('demo api', e);
      return json(500, { ok: false, error: 'server' });
    }
  }
  window.fetch = function (input, init) {
    const req = typeof Request !== 'undefined' && input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input), location.href);
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
      init = init || {};
      const method = String(init.method || (req && req.method) || 'GET').toUpperCase();
      const h = {};
      const src = init.headers || (req && req.headers) || {};
      if (src instanceof Headers) src.forEach((v, k) => { h[k.toLowerCase()] = v; }); else for (const k of Object.keys(src)) h[k.toLowerCase()] = src[k];
      let body = {}, raw = null;
      if (init.body instanceof Blob) raw = init.body;
      else if (init.body instanceof ArrayBuffer || ArrayBuffer.isView(init.body)) raw = new Blob([init.body], { type: h['content-type'] || '' });
      else if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch (_) { body = {}; } }
      const uid = (/^Bearer demo\.(.+)$/.exec(h.authorization || '') || [])[1] || null;
      return api(method, url, body, raw, h, uid);
    }
    return realFetch(input, init);
  };

  // ---------- toast ----------
  function toast(msg) {
    const show = () => {
      let t = document.getElementById('bdemo-toast');
      if (!t) { t = document.createElement('div'); t.id = 'bdemo-toast'; t.setAttribute('role', 'status'); t.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483001;max-width:min(440px,calc(100vw - 24px));background:#3b1f2b;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:12px 16px;border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.35)'; document.body.appendChild(t); }
      t.textContent = msg; t.hidden = false;
      clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 6000);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }

  // ---------- demo banner: test accounts, quick sign-in, reset ----------
  const NOTES = {
    'maria@test.ro': 'carduri la 2 cafenele, recenzii și rezervări',
    'elena@test.ro': 'card plin, recompensa e gata',
    'andrei@test.ro': 'primește oferta „Revino după pauză”',
    'radu@test.ro': 'card nou, ofertă de bun venit'
  };
  const ROLE_LABEL = { owner: 'Proprietar', manager: 'Manager', barista: 'Barista' };
  const ROLE_ORDER = { owner: 0, manager: 1, barista: 2 };
  function accountGroups() {
    const groups = { client: [], staff: [], admin: [] };
    for (const uid of Object.keys(state.users)) {
      const u = state.users[uid];
      if (getDoc('platformAdmins/' + uid)) groups.admin.push({ uid, email: u.email, title: u.name || 'Echipa Portafiltru', note: 'Consola Portafiltru' });
      const ix = getDoc('staffIndex/' + uid);
      if (ix) { const cafe = getDoc('cafes/' + ix.cafeId) || {}; groups.staff.push({ uid, email: u.email, title: (ROLE_LABEL[ix.role] || ix.role) + ' · ' + (u.name || ''), note: cafe.name || '', cafe: cafe.name || '', role: ix.role }); }
      const doc = getDoc('users/' + uid);
      if (doc) { const n = (doc.cafes || []).length; groups.client.push({ uid, email: u.email, title: doc.name || u.name, note: NOTES[u.email] || (n === 1 ? '1 card' : n + ' carduri') }); }
    }
    groups.staff.sort((a, b) => a.cafe.localeCompare(b.cafe) || ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
    const rank = e => { const i = Object.keys(NOTES).indexOf(e); return i < 0 ? 99 : i; };
    groups.client.sort((a, b) => rank(a.email) - rank(b.email) || a.email.localeCompare(b.email));
    return groups;
  }
  function resetDemo() {
    try { localStorage.removeItem(DB_KEY); } catch (_) {}
    clearDemoStorage();
  }
  window.BOABE_DEMO_RESET = resetDemo;
  function banner() {
    if (EMBED || document.getElementById('bdemo')) return;
    const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const css = `#bdemo{position:fixed;z-index:2147483000;right:12px;bottom:calc(112px + env(safe-area-inset-bottom,0px));font:14px/1.4 system-ui,-apple-system,sans-serif;color:#fff}
#bdemo>button{background:#7a2f45;color:#fff;border:0;border-radius:999px;padding:8px 14px;font-weight:800;font-size:13px;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer;min-height:44px}
#bdemo .p{display:none;position:absolute;right:0;bottom:54px;width:min(350px,calc(100vw - 24px));max-height:min(620px,calc(100vh - 170px));overflow:auto;background:#3b1f2b;border-radius:16px;padding:14px;box-shadow:0 12px 30px rgba(0,0,0,.4)}
#bdemo.open .p{display:block}#bdemo .hd{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}#bdemo .hd b{font-size:15px}
#bdemo .hd a{color:#f4b6a6;font-weight:700;font-size:13px;text-decoration:none}#bdemo p{margin:0 0 10px;color:#fbe9e2;font-size:13px}
#bdemo h4{margin:12px 0 4px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#f4b6a6}#bdemo h5{margin:8px 0 0;font-size:12px;color:#d0b4bd;font-weight:700}
#bdemo .a{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 0;border-top:1px solid rgba(255,255,255,.1)}
#bdemo .a span{font-size:13px;min-width:0}#bdemo .a small{display:block;color:#d0b4bd;overflow-wrap:anywhere}#bdemo .a.on span{color:#f4b6a6}
#bdemo .a button,#bdemo .r{background:#fff;color:#3b1f2b;border:0;border-radius:8px;padding:6px 10px;font-weight:800;cursor:pointer;min-height:36px;flex:none}
#bdemo .r{margin-top:12px;width:100%;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3)}`;
    const g = accountGroups();
    const cur = auth.currentUser && auth.currentUser.uid;
    const row = (a, app) => '<div class="a' + (a.uid === cur && app === APP ? ' on' : '') + '"><span>' + esc(a.title) + '<small>' + esc(a.email) + (a.note && app !== 'staff' ? ' · ' + esc(a.note) : '') + '</small></span><button type="button" data-u="' + esc(a.uid) + '" data-app="' + app + '">' + (app === APP ? 'Intră' : 'Deschide') + '</button></div>';
    let staffHtml = '', lastCafe = null;
    for (const a of g.staff) { if (a.cafe !== lastCafe) { staffHtml += '<h5>' + esc(a.cafe) + '</h5>'; lastCafe = a.cafe; } staffHtml += row(a, 'staff'); }
    const el = document.createElement('div'); el.id = 'bdemo';
    el.innerHTML = '<style>' + css + '</style><button type="button" aria-expanded="false">Demo · conturi</button><div class="p" role="dialog" aria-label="Conturi demo">' +
      '<div class="hd"><b>Versiune demo</b><span><a href="/vitrina/">Vitrina</a> · <a href="/prezentare/" target="_blank" rel="noopener">Prezentare ↗</a></span></div>' +
      '<p>Datele sunt de exemplu și stau doar în acest browser. Deschide clientul și Portafiltru Casă în tab-uri diferite ca să vezi schimbările live. Parola pentru toate conturile: <b>' + esc(PASSWORD) + '</b></p>' +
      '<h4>Client · aplicația Portafiltru</h4>' + g.client.map(a => row(a, 'client')).join('') +
      '<h4>Portafiltru Casă · personalul cafenelei</h4>' + staffHtml +
      '<h4>Admin Portafiltru</h4>' + g.admin.map(a => row(a, 'admin')).join('') +
      '<button type="button" class="r">Resetează demo-ul</button></div>';
    document.body.appendChild(el);
    const toggle = el.querySelector(':scope>button');
    toggle.onclick = () => { const o = el.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(o)); };
    const HOME = { client: '/', staff: '/staff/', admin: '/admin/' };
    el.querySelectorAll('[data-u]').forEach(b => b.onclick = () => {
      const uid = b.dataset.u, app = b.dataset.app;
      if (app === APP) { setSession(uid); el.classList.remove('open'); setTimeout(() => location.replace(location.pathname + (APP === 'client' ? '?app=1' : '')), 120); return; }
      try { localStorage.setItem('boabe-demo-auth:' + app, uid); } catch (_) {}
      location.href = HOME[app] + (app === 'client' ? '?app=1' : '');
    });
    el.querySelector('.r').onclick = () => {
      if (!window.confirm('Ștergi toate modificările și revii la datele demo inițiale?')) return;
      resetDemo();
      location.href = location.pathname + (APP === 'client' ? '?app=1' : '');
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner); else banner();

  // ---------- the firebase global ----------
  load();
  authSync();
  const apps = [];
  const firestoreNs = Object.assign(() => db, { FieldValue, Timestamp, FieldPath, setLogLevel() {} });
  window.firebase = {
    apps,
    initializeApp(cfg) { const app = { name: '[DEFAULT]', options: cfg || {}, auth: () => auth, firestore: () => db }; apps.push(app); return app; },
    app: () => apps[0],
    auth: Object.assign(() => auth, { GoogleAuthProvider, OAuthProvider, EmailAuthProvider, Auth: { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } } }),
    firestore: firestoreNs,
    SDK_VERSION: 'demo'
  };
  window.BOABE_DEMO = true;
})();
