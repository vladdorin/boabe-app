// Boabe DEMO: a stand-in for the Firebase compat SDK (app, auth, firestore) that keeps everything
// in this browser's localStorage, plus fake answers for the Worker's /api/* routes.
// Used only by the demo build (scripts/build-demo.sh), which puts this file in place of
// /shared/vendor/firebase-app-compat.js. The real apps and the real backend never load it.
// Limits: data lives in one browser; tabs of the same browser stay in sync, other devices don't.
(function () {
  'use strict';

  const DB_KEY = 'boabe-demo-db-v1';
  const APP = location.pathname.startsWith('/staff') ? 'staff' : location.pathname.startsWith('/admin') ? 'admin' : 'client';
  const AUTH_KEY = 'boabe-demo-auth:' + APP;
  const PASSWORD = 'parola123';
  const tick = (v, ms) => new Promise(r => setTimeout(() => r(v), ms == null ? 40 : ms));
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const rid = (n = 20) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join('');

  // ---------- Timestamp and FieldValue ----------
  class Timestamp {
    constructor(seconds, nanoseconds) { this.seconds = seconds; this.nanoseconds = nanoseconds || 0; }
    static fromMillis(ms) { return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
    static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
    static now() { return Timestamp.fromMillis(Date.now()); }
    toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
    toDate() { return new Date(this.toMillis()); }
    isEqual(o) { return o && o.toMillis && o.toMillis() === this.toMillis(); }
    valueOf() { return String(this.toMillis()).padStart(15, '0'); }
    toJSON() { return { __ts: this.toMillis() }; }
  }
  class Sentinel { constructor(kind, arg) { this.kind = kind; this.arg = arg; } }
  const FieldValue = {
    serverTimestamp: () => new Sentinel('ts'),
    arrayUnion: (...a) => new Sentinel('union', a),
    arrayRemove: (...a) => new Sentinel('remove', a),
    increment: n => new Sentinel('inc', n),
    delete: () => new Sentinel('del')
  };
  // Stored JSON → live values (timestamps revived).
  function revive(v) {
    if (Array.isArray(v)) return v.map(revive);
    if (v && typeof v === 'object') {
      if (typeof v.__ts === 'number' && Object.keys(v).length === 1) return Timestamp.fromMillis(v.__ts);
      const o = {}; for (const k of Object.keys(v)) o[k] = revive(v[k]); return o;
    }
    return v;
  }
  // Live values → stored JSON (Date and Timestamp become {__ts}).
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
  // Writes `value` at a dotted path inside obj, resolving sentinels against the old value.
  function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (let i = 0; i < keys.length - 1; i++) { if (!o[keys[i]] || typeof o[keys[i]] !== 'object') o[keys[i]] = {}; o = o[keys[i]]; }
    const last = keys[keys.length - 1];
    if (value instanceof Sentinel) { if (value.kind === 'del') delete o[last]; else o[last] = applySentinel(o[last], value); }
    else o[last] = resolveDeep(value);
  }
  function resolveDeep(v) {
    if (v instanceof Sentinel) return v.kind === 'del' ? undefined : applySentinel(undefined, v);
    if (v instanceof Date || v instanceof Timestamp) return store(v);
    if (Array.isArray(v)) return v.map(resolveDeep);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) { const r = resolveDeep(v[k]); if (r !== undefined) o[k] = r; } return o; }
    return v;
  }

  // ---------- the store ----------
  let state = null;
  function load() {
    try { state = JSON.parse(localStorage.getItem(DB_KEY) || 'null'); } catch (_) { state = null; }
    if (!state || !state.docs) { state = seed(); save(); }
  }
  function save() { try { localStorage.setItem(DB_KEY, JSON.stringify(state)); } catch (e) { console.warn('demo: storage full', e); } }
  const getDoc = path => state.docs[path];
  function writeDoc(path, data) { if (data === null) delete state.docs[path]; else state.docs[path] = data; }

  // ---------- listeners ----------
  const listeners = new Set();
  function notifyAll() { for (const l of [...listeners]) { try { l(); } catch (e) { console.error(e); } } }
  function commit(fn) { fn(); save(); setTimeout(notifyAll, 0); }
  window.addEventListener('storage', e => { if (e.key === DB_KEY) { load(); notifyAll(); } if (e.key === AUTH_KEY) { authSync(); } });

  // ---------- snapshots ----------
  class DocSnapshot {
    constructor(ref, raw) { this.ref = ref; this.id = ref.id; this._raw = raw; this.exists = raw !== undefined; this.metadata = { hasPendingWrites: false, fromCache: false }; }
    data() { return this._raw === undefined ? undefined : revive(clone(this._raw)); }
    get(field) { const d = this.data(); return field.split('.').reduce((o, k) => o == null ? undefined : o[k], d); }
  }
  class QuerySnapshot {
    constructor(docs) { this.docs = docs; this.size = docs.length; this.empty = docs.length === 0; this.metadata = { hasPendingWrites: false, fromCache: false }; }
    forEach(fn) { this.docs.forEach(fn); }
    docChanges() { return this.docs.map(d => ({ type: 'added', doc: d })); }
  }

  // ---------- refs and queries ----------
  const segs = p => p.split('/').filter(Boolean);
  class DocRef {
    constructor(path) { this.path = path; this.id = segs(path).pop(); this.firestore = db; }
    get parent() { return new CollectionRef(segs(this.path).slice(0, -1).join('/')); }
    collection(sub) { return new CollectionRef(this.path + '/' + sub); }
    isEqual(o) { return o && o.path === this.path; }
    async get() { await tick(); return new DocSnapshot(this, getDoc(this.path)); }
    async set(data, opts) { await tick(); commit(() => setNow(this, data, opts)); }
    async update(a, b) { await tick(); commit(() => updateNow(this, a, b)); }
    async delete() { await tick(); commit(() => writeDoc(this.path, null)); }
    onSnapshot(a, b, c) {
      const next = typeof a === 'function' ? a : (a && a.next) || b, err = typeof a === 'function' ? b : (a && a.error) || c;
      let last = null;
      const run = () => { const raw = getDoc(this.path); const key = JSON.stringify(raw === undefined ? null : raw); if (key === last) return; last = key; try { next(new DocSnapshot(this, raw)); } catch (e) { if (err) err(e); else console.error(e); } };
      listeners.add(run); setTimeout(run, 0);
      return () => listeners.delete(run);
    }
  }
  function setNow(ref, data, opts) {
    const base = opts && opts.merge ? clone(getDoc(ref.path) || {}) : {};
    for (const k of Object.keys(data)) setPath(base, k, data[k]);
    writeDoc(ref.path, base);
  }
  function updateNow(ref, a, b) {
    const cur = getDoc(ref.path);
    if (cur === undefined) { const e = new Error('No document to update: ' + ref.path); e.code = 'not-found'; throw e; }
    const data = typeof a === 'string' ? { [a]: b } : a;
    const next = clone(cur);
    for (const k of Object.keys(data)) setPath(next, k, data[k]);
    writeDoc(ref.path, next);
  }
  const cmpVal = v => v && typeof v.__ts === 'number' ? v.__ts : (v instanceof Timestamp ? v.toMillis() : (v instanceof Date ? v.getTime() : v));
  function matches(raw, f) {
    const val = cmpVal(f.field.split('.').reduce((o, k) => o == null ? undefined : o[k], raw));
    const want = Array.isArray(f.value) ? f.value.map(cmpVal) : cmpVal(f.value);
    switch (f.op) {
      case '==': return same(val, want);
      case '!=': return val !== undefined && !same(val, want);
      case '<': return val < want; case '<=': return val <= want;
      case '>': return val > want; case '>=': return val >= want;
      case 'in': return want.some(w => same(val, w));
      case 'not-in': return !want.some(w => same(val, w));
      case 'array-contains': return Array.isArray(val) && val.some(x => same(x, want));
      case 'array-contains-any': return Array.isArray(val) && val.some(x => want.some(w => same(x, w)));
    }
    return false;
  }
  class Query {
    constructor(path, filters, order, lim, group) { this.path = path; this._f = filters || []; this._o = order || []; this._l = lim; this._g = group; this.firestore = db; }
    where(field, op, value) { return new Query(this.path, [...this._f, { field: String(field), op, value }], this._o, this._l, this._g); }
    orderBy(field, dir) { return new Query(this.path, this._f, [...this._o, { field: String(field), dir: dir || 'asc' }], this._l, this._g); }
    limit(n) { return new Query(this.path, this._f, this._o, n, this._g); }
    limitToLast(n) { return this.limit(n); }
    startAfter() { return this; }
    _run() {
      const depth = segs(this.path).length + 1;
      let rows = Object.keys(state.docs).filter(p => {
        const s = segs(p);
        if (this._g) return s.length % 2 === 0 && s[s.length - 2] === this.path;
        return s.length === depth && p.startsWith(this.path + '/');
      }).map(p => [p, state.docs[p]]).filter(([, raw]) => this._f.every(f => matches(raw, f)));
      for (const o of [...this._o].reverse()) {
        rows.sort((x, y) => {
          const a = cmpVal(o.field.split('.').reduce((q, k) => q == null ? undefined : q[k], x[1]));
          const b = cmpVal(o.field.split('.').reduce((q, k) => q == null ? undefined : q[k], y[1]));
          const r = a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : a < b ? -1 : 1;
          return o.dir === 'desc' ? -r : r;
        });
      }
      if (this._l) rows = rows.slice(0, this._l);
      return new QuerySnapshot(rows.map(([p, raw]) => new DocSnapshot(new DocRef(p), raw)));
    }
    async get() { await tick(); return this._run(); }
    onSnapshot(a, b, c) {
      const next = typeof a === 'function' ? a : (a && a.next) || b, err = typeof a === 'function' ? b : (a && a.error) || c;
      let last = null;
      const run = () => { const snap = this._run(); const key = JSON.stringify(snap.docs.map(d => [d.ref.path, d._raw])); if (key === last) return; last = key; try { next(snap); } catch (e) { if (err) err(e); else console.error(e); } };
      listeners.add(run); setTimeout(run, 0);
      return () => listeners.delete(run);
    }
  }
  class CollectionRef extends Query {
    constructor(path) { super(path); this.id = segs(path).pop(); }
    doc(id) { return new DocRef(this.path + '/' + (id || rid())); }
    async add(data) { const ref = this.doc(); await ref.set(data); return ref; }
  }

  // ---------- transactions and batches ----------
  class Transaction {
    constructor() { this.ops = []; }
    async get(ref) { return ref instanceof DocRef ? new DocSnapshot(ref, getDoc(ref.path)) : ref._run(); }
    set(ref, data, opts) { this.ops.push(() => setNow(ref, data, opts)); return this; }
    update(ref, a, b) { this.ops.push(() => updateNow(ref, a, b)); return this; }
    delete(ref) { this.ops.push(() => writeDoc(ref.path, null)); return this; }
  }
  class WriteBatch extends Transaction {
    async commit() { await tick(); const snapshot = JSON.stringify(state.docs); try { commit(() => this.ops.forEach(op => op())); } catch (e) { state.docs = JSON.parse(snapshot); throw e; } }
  }

  const db = {
    collection: p => new CollectionRef(p),
    collectionGroup: id => new Query(id, [], [], 0, true),
    doc: p => new DocRef(p),
    batch: () => new WriteBatch(),
    async runTransaction(fn) {
      await tick();
      const tx = new Transaction();
      const result = await fn(tx);
      const snapshot = JSON.stringify(state.docs);
      try { commit(() => tx.ops.forEach(op => op())); } catch (e) { state.docs = JSON.parse(snapshot); throw e; }
      return result;
    },
    enablePersistence: () => Promise.resolve(),
    useEmulator() {}, settings() {}, enableNetwork: () => Promise.resolve(), disableNetwork: () => Promise.resolve()
  };

  // ---------- auth ----------
  const authListeners = new Set();
  function authErr(code, message) { const e = new Error(message || code); e.code = code; return e; }
  function makeUser(uid) {
    const u = state.users[uid];
    if (!u) return null;
    return {
      uid, email: u.email, displayName: u.name || null, emailVerified: true, isAnonymous: false,
      providerData: [{ providerId: u.provider || 'password', email: u.email }],
      metadata: { creationTime: new Date(u.createdAt || Date.now()).toUTCString() },
      getIdToken: async () => 'demo.' + uid,
      getIdTokenResult: async () => ({ token: 'demo.' + uid, claims: {} }),
      reload: async () => {},
      updateProfile: async p => commit(() => { if (p && p.displayName) state.users[uid].name = p.displayName; }),
      updatePassword: async pw => commit(() => { state.users[uid].password = pw; }),
      reauthenticateWithCredential: async cred => { if (cred && cred.password !== state.users[uid].password) throw authErr('auth/wrong-password'); return { user: auth.currentUser }; },
      reauthenticateWithPopup: async () => ({ user: auth.currentUser }),
      delete: async () => { await tick(); commit(() => { delete state.users[uid]; }); setSession(null); }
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
  const auth = {
    currentUser: null, languageCode: 'ro',
    onAuthStateChanged(cb) { authListeners.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => authListeners.delete(cb); },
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
    // "Continue with Google" signs in as a fixed demo Google account.
    async signInWithPopup() {
      await tick(300);
      let uid = findByEmail('ion.google@gmail.test');
      if (!uid) commit(() => { uid = createAuthUser('ion.google@gmail.test', rid(12), 'Ion Google', 'google.com'); });
      setSession(uid);
      return { user: auth.currentUser };
    },
    async signInWithRedirect(p) { await auth.signInWithPopup(p); },
    async getRedirectResult() { return { user: null }; },
    async sendPasswordResetEmail() { await tick(200); },
    async signOut() { await tick(); setSession(null); },
    setPersistence: () => Promise.resolve(), useDeviceLanguage() {}, useEmulator() {}
  };
  function GoogleAuthProvider() { this.providerId = 'google.com'; }
  GoogleAuthProvider.prototype.setCustomParameters = function () { return this; };
  GoogleAuthProvider.prototype.addScope = function () { return this; };
  GoogleAuthProvider.PROVIDER_ID = 'google.com';
  const EmailAuthProvider = { credential: (email, password) => ({ providerId: 'password', email, password }), PROVIDER_ID: 'password' };

  // ---------- fake Worker API ----------
  const realFetch = window.fetch.bind(window);
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const staffOf = uid => { const ix = getDoc('staffIndex/' + uid); return ix ? Object.assign({ uid }, ix) : null; };
  function defaultCafe(name) {
    if (window.Boabe && window.Boabe.defaultCafe) return window.Boabe.defaultCafe(name);
    return { name, status: 'active', plan: 'start', brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: 'CN', logo: '' },
      program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
      info: { address: '', city: '', hours: '', instagram: '', phone: '' }, legal: { company: '', cui: '', address: '', email: '' }, offers: [] };
  }
  async function api(method, path, body, uid) {
    await tick(250);
    if (!uid) return json(401, { ok: false, error: 'unauthenticated' });
    let m;
    if (path === '/api/push') return json(200, method === 'DELETE' ? { ok: true, pushOn: false, count: 0 } : { ok: true, pushOn: true, count: 1 });

    if (path === '/api/notify' && method === 'POST') {
      const me = staffOf(uid); if (!me) return json(403, { ok: false, error: 'forbidden' });
      if (body.type === 'stamp') return json(200, { ok: true, push: false });
      if (body.type === 'campaign') {
        if (me.role === 'barista') return json(403, { ok: false, error: 'forbidden' });
        const cafe = getDoc('cafes/' + me.cafeId);
        const offer = (cafe.offers || []).find(o => o.id === body.offerId);
        if (!offer) return json(404, { ok: false, error: 'offer-not-found' });
        if (!offer.active) return json(409, { ok: false, error: 'offer-inactive' });
        if (offer.notifiedAt) return json(409, { ok: false, error: 'already-sent' });
        const cards = Object.keys(state.docs).filter(p => p.startsWith('cafes/' + me.cafeId + '/cards/')).map(p => state.docs[p]);
        const notifiedAt = new Date().toISOString();
        commit(() => { offer.notifiedAt = notifiedAt; });
        const email = cards.filter(c => c.consentMarketing).length;
        return json(200, { ok: true, notifiedAt, done: true, checked: cards.length, candidates: cards.length, push: 0, email, delivered: email, already: 0, noChannel: cards.length - email });
      }
      return json(400, { ok: false, error: 'invalid', field: 'type' });
    }

    if (path === '/api/staff' && method === 'POST') {
      const me = staffOf(uid);
      if (!me || me.role === 'barista') return json(403, { ok: false, error: 'forbidden' });
      const role = body.role;
      if (!['manager', 'barista'].includes(role) || (me.role === 'manager' && role !== 'barista')) return json(403, { ok: false, error: 'forbidden' });
      const name = String(body.name || '').trim();
      if (!name) return json(400, { ok: false, error: 'invalid', field: 'name' });
      if (!body.password || body.password.length < 8) return json(400, { ok: false, error: 'invalid', field: 'password' });
      let newUid;
      try { commit(() => { newUid = createAuthUser(body.email, body.password, name); }); }
      catch (e) { return json(e.code === 'auth/email-already-in-use' ? 409 : 400, { ok: false, error: e.code === 'auth/email-already-in-use' ? 'email-exists' : 'invalid', field: 'email' }); }
      const staff = { name, email: state.users[newUid].email, role, createdAt: { __ts: Date.now() } };
      commit(() => { writeDoc('cafes/' + me.cafeId + '/staff/' + newUid, staff); writeDoc('staffIndex/' + newUid, { cafeId: me.cafeId, role }); });
      return json(200, { ok: true, uid: newUid, staff: Object.assign({ uid: newUid }, staff, { createdAt: new Date().toISOString() }) });
    }
    if ((m = /^\/api\/staff\/([^/]+)$/.exec(path)) && method === 'DELETE') {
      const me = staffOf(uid), target = m[1];
      if (!me || me.role === 'barista') return json(403, { ok: false, error: 'forbidden' });
      const doc = getDoc('cafes/' + me.cafeId + '/staff/' + target);
      if (!doc) return json(404, { ok: false, error: 'not-found' });
      if (target === uid || doc.role === 'owner' || (me.role === 'manager' && doc.role !== 'barista')) return json(403, { ok: false, error: 'forbidden' });
      commit(() => { writeDoc('cafes/' + me.cafeId + '/staff/' + target, null); writeDoc('staffIndex/' + target, null); delete state.users[target]; });
      return json(200, { ok: true, uid: target });
    }

    if (path.startsWith('/api/admin/')) {
      if (!getDoc('platformAdmins/' + uid)) return json(403, { ok: false, error: 'forbidden' });
      if (path === '/api/admin/cafes' && method === 'GET') {
        const cafes = Object.keys(state.docs).filter(p => /^cafes\/[^/]+$/.test(p)).map(p => {
          const id = p.split('/')[1], c = state.docs[p];
          const cards = Object.keys(state.docs).filter(q => q.startsWith(p + '/cards/')).length;
          return { id, name: c.name, slug: c.slug, status: c.status, plan: c.plan, createdAt: c.createdAt ? new Date(c.createdAt.__ts).toISOString() : null, city: (c.info || {}).city || '', brand: { c1: c.brand.c1, c2: c.brand.c2, ini: c.brand.ini }, cards };
        });
        return json(200, { ok: true, cafes, partial: false });
      }
      if (path === '/api/admin/cafes' && method === 'POST') {
        const slug = String(body.slug || '');
        if (!/^[a-z0-9-]{3,40}$/.test(slug)) return json(400, { ok: false, error: 'invalid', field: 'slug' });
        if (Object.keys(state.docs).some(p => /^cafes\/[^/]+$/.test(p) && state.docs[p].slug === slug)) return json(409, { ok: false, error: 'slug-taken' });
        if (findByEmail(body.ownerEmail)) return json(409, { ok: false, error: 'email-exists' });
        const cafeId = rid(20);
        let ownerUid;
        try {
          commit(() => {
            ownerUid = createAuthUser(body.ownerEmail, body.ownerPassword, body.ownerName);
            const cafe = Object.assign(defaultCafe(body.name), { slug, plan: ['start', 'pro', 'retea'].includes(body.plan) ? body.plan : 'start', status: 'active', createdAt: { __ts: Date.now() } });
            writeDoc('cafes/' + cafeId, store(cafe));
            writeDoc('cafes/' + cafeId + '/staff/' + ownerUid, { name: body.ownerName || '', email: state.users[ownerUid].email, role: 'owner', createdAt: { __ts: Date.now() } });
            writeDoc('staffIndex/' + ownerUid, { cafeId, role: 'owner' });
          });
        } catch (e) { return json(400, { ok: false, error: 'invalid', field: 'ownerEmail' }); }
        return json(200, { ok: true, cafeId, slug, ownerUid, joinPath: '/j/' + slug });
      }
      if ((m = /^\/api\/admin\/cafes\/([^/]+)$/.exec(path)) && method === 'PATCH') {
        const c = getDoc('cafes/' + m[1]); if (!c) return json(404, { ok: false, error: 'not-found' });
        commit(() => { if (body.status) c.status = body.status; if (body.plan) c.plan = body.plan; });
        return json(200, { ok: true, cafeId: m[1], status: c.status, plan: c.plan });
      }
    }
    return json(404, { ok: false, error: 'not-found' });
  }
  window.fetch = function (input, init) {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
      const method = ((init && init.method) || 'GET').toUpperCase();
      let body = {}; try { body = init && init.body ? JSON.parse(init.body) : {}; } catch (_) {}
      const h = (init && init.headers) || {};
      const authz = (h instanceof Headers ? h.get('authorization') : (h.authorization || h.Authorization)) || '';
      const uid = (/^Bearer demo\.(.+)$/.exec(authz) || [])[1] || null;
      return api(method, url.pathname, body, uid);
    }
    return realFetch(input, init);
  };

  // ---------- seed data (same as scripts/seed-emulator.mjs) ----------
  function seed() {
    const DAY = 86400000, now = Date.now();
    const ago = (days, hh = 9, mm = 0) => { const d = new Date(now - days * DAY); d.setHours(hh, mm, 0, 0); return d; };
    const ts = d => ({ __ts: d.getTime() });
    const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const s = { docs: {}, users: {} };
    const user = (uid, email, name) => { s.users[uid] = { email, password: PASSWORD, name, provider: 'password', createdAt: ago(60).getTime() }; return uid; };
    const base = name => {
      const w = name.split(/\s+/);
      return { name, status: 'active', plan: 'start', brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: (w[0][0] + (w[1] ? w[1][0] : '')).toUpperCase(), logo: '' },
        program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
        info: { address: '', city: '', hours: '', instagram: '', phone: '' }, legal: { company: '', cui: '', address: '', email: '' }, offers: [] };
    };
    user('uAdmin', 'admin@boabe.test', 'Echipa Boabe'); s.docs['platformAdmins/uAdmin'] = { email: 'admin@boabe.test' };
    const DEMO = 'cafeDemo01', CEASCA = 'cafeCeasca01';
    s.docs['cafes/' + DEMO] = Object.assign(base('Cafeneaua Demo'), {
      slug: 'demo', plan: 'pro', createdAt: ts(ago(90)), updatedAt: ts(ago(2)), updatedBy: 'uOwner',
      info: { address: 'Str. Republicii 12', city: 'Brașov', hours: 'L-V 7:30-19:00, S-D 9:00-18:00', instagram: '@cafeneaua.demo', phone: '0722 000 111' },
      legal: { company: 'Demo Coffee SRL', cui: 'RO12345678', address: 'Str. Republicii 12, Brașov', email: 'contact@cafeneaua-demo.ro' },
      offers: [
        { id: 'winback14', name: 'Revino după pauză', active: true, trigger: 'inactive', days: 14, validDays: 14, reward: 'percent', value: 20, product: 'orice băutură', title: '', notifiedAt: '' },
        { id: 'welcome01', name: 'Bun venit', active: true, trigger: 'welcome', validDays: 7, reward: 'free', value: 0, product: 'un espresso', title: '', notifiedAt: '' },
        { id: 'iarna2026', name: 'Campanie de iarnă', active: true, trigger: 'campaign', start: ymd(ago(3)), end: ymd(ago(-10)), notifyOn: '', reward: 'amount', value: 5, product: 'ciocolată caldă', title: 'Săptămâna ciocolatei calde', notifiedAt: '' }
      ]
    });
    s.docs['cafes/' + CEASCA] = Object.assign(base('Ceașca Albastră'), {
      slug: 'ceasca-albastra', createdAt: ts(ago(45)), updatedAt: ts(ago(10)), updatedBy: 'uCeasca',
      brand: { c1: '#1d3c78', c2: '#f4d35e', pattern: 'dungi', font: 'Fraunces', ini: 'CA', logo: '' },
      program: { stamps: 7, reward: 'A 8-a băutură e gratis', expireMonths: 6, welcomeBonus: 1 },
      info: { address: 'Bd. Unirii 5', city: 'București', hours: 'Zilnic 8:00-20:00', instagram: '@ceasca.albastra', phone: '' },
      legal: { company: 'Ceașca Albastră SRL', cui: 'RO87654321', address: 'Bd. Unirii 5, București', email: 'salut@ceasca-albastra.ro' }
    });
    for (const [uid, cafeId, email, name, role] of [
      ['uOwner', DEMO, 'owner@demo.test', 'Ioana Demo', 'owner'], ['uManager', DEMO, 'manager@demo.test', 'Mihai Manager', 'manager'],
      ['uBarista', DEMO, 'barista@demo.test', 'Bianca Barista', 'barista'], ['uCeasca', CEASCA, 'owner@ceasca.test', 'Cristina Albastru', 'owner']]) {
      user(uid, email, name);
      s.docs['cafes/' + cafeId + '/staff/' + uid] = { name, email, role, createdAt: ts(ago(80)) };
      s.docs['staffIndex/' + uid] = { cafeId, role };
    }
    const program = id => s.docs['cafes/' + id].program;
    const build = (events, prog, by) => {
      let stamps = 0, rewardsRedeemed = 0, last = null; const history = [];
      events.forEach(([type, days, offerId], i) => {
        const at = ago(days, 8 + (i * 3) % 4, (i * 17) % 60);
        if (type === 'stamp' || type === 'bonus') { stamps = Math.min(prog.stamps, stamps + 1); history.push({ type, n: 1, at: at.toISOString(), by }); last = at; }
        else if (type === 'redeem') { stamps = 0; rewardsRedeemed++; history.push({ type, at: at.toISOString(), by }); }
        else if (type === 'offer') history.push({ type, offerId, at: at.toISOString(), by });
      });
      return { stamps, rewardsRedeemed, history, lastStampAt: last ? ts(last) : null };
    };
    const customers = [
      ['uMaria', 'maria@test.ro', 'Maria Popescu', '0722123456', 'BOA-104512', 60, true, {
        [DEMO]: [['stamp', 58], ['stamp', 55], ['stamp', 51], ['stamp', 47], ['stamp', 44], ['stamp', 40], ['stamp', 37], ['stamp', 33], ['stamp', 30], ['redeem', 27], ['offer', 10, 'winback14'], ['stamp', 10], ['stamp', 6], ['stamp', 4], ['stamp', 2]],
        [CEASCA]: [['bonus', 20], ['stamp', 20], ['stamp', 9]] }],
      ['uAndrei', 'andrei@test.ro', 'Andrei Ionescu', '0733456789', 'BOA-238871', 55, false, { [DEMO]: [['stamp', 52], ['stamp', 45], ['stamp', 38], ['stamp', 31], ['stamp', 25], ['stamp', 20]] }],
      ['uElena', 'elena@test.ro', 'Elena Dumitru', '0744987654', 'BOA-561230', 59, true, { [DEMO]: [['stamp', 57], ['stamp', 50], ['stamp', 44], ['stamp', 39], ['stamp', 33], ['stamp', 26], ['stamp', 19], ['stamp', 11], ['stamp', 4]] }],
      ['uRadu', 'radu@test.ro', 'Radu Stan', '0755222333', 'BOA-907415', 3, true, { [DEMO]: [] }]
    ];
    for (const [uid, email, name, phone, code, joined, consent, cards] of customers) {
      user(uid, email, name);
      const createdAt = ts(ago(joined, 8, 30));
      s.docs['users/' + uid] = { uid, email, code, name, phone, consentAge: true, privacyVersion: '2026-01', cafes: Object.keys(cards), createdAt, pushSubs: [], pushOn: false };
      for (const cafeId of Object.keys(cards)) {
        const b = build(cards[cafeId], program(cafeId), cafeId === DEMO ? 'uBarista' : 'uCeasca');
        const joinedAt = cafeId === DEMO ? createdAt : ts(ago(20, 8, 0));
        const card = { uid, code, name, phone, stamps: b.stamps, rewardsRedeemed: b.rewardsRedeemed, history: b.history, consentMarketing: consent, createdAt: joinedAt };
        if (b.lastStampAt) card.lastStampAt = b.lastStampAt;
        if (consent) card.consentMarketingAt = joinedAt;
        s.docs['cafes/' + cafeId + '/cards/' + uid] = card;
      }
    }
    return s;
  }

  // ---------- demo banner: test accounts, quick sign-in, reset ----------
  const ACCOUNTS = {
    client: [['maria@test.ro', 'Maria, client cu 2 carduri'], ['elena@test.ro', 'Elena, card plin'], ['andrei@test.ro', 'Andrei, ofertă „Ne-ai lipsit”'], ['radu@test.ro', 'Radu, card nou']],
    staff: [['barista@demo.test', 'Barista, Cafeneaua Demo'], ['owner@demo.test', 'Owner, Cafeneaua Demo'], ['manager@demo.test', 'Manager, Cafeneaua Demo'], ['owner@ceasca.test', 'Owner, Ceașca Albastră']],
    admin: [['admin@boabe.test', 'Echipa Boabe']]
  };
  function banner() {
    const css = `#bdemo{position:fixed;z-index:2147483000;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));font:14px/1.4 system-ui,sans-serif;color:#fff}
#bdemo>button{background:#ff5a36;color:#fff;border:0;border-radius:999px;padding:8px 14px;font-weight:800;font-size:13px;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer;min-height:44px}
#bdemo .p{display:none;position:absolute;right:0;bottom:54px;width:min(330px,calc(100vw - 24px));background:#2a1a13;border-radius:16px;padding:14px;box-shadow:0 12px 30px rgba(0,0,0,.4)}
#bdemo.open .p{display:block}#bdemo b{display:block;margin-bottom:6px}#bdemo p{margin:0 0 10px;color:#e7dbd3;font-size:13px}
#bdemo nav{display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap}#bdemo nav a{color:#fff;background:rgba(255,255,255,.12);padding:6px 10px;border-radius:8px;text-decoration:none;font-weight:700}
#bdemo nav a.on{background:#ff5a36}#bdemo .a{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 0;border-top:1px solid rgba(255,255,255,.12)}
#bdemo .a span{font-size:13px}#bdemo .a small{display:block;color:#cbb8ad}#bdemo .a button,#bdemo .r{background:#fff;color:#2a1a13;border:0;border-radius:8px;padding:6px 10px;font-weight:800;cursor:pointer;min-height:36px}
#bdemo .r{margin-top:10px;width:100%;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3)}`;
    const el = document.createElement('div'); el.id = 'bdemo';
    const links = [['/', 'Client', 'client'], ['/staff/', 'Staff', 'staff'], ['/admin/', 'Boabe', 'admin']];
    el.innerHTML = '<style>' + css + '</style><button type="button" aria-expanded="false">Demo · conturi</button><div class="p"><b>Versiune demo</b>' +
      '<p>Datele stau doar în acest browser. Deschide clientul și staff-ul în tab-uri diferite ale aceluiași browser ca să vezi ștampilele live. Parola pentru toate conturile: ' + PASSWORD + '</p>' +
      '<nav>' + links.map(([h, t, k]) => '<a href="' + h + '" class="' + (k === APP ? 'on' : '') + '">' + t + '</a>').join('') + '</nav>' +
      ACCOUNTS[APP].map(([e, d]) => '<div class="a"><span>' + e + '<small>' + d + '</small></span><button type="button" data-e="' + e + '">Intră</button></div>').join('') +
      '<button type="button" class="r">Resetează datele demo</button></div>';
    document.body.appendChild(el);
    const toggle = el.querySelector(':scope>button');
    toggle.onclick = () => { const o = el.classList.toggle('open'); toggle.setAttribute('aria-expanded', String(o)); };
    el.querySelectorAll('[data-e]').forEach(b => b.onclick = async () => {
      try { await auth.signInWithEmailAndPassword(b.dataset.e, PASSWORD); el.classList.remove('open'); setTimeout(() => location.reload(), 150); } catch (e) { alert(e.message); }
    });
    el.querySelector('.r').onclick = () => {
      if (!window.confirm('Ștergi toate modificările și revii la datele demo inițiale?')) return;
      try { localStorage.removeItem(DB_KEY); ['client', 'staff', 'admin'].forEach(a => localStorage.removeItem('boabe-demo-auth:' + a)); } catch (_) {}
      location.href = location.pathname;
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner); else banner();

  // ---------- the firebase global ----------
  load();
  authSync();
  const apps = [];
  window.firebase = {
    apps,
    initializeApp(cfg) { const app = { name: '[DEFAULT]', options: cfg || {} }; apps.push(app); return app; },
    app: () => apps[0],
    auth: Object.assign(() => auth, { GoogleAuthProvider, EmailAuthProvider, Auth: { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } } }),
    firestore: Object.assign(() => db, { FieldValue, Timestamp, FieldPath: { documentId: () => '__name__' } }),
    SDK_VERSION: 'demo'
  };
  window.BOABE_DEMO = true;
})();
