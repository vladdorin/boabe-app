// Boabe staff app and café console (/staff/). Classic script, no build.
// Contract: ARCHITECTURE.md. Firestore rules enforce every permission; this file only hides what a role cannot do.
(function () {
  'use strict';

  const B = window.Boabe;
  const { auth, db, FieldValue } = B.initFirebase();
  try { auth.languageCode = 'ro'; } catch (_) {}
  const API = (window.BOABE_CONFIG && window.BOABE_CONFIG.apiBase) || '';
  const ROLES = ['owner', 'manager', 'barista'];
  const ROLE_LABEL = { owner: 'Proprietar', manager: 'Manager', barista: 'Barista' };
  const MANAGE = ['owner', 'manager'];
  const UNDO_MS = 10 * 60 * 1000;
  const DAY = 864e5;

  // ---------- state ----------
  const state = {
    user: null, cafeId: null, role: 'barista', me: {}, cafe: null, unsubCafe: null, tab: 'casa'
  };

  // ---------- small helpers ----------
  const $ = id => document.getElementById(id);
  const esc = B.esc;
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // Deep copy that keeps Firestore Timestamps as they are (a JSON copy would turn them into plain maps).
  function clone(v) {
    if (Array.isArray(v)) return v.map(clone);
    if (v && typeof v === 'object') {
      if (typeof v.toDate === 'function') return v;
      const o = {};
      for (const k of Object.keys(v)) o[k] = clone(v[k]);
      return o;
    }
    return v;
  }
  // Comparison that ignores key order (Firestore returns map keys sorted).
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      if (typeof v.toDate === 'function') return JSON.stringify(v.toDate().toISOString());
      return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }
  function same(a, b) { return stable(a) === stable(b); }
  function canManage() { return MANAGE.includes(state.role); }
  function cafeRef() { return db.collection('cafes').doc(state.cafeId); }
  function cardsRef() { return cafeRef().collection('cards'); }
  function program() {
    const p = (state.cafe && state.cafe.program) || {};
    const stamps = Number.isInteger(p.stamps) ? Math.min(B.LIMITS.stampsMax, Math.max(B.LIMITS.stampsMin, p.stamps)) : 9;
    return { stamps, reward: p.reward || '', expireMonths: p.expireMonths || 0, welcomeBonus: p.welcomeBonus ? 1 : 0 };
  }
  function isPaused() { return !!state.cafe && state.cafe.status === 'paused'; }
  function err(code, extra) { return Object.assign(new Error(code), { code }, extra || {}); }

  let toastTimer = 0;
  function toast(msg, kind) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 6000 : 3500);
  }
  const ok = msg => toast(msg, 'ok');
  const fail = msg => toast(msg, 'err');

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) { btn._label = btn.textContent; btn.disabled = true; if (label) btn.textContent = label; }
    else { btn.disabled = false; if (btn._label != null) btn.textContent = btn._label; btn._label = null; }
  }
  function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function daysAgo(d) { return Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY); }
  function fmtDay(d) { return d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }); }
  function agoText(d) {
    if (!d) return 'niciodată';
    const n = daysAgo(d);
    return n <= 0 ? 'azi' : n === 1 ? 'ieri' : n < 30 ? 'acum ' + n + ' zile' : fmtDay(d) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function isoDay(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dayRo(s) { const d = B.parseDay(s); return d ? d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' }) : ''; }
  function plural(n, one, many) { return n === 1 ? one : n + ' ' + many; }

  // Returns the phone as 07xxxxxxxx, or null if it is not a Romanian mobile number.
  function normalizePhone(raw) {
    let p = String(raw || '').replace(/[\s\-.()]/g, '');
    p = p.replace(/^\+40/, '0').replace(/^0040/, '0');
    if (/^7\d{8}$/.test(p)) p = '0' + p;
    return /^07\d{8}$/.test(p) ? p : null;
  }
  // Same variants as the pilot (older data may keep the international prefix).
  function phoneVariants(p) { return [p, '+4' + p, '004' + p]; }

  function authErrorMsg(e) {
    switch (e && e.code) {
      case 'auth/invalid-email': return 'Adresa de email nu pare validă.';
      case 'auth/invalid-credential':
      case 'auth/invalid-login-credentials':
      case 'auth/wrong-password':
      case 'auth/user-not-found': return 'Email sau parolă greșită.';
      case 'auth/user-disabled': return 'Contul a fost dezactivat.';
      case 'auth/too-many-requests': return 'Prea multe încercări. Așteaptă puțin și încearcă din nou.';
      case 'auth/network-request-failed': return 'Nu există conexiune la internet.';
      default: console.error(e); return 'Eroare. Încearcă din nou.';
    }
  }
  function fsErrorMsg(e, fallback) {
    console.error(e);
    if (e && e.code === 'permission-denied') return 'Nu ai drepturi pentru această acțiune' + (isPaused() ? ' (cafeneaua e pe pauză).' : '.');
    if (e && (e.code === 'unavailable' || e.code === 'deadline-exceeded')) return 'Nu există conexiune la internet. Încearcă din nou.';
    return fallback || 'Eroare. Încearcă din nou.';
  }

  // ---------- API (Worker, same origin) ----------
  const API_ERRORS = {
    'email-exists': 'Există deja un cont cu acest email.',
    'invalid-email': 'Adresa de email nu pare validă.',
    'weak-password': 'Parola e prea slabă: folosește cel puțin 8 caractere.',
    'invalid-password': 'Parola e prea slabă: folosește cel puțin 8 caractere.',
    'invalid-name': 'Scrie numele angajatului.',
    'invalid-role': 'Rolul ales nu e valid.',
    'invalid-body': 'Datele trimise nu sunt complete.',
    'forbidden': 'Nu ai drepturi pentru această acțiune.',
    'unauthorized': 'Sesiunea a expirat. Ieși și intră din nou în cont.',
    'unauthenticated': 'Sesiunea a expirat. Ieși și intră din nou în cont.',
    'not-found': 'Nu am găsit ce căutai. Reîncarcă pagina.',
    'cannot-delete-owner': 'Proprietarul cafenelei nu poate fi șters.',
    'cannot-delete-self': 'Nu îți poți șterge propriul cont.',
    'cafe-paused': 'Cafeneaua e pe pauză.',
    'offer-not-found': 'Oferta nu există. Salvează ofertele și încearcă din nou.',
    'offer-inactive': 'Oferta nu e activă.',
    'already-sent': 'Campania a fost deja trimisă.',
    'rate-limited': 'Prea multe cereri. Încearcă din nou peste câteva minute.',
    'network': 'Nu există conexiune la internet.',
    'server': 'Eroare pe server. Încearcă din nou peste un minut.'
  };
  const FIELD_LABEL = { name: 'numele', email: 'emailul', password: 'parola', role: 'rolul', offerId: 'oferta', uid: 'contul', type: 'tipul' };
  function apiErrorMsg(e) {
    const code = (e && e.code) || 'unknown';
    if (code === 'invalid') return 'Verifică ' + (FIELD_LABEL[e.field] || e.field || 'datele introduse') + ': valoarea nu e acceptată.';
    return API_ERRORS[code] || 'Eroare (' + code + '). Încearcă din nou.';
  }
  async function api(method, path, body) {
    let res;
    try {
      const token = await auth.currentUser.getIdToken();
      res = await fetch(API + path, {
        method,
        headers: Object.assign({ authorization: 'Bearer ' + token }, body ? { 'content-type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) { throw err('network'); }
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data || data.ok !== true) throw err((data && data.error) || 'http-' + res.status, { field: data && data.field });
    return data;
  }

  // ========== SCREENS AND AUTH ==========
  function showScreen(name) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'screen-' + name;
    $('top-user').hidden = name !== 'app' && name !== 'nolink';
    $('top-cafe').hidden = name !== 'app';
    window.scrollTo(0, 0);
  }
  function loginMsg(id, text) {
    for (const x of ['login-error', 'login-ok']) $(x).hidden = true;
    if (text) { $(id).textContent = text; $(id).hidden = false; }
  }

  function teardown() {
    if (state.unsubCafe) { try { state.unsubCafe(); } catch (_) {} }
    state.unsubCafe = null;
    state.cafe = null; state.cafeId = null; state.me = {}; state.role = 'barista';
    stopScanner();
    loaded = null; notFound = null; lastRedeem = null;
    cardsCache = null; cardsLoadedAt = 0;
    brandDraft = null; infoDraft = null; offersDraft = null; offersSaved = null;
    teamCache = null;
  }

  auth.onAuthStateChanged(async user => {
    teardown();
    state.user = user;
    if (!user) { showScreen('login'); return; }
    showScreen('loading');
    try {
      const idx = await db.collection('staffIndex').doc(user.uid).get();
      if (!idx.exists || !idx.data().cafeId) {
        $('nolink-email').textContent = user.email || '';
        $('top-user-name').textContent = user.email || '';
        showScreen('nolink');
        return;
      }
      state.cafeId = idx.data().cafeId;
      state.role = ROLES.includes(idx.data().role) ? idx.data().role : 'barista';
      try {
        const s = await cafeRef().collection('staff').doc(user.uid).get();
        if (s.exists) { state.me = s.data() || {}; if (ROLES.includes(state.me.role)) state.role = state.me.role; }
      } catch (e) { console.error(e); }
      await new Promise((resolve, reject) => {
        let first = true;
        state.unsubCafe = cafeRef().onSnapshot(snap => {
          if (!snap.exists) { if (first) { first = false; reject(err('no-cafe')); } return; }
          onCafe(snap.data());
          if (first) { first = false; resolve(); }
        }, e => { if (first) { first = false; reject(e); } else console.error(e); });
      });
      enterApp();
    } catch (e) {
      console.error(e);
      if (e && e.code === 'no-cafe') {
        $('nolink-email').textContent = user.email || '';
        showScreen('nolink');
        return;
      }
      showScreen('login');
      loginMsg('login-error', 'Nu pot verifica contul. Verifică conexiunea la internet și încearcă din nou.');
    }
  });

  function enterApp() {
    $('top-user-name').textContent = (state.me.name || (state.user.email || '').split('@')[0]) + ' · ' + ROLE_LABEL[state.role];
    for (const b of document.querySelectorAll('#tabs [data-tab]')) b.hidden = !b.dataset.roles.split(' ').includes(state.role);
    showScreen('app');
    switchTab('casa', true);
  }

  function onCafe(data) {
    const prevProgram = state.cafe && state.cafe.program;
    // Unsaved changes are judged against the data the editor was opened with, before this update.
    const dirty = { brand: isDirty('brand'), info: isDirty('info'), offers: isDirty('offers') };
    state.cafe = data;
    $('top-cafe').textContent = data.name || '';
    $('paused-banner').hidden = data.status !== 'paused';
    updateScanAvailability();
    if (loaded) renderClient();
    // Editors: refresh from the server only when there are no unsaved changes.
    if (brandDraft && !dirty.brand) brandDraft = null;
    if (infoDraft && !dirty.info) infoDraft = null;
    if (offersDraft && !dirty.offers) offersDraft = null;
    if (state.tab === 'brand' && !brandDraft) openBrand();
    if (state.tab === 'info' && !infoDraft) openInfo();
    if (state.tab === 'offers' && !offersDraft) openOffers();
    if (state.tab === 'join') renderJoin();
    if (state.tab === 'brand' && brandDraft) $('brand-cafe-name').textContent = data.name || '';
    if (prevProgram && !same(prevProgram, data.program) && state.tab === 'stats') loadStats(false);
  }

  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('login-email').value.trim();
    const password = $('login-password').value;
    if (!email || !password) return loginMsg('login-error', 'Introdu emailul și parola.');
    const btn = $('btn-login');
    setBusy(btn, true, 'Se verifică…');
    loginMsg();
    try {
      await auth.signInWithEmailAndPassword(email, password);
      $('login-password').value = '';
    } catch (ex) { loginMsg('login-error', authErrorMsg(ex)); }
    finally { setBusy(btn, false); }
  });

  async function resetPassword() {
    const email = $('login-email').value.trim();
    if (!email) { loginMsg('login-error', 'Scrie emailul mai sus, apoi apasă din nou „Am uitat parola”.'); $('login-email').focus(); return; }
    try {
      await auth.sendPasswordResetEmail(email);
      loginMsg('login-ok', 'Dacă există un cont cu acest email, ți-am trimis un link pentru o parolă nouă. Verifică și folderul Spam.');
    } catch (ex) {
      if (ex && ex.code === 'auth/user-not-found') loginMsg('login-ok', 'Dacă există un cont cu acest email, ți-am trimis un link pentru o parolă nouă.');
      else loginMsg('login-error', authErrorMsg(ex));
    }
  }

  async function logout(ask) {
    if (ask) {
      if (anyDirty() && !confirm('Ai modificări nesalvate. Ieși fără să le salvezi?')) return;
      if (!confirm('Sigur ieși din cont? Pe acest dispozitiv va trebui introdusă din nou parola.')) return;
    }
    await stopScanner();
    await auth.signOut();
  }

  // ========== TABS ==========
  const TABS = ['casa', 'clients', 'stats', 'offers', 'brand', 'info', 'team', 'join'];
  const TAB_ROLES = { casa: ROLES, clients: MANAGE, stats: MANAGE, offers: MANAGE, brand: MANAGE, info: MANAGE, team: MANAGE, join: MANAGE };

  function isDirty(tab) {
    if (tab === 'brand') return !!brandDraft && !same(brandDraft, brandFromCafe());
    if (tab === 'info') return !!infoDraft && !same(infoDraft, infoFromCafe());
    if (tab === 'offers') return !!offersDraft && !same(offersDraft, offersSaved);
    return false;
  }
  function anyDirty() { return ['brand', 'info', 'offers'].some(isDirty); }

  function switchTab(tab, force) {
    if (!TABS.includes(tab) || !TAB_ROLES[tab].includes(state.role)) tab = 'casa';
    if (!force && tab === state.tab) return;
    if (!force && isDirty(state.tab) && !confirm('Ai modificări nesalvate. Pleci fără să le salvezi?')) return;
    if (!force && isDirty(state.tab)) discard(state.tab);
    if (tab !== 'casa') stopScanner();
    state.tab = tab;
    for (const t of TABS) $('panel-' + t).hidden = t !== tab;
    for (const b of document.querySelectorAll('#tabs [data-tab]')) {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    if (tab === 'casa') setTimeout(resumeCameraIfWanted, 300);
    if (tab === 'clients') loadClients(false);
    if (tab === 'stats') loadStats(false);
    if (tab === 'offers') openOffers();
    if (tab === 'brand') openBrand();
    if (tab === 'info') openInfo();
    if (tab === 'team') loadTeam();
    if (tab === 'join') renderJoin();
    window.scrollTo(0, 0);
  }
  function discard(tab) {
    if (tab === 'brand') brandDraft = null;
    if (tab === 'info') infoDraft = null;
    if (tab === 'offers') offersDraft = null;
  }
  window.addEventListener('beforeunload', e => { if (anyDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ========== CASĂ ==========
  let html5QrCode = null;
  let loaded = null;          // { id, data }
  let notFound = null;        // the code or phone that has no card here
  let loadedOffers = [];
  let offersFor = null;
  let offersLoadedAt = null;
  let lastRedeem = null;      // { id, prevStamps, at, name }
  let redeemTimer = 0;
  let popAt = -1;
  let busy = false;

  function entry(type, extra) {
    return Object.assign({ type }, extra || {}, { at: new Date().toISOString(), by: auth.currentUser.uid });
  }
  function trimHistory(h) { return h.length > B.LIMITS.historyMax ? h.slice(h.length - B.LIMITS.historyMax) : h; }
  function bonusEligible(card) {
    return !B.lastVisit(card) && !((card && card.history) || []).some(e => e.type === 'bonus');
  }
  // Stamps that count now: expired stamps count as 0, and never more than the current program allows.
  function currentStamps(card) { return Math.min(B.liveStamps(card, program()), program().stamps); }

  function updateScanAvailability() {
    const paused = isPaused();
    $('btn-start-scan').disabled = paused;
    if (paused) stopScanner();
  }

  // ----- camera (html5-qrcode); stays on across visits until someone presses "Oprește camera" -----
  const CAMERA_KEY = 'boabe_staff_camera';
  function cameraWanted() { try { return localStorage.getItem(CAMERA_KEY) === 'on'; } catch (_) { return false; } }
  function setCameraWanted(on) { try { localStorage.setItem(CAMERA_KEY, on ? 'on' : 'off'); } catch (_) {} }
  function resumeCameraIfWanted() {
    if (cameraWanted() && state.tab === 'casa' && !html5QrCode && !isPaused() && document.visibilityState === 'visible' && !$('screen-app').hidden) startScanner();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') stopScanner();
    else setTimeout(resumeCameraIfWanted, 400);
  });
  function scannerUi(on) {
    $('btn-start-scan').hidden = on;
    $('btn-stop-scan').hidden = !on;
    $('scan-idle').hidden = on;
    $('scan-hint').textContent = on ? 'Îndreaptă camera spre codul QR al clientului…' : 'Apasă Pornește camera și îndreaptă-o spre telefonul clientului.';
  }
  async function startScanner() {
    if (isPaused()) return fail('Cafeneaua e pe pauză: nu se pot da ștampile.');
    if (typeof Html5Qrcode === 'undefined') return fail('Biblioteca de scanare nu s-a încărcat. Verifică internetul.');
    await stopScanner();
    const scanner = new Html5Qrcode('reader');
    html5QrCode = scanner;
    scannerUi(true);
    try {
      await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } }, async text => {
        try { scanner.pause(true); } catch (_) {}
        await lookup(text, true);
        setTimeout(() => { try { if (html5QrCode === scanner) scanner.resume(); } catch (_) {} }, 1500);
      }, () => {});
      setCameraWanted(true);
    } catch (e) {
      console.error(e);
      if (html5QrCode === scanner) html5QrCode = null;
      try { await scanner.clear(); } catch (_) {}
      scannerUi(false);
      fail('Nu pot porni camera. Verifică permisiunile sau caută clientul după cod sau telefon.');
    }
  }
  async function stopScanner() {
    if (!html5QrCode) return;
    const s = html5QrCode;
    html5QrCode = null;
    try { if (s.isScanning) await s.stop(); await s.clear(); } catch (_) {}
    scannerUi(false);
  }

  // ----- lookup -----
  async function lookup(raw, fromScan) {
    raw = String(raw || '').trim();
    if (!raw) return fail('Scrie codul clientului (BOA-123456) sau telefonul.');
    const code = (raw.toUpperCase().match(/BOA-\d{6}/) || [])[0];
    const phone = code ? null : normalizePhone(raw);
    if (!code && !phone) return fail(fromScan ? 'Codul scanat nu e un card Boabe.' : 'Scrie codul (BOA-123456) sau un telefon de forma 07xxxxxxxx.');
    try {
      // Codes are generated in the browser and not guaranteed unique: several matches -> staff pick.
      const q = code
        ? await cardsRef().where('code', '==', code).limit(10).get()
        : await cardsRef().where('phone', 'in', phoneVariants(phone)).limit(10).get();
      if (q.empty) { showNotFound(code || phone); revealClient(); return; }
      if (q.size > 1) { showPicker(q.docs.map(d => ({ id: d.id, data: d.data() })), code || phone); revealClient(); return; }
      openCard(q.docs[0].id, q.docs[0].data());
      revealClient();
      if (fromScan) { try { navigator.vibrate && navigator.vibrate(60); } catch (_) {} }
    } catch (e) { fail(fsErrorMsg(e, 'Nu am putut căuta clientul.')); }
  }
  function openCard(id, data) {
    loaded = { id, data };
    notFound = null;
    if (offersFor !== id) {
      // Offers are decided when the customer is opened: a stamp given first must not hide a "come back" offer.
      offersFor = id;
      offersLoadedAt = new Date().toISOString();
      loadedOffers = B.eligibleOffers((state.cafe && state.cafe.offers) || [], data);
    }
    renderClient();
  }
  let pickList = null;
  function showPicker(list, what) {
    loaded = null; notFound = null; offersFor = null; pickList = list;
    $('redeem-banner').hidden = true;
    $('casa-empty').hidden = true;
    $('client-box').innerHTML = '<div class="pick" role="group" aria-label="Alege clientul"><h3>Mai mulți clienți pentru ' + esc(what) + '</h3>' +
      '<p class="note" style="margin:0">Întreabă clientul cum îl cheamă și alege cardul lui.</p>' +
      list.map((c, i) => '<button type="button" class="btn btn-line" data-action="pick-card" data-i="' + i + '"><span>' + esc(c.data.name || 'Client') + '</span><span class="muted">' +
        esc([c.data.phone, currentStamps(c.data) + ' / ' + program().stamps + ' ștampile'].filter(Boolean).join(' · ')) + '</span></button>').join('') + '</div>';
  }
  function showNotFound(what) {
    loaded = null; notFound = what; offersFor = null;
    renderClient();
  }

  const CUP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8.5 3.5c0 1.5 1 1.5 1 3M12.5 3.5c0 1.5 1 1.5 1 3"/></svg>';
  const GIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11h15v9h-15zM3.5 7.5h17V11h-17zM12 7.5V20"/><path d="M12 7.5C10 4 6.5 4 6.5 6s3.5 1.5 5.5 1.5zm0 0C14 4 17.5 4 17.5 6S14 7.5 12 7.5z"/></svg>';
  function slotsHtml(n, stamps, pop) {
    const slots = n + 1, full = stamps >= n;
    const cols = slots > 7 ? Math.ceil(slots / 2) : slots;
    let h = '<div class="slots" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))" aria-hidden="true">';
    for (let i = 0; i < slots; i++) {
      const gift = i === n, on = gift ? full : i < stamps;
      h += '<span class="slot' + (gift ? ' gift' : '') + (on ? ' on' : '') + (i === pop ? ' pop' : '') + '">' + (gift ? GIFT : on ? CUP : '') + '</span>';
    }
    return h + '</div>';
  }
  const HISTORY_LABEL = { join: 'A primit cardul', stamp: 'Ștampilă', bonus: 'Ștampilă bonus', redeem: 'Recompensă', 'redeem-undo': 'Recompensă anulată', offer: 'Ofertă aplicată' };

  function renderClient() {
    const box = $('client-box');
    const hasRedeem = lastRedeem && loaded && lastRedeem.id === loaded.id && Date.now() - lastRedeem.at < UNDO_MS;
    $('redeem-banner').hidden = !hasRedeem;
    $('casa-empty').hidden = !!(loaded || notFound);
    if (notFound) {
      const cafeName = (state.cafe && state.cafe.name) || 'cafeneaua voastră';
      box.innerHTML = '<div class="not-found" role="status"><h3>Clientul nu are card aici</h3><p>Niciun card la ' + esc(cafeName) + ' pentru <b>' + esc(notFound) +
        '</b>. Roagă clientul să scaneze codul QR de pe tejghea: primește cardul în câteva secunde, apoi scanează-l din nou.</p></div>';
      return;
    }
    if (!loaded) { box.innerHTML = ''; return; }
    const c = loaded.data, p = program(), max = p.stamps, cafe = state.cafe || {};
    const live = currentStamps(c);
    const expired = (c.stamps || 0) > 0 && B.liveStamps(c, p) === 0;
    const full = live >= max;
    const left = max - live;
    const paused = isPaused();
    const last = B.lastVisit(c);
    const bonus = p.welcomeBonus && bonusEligible(c) && !full;

    let h = '<div class="client">';
    h += '<div class="client-card" style="' + B.cardStyle(cafe.brand) + '">';
    h += '<div class="client-top">' + B.logoHtml(cafe) + '<span class="cafe-name">' + esc(cafe.name || '') + '</span></div>';
    h += '<p class="client-name">' + esc(c.name || 'Client') + '</p>';
    h += '<p class="client-meta">' + esc([c.code, c.phone].filter(Boolean).join(' · ')) + '</p>';
    h += slotsHtml(max, live, popAt);
    h += '<p class="client-count">' + (full ? 'Card plin: ' + esc(p.reward || 'recompensa') : live + ' / ' + max + ' ștampile') + '</p>';
    h += '</div><div class="client-body">';
    if (expired) h += '<p class="meta"><span class="chip">Ștampile expirate</span> Ultimele ' + esc(c.stamps) + ' ștampile au expirat după ' + p.expireMonths + ' luni fără vizită.</p>';
    if (bonus) h += '<p class="meta"><span class="chip">Prima vizită</span> La prima ștampilă primește încă una bonus.</p>';
    h += '<div id="offers-apply" style="display:grid;gap:8px"></div>';
    if (full) {
      h += '<button type="button" class="btn btn-reward" data-action="redeem"' + (paused ? ' disabled' : '') + '>Dă recompensa: ' + esc(p.reward || 'gratuit') + '</button>';
      h += '<p class="meta">După recompensă, cardul pornește de la 0.</p>';
    } else {
      h += '<div class="stamp-buttons" role="group" aria-label="Adaugă ștampile">';
      h += '<button type="button" class="btn btn-plus1" data-action="stamp" data-n="1"' + (paused ? ' disabled' : '') + '>+1 ștampilă</button>';
      for (let n = 2; n <= Math.min(left, 5); n++) h += '<button type="button" class="btn btn-plusn" data-action="stamp" data-n="' + n + '"' + (paused ? ' disabled' : '') + ' aria-label="Adaugă ' + n + ' ștampile">+' + n + '</button>';
      h += '</div>';
    }
    h += '<p class="meta">Ultima vizită: ' + esc(agoText(last)) + ' · ' + plural(c.rewardsRedeemed || 0, 'o recompensă primită', 'recompense primite') + '</p>';
    const recent = (c.history || []).slice(-4).reverse();
    if (recent.length) {
      h += '<ul class="history" aria-label="Ultimele acțiuni">' + recent.map(e => {
        const d = B.toDate(e.at);
        const offer = e.type === 'offer' ? ((cafe.offers || []).find(o => o.id === e.offerId)) : null;
        const label = (HISTORY_LABEL[e.type] || e.type) + (e.n > 1 ? ' ×' + e.n : '') + (offer ? ': ' + B.offerRewardText(offer) : '');
        return '<li>' + esc(label) + (d ? ' · ' + esc(agoText(d)) + ', ' + d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) : '') + '</li>';
      }).join('') + '</ul>';
    }
    h += '</div></div>';
    box.innerHTML = h;
    popAt = -1;
    renderLoadedOffers();
    if (hasRedeem) updateRedeemBanner();
  }
  // On a phone the client panel sits under the scanner: bring it into view after a lookup.
  function revealClient() {
    if (window.innerWidth < 860) $('client-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderLoadedOffers() {
    const box = $('offers-apply');
    if (!box) return;
    box.innerHTML = '';
    for (const o of loadedOffers) {
      const row = el('div', 'offer-apply');
      const txt = el('div');
      txt.append(el('strong', null, B.offerRewardText(o)), el('span', null, B.offerTitle(o) + (o.until ? ' · ' + B.offerUntilText(o).toLowerCase() : '')));
      const btn = el('button', 'btn btn-acc', 'Aplică');
      btn.type = 'button';
      btn.disabled = isPaused();
      btn.dataset.action = 'apply-offer';
      btn.dataset.offer = o.id;
      row.append(txt, btn);
      box.appendChild(row);
    }
  }

  function txError(e, fallback) {
    switch (e && e.code) {
      case 'missing': return 'Cardul nu mai există.';
      case 'full': return e.left > 0 ? 'Mai are loc doar pentru ' + plural(e.left, 'o ștampilă', 'ștampile') + '.' : 'Cardul e plin: dă întâi recompensa.';
      case 'notyet': return 'Cardul nu e plin încă.';
      case 'used': return 'Oferta a fost deja aplicată.';
      case 'changed': return 'Nu mai pot anula: cardul a primit între timp ștampile.';
      case 'expired': return 'Au trecut mai mult de 10 minute: recompensa nu mai poate fi anulată.';
      default: return fsErrorMsg(e, fallback);
    }
  }
  function lockActions(on) {
    busy = on;
    for (const b of document.querySelectorAll('#client-box button')) b.disabled = on || isPaused();
  }
  function notifyStamp(uid) {
    // Best effort: push to the customer's phone; errors are ignored.
    api('POST', '/api/notify', { type: 'stamp', uid }).catch(() => {});
  }

  async function addStamps(n) {
    if (!loaded || busy) return;
    const ref = cardsRef().doc(loaded.id);
    lockActions(true);
    try {
      const res = await db.runTransaction(async t => {
        const snap = await t.get(ref);
        if (!snap.exists) throw err('missing');
        const d = snap.data();
        const p = program(), max = p.stamps;
        const base = currentStamps(d);
        if (base + n > max) throw err('full', { left: max - base });
        const entries = [entry('stamp', { n })];
        let stamps = base + n, bonus = 0;
        if (p.welcomeBonus && bonusEligible(d) && stamps < max) { stamps += 1; bonus = 1; entries.push(entry('bonus', { n: 1 })); }
        const history = trimHistory((d.history || []).concat(entries));
        t.update(ref, { stamps, history, lastStampAt: FieldValue.serverTimestamp() });
        return { data: Object.assign({}, d, { stamps, history }), bonus, base };
      });
      const id = loaded.id;
      loaded = { id, data: res.data };
      popAt = res.data.stamps >= program().stamps ? program().stamps : res.data.stamps - 1;
      lockActions(false);
      renderClient();
      const max = program().stamps;
      ok((n === 1 ? 'Ștampilă adăugată.' : n + ' ștampile adăugate.') + (res.bonus ? ' Plus una bonus la prima vizită.' : '') + ' Are ' + res.data.stamps + ' / ' + max + '.');
      notifyStamp(id);
    } catch (e) {
      lockActions(false);
      fail(txError(e, 'Nu am putut da ștampila. Încearcă din nou.'));
    }
  }

  async function redeem() {
    if (!loaded || busy) return;
    const ref = cardsRef().doc(loaded.id);
    lockActions(true);
    try {
      const res = await db.runTransaction(async t => {
        const snap = await t.get(ref);
        if (!snap.exists) throw err('missing');
        const d = snap.data();
        const base = currentStamps(d);
        if (base < program().stamps) throw err('notyet');
        const rewardsRedeemed = (d.rewardsRedeemed || 0) + 1;
        const history = trimHistory((d.history || []).concat([entry('redeem')]));
        t.update(ref, { stamps: 0, rewardsRedeemed, history });
        return { data: Object.assign({}, d, { stamps: 0, rewardsRedeemed, history }), prev: base };
      });
      const id = loaded.id;
      loaded = { id, data: res.data };
      lastRedeem = { id, prevStamps: res.prev, at: Date.now(), name: res.data.name || 'client' };
      lockActions(false);
      renderClient();
      startRedeemTimer();
    } catch (e) {
      lockActions(false);
      fail(txError(e, 'Nu am putut da recompensa. Încearcă din nou.'));
    }
  }
  function startRedeemTimer() {
    clearInterval(redeemTimer);
    updateRedeemBanner();
    redeemTimer = setInterval(updateRedeemBanner, 1000);
  }
  function updateRedeemBanner() {
    if (!lastRedeem) { $('redeem-banner').hidden = true; clearInterval(redeemTimer); return; }
    const leftMs = UNDO_MS - (Date.now() - lastRedeem.at);
    if (leftMs <= 0) { lastRedeem = null; $('redeem-banner').hidden = true; clearInterval(redeemTimer); return; }
    if (!loaded || loaded.id !== lastRedeem.id) { $('redeem-banner').hidden = true; return; }
    const m = Math.floor(leftMs / 60000), s = Math.floor(leftMs / 1000) % 60;
    $('redeem-banner-text').textContent = 'Recompensă dată lui ' + lastRedeem.name.split(' ')[0] + '. Cardul a pornit de la 0.';
    const btn = $('btn-undo-redeem');
    if (!btn.disabled) btn.textContent = 'Anulează (' + m + ':' + String(s).padStart(2, '0') + ')';
    $('redeem-banner').hidden = false;
  }
  async function undoRedeem() {
    if (!lastRedeem) return;
    const r = lastRedeem;
    if (Date.now() - r.at > UNDO_MS) { lastRedeem = null; updateRedeemBanner(); return fail(txError(err('expired'))); }
    const ref = cardsRef().doc(r.id);
    const btn = $('btn-undo-redeem');
    setBusy(btn, true, 'Se anulează…');
    try {
      const data = await db.runTransaction(async t => {
        const snap = await t.get(ref);
        if (!snap.exists) throw err('missing');
        const d = snap.data();
        if ((d.stamps || 0) !== 0) throw err('changed');
        const stamps = Math.min(r.prevStamps, program().stamps);
        const rewardsRedeemed = Math.max(0, (d.rewardsRedeemed || 0) - 1);
        const history = trimHistory((d.history || []).concat([entry('redeem-undo')]));
        t.update(ref, { stamps, rewardsRedeemed, history });
        return Object.assign({}, d, { stamps, rewardsRedeemed, history });
      });
      lastRedeem = null;
      clearInterval(redeemTimer);
      setBusy(btn, false);
      if (loaded && loaded.id === r.id) loaded = { id: r.id, data };
      renderClient();
      ok('Anulat. Cardul are din nou ' + data.stamps + ' / ' + program().stamps + '.');
    } catch (e) {
      setBusy(btn, false);
      if (e && (e.code === 'changed' || e.code === 'missing')) { lastRedeem = null; updateRedeemBanner(); }
      fail(txError(e, 'Nu am putut anula. Încearcă din nou.'));
    }
  }

  async function applyOffer(offerId) {
    const o = loadedOffers.find(x => x.id === offerId);
    if (!o || !loaded || busy) return;
    const ref = cardsRef().doc(loaded.id);
    lockActions(true);
    try {
      const data = await db.runTransaction(async t => {
        const snap = await t.get(ref);
        if (!snap.exists) throw err('missing');
        const d = snap.data();
        const h = d.history || [];
        if (h.some(e => e.type === 'offer' && e.offerId === offerId && String(e.at) >= offersLoadedAt)) throw err('used');
        const update = {};
        let stamps = d.stamps || 0;
        if (o.reward === 'stamp') {
          stamps = Math.min(program().stamps, currentStamps(d) + (Number(o.value) || 1));
          update.stamps = stamps;
          update.lastStampAt = FieldValue.serverTimestamp();
        }
        update.history = trimHistory(h.concat([entry('offer', { offerId })]));
        t.update(ref, update);
        return Object.assign({}, d, { stamps, history: update.history });
      });
      loadedOffers = loadedOffers.filter(x => x.id !== offerId);
      loaded = { id: loaded.id, data };
      lockActions(false);
      renderClient();
      ok('Ofertă aplicată: ' + B.offerRewardText(o) + '.');
      if (o.reward === 'stamp') notifyStamp(loaded.id);
    } catch (e) {
      lockActions(false);
      if (e && e.code === 'used') { loadedOffers = loadedOffers.filter(x => x.id !== offerId); renderLoadedOffers(); }
      fail(txError(e, 'Nu am putut aplica oferta.'));
    }
  }

  $('search-form').addEventListener('submit', e => {
    e.preventDefault();
    offersFor = null;
    lookup($('search-q').value, false);
  });

  // ========== CARDS (clients, stats, offer counts) ==========
  const CARDS_LIMIT = 1000;
  let cardsCache = null;
  let cardsLoadedAt = 0;
  async function fetchCards(force) {
    if (!force && cardsCache && Date.now() - cardsLoadedAt < 60 * 1000) return cardsCache;
    const snap = await cardsRef().limit(CARDS_LIMIT).get();
    cardsCache = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    cardsLoadedAt = Date.now();
    return cardsCache;
  }

  // ========== CLIENȚI ==========
  let clientsSort = { key: 'last', dir: -1 };
  const CLIENT_COLS = [
    { key: 'name', label: 'Client', get: c => (c.name || '').toLowerCase(), show: c => c.name || '' },
    { key: 'phone', label: 'Telefon', get: c => c.phone || '', show: c => c.phone || '' },
    { key: 'code', label: 'Cod', get: c => c.code || '', show: c => c.code || '' },
    { key: 'stamps', label: 'Ștampile', get: c => currentStamps(c), show: c => currentStamps(c) + ' / ' + program().stamps },
    { key: 'rewards', label: 'Recompense', get: c => c.rewardsRedeemed || 0, show: c => String(c.rewardsRedeemed || 0) },
    { key: 'last', label: 'Ultima vizită', get: c => (B.lastVisit(c) || 0) - 0, show: c => agoText(B.lastVisit(c)) },
    { key: 'created', label: 'Înscris', get: c => (B.toDate(c.createdAt) || 0) - 0, show: c => { const d = B.toDate(c.createdAt); return d ? d.toLocaleDateString('ro-RO') : ''; } },
    { key: 'mkt', label: 'Marketing', get: c => c.consentMarketing ? 1 : 0, show: c => c.consentMarketing ? 'da' : 'nu' }
  ];
  async function loadClients(force) {
    const box = $('clients-body');
    if (!cardsCache || force) box.innerHTML = '<p class="note">Se încarcă…</p>';
    try { await fetchCards(force); }
    catch (e) { box.innerHTML = ''; return fail(fsErrorMsg(e, 'Nu pot încărca clienții.')); }
    const n = cardsCache.filter(c => c.consentMarketing).length;
    $('btn-export').textContent = 'Exportă pentru marketing (' + n + ')';
    renderClients();
  }
  function renderClients() {
    const box = $('clients-body');
    if (!cardsCache) return;
    const q = ($('clients-filter').value || '').trim().toLowerCase();
    const qPhone = normalizePhone(q);
    const col = CLIENT_COLS.find(c => c.key === clientsSort.key) || CLIENT_COLS[5];
    const rows = cardsCache
      .filter(c => !q || [c.name, c.phone, c.code].some(v => String(v || '').toLowerCase().includes(q)) || (qPhone && c.phone === qPhone))
      .sort((a, b) => { const x = col.get(a), y = col.get(b); return (x < y ? -1 : x > y ? 1 : 0) * clientsSort.dir; });
    box.innerHTML = '';
    const sub = rows.length + (rows.length === 1 ? ' client' : ' clienți') + (q ? ' găsiți' : '') + '. Apasă pe un client ca să-l deschizi la Casă.' +
      (cardsCache.length >= CARDS_LIMIT ? ' Se afișează primii ' + CARDS_LIMIT + '.' : '');
    box.appendChild(el('p', 'note', sub));
    if (!rows.length) return;
    const wrap = el('div', 'table-wrap');
    const t = el('table', 'data-table');
    const thead = el('thead'), hr = el('tr');
    for (const c of CLIENT_COLS) {
      const th = el('th');
      const active = c.key === clientsSort.key;
      th.setAttribute('aria-sort', active ? (clientsSort.dir > 0 ? 'ascending' : 'descending') : 'none');
      const b = el('button', null, c.label + (active ? (clientsSort.dir > 0 ? ' ↑' : ' ↓') : ''));
      b.type = 'button';
      b.dataset.action = 'sort-clients';
      b.dataset.key = c.key;
      th.appendChild(b);
      hr.appendChild(th);
    }
    thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    for (const c of rows) {
      const tr = el('tr', 'clickable');
      tr.tabIndex = 0;
      tr.dataset.action = 'open-client';
      tr.dataset.id = c.id;
      for (const col2 of CLIENT_COLS) tr.appendChild(el('td', null, col2.show(c)));
      tb.appendChild(tr);
    }
    t.appendChild(tb); wrap.appendChild(t); box.appendChild(wrap);
  }
  function openClientFromList(id) {
    const c = (cardsCache || []).find(x => x.id === id);
    if (!c) return;
    switchTab('casa');
    if (state.tab !== 'casa') return;
    offersFor = null;
    const data = Object.assign({}, c); delete data.id;
    openCard(id, data);
    // Refresh from the server so the panel is current.
    cardsRef().doc(id).get().then(s => { if (s.exists && loaded && loaded.id === id) { loaded = { id, data: s.data() }; renderClient(); } }).catch(() => {});
  }
  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    if (!cardsCache) return;
    const list = cardsCache.filter(c => c.consentMarketing === true);
    if (!list.length) return fail('Niciun client nu și-a dat încă acordul de marketing.');
    const lines = [['Nume', 'Telefon', 'Acord de marketing din'].join(';')].concat(list.map(c => {
      const d = B.toDate(c.consentMarketingAt);
      return [c.name, c.phone, d ? d.toLocaleDateString('ro-RO') : ''].map(csvCell).join(';');
    }));
    // BOM + semicolons: opens correctly in Excel with Romanian settings.
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'clienti-marketing-' + ((state.cafe && state.cafe.slug) || 'cafenea') + '-' + isoDay(new Date()) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    ok('Am exportat ' + plural(list.length, 'un client', 'clienți') + ' cu acord de marketing.');
  }
  $('clients-filter').addEventListener('input', renderClients);

  // ========== STATISTICI ==========
  async function loadStats(force) {
    const box = $('stats-body');
    if (!cardsCache || force) box.innerHTML = '<p class="note">Se încarcă…</p>';
    let cards;
    try { cards = await fetchCards(force); }
    catch (e) { box.innerHTML = ''; return fail(fsErrorMsg(e, 'Nu pot încărca statisticile.')); }

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const perDay = new Array(30).fill(0);
    const winBackIds = new Set(((state.cafe && state.cafe.offers) || []).filter(o => o.trigger === 'inactive').map(o => o.id));
    let visitsMonth = 0, rewards30 = 0, stamps30 = 0, offers30 = 0, new30 = 0, back30 = 0, backAll = 0;
    const active30 = new Set();
    for (const c of cards) {
      // A visit = one customer on one day with a stamp, a reward or an offer.
      const days = new Set();
      let back = false, backRecent = false;
      for (const e of c.history || []) {
        const d = B.toDate(e.at);
        if (!d) continue;
        const ago = daysAgo(d);
        if (B.VISIT_TYPES.includes(e.type)) {
          const key = isoDay(d);
          if (!days.has(key)) {
            days.add(key);
            if (d >= monthStart) visitsMonth++;
            if (ago >= 0 && ago < 30) perDay[29 - ago]++;
          }
          if (ago < 30) active30.add(c.id);
        }
        if (ago < 30) {
          if (e.type === 'stamp' || e.type === 'bonus') stamps30 += e.n || 1;
          if (e.type === 'redeem') rewards30++;
          if (e.type === 'redeem-undo') rewards30--;
          if (e.type === 'offer') offers30++;
        }
        if (e.type === 'offer' && winBackIds.has(e.offerId)) { back = true; if (ago < 30) backRecent = true; }
      }
      if (back) backAll++;
      if (backRecent) back30++;
      const created = B.toDate(c.createdAt);
      if (created && daysAgo(created) < 30) new30++;
    }
    const rewardsAll = cards.reduce((s, c) => s + (c.rewardsRedeemed || 0), 0);

    box.innerHTML = '';
    const kpis = el('div', 'kpis');
    const kpi = (value, label, sub, hi) => {
      const k = el('div', 'kpi' + (hi ? ' hi' : ''));
      k.append(el('b', null, String(value)), el('span', null, label));
      if (sub) k.append(el('small', null, sub));
      kpis.appendChild(k);
    };
    kpi(active30.size, 'clienți activi în ultimele 30 de zile');
    kpi(visitsMonth, 'vizite luna aceasta');
    kpi(rewardsAll, 'recompense date', Math.max(0, rewards30) + ' în ultimele 30 de zile');
    kpi(back30, 'clienți întorși după „Revino după pauză”, în 30 de zile', backAll + ' de la început', true);
    kpi(cards.length, 'clienți cu card', new30 ? '+' + new30 + ' în ultimele 30 de zile' : null);
    kpi(stamps30, 'ștampile date în 30 de zile');
    kpi(offers30, 'oferte folosite în 30 de zile');
    box.appendChild(kpis);
    box.appendChild(dailyChart(perDay, now));
    box.appendChild(inactiveList(cards));
    const upd = el('p', 'note', 'Actualizat la ' + new Date(cardsLoadedAt).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) +
      (cards.length >= CARDS_LIMIT ? '. Calculat pe primii ' + CARDS_LIMIT + ' clienți.' : '.'));
    upd.style.marginTop = '12px';
    box.appendChild(upd);
  }
  function dailyChart(values, now) {
    const card = el('div', 'card-box chart-card');
    card.append(el('h3', null, 'Vizite pe zi'), el('p', 'note', 'Ultimele 30 de zile. Un client pe zi = o vizită.'));
    const max = Math.max(1, ...values);
    const top = Math.max(...values);
    const chart = el('div', 'bars');
    chart.setAttribute('role', 'img');
    const days = values.map((v, i) => { const d = new Date(now); d.setDate(d.getDate() - (29 - i)); return { v, d }; });
    chart.setAttribute('aria-label', 'Vizite pe zi, ultimele 30 de zile: ' + days.map(x => fmtDay(x.d) + ' ' + x.v).join(', '));
    const tip = el('div', 'bar-tip');
    days.forEach(({ v, d }, i) => {
      const col = el('div', 'bar-col');
      const bar = el('div', 'bar' + (i === 29 ? ' today' : ''));
      bar.style.height = Math.max(v ? 3 : 0, Math.round(v / max * 100)) + '%';
      const label = (i === 29 ? 'Azi' : d.toLocaleDateString('ro-RO', { weekday: 'short', day: 'numeric', month: 'short' })) + ': ' + v + (v === 1 ? ' vizită' : ' vizite');
      col.title = label;
      const show = () => { tip.textContent = label; tip.style.left = ((i + 0.5) / 30 * 100) + '%'; tip.classList.add('show'); };
      col.addEventListener('mouseenter', show);
      col.addEventListener('click', show);
      col.addEventListener('mouseleave', () => tip.classList.remove('show'));
      if ((i === 29 || v === top) && v > 0) col.appendChild(el('span', 'bar-val', String(v)));
      col.appendChild(bar);
      chart.appendChild(col);
    });
    const wrap = el('div', 'bars-wrap');
    wrap.append(chart, tip);
    const axis = el('div', 'bars-axis');
    axis.setAttribute('aria-hidden', 'true');
    days.forEach(({ d }, i) => axis.appendChild(el('span', null, i === 29 ? 'azi' : (29 - i) % 5 === 0 ? String(d.getDate()) : '')));
    card.append(wrap, axis);
    return card;
  }
  function inactiveList(cards) {
    const card = el('div', 'card-box');
    const list = cards
      .map(c => ({ c, last: B.lastVisit(c) || B.toDate(c.createdAt) }))
      .filter(x => x.last && daysAgo(x.last) >= 30)
      .sort((a, b) => a.last - b.last);
    card.append(el('h3', null, 'Nu au mai venit de 30 de zile sau mai mult'));
    card.append(el('p', 'note', list.length
      ? plural(list.length, 'Un client', 'clienți') + '. O ofertă „Revino după pauză” îi poate aduce înapoi automat.'
      : 'Nimeni. Toți clienții au trecut pe la voi în ultima lună.'));
    if (!list.length) return card;
    const wrap = el('div', 'table-wrap');
    const t = el('table', 'data-table');
    const thead = el('thead'), hr = el('tr');
    for (const h of ['Client', 'Telefon', 'Ștampile', 'Ultima vizită', 'Marketing']) { const th = el('th'); th.appendChild(el('span', 'th', h)); hr.appendChild(th); }
    thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    for (const { c, last } of list.slice(0, 100)) {
      const tr = el('tr');
      for (const v of [c.name || '', c.phone || '', currentStamps(c) + ' / ' + program().stamps, 'acum ' + daysAgo(last) + ' zile', c.consentMarketing ? 'da' : 'nu']) tr.appendChild(el('td', null, v));
      tb.appendChild(tr);
    }
    t.appendChild(tb); wrap.appendChild(t); card.appendChild(wrap);
    if (list.length > 100) card.appendChild(el('p', 'note', 'Se afișează primii 100.'));
    return card;
  }

  // ========== OFERTE (editor, ported from the pilot) ==========
  const OFFER_TEMPLATES = {
    inactive: { name: 'Revino după pauză', trigger: 'inactive', days: 14, reward: 'percent', value: 20, product: 'espresso', validDays: 7 },
    welcome: { name: 'Bun venit', trigger: 'welcome', reward: 'stamp', value: 1, product: '', validDays: 14 },
    campaign: { name: 'Campanie', trigger: 'campaign', reward: 'percent', value: 15, product: '', notifyOn: '' }
  };
  const DEFAULT_TITLES = { inactive: 'Ne-a fost dor de tine!', welcome: 'Bun venit!', campaign: 'Ofertă specială' };
  let offersDraft = null;
  let offersSaved = null;
  function newOfferId() {
    const a = new Uint32Array(2); crypto.getRandomValues(a);
    return ('o' + Date.now().toString(36) + a[0].toString(36)).slice(0, 16);
  }
  function newOffer(kind) {
    const o = Object.assign({ id: newOfferId(), active: true, title: '' }, OFFER_TEMPLATES[kind]);
    if (kind === 'campaign') { o.start = isoDay(new Date()); o.end = isoDay(B.addDays(new Date(), 6)); }
    return o;
  }
  function openOffers() {
    offersSaved = clone((state.cafe && state.cafe.offers) || []);
    if (!offersDraft) offersDraft = clone(offersSaved);
    renderOffers();
    fetchCards().then(() => { if (state.tab === 'offers') updateOfferCounts(); }).catch(() => {});
  }
  function addOffer(kind) {
    if (offersDraft.length >= B.LIMITS.offersMax) return fail('Poți avea cel mult ' + B.LIMITS.offersMax + ' oferte. Șterge una veche.');
    offersDraft.push(newOffer(kind));
    renderOffers();
    const cards = document.querySelectorAll('#offers-editor .offer-edit');
    const last = cards[cards.length - 1];
    if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'start' }); const n = last.querySelector('.o-name'); if (n) n.focus({ preventScroll: true }); }
  }
  function oField(label, control, hint) {
    const w = el('label', 'f');
    w.append(document.createTextNode(label), control);
    if (hint) w.append(el('small', 'o-hint', hint));
    return w;
  }
  function oInput(o, key, opts) {
    opts = opts || {};
    const i = document.createElement('input');
    i.type = opts.type || 'text';
    i.className = 'input';
    if (opts.numeric) i.inputMode = 'numeric';
    if (opts.max) i.maxLength = opts.max;
    i.value = o[key] == null ? '' : o[key];
    if (opts.placeholder) i.placeholder = opts.placeholder;
    i.addEventListener('input', () => {
      o[key] = opts.numeric ? (i.value === '' ? '' : Number(i.value.replace(',', '.'))) : i.value;
      updateOfferPreview(o);
    });
    return i;
  }
  function oSelect(o, key, options) {
    const s = document.createElement('select');
    s.className = 'input';
    for (const [v, label] of options) { const op = document.createElement('option'); op.value = v; op.textContent = label; s.appendChild(op); }
    s.value = o[key];
    s.addEventListener('change', () => {
      o[key] = s.value;
      if (key === 'trigger') Object.assign(o, triggerDefaults(o));
      renderOffers();
    });
    return s;
  }
  function triggerDefaults(o) {
    if (o.trigger === 'inactive') return { days: o.days || 14, validDays: o.validDays === '' || o.validDays == null ? 7 : o.validDays };
    if (o.trigger === 'welcome') return { validDays: o.validDays === '' || o.validDays == null ? 14 : o.validDays };
    return { start: o.start || isoDay(new Date()), end: o.end || isoDay(B.addDays(new Date(), 6)), notifyOn: o.notifyOn || '' };
  }
  function renderOffers() {
    const box = $('offers-editor');
    box.innerHTML = '';
    if (!offersDraft.length) box.appendChild(el('p', 'note', 'Nicio ofertă încă. Adaugă una de mai jos.'));
    offersDraft.forEach((o, idx) => {
      const card = el('div', 'offer-edit' + (o.active ? '' : ' off'));
      card.dataset.id = o.id;
      const head = el('div', 'o-head');
      const name = oInput(o, 'name', { placeholder: 'Nume intern (ex: Revino după pauză)', max: 60 });
      name.className = 'o-name';
      name.setAttribute('aria-label', 'Numele ofertei');
      const sw = el('label', 'o-switch');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!o.active;
      cb.addEventListener('change', () => { o.active = cb.checked; card.classList.toggle('off', !o.active); updateOfferPreview(o); });
      sw.append(cb, el('span', null, 'Activă'));
      const del = el('button', 'icon-btn', '×'); del.type = 'button'; del.title = 'Șterge oferta'; del.setAttribute('aria-label', 'Șterge oferta ' + (o.name || ''));
      del.addEventListener('click', () => { if (confirm('Ștergi oferta „' + (o.name || 'fără nume') + '”?')) { offersDraft.splice(idx, 1); renderOffers(); } });
      head.append(name, sw, del);
      card.appendChild(head);

      const grid = el('div', 'o-grid');
      grid.appendChild(oField('Când primește clientul oferta', oSelect(o, 'trigger', [
        ['inactive', 'N-a mai venit de câteva zile'], ['welcome', 'Client nou, până la prima vizită'], ['campaign', 'Toți clienții, într-o perioadă']])));
      if (o.trigger === 'inactive') grid.appendChild(oField('După câte zile fără vizită', oInput(o, 'days', { numeric: true, placeholder: '14' })));
      if (o.trigger === 'campaign') {
        grid.appendChild(oField('De la', oInput(o, 'start', { type: 'date' })));
        grid.appendChild(oField('Până la', oInput(o, 'end', { type: 'date' })));
        grid.appendChild(oField('Trimite notificarea pe', oInput(o, 'notifyOn', { type: 'date' }), 'Gol = în prima zi. Push și email pleacă dimineața, în ziua aleasă.'));
      }
      grid.appendChild(oField('Ce primește', oSelect(o, 'reward', [
        ['percent', 'Reducere în procente'], ['amount', 'Reducere în lei'], ['free', 'Produs din partea casei'], ['stamp', 'Ștampile bonus pe card']])));
      if (o.reward === 'percent') grid.appendChild(oField('Reducere (%)', oInput(o, 'value', { numeric: true, placeholder: '20' })));
      if (o.reward === 'amount') grid.appendChild(oField('Reducere (lei)', oInput(o, 'value', { numeric: true, placeholder: '5' })));
      if (o.reward === 'stamp') grid.appendChild(oField('Câte ștampile', oInput(o, 'value', { numeric: true, placeholder: '1' }), 'Se adaugă pe card când apeși Aplică.'));
      if (o.reward !== 'stamp') grid.appendChild(oField(o.reward === 'free' ? 'Ce produs' : 'La ce produs', oInput(o, 'product', { placeholder: 'espresso', max: 60 }), o.reward === 'free' ? null : 'Gol = la toată comanda.'));
      if (o.trigger !== 'campaign') grid.appendChild(oField('Valabilă câte zile', oInput(o, 'validDays', { numeric: true, placeholder: '7' }), '0 = fără limită'));
      grid.appendChild(oField('Titlul văzut de client', oInput(o, 'title', { placeholder: DEFAULT_TITLES[o.trigger], max: 60 })));
      card.appendChild(grid);

      const prev = el('div', 'o-preview');
      prev.append(el('span', 'f-label', 'Așa o vede clientul'), el('div', 'offer-banner'), el('p', 'o-count'));
      if (o.trigger === 'campaign') {
        const row = el('div', 'o-campaign');
        const sent = el('p', 'o-sent');
        const btn = el('button', 'btn btn-dark', 'Trimite acum');
        btn.type = 'button';
        btn.dataset.action = 'send-campaign';
        btn.dataset.offer = o.id;
        row.append(btn, sent);
        prev.appendChild(row);
      }
      card.appendChild(prev);
      box.appendChild(card);
      updateOfferPreview(o);
    });
    updateOfferCounts();
  }
  function updateOfferPreview(o) {
    const card = document.querySelector('#offers-editor .offer-edit[data-id="' + o.id + '"]');
    if (!card) return;
    const banner = card.querySelector('.offer-banner');
    banner.setAttribute('style', B.cardStyle(state.cafe && state.cafe.brand));
    banner.innerHTML = '';
    const sample = Object.assign({}, o);
    if (o.trigger !== 'campaign' && o.validDays > 0) sample.until = B.addDays(new Date(), o.validDays - 1);
    if (o.trigger === 'campaign') sample.until = B.parseDay(o.end);
    const body = el('div');
    body.append(el('strong', null, B.offerTitle(o)), el('p', 'offer-reward', B.offerRewardText(o) || '…'),
      el('p', 'offer-note', ['Arată codul la casă.', B.offerUntilText(sample)].filter(Boolean).join(' ')));
    banner.append(el('div', 'offer-icon', '★'), body);
    // "Trimite acum": only for a saved, unchanged, active campaign.
    const btn = card.querySelector('[data-action="send-campaign"]');
    if (btn) {
      const saved = (offersSaved || []).find(x => x.id === o.id);
      const clean = saved && same(stripDraft(saved), stripDraft(o));
      btn.disabled = !clean || !o.active || isPaused();
      const sent = card.querySelector('.o-sent');
      const when = saved && saved.notifiedAt ? B.toDate(saved.notifiedAt) : null;
      sent.textContent = !saved || !clean ? 'Salvează ofertele ca să poți trimite campania.'
        : !o.active ? 'Activează oferta ca să o poți trimite.'
        : when ? 'Trimisă pe ' + when.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' }) + '.'
        : (saved.notifyOn || saved.start) < isoDay(new Date()) ? 'Data notificării a trecut. O poți trimite acum, cu butonul.'
        : 'Pleacă automat pe ' + (dayRo(saved.notifyOn || saved.start) || 'data aleasă') + ' dimineața, sau acum, cu butonul.';
    }
    updateOfferCounts();
  }
  function stripDraft(o) { const c = Object.assign({}, o); delete c.notifiedAt; return c; }
  // How many customers would see each offer right now (uses the loaded card list).
  function updateOfferCounts() {
    if (!cardsCache || !offersDraft) return;
    for (const o of offersDraft) {
      const p = document.querySelector('#offers-editor .offer-edit[data-id="' + o.id + '"] .o-count');
      if (!p) continue;
      const n = cardsCache.filter(c => B.eligibleOffers([Object.assign({}, o, { active: true })], c).length).length;
      p.textContent = (o.active ? 'Acum ar vedea-o ' : 'Dacă o activezi, acum ar vedea-o ') + plural(n, 'un client', 'clienți') + '.';
    }
  }
  function cleanOffers() {
    if (offersDraft.length > B.LIMITS.offersMax) { fail('Poți avea cel mult ' + B.LIMITS.offersMax + ' oferte.'); return null; }
    const out = [];
    const num = v => (v === '' || v == null) ? NaN : Number(v);
    for (const o of offersDraft) {
      const name = ((o.name || '').trim() || B.offerTitle(o)).slice(0, 60);
      const bad = msg => { fail('„' + name + '”: ' + msg); return null; };
      if (!/^[a-z0-9]{4,20}$/.test(o.id || '')) o.id = newOfferId();
      const c = { id: o.id, name, active: !!o.active, trigger: o.trigger, reward: o.reward,
        title: (o.title || '').trim().slice(0, 60), product: (o.product || '').trim().slice(0, 60) };
      if (!['inactive', 'welcome', 'campaign'].includes(c.trigger)) return bad('alege când primește clientul oferta.');
      if (!['percent', 'amount', 'free', 'stamp'].includes(c.reward)) return bad('alege ce primește clientul.');
      if (c.trigger === 'inactive') {
        c.days = num(o.days);
        if (!Number.isInteger(c.days) || c.days < 1 || c.days > 365) return bad('numărul de zile fără vizită trebuie să fie între 1 și 365.');
      }
      if (c.trigger === 'campaign') {
        if (!B.parseDay(o.start) || !B.parseDay(o.end)) return bad('alege data de început și de sfârșit.');
        if (o.end < o.start) return bad('data de sfârșit e înainte de cea de început.');
        c.start = o.start; c.end = o.end;
        c.notifyOn = o.notifyOn || o.start;
        if (!B.parseDay(c.notifyOn)) return bad('alege data în care pleacă notificarea.');
        if (c.notifyOn > c.end) return bad('notificarea nu poate pleca după sfârșitul ofertei.');
        if (c.notifyOn < c.start) return bad('notificarea nu poate pleca înainte de începutul ofertei.');
      } else {
        c.validDays = o.validDays === '' || o.validDays == null ? 0 : num(o.validDays);
        if (!Number.isInteger(c.validDays) || c.validDays < 0 || c.validDays > 365) return bad('valabilitatea trebuie să fie un număr de zile între 0 și 365 (0 = fără limită).');
      }
      if (c.reward === 'percent') { c.value = num(o.value); if (!Number.isInteger(c.value) || c.value < 1 || c.value > 100) return bad('reducerea trebuie să fie între 1 și 100%.'); }
      if (c.reward === 'amount') { c.value = num(o.value); if (!(c.value > 0 && c.value <= 1000)) return bad('scrie câți lei reducere (între 1 și 1000).'); c.value = Math.round(c.value * 100) / 100; }
      if (c.reward === 'stamp') { c.value = num(o.value); if (!Number.isInteger(c.value) || c.value < 1 || c.value > 5) return bad('ștampilele bonus trebuie să fie între 1 și 5.'); c.product = ''; }
      if (c.reward === 'free') { c.value = 0; if (!c.product) return bad('scrie ce produs primește clientul.'); }
      // notifiedAt belongs to the Worker (ISO string): keep it exactly as saved.
      const prev = (offersSaved || []).find(x => x.id === o.id);
      c.notifiedAt = prev && prev.notifiedAt != null ? prev.notifiedAt : '';
      out.push(c);
    }
    return out;
  }
  async function saveOffers() {
    const clean = cleanOffers();
    if (!clean) return;
    const btn = $('btn-save-offers');
    setBusy(btn, true, 'Se salvează…');
    try {
      await cafeRef().update({ offers: clean, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.currentUser.uid });
      offersSaved = clone(clean);
      offersDraft = clone(clean);
      renderOffers();
      const today = isoDay(new Date());
      const pending = clean.filter(o => o.trigger === 'campaign' && o.active && !o.notifiedAt);
      const future = pending.filter(o => o.notifyOn > today);
      const late = pending.filter(o => o.notifyOn <= today);
      ok('Ofertele au fost salvate.' + (future.length ? ' Notificarea pleacă pe ' + future.map(o => dayRo(o.notifyOn)).join(', ') + ', dimineața.' : '') +
        (late.length ? ' Pentru campaniile care încep azi sau au început deja, folosește „Trimite acum”.' : ''));
    } catch (e) { fail(fsErrorMsg(e, 'Nu am putut salva ofertele. Încearcă din nou.')); }
    finally { setBusy(btn, false); }
  }
  async function sendCampaign(offerId, btn) {
    const o = (offersSaved || []).find(x => x.id === offerId);
    if (!o) return;
    if (!confirm('Trimiți acum campania „' + o.name + '”? Toți clienții cu card primesc notificare, iar cei cu acord de marketing și email.')) return;
    setBusy(btn, true, 'Se trimite…');
    try {
      const res = await api('POST', '/api/notify', { type: 'campaign', offerId });
      const parts = [];
      if (typeof res.push === 'number') parts.push(res.push + ' notificări');
      if (typeof res.email === 'number') parts.push(res.email + ' emailuri');
      ok('Campania a fost trimisă' + (parts.length ? ': ' + parts.join(', ') : '') + '.' +
        (res.done === false ? ' Nu au fost atinși încă toți clienții; restul pleacă automat mâine dimineață.' : ''));
    } catch (e) { fail(apiErrorMsg(e)); }
    finally { setBusy(btn, false); }
  }

  // ========== BRAND ȘI PROGRAM ==========
  const PRESETS = [
    { n: 'Verde', c1: '#0e4a43', c2: '#ffb347' },
    { n: 'Albastru', c1: '#1d3fbf', c2: '#ffd166' },
    { n: 'Negru', c1: '#1b1714', c2: '#ff5a36' },
    { n: 'Roz', c1: '#f6c9d6', c2: '#8a1f45' },
    { n: 'Lapte', c1: '#efe6dc', c2: '#5a3a28' },
    { n: 'Cafea', c1: '#6b2a1c', c2: '#f4a261' }
  ];
  const PATTERN_LABEL = { simplu: 'Simplu', dungi: 'Dungi', boabe: 'Boabe' };
  const FONT_LABEL = { 'Manrope': 'Modern (Manrope)', 'Fraunces': 'Clasic (Fraunces)', 'Space Grotesk': 'Tehnic (Space Grotesk)' };
  const HEX = /^#[0-9a-fA-F]{6}$/;
  let brandDraft = null;

  function brandFromCafe() {
    const c = state.cafe || {}, d = B.defaultCafe(c.name);
    const b = Object.assign({}, d.brand, c.brand || {});
    const p = Object.assign({}, d.program, c.program || {});
    return {
      brand: { c1: b.c1, c2: b.c2, pattern: b.pattern, font: b.font, ini: b.ini || '', logo: b.logo || '' },
      program: { stamps: p.stamps, reward: p.reward, expireMonths: p.expireMonths || 0, welcomeBonus: p.welcomeBonus ? 1 : 0 }
    };
  }
  function buildBrandControls() {
    if ($('b-presets').childElementCount) return;
    $('b-presets').innerHTML = PRESETS.map((p, i) => '<button type="button" data-action="preset" data-i="' + i + '"><i style="background:linear-gradient(135deg,' + p.c1 + ' 50%,' + p.c2 + ' 50%)"></i>' + esc(p.n) + '</button>').join('');
    $('b-patterns').innerHTML = Object.keys(B.PATTERNS).map(k => '<label><input type="radio" name="b-pattern" value="' + esc(k) + '"><span class="sw" data-pat="' + esc(k) + '"></span>' + esc(PATTERN_LABEL[k] || k) + '</label>').join('');
    $('b-font').innerHTML = Object.keys(B.FONTS).map(k => '<option value="' + esc(k) + '">' + esc(FONT_LABEL[k] || k) + '</option>').join('');
  }
  function openBrand() {
    buildBrandControls();
    if (!brandDraft) brandDraft = brandFromCafe();
    fillBrand();
    renderBrandPreview();
  }
  function fillBrand() {
    const { brand: b, program: p } = brandDraft;
    $('brand-cafe-name').textContent = (state.cafe && state.cafe.name) || '';
    $('b-ini').value = b.ini;
    $('b-ini').placeholder = B.initials(state.cafe && state.cafe.name);
    $('b-c1').value = HEX.test(b.c1) ? b.c1 : '#0e4a43';
    $('b-c2').value = HEX.test(b.c2) ? b.c2 : '#ffb347';
    for (const r of document.querySelectorAll('input[name="b-pattern"]')) r.checked = r.value === b.pattern;
    $('b-font').value = b.font;
    $('p-stamps').value = p.stamps;
    $('p-reward').value = p.reward;
    $('p-expire').value = String(p.expireMonths);
    $('p-bonus').checked = !!p.welcomeBonus;
  }
  function readBrandForm() {
    if (!brandDraft) return;
    const b = brandDraft.brand, p = brandDraft.program;
    b.ini = $('b-ini').value.toUpperCase().slice(0, 3);
    b.c1 = $('b-c1').value; b.c2 = $('b-c2').value;
    const pat = document.querySelector('input[name="b-pattern"]:checked');
    if (pat) b.pattern = pat.value;
    b.font = $('b-font').value;
    p.stamps = parseInt($('p-stamps').value, 10);
    p.reward = $('p-reward').value;
    p.expireMonths = parseInt($('p-expire').value, 10) || 0;
    p.welcomeBonus = $('p-bonus').checked ? 1 : 0;
    renderBrandPreview();
  }
  function renderBrandPreview() {
    const { brand: b, program: p } = brandDraft;
    const name = (state.cafe && state.cafe.name) || 'Cafeneaua ta';
    const look = Object.assign({}, b, { ini: b.ini || B.initials(name) });
    const cafeLike = { name, brand: look };
    $('p-stamps-val').textContent = p.stamps;
    const saved = (state.cafe && state.cafe.program && state.cafe.program.stamps) || p.stamps;
    $('p-stamps-warn').hidden = !(p.stamps < saved);
    for (const sw of document.querySelectorAll('#b-patterns .sw')) sw.style.cssText = 'background-color:' + (HEX.test(b.c1) ? b.c1 : '#0e4a43') + ';background-image:' + B.patternImage(sw.dataset.pat) + ';background-size:28px 28px';
    $('b-logo-preview').innerHTML = B.logoHtml(cafeLike);
    $('b-logo-remove').hidden = !b.logo;
    const sample = Math.min(3, p.stamps);
    const dots = Array.from({ length: p.stamps }, (_, i) => '<i class="' + (i < sample ? 'on' : '') + '"></i>').join('');
    const style = B.cardStyle(look);
    const nameHtml = '<span class="cname">' + esc(name) + '</span>';
    const reward = (p.reward || '').trim() || 'recompensa';
    $('brand-preview').innerHTML =
      '<div class="pcard" style="' + style + '"><div class="ctop">' + B.logoHtml(cafeLike) + nameHtml + '</div>' +
      '<div class="cfoot"><span>' + sample + ' / ' + p.stamps + ' ștampile</span><span class="dots">' + dots + '</span></div></div>' +
      '<div class="pcard" style="' + style + '"><div class="ctop">' + B.logoHtml(cafeLike) + nameHtml + '</div>' +
      slotsHtml(p.stamps, sample, -1) +
      '<div class="rew">Încă ' + (p.stamps - sample) + ' ștampile până la: ' + esc(reward) + '</div></div>' +
      '<p class="note" style="margin:0">' + esc(p.expireMonths ? 'Ștampilele expiră după ' + p.expireMonths + ' luni fără vizită.' : 'Ștampilele nu expiră.') +
      (p.welcomeBonus ? ' Clienții noi primesc o ștampilă bonus la prima vizită.' : '') + '</p>';
  }
  function validBrand(d) {
    const b = d.brand, p = d.program;
    if (!HEX.test(b.c1) || !HEX.test(b.c2)) return 'Alege culorile cardului.';
    if (!Object.prototype.hasOwnProperty.call(B.PATTERNS, b.pattern)) return 'Alege un model de card.';
    if (!Object.prototype.hasOwnProperty.call(B.FONTS, b.font)) return 'Alege un font.';
    if (!b.ini || b.ini.length > 3) return 'Scrie 1–3 inițiale pentru logo.';
    if (b.logo && (b.logo.length >= B.LIMITS.logoMax || !/^data:image\/(jpeg|png|webp);base64,/.test(b.logo))) return 'Logo-ul e prea mare. Alege altă imagine.';
    if (!Number.isInteger(p.stamps) || p.stamps < B.LIMITS.stampsMin || p.stamps > B.LIMITS.stampsMax) return 'Numărul de ștampile trebuie să fie între ' + B.LIMITS.stampsMin + ' și ' + B.LIMITS.stampsMax + '.';
    if (!p.reward || p.reward.length > B.LIMITS.rewardMax) return 'Scrie recompensa (cel mult ' + B.LIMITS.rewardMax + ' de caractere).';
    if (![0, 6, 12].includes(p.expireMonths)) return 'Alege când expiră ștampilele.';
    return null;
  }
  async function saveBrand() {
    readBrandForm();
    const d = clone(brandDraft);
    d.brand.ini = (d.brand.ini || '').trim() || B.initials(state.cafe && state.cafe.name).slice(0, 3);
    d.program.reward = (d.program.reward || '').trim();
    const problem = validBrand(d);
    if (problem) return fail(problem);
    const btn = $('btn-save-brand');
    setBusy(btn, true, 'Se salvează…');
    try {
      await cafeRef().update({ brand: d.brand, program: d.program, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.currentUser.uid });
      brandDraft = d;
      // The snapshot may arrive before or after; make sure the form shows what was saved.
      fillBrand(); renderBrandPreview();
      ok('Brandul și programul au fost salvate. Clienții le văd imediat.');
    } catch (e) { fail(fsErrorMsg(e, 'Nu am putut salva. Încearcă din nou.')); }
    finally { setBusy(btn, false); }
  }
  // Logo: cropped to a 160x160 square JPEG, quality lowered until it fits the size limit.
  function loadLogo(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return fail('Alege o imagine PNG, JPG sau WebP.');
    if (file.size > 15 * 1024 * 1024) return fail('Imaginea e prea mare (maximum 15 MB).');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const c = document.createElement('canvas'); c.width = c.height = 160;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 160, 160);
      const k = Math.max(160 / img.width, 160 / img.height);
      ctx.drawImage(img, (160 - img.width * k) / 2, (160 - img.height * k) / 2, img.width * k, img.height * k);
      let data = '';
      for (let q = 0.9; q >= 0.3; q -= 0.1) { data = c.toDataURL('image/jpeg', q); if (data.length < B.LIMITS.logoMax) break; }
      if (data.length >= B.LIMITS.logoMax) return fail('Nu am putut micșora logo-ul destul. Încearcă o imagine mai simplă.');
      brandDraft.brand.logo = data;
      renderBrandPreview();
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail('Nu am putut citi imaginea.'); };
    img.src = url;
  }
  $('brand-form').addEventListener('input', e => { if (e.target.id !== 'b-logo') readBrandForm(); });
  $('brand-form').addEventListener('change', e => {
    if (e.target.id === 'b-logo') { loadLogo(e.target.files && e.target.files[0]); e.target.value = ''; }
    else readBrandForm();
  });
  $('brand-form').addEventListener('submit', e => { e.preventDefault(); saveBrand(); });

  // ========== DATE CAFENEA ==========
  const INFO_KEYS = ['address', 'city', 'hours', 'instagram', 'phone'];
  const LEGAL_KEYS = ['company', 'cui', 'address', 'email'];
  let infoDraft = null;
  function infoFromCafe() {
    const c = state.cafe || {};
    const info = {}, legal = {};
    for (const k of INFO_KEYS) info[k] = String((c.info && c.info[k]) || '');
    for (const k of LEGAL_KEYS) legal[k] = String((c.legal && c.legal[k]) || '');
    return { info, legal };
  }
  function openInfo() {
    if (!infoDraft) infoDraft = infoFromCafe();
    for (const k of INFO_KEYS) $('i-' + k).value = infoDraft.info[k];
    for (const k of LEGAL_KEYS) $('l-' + k).value = infoDraft.legal[k];
  }
  function readInfoForm() {
    if (!infoDraft) return;
    for (const k of INFO_KEYS) infoDraft.info[k] = $('i-' + k).value;
    for (const k of LEGAL_KEYS) infoDraft.legal[k] = $('l-' + k).value;
  }
  $('info-form').addEventListener('input', readInfoForm);
  $('info-form').addEventListener('submit', async e => {
    e.preventDefault();
    readInfoForm();
    const d = clone(infoDraft);
    for (const k of INFO_KEYS) d.info[k] = d.info[k].trim().slice(0, 120);
    for (const k of LEGAL_KEYS) d.legal[k] = d.legal[k].trim().slice(0, 120);
    d.info.instagram = d.info.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/$/, '');
    if (d.legal.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.legal.email)) return fail('Emailul pentru datele personale nu pare valid.');
    const btn = $('btn-save-info');
    setBusy(btn, true, 'Se salvează…');
    try {
      await cafeRef().update({ info: d.info, legal: d.legal, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.currentUser.uid });
      infoDraft = d;
      openInfo();
      ok('Datele cafenelei au fost salvate.');
    } catch (ex) { fail(fsErrorMsg(ex, 'Nu am putut salva. Încearcă din nou.')); }
    finally { setBusy(btn, false); }
  });

  // ========== ECHIPĂ ==========
  let teamCache = null;
  function canRemove(m) {
    if (m.id === state.user.uid || m.role === 'owner') return false;
    return state.role === 'owner' || (state.role === 'manager' && m.role === 'barista');
  }
  async function loadTeam() {
    const box = $('team-list');
    $('t-role-manager').hidden = state.role !== 'owner';
    $('t-role-manager').disabled = state.role !== 'owner';
    if (state.role !== 'owner') $('t-role').value = 'barista';
    $('team-role-note').textContent = state.role === 'owner'
      ? 'Fiecare angajat primește un cont pentru aplicația de staff. Baristul scanează și dă ștampile. Managerul poate schimba și brandul, ofertele și echipa (doar baristi).'
      : 'Ca manager poți adăuga și șterge baristi. Baristul scanează și dă ștampile.';
    if (!teamCache) box.innerHTML = '<p class="note">Se încarcă…</p>';
    try {
      const snap = await cafeRef().collection('staff').get();
      const order = { owner: 0, manager: 1, barista: 2 };
      teamCache = snap.docs.map(d => Object.assign({ id: d.id }, d.data()))
        .sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || String(a.name || '').localeCompare(String(b.name || ''), 'ro'));
      renderTeam();
    } catch (e) { box.innerHTML = ''; fail(fsErrorMsg(e, 'Nu pot încărca echipa.')); }
  }
  function renderTeam() {
    const box = $('team-list');
    if (!teamCache.length) { box.innerHTML = '<p class="note">Niciun angajat încă.</p>'; return; }
    box.innerHTML = teamCache.map(m => {
      const ini = B.initials(m.name || m.email || '?');
      return '<div class="mem"><span class="av" aria-hidden="true">' + esc(ini) + '</span><div class="who">' + esc(m.name || '') + (m.id === state.user.uid ? ' (tu)' : '') +
        '<small>' + esc(m.email || '') + '</small></div><span class="role-tag">' + esc(ROLE_LABEL[m.role] || m.role || '') + '</span>' +
        (canRemove(m) ? '<button type="button" class="btn btn-line" data-action="remove-staff" data-id="' + esc(m.id) + '" aria-label="Șterge contul lui ' + esc(m.name || m.email || '') + '">Șterge</button>' : '') +
        '</div>';
    }).join('');
  }
  function genPassword() {
    const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const a = new Uint32Array(12); crypto.getRandomValues(a);
    return Array.from(a, x => abc[x % abc.length]).join('');
  }
  $('team-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('t-name').value.trim();
    const email = $('t-email').value.trim().toLowerCase();
    const password = $('t-password').value;
    const role = state.role === 'owner' ? $('t-role').value : 'barista';
    if (!name) return fail('Scrie numele angajatului.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Adresa de email nu pare validă.');
    if (password.length < 8) return fail('Parola trebuie să aibă cel puțin 8 caractere. Apasă „Generează”.');
    const btn = $('btn-add-staff');
    setBusy(btn, true, 'Se creează…');
    $('team-result').hidden = true;
    try {
      await api('POST', '/api/staff', { name, email, password, role });
      const r = $('team-result');
      r.innerHTML = '<p><b>Contul lui ' + esc(name) + ' a fost creat.</b> Trimite-i datele de intrare:</p>' +
        '<p>Adresa: <code>' + esc(location.origin + '/staff/') + '</code></p><p>Email: <code>' + esc(email) + '</code></p><p>Parola: <code>' + esc(password) + '</code></p>' +
        '<p>Poate schimba parola cu „Am uitat parola” de pe ecranul de intrare.</p>';
      r.hidden = false;
      $('t-name').value = ''; $('t-email').value = ''; $('t-password').value = '';
      loadTeam();
    } catch (ex) { fail(apiErrorMsg(ex)); }
    finally { setBusy(btn, false); }
  });
  async function removeStaff(id, btn) {
    const m = (teamCache || []).find(x => x.id === id);
    if (!m || !confirm('Ștergi contul lui ' + (m.name || m.email) + '? Nu va mai putea intra în aplicația de staff.')) return;
    setBusy(btn, true, 'Se șterge…');
    try {
      await api('DELETE', '/api/staff/' + encodeURIComponent(id));
      ok('Contul a fost șters.');
      loadTeam();
    } catch (ex) { setBusy(btn, false); fail(apiErrorMsg(ex)); }
  }

  // ========== LINK DE ADERARE ==========
  let joinRendered = '';
  function joinUrl() { return state.cafe && state.cafe.slug ? location.origin + '/j/' + state.cafe.slug : ''; }
  function qrDataUrl(text) {
    if (typeof QRCode === 'undefined') return '';
    const tmp = document.createElement('div');
    new QRCode(tmp, { text, width: 600, height: 600, colorDark: '#141110', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    const canvas = tmp.querySelector('canvas');
    return canvas ? canvas.toDataURL('image/png') : '';
  }
  function renderJoin() {
    const url = joinUrl();
    $('join-url').value = url;
    const cafe = state.cafe || {};
    const key = url + '|' + JSON.stringify(cafe.brand || {}) + '|' + cafe.name + '|' + JSON.stringify(cafe.program || {});
    if (key === joinRendered) return;
    joinRendered = key;
    if (!url) { $('join-qr').innerHTML = '<p class="note">Cafeneaua nu are încă un link. Scrie-ne și îl configurăm.</p>'; return; }
    const data = qrDataUrl(url);
    $('join-qr').innerHTML = data ? '<img src="' + data + '" alt="Cod QR pentru ' + esc(url) + '">' : '<p class="note">Nu am putut genera codul QR.</p>';
    // Poster
    const p = program();
    $('poster-card').setAttribute('style', B.cardStyle(cafe.brand));
    $('poster-logo').innerHTML = B.logoHtml(cafe);
    $('poster-name').textContent = cafe.name || '';
    $('poster-program').textContent = p.stamps + ' ștampile = ' + (p.reward || 'o recompensă');
    $('poster-qr').src = data;
    $('poster-url').textContent = url.replace(/^https?:\/\//, '');
  }
  async function copyJoin() {
    const url = joinUrl();
    if (!url) return;
    try { await navigator.clipboard.writeText(url); ok('Linkul a fost copiat.'); }
    catch (_) { $('join-url').select(); try { document.execCommand('copy'); ok('Linkul a fost copiat.'); } catch (__) { fail('Copiază linkul manual.'); } }
  }

  // ========== EVENTS (delegation) ==========
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-action], [data-tab]');
    if (!t || t.disabled) return;
    if (t.dataset.tab && t.closest('#tabs')) return switchTab(t.dataset.tab);
    const a = t.dataset.action;
    switch (a) {
      case 'logout': return logout(true);
      case 'logout-now': return logout(false);
      case 'reset-password': return resetPassword();
      case 'toggle-password': {
        const input = $(t.dataset.target); const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        t.textContent = show ? 'Ascunde' : 'Arată';
        t.setAttribute('aria-label', show ? 'Ascunde parola' : 'Arată parola');
        return;
      }
      case 'gen-password': $(t.dataset.target).value = genPassword(); return;
      case 'start-scan': return startScanner();
      case 'stop-scan': setCameraWanted(false); return stopScanner();
      case 'stamp': return addStamps(parseInt(t.dataset.n, 10) || 1);
      case 'redeem': return redeem();
      case 'undo-redeem': return undoRedeem();
      case 'apply-offer': return applyOffer(t.dataset.offer);
      case 'pick-card': { const c = pickList && pickList[+t.dataset.i]; if (c) { offersFor = null; openCard(c.id, c.data); } return; }
      case 'reload-clients': return loadClients(true);
      case 'reload-stats': return loadStats(true);
      case 'reload-team': return loadTeam();
      case 'export-csv': return exportCsv();
      case 'sort-clients': {
        const k = t.dataset.key;
        clientsSort = clientsSort.key === k ? { key: k, dir: -clientsSort.dir } : { key: k, dir: ['name', 'phone', 'code'].includes(k) ? 1 : -1 };
        return renderClients();
      }
      case 'open-client': return openClientFromList(t.dataset.id);
      case 'add-offer': return addOffer(t.dataset.kind);
      case 'save-offers': return saveOffers();
      case 'discard-offers': if (!isDirty('offers') || confirm('Renunți la modificările ofertelor?')) { offersDraft = null; openOffers(); } return;
      case 'send-campaign': return sendCampaign(t.dataset.offer, t);
      case 'preset': { const p = PRESETS[+t.dataset.i]; if (p && brandDraft) { brandDraft.brand.c1 = p.c1; brandDraft.brand.c2 = p.c2; fillBrand(); renderBrandPreview(); } return; }
      case 'remove-logo': if (brandDraft) { brandDraft.brand.logo = ''; renderBrandPreview(); } return;
      case 'discard-brand': if (!isDirty('brand') || confirm('Renunți la modificările de brand și program?')) { brandDraft = null; openBrand(); } return;
      case 'discard-info': if (!isDirty('info') || confirm('Renunți la modificări?')) { infoDraft = null; openInfo(); } return;
      case 'remove-staff': return removeStaff(t.dataset.id, t);
      case 'copy-join': return copyJoin();
      case 'print-poster': renderJoin(); return window.print();
    }
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-action="open-client"]')) {
      e.preventDefault();
      openClientFromList(e.target.dataset.id);
    }
  });
})();
