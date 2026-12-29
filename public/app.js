// Boabe customer app: one account, a wallet of café loyalty cards, one QR code for all of them.
// Classic script, no build. Contract: /ARCHITECTURE.md. Shared helpers: /shared/boabe.js (window.Boabe).
// Ported from the single-café pilot (jaded-card/client): auth, live card, offers, notifications, push, install, GDPR tools.
(function () {
  'use strict';

  const CFG = window.BOABE_CONFIG;
  const { auth, db, FieldValue } = Boabe.initFirebase();
  auth.languageCode = 'ro';   // Firebase emails (password reset) in Romanian
  // Keep a local copy of the cards so they (and the QR) show even without signal.
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

  // Data controller details for the account (Boabe). BOABE_CONFIG.legal overrides these placeholders.
  const BOABE = Object.assign({ company: 'Boabe', cui: '', address: '', email: 'contact@boabe.ro' }, CFG.legal || {});
  const JOIN_KEY = 'boabe_join';
  const PUSH_LATER_KEY = 'boabe_push_later';
  const INSTALL_KEY = 'boabe_install_dismissed';
  const HISTORY_PREVIEW = 3;

  const $ = id => document.getElementById(id);
  const esc = Boabe.esc;
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- state ----------
  const S = {
    authReady: false,
    user: null,             // Firebase user
    me: null,               // users/{uid}
    meLoaded: false,
    cards: new Map(),       // cafeId -> card doc
    cafes: new Map(),       // cafeId -> cafe doc (cafés in the wallet, live)
    cafeCache: new Map(),   // cafeId -> cafe doc (join previews, discover)
    subs: new Map(),        // cafeId -> { card, cafe } unsubscribe functions
    prevStamps: new Map(),  // cafeId -> stamps at the last snapshot (to detect a new stamp)
    leaving: new Set(),     // cafés being removed by this phone
    pop: null,              // { id, from, to }: stamp slots to animate on the next card render
    authMode: 'login',
    registering: false,
    pendingProfile: null,   // name/phone typed at registration, reused if saving the profile failed
    joining: false,
    joinError: '',
    deleting: false,
    historyOpen: false,
    discover: null, discoverAt: 0, discoverErr: false
  };
  let unsubMe = null, meRetry = null;

  // ---------- small helpers ----------
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (_) {} };
  function getJoin() { try { const j = JSON.parse(sessionStorage.getItem(JOIN_KEY) || 'null'); return j && typeof j.cafeId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(j.cafeId) ? j : null; } catch (_) { return null; } }
  function setJoin(j) { try { sessionStorage.setItem(JOIN_KEY, JSON.stringify(j)); } catch (_) {} }
  function clearJoin() { try { sessionStorage.removeItem(JOIN_KEY); } catch (_) {} S.joinError = ''; }

  function normalizePhone(raw) {
    let p = (raw || '').replace(/[\s\-.()]/g, '');
    p = p.replace(/^\+40/, '0').replace(/^0040/, '0');
    if (/^7\d{8}$/.test(p)) p = '0' + p;
    return /^07\d{8}$/.test(p) ? p : null;
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function plural(n, one, many) { return n === 1 ? one : many; }
  function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function daysAgoLabel(d) {
    const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / 864e5);
    return diff <= 0 ? 'azi' : diff === 1 ? 'ieri' : 'acum ' + diff + ' zile';
  }
  function formatWhen(iso) {
    const d = Boabe.toDate(iso);
    if (!d) return '';
    const day = daysAgoLabel(d);
    const time = d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
    if (day === 'azi' || day === 'ieri') return day + ', ' + time;
    return d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }) + ', ' + time;
  }
  function initials(name) { return Boabe.initials(name || '?').slice(0, 2); }
  // Program with safe defaults, so a half-configured café never breaks the card.
  function prog(cafe) {
    const p = (cafe && cafe.program) || {};
    const n = Number.isInteger(p.stamps) ? Math.min(Boabe.LIMITS.stampsMax, Math.max(Boabe.LIMITS.stampsMin, p.stamps)) : 9;
    return { stamps: n, reward: String(p.reward || 'O cafea din partea casei'), expireMonths: p.expireMonths || 0, welcomeBonus: p.welcomeBonus || 0 };
  }
  function liveOf(cafe, card) { const p = prog(cafe); return Math.min(Boabe.liveStamps(card, p), p.stamps); }
  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) { btn._html = btn.innerHTML; btn.disabled = true; btn.textContent = label || 'Un moment…'; }
    else { btn.disabled = false; if (btn._html != null) btn.innerHTML = btn._html; }
  }
  function showMsg(id, text, ok) {
    const el = $(id);
    if (!el) return;
    el.className = 'msg ' + (ok ? 'ok' : 'err');
    el.textContent = text;
    el.hidden = !text;
    if (text) el.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
  function authErrorMsg(e) {
    switch (e && e.code) {
      case 'auth/email-already-in-use': return 'Există deja un cont cu acest email. Intră în cont cu el.';
      case 'auth/invalid-email': return 'Adresa de email nu pare validă.';
      case 'auth/weak-password': return 'Parola trebuie să aibă cel puțin 6 caractere.';
      case 'auth/invalid-credential':
      case 'auth/invalid-login-credentials':
      case 'auth/wrong-password':
      case 'auth/user-not-found': return 'Email sau parolă greșită.';
      case 'auth/account-exists-with-different-credential': return 'Există deja un cont cu acest email. Intră cu emailul și parola.';
      case 'auth/user-mismatch': return 'Alege același cont cu care ești autentificat.';
      case 'auth/too-many-requests': return 'Prea multe încercări. Așteaptă puțin și încearcă din nou.';
      case 'auth/network-request-failed': return 'Nu există conexiune la internet.';
      case 'auth/popup-blocked': return 'Browserul a blocat fereastra Google. Încearcă din nou.';
      case 'auth/user-disabled': return 'Acest cont a fost dezactivat.';
      default: console.error(e); return 'A apărut o eroare. Încearcă din nou.';
    }
  }

  // ---------- icons ----------
  const BEAN = '<svg viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="16" rx="10" ry="14" transform="rotate(-28 16 16)" fill="#ff5a36"/><path d="M10 6c6 6 6 14 12 20" stroke="#2a1a13" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>';
  const CUP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8.5 3.5c0 1.5 1 1.5 1 3M12.5 3.5c0 1.5 1 1.5 1 3"/></svg>';
  const GIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 11h15v9h-15zM3.5 7.5h17V11h-17zM12 7.5V20"/><path d="M12 7.5C10 4 6.5 4 6.5 6s3.5 1.5 5.5 1.5zm0 0C14 4 17.5 4 17.5 6S14 7.5 12 7.5z"/></svg>';
  const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.6 2H4.4z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg>';
  const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
  const GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  const SHARE = '<svg class="ios-share" viewBox="0 0 24 24" aria-label="Partajează"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const EMPTY_ART = '<svg viewBox="0 0 72 72" aria-hidden="true"><rect x="6" y="14" width="60" height="40" rx="10" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="6 6" opacity=".45"/><g transform="translate(22 20) scale(.9)">' + BEAN.replace(/^<svg[^>]*>|<\/svg>$/g, '') + '</g></svg>';

  // ---------- QR ----------
  const qrCache = new Map();
  function qrDataUrl(text, size) {
    const k = text + '|' + size;
    if (qrCache.has(k)) return qrCache.get(k);
    const box = document.createElement('div');
    new QRCode(box, { text, width: size, height: size, colorDark: '#141110', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    const c = box.querySelector('canvas');
    const url = c ? c.toDataURL('image/png') : ((box.querySelector('img') || {}).src || '');
    qrCache.set(k, url);
    return url;
  }
  let wakeLock = null;
  async function openQr() {
    if (!S.me) return;
    $('qr-big').src = qrDataUrl(S.me.code, 720);
    $('qr-big-code').textContent = S.me.code;
    $('qr-zoom').classList.add('on');
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (_) { wakeLock = null; }
  }
  function closeQr() {
    $('qr-zoom').classList.remove('on');
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  // ---------- toast, confetti, dialog ----------
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg; el.classList.add('on');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 3500);
  }
  function confetti(colors) {
    if (reduceMotion()) return;
    const c = $('confetti'), x = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cols = (colors && colors.length ? colors : []).concat(['#ff5a36', '#ffb347', '#2a1a13', '#ffffff']);
    const parts = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 80, y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4,
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: cols[(Math.random() * cols.length) | 0]
    }));
    const t0 = performance.now();
    (function frame(t) {
      x.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore();
      }
      if (t - t0 < 3200) requestAnimationFrame(frame); else x.clearRect(0, 0, innerWidth, innerHeight);
    })(t0);
  }
  // In-page confirm / prompt. Resolves true/false, or the typed text (null when cancelled) when `input` is set.
  function ask(o) {
    return new Promise(resolve => {
      const d = $('dlg'), input = $('dlg-input');
      $('dlg-title').textContent = o.title || '';
      $('dlg-text').textContent = o.text || '';
      $('dlg-field').hidden = !o.input;
      $('dlg-label').textContent = (o.input && o.input.label) || '';
      input.type = (o.input && o.input.type) || 'text';
      input.value = '';
      $('dlg-ok').textContent = o.ok || 'OK';
      $('dlg-ok').className = 'btn' + (o.danger ? ' danger' : '');
      $('dlg-cancel').textContent = o.cancel || 'Renunță';
      let done = false;
      const finish = v => {
        if (done) return;
        done = true;
        if (d.open) d.close();
        resolve(v);
      };
      $('dlg-form').onsubmit = e => { e.preventDefault(); finish(o.input ? input.value : true); };
      $('dlg-cancel').onclick = () => finish(o.input ? null : false);
      d.oncancel = e => { e.preventDefault(); finish(o.input ? null : false); };
      if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
      setTimeout(() => (o.input ? input : $('dlg-cancel')).focus(), 30);
    });
  }

  // ========== AUTH ==========
  auth.onAuthStateChanged(user => {
    stopAll();
    S.user = user;
    S.authReady = true;
    S.me = null;
    S.meLoaded = false;
    if (user) startMe(user.uid);
    render(true);
  });
  // Errors from the Google redirect flow (used when the popup cannot open).
  auth.getRedirectResult().catch(e => { S.authErr = authErrorMsg(e); render(true); });

  async function loginUser(form) {
    const email = form.email.value.trim().toLowerCase();
    const password = form.password.value;
    if (!email || !password) return showMsg('auth-msg', 'Introdu emailul și parola.');
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Se verifică…');
    try {
      await auth.signInWithEmailAndPassword(email, password);
    } catch (e) {
      setBusy(btn, false);
      showMsg('auth-msg', authErrorMsg(e));
    }
  }
  async function registerUser(form) {
    const name = form.name.value.trim();
    const phone = normalizePhone(form.phone.value);
    const email = form.email.value.trim().toLowerCase();
    const password = form.password.value;
    if (!name || !form.phone.value.trim() || !email || !password) return showMsg('auth-msg', 'Completează toate câmpurile.');
    if (name.length > 80) return showMsg('auth-msg', 'Numele e prea lung.');
    if (!phone) return showMsg('auth-msg', 'Numărul de telefon nu pare valid (ex: 07xx xxx xxx).');
    if (!EMAIL_RE.test(email)) return showMsg('auth-msg', 'Adresa de email nu pare validă.');
    if (password.length < 6) return showMsg('auth-msg', 'Parola trebuie să aibă cel puțin 6 caractere.');
    if (!form.age.checked) return showMsg('auth-msg', 'Bifează că ai cel puțin 16 ani și că ești de acord cu politica de confidențialitate.');
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Se creează contul…');
    S.registering = true;
    S.pendingProfile = { name, phone };
    try {
      await auth.createUserWithEmailAndPassword(email, password);
    } catch (e) {
      S.registering = false;
      setBusy(btn, false);
      return showMsg('auth-msg', authErrorMsg(e));
    }
    try {
      await createProfile(name, phone);
      S.pendingProfile = null;
    } catch (e) {
      console.error(e);
      S.profileErr = 'Contul a fost creat, dar nu am putut salva profilul. Încearcă din nou.';
    } finally {
      S.registering = false;
      render(true);
    }
  }
  async function resetPassword(form) {
    const email = form.email.value.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return showMsg('auth-msg', 'Scrie mai întâi emailul contului, apoi apasă din nou „Am uitat parola”.');
    try {
      await auth.sendPasswordResetEmail(email);
      showMsg('auth-msg', 'Dacă există un cont cu acest email, ți-am trimis un link pentru o parolă nouă.', true);
    } catch (e) {
      showMsg('auth-msg', authErrorMsg(e));
    }
  }
  function googleProvider() {
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    return p;
  }
  async function signInGoogle() {
    const p = googleProvider();
    // The installed iPhone app cannot come back from a popup window: use the redirect there.
    if (isIOS() && isInstalled()) return auth.signInWithRedirect(p).catch(e => showMsg('auth-msg', authErrorMsg(e)));
    try {
      await auth.signInWithPopup(p);
    } catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(e.code)) {
        return auth.signInWithRedirect(p).catch(err => showMsg('auth-msg', authErrorMsg(err)));
      }
      if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
      showMsg('auth-msg', authErrorMsg(e));
    }
  }
  async function logout() {
    await pushUnsubscribe();
    stopAll();
    await auth.signOut();
    if (location.hash) history.replaceState(null, '', location.pathname);
    toast('Ai ieșit din cont.');
  }

  // ========== PROFILE (users/{uid}) ==========
  async function createProfile(name, phone) {
    const u = auth.currentUser;
    await db.collection('users').doc(u.uid).set({
      uid: u.uid,
      email: u.email,
      code: Boabe.newCustomerCode(),
      name, phone,
      consentAge: true,
      privacyVersion: CFG.privacyVersion,
      cafes: [],
      createdAt: FieldValue.serverTimestamp()
    });
  }
  async function saveProfileForm(form) {
    const name = form.name.value.trim();
    const phone = normalizePhone(form.phone.value);
    if (!name) return showMsg('profile-msg', 'Scrie-ți numele.');
    if (name.length > 80) return showMsg('profile-msg', 'Numele e prea lung.');
    if (!phone) return showMsg('profile-msg', 'Numărul de telefon nu pare valid (ex: 07xx xxx xxx).');
    if (!form.age.checked) return showMsg('profile-msg', 'Bifează că ai cel puțin 16 ani și că ești de acord cu politica de confidențialitate.');
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Se salvează…');
    try {
      await createProfile(name, phone);
      S.pendingProfile = null;
      S.profileErr = '';
    } catch (e) {
      console.error(e);
      setBusy(btn, false);
      showMsg('profile-msg', 'Nu am putut salva profilul. Verifică conexiunea și încearcă din nou.');
    }
  }

  // ========== LIVE DATA ==========
  function startMe(uid) {
    clearTimeout(meRetry);
    if (unsubMe) unsubMe();
    unsubMe = db.collection('users').doc(uid).onSnapshot(snap => {
      if (S.deleting) return;
      if (!snap.exists) {
        // Offline with nothing cached yet: wait for the server instead of concluding there is no profile.
        if (snap.metadata.fromCache) return;
        S.me = null; S.meLoaded = true;
        stopCards();
        render();
        return;
      }
      const first = !S.me;
      S.me = snap.data();
      S.meLoaded = true;
      syncCardListeners();
      render();
      if (first) afterFirstLoad();
    }, err => {
      console.error(err);
      clearTimeout(meRetry);
      meRetry = setTimeout(() => { if (auth.currentUser && auth.currentUser.uid === uid) startMe(uid); }, 3000);
    });
  }
  function afterFirstLoad() {
    setTimeout(maybeAskPush, 2500);
  }
  function syncCardListeners() {
    const want = new Set((S.me && S.me.cafes) || []);
    for (const [id, s] of S.subs) if (!want.has(id)) dropCafe(id, s);
    for (const id of want) if (!S.subs.has(id)) subscribeCafe(id);
  }
  function dropCafe(id, s) {
    s.card(); s.cafe(); clearTimeout(s.retry);
    S.subs.delete(id); S.cards.delete(id); S.cafes.delete(id); S.prevStamps.delete(id); S.leaving.delete(id);
  }
  function subscribeCafe(id) {
    const uid = S.user.uid;
    const s = { card: () => {}, cafe: () => {}, retry: null };
    S.subs.set(id, s);
    const cafeRef = db.collection('cafes').doc(id);
    s.card = cafeRef.collection('cards').doc(uid).onSnapshot(snap => onCard(id, snap), err => onListenError(id, err));
    s.cafe = cafeRef.onSnapshot(snap => {
      if (snap.exists) { S.cafes.set(id, snap.data()); S.cafeCache.set(id, snap.data()); } else if (!snap.metadata.fromCache) S.cafes.delete(id);
      scheduleRender();
    }, err => onListenError(id, err));
  }
  // Phones drop the live connection (app in background, weak signal): retry instead of going quiet.
  function onListenError(id, err) {
    console.error(err);
    const s = S.subs.get(id);
    if (!s || s.retry) return;
    s.retry = setTimeout(() => {
      const cur = S.subs.get(id);
      if (cur !== s) return;
      dropCafeListenersOnly(id, s);
      if (S.user && S.me && (S.me.cafes || []).includes(id)) subscribeCafe(id);
    }, 3000);
  }
  function dropCafeListenersOnly(id, s) { s.card(); s.cafe(); S.subs.delete(id); }
  function onCard(id, snap) {
    if (!snap.exists) {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      S.cards.delete(id);
      // The card is gone (removed from another phone): drop it from the wallet order too.
      if (S.me && (S.me.cafes || []).includes(id) && !S.leaving.has(id)) {
        db.collection('users').doc(S.user.uid).update({ cafes: FieldValue.arrayRemove(id) }).catch(e => console.error(e));
      }
      scheduleRender();
      return;
    }
    const card = snap.data();
    const prev = S.prevStamps.get(id);
    const now = card.stamps || 0;
    S.cards.set(id, card);
    S.prevStamps.set(id, now);
    if (prev != null && now !== prev) stampEvent(id, prev, now, card);
    scheduleRender();
  }
  function stampEvent(id, prev, now, card) {
    const cafe = S.cafes.get(id);
    const name = cafe ? cafe.name : 'cafenea';
    const p = prog(cafe);
    if (now > prev) {
      try { navigator.vibrate && navigator.vibrate(80); } catch (_) {}
      S.pop = { id, from: prev, to: now };
      if (now >= p.stamps) {
        toast('Ai strâns toate ștampilele la ' + name + '! ' + p.reward + '.');
        if (prev < p.stamps) setTimeout(() => confetti(cafe && cafe.brand ? [cafe.brand.c1, cafe.brand.c2] : null), 300);
      } else {
        toast('Ai primit o ștampilă la ' + name + '! ' + now + ' / ' + p.stamps);
      }
    } else if (now === 0 && (card.rewardsRedeemed || 0) > 0) {
      toast('Poftă bună! Cardul de la ' + name + ' a pornit din nou de la zero.');
    }
  }
  function stopCards() { for (const [id, s] of S.subs) dropCafe(id, s); }
  function stopAll() {
    clearTimeout(meRetry);
    if (unsubMe) { unsubMe(); unsubMe = null; }
    stopCards();
    S.me = null; S.meLoaded = false; S.pop = null; S.discover = null;
    togglePanel(false); dismissPop(true);
  }
  // Safety net: while a card is on screen, re-read it from the server every few seconds.
  // A change arrives through the listener (the read refreshes the local cache).
  setInterval(() => {
    const r = route();
    if (document.visibilityState !== 'visible' || !S.user || !S.me || r.name !== 'card' || !S.subs.has(r.id)) return;
    db.collection('cafes').doc(r.id).collection('cards').doc(S.user.uid).get({ source: 'server' }).catch(() => {});
  }, 10000);
  function resumeLive() {
    if (!S.user || !S.me) return;
    for (const [id, s] of [...S.subs]) dropCafeListenersOnly(id, s);
    syncCardListeners();
  }
  window.addEventListener('online', resumeLive);
  window.addEventListener('pageshow', e => { if (e.persisted) resumeLive(); });

  // ========== JOIN ==========
  // The counter QR opens /j/{slug}; the Worker redirects to /?join={cafeId}. The intent survives sign-in.
  // Deep links: /?join={cafeId} (join flow), /?cafe={cafeId} (push, email: open the card),
  // /?cafe={cafeId}&cont=1 (email unsubscribe link: the card, scrolled to its marketing toggle).
  function readUrlParams() {
    const q = new URLSearchParams(location.search);
    const id = v => (v && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null);
    const join = id(q.get('join')), cafe = id(q.get('cafe'));
    let hash = location.hash;
    if (join) setJoin({ cafeId: join, confirmed: false, consent: false, fromQr: true });
    else if (cafe) {
      hash = '#/card/' + encodeURIComponent(cafe);
      if (q.get('cont') === '1') S.focusConsent = cafe;
    }
    if (join || cafe || q.has('cont')) history.replaceState(null, '', location.pathname + hash);
  }
  async function getCafe(id) {
    if (S.cafes.has(id)) return S.cafes.get(id);
    if (S.cafeCache.has(id)) return S.cafeCache.get(id);
    const snap = await db.collection('cafes').doc(id).get();
    if (!snap.exists) return null;
    S.cafeCache.set(id, snap.data());
    return snap.data();
  }
  function startJoin(cafeId) {
    if (S.me && (S.me.cafes || []).includes(cafeId)) return go('#/card/' + encodeURIComponent(cafeId));
    setJoin({ cafeId, confirmed: false, consent: false });
    render(true);
  }
  function confirmJoin(form) {
    const j = getJoin();
    if (!j) return;
    const consent = !!(form.consent && form.consent.checked);
    if (!S.user) {
      setJoin(Object.assign(j, { confirmed: true, consent }));
      S.authMode = 'register';
      render(true);
      return;
    }
    doJoin(j.cafeId, consent);
  }
  async function doJoin(cafeId, consent) {
    if (S.joining) return;
    S.joining = true;
    S.joinError = '';
    render(true);
    const uid = S.user.uid;
    const cafeRef = db.collection('cafes').doc(cafeId);
    const cardRef = cafeRef.collection('cards').doc(uid);
    const userRef = db.collection('users').doc(uid);
    let opened = false;
    try {
      let exists = (S.me.cafes || []).includes(cafeId);
      if (!exists) { try { exists = (await cardRef.get()).exists; } catch (_) { /* no card yet, or not readable */ } }
      const cafeSnap = await cafeRef.get();
      if (!cafeSnap.exists) { S.joinError = 'Nu am găsit această cafenea. Verifică linkul sau codul QR.'; return; }
      const cafe = cafeSnap.data();
      S.cafeCache.set(cafeId, cafe);
      if (exists) {
        if (!(S.me.cafes || []).includes(cafeId)) await userRef.update({ cafes: FieldValue.arrayUnion(cafeId) });
        clearJoin(); opened = true;
        go('#/card/' + encodeURIComponent(cafeId));
        toast('Ai deja cardul ' + cafe.name + '.');
        return;
      }
      if (cafe.status !== 'active') { S.joinError = 'paused'; return; }
      const data = {
        uid, code: S.me.code, name: S.me.name, phone: S.me.phone,
        stamps: 0, rewardsRedeemed: 0, history: [],
        consentMarketing: !!consent,
        createdAt: FieldValue.serverTimestamp()
      };
      if (consent) data.consentMarketingAt = FieldValue.serverTimestamp();
      const batch = db.batch();
      batch.set(cardRef, data);
      batch.update(userRef, { cafes: FieldValue.arrayUnion(cafeId) });
      await batch.commit();
      clearJoin(); opened = true;
      go('#/card/' + encodeURIComponent(cafeId));
      toast('Cardul ' + cafe.name + ' e în portofel. Arată codul la casă la prima comandă.');
    } catch (e) {
      console.error(e);
      S.joinError = e && e.code === 'permission-denied'
        ? 'Nu am putut adăuga cardul. Cafeneaua poate să nu mai primească carduri noi acum.'
        : 'Nu am putut adăuga cardul. Verifică conexiunea și încearcă din nou.';
    } finally {
      S.joining = false;
      if (!opened) { const j = getJoin(); if (j) setJoin(Object.assign(j, { confirmed: false })); }
      render(true);
    }
  }

  // ========== ROUTING / RENDER ==========
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    if (parts[0] === 'card' && parts[1]) return { name: 'card', id: decodeURIComponent(parts[1]) };
    if (parts[0] === 'descopera') return { name: 'discover' };
    if (parts[0] === 'cont') return { name: 'account' };
    return { name: 'wallet' };
  }
  function go(hash) {
    if (location.hash !== hash) location.hash = hash;
    else render(true);
  }
  window.addEventListener('hashchange', () => { S.historyOpen = false; togglePanel(false); render(true); });

  function pickView() {
    if (!S.authReady || S.registering || S.deleting) return 'splash';
    const join = getJoin();
    if (!S.user) return join && !join.confirmed ? 'join' : 'auth';
    if (!S.meLoaded) return 'splash';
    if (!S.me) return 'profile';
    if (S.joining) return 'joining';
    if (join) return 'join';
    return route().name;
  }
  const TAB_VIEWS = ['wallet', 'card', 'discover', 'account'];
  const FORM_VIEWS = ['auth', 'profile', 'join', 'account'];   // not re-rendered by data updates (typing must survive)
  let viewKey = '';
  let renderToken = 0;
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }
  function render(force) {
    const v = pickView();
    const r = route();
    const j = getJoin();
    // Signed in with a profile and a pending join: open the card if it is already there, or finish the join.
    if (v === 'join' && S.user && S.me) {
      if ((S.me.cafes || []).includes(j.cafeId)) { clearJoin(); return go('#/card/' + encodeURIComponent(j.cafeId)); }
      if (j.confirmed && !S.joinError) { doJoin(j.cafeId, j.consent); return; }
    }
    const key = v === 'card' ? 'card:' + r.id : v === 'join' ? 'join:' + j.cafeId + ':' + (S.user ? 1 : 0) : v === 'auth' ? 'auth:' + S.authMode : v;
    const changed = key !== viewKey;
    document.body.classList.toggle('no-nav', !TAB_VIEWS.includes(v));
    for (const b of document.querySelectorAll('[data-nav]')) {
      const target = b.dataset.nav === '#/' ? 'wallet' : b.dataset.nav === '#/descopera' ? 'discover' : 'account';
      if (target === v || (v === 'card' && target === 'wallet')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    if (!changed && !force && FORM_VIEWS.includes(v)) {
      if (v === 'account') updateAccountLive();
      refreshNotifications();
      return;
    }
    viewKey = key;
    const main = $('main');
    const token = ++renderToken;
    const y = window.scrollY;
    switch (v) {
      case 'splash': main.innerHTML = splashHtml(S.deleting ? 'Se șterge contul…' : 'Se încarcă…'); break;
      case 'joining': main.innerHTML = splashHtml('Se adaugă cardul…'); break;
      case 'auth': viewAuth(main); break;
      case 'profile': viewProfile(main); break;
      case 'join': viewJoin(main, token); break;
      case 'wallet': viewWallet(main); break;
      case 'card': viewCard(main, r.id); break;
      case 'discover': viewDiscover(main, token); break;
      case 'account': viewAccount(main); break;
    }
    window.scrollTo(0, changed ? 0 : y);
    refreshNotifications();
  }
  function splashHtml(text) { return '<div class="splash" role="status">' + BEAN + esc(text) + '</div>'; }
  function topHtml(title, sub, opts) {
    opts = opts || {};
    const initialsTxt = S.me ? initials(S.me.name) : '';
    return '<div class="top"><h1>' + esc(title) + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</h1>' +
      (opts.bell ? '<button type="button" class="icon-btn" id="notif-btn" data-act="notif" aria-label="Notificări" aria-expanded="false">' + BELL + '<span class="dot"></span></button>' : '') +
      (opts.avatar ? '<button type="button" class="avatar" data-nav="#/cont" aria-label="Contul meu">' + esc(initialsTxt) + '</button>' : '') +
      '</div>';
  }
  function backHtml(label, hash) { return '<button type="button" class="back" data-nav="' + esc(hash || '#/') + '">' + BACK + esc(label) + '</button>'; }
  function privacyLink(text) { return '<button type="button" class="link" data-act="privacy" style="padding:0;min-height:0">' + esc(text) + '</button>'; }

  // ---------- auth screen ----------
  function joinBarHtml() {
    const j = getJoin();
    if (!j) return '';
    const cafe = S.cafeCache.get(j.cafeId);
    if (!cafe) return '';
    return '<div class="joinbar">' + Boabe.logoHtml(cafe) + '<span>Intră în cont sau fă-ți unul, apoi adăugăm cardul <b>' + esc(cafe.name) + '</b>.</span></div>';
  }
  function viewAuth(main) {
    const reg = S.authMode === 'register';
    const jb = joinBarHtml();
    main.innerHTML =
      (jb ? '<div class="top"><h1>' + (reg ? 'Cont nou' : 'Intră în cont') + '</h1></div>' + jb
        : '<header class="hero"><div class="brand">' + BEAN + 'Boabe</div><h1>Cardurile tale de fidelitate, într-un singur loc.</h1><p>Strângi ștampile la cafenelele preferate cu un singur cod QR.</p></header>') +
      '<div class="stack">' +
      '<div class="msg err" id="auth-msg"' + (S.authErr ? '' : ' hidden') + '>' + esc(S.authErr || '') + '</div>' +
      '<button type="button" class="btn google" data-act="google">' + GOOGLE + 'Continuă cu Google</button>' +
      '<div class="divider">sau cu email</div>' +
      '<div class="tabs" role="tablist"><button type="button" role="tab" data-act="mode-login" aria-selected="' + !reg + '">Am cont</button><button type="button" role="tab" data-act="mode-register" aria-selected="' + reg + '">Cont nou</button></div>' +
      (reg
        ? '<form class="stack" id="f-register" novalidate>' +
          '<label class="field">Nume<input name="name" autocomplete="name" maxlength="80" placeholder="Ana Popescu" required></label>' +
          '<label class="field">Telefon<input name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="07xx xxx xxx" required></label>' +
          '<label class="field">Email<input name="email" type="email" autocomplete="email" inputmode="email" placeholder="email@exemplu.ro" required><span class="hint">Cu el intri în cont și îți recuperezi cardurile pe alt telefon.</span></label>' +
          '<label class="field">Parolă<span class="pw"><input name="password" type="password" autocomplete="new-password" minlength="6" placeholder="Minim 6 caractere" required><button type="button" data-act="pw">Arată</button></span></label>' +
          '<label class="chk"><input type="checkbox" name="age"><span>Am cel puțin 16 ani și am citit <span data-act="privacy" class="link" style="padding:0;min-height:0">politica de confidențialitate</span>.</span></label>' +
          '<button type="submit" class="btn">Creează contul</button></form>'
        : '<form class="stack" id="f-login" novalidate>' +
          '<label class="field">Email<input name="email" type="email" autocomplete="email" inputmode="email" placeholder="email@exemplu.ro" required></label>' +
          '<label class="field">Parolă<span class="pw"><input name="password" type="password" autocomplete="current-password" placeholder="••••••••" required><button type="button" data-act="pw">Arată</button></span></label>' +
          '<button type="submit" class="btn">Intră în cont</button>' +
          '<button type="button" class="link" data-act="reset">Am uitat parola</button></form>') +
      '<p class="note center">Un singur cont pentru toate cafenelele din Boabe. ' + privacyLink('Confidențialitate') + '</p>' +
      '</div>';
    S.authErr = '';
  }

  // ---------- profile screen ----------
  function viewProfile(main) {
    const pp = S.pendingProfile || {};
    const name = pp.name || (S.user && S.user.displayName) || '';
    main.innerHTML = topHtml('Completează profilul', S.user ? S.user.email : '') + joinBarHtml() +
      '<p class="note" style="margin-bottom:16px">Cafenelele la care ai card îți văd numele și telefonul, ca să te recunoască la casă.</p>' +
      '<form class="stack" id="f-profile" novalidate>' +
      '<div class="msg err" id="profile-msg"' + (S.profileErr ? '' : ' hidden') + '>' + esc(S.profileErr || '') + '</div>' +
      '<label class="field">Nume<input name="name" autocomplete="name" maxlength="80" value="' + esc(name) + '" required></label>' +
      '<label class="field">Telefon<input name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="07xx xxx xxx" value="' + esc(pp.phone || '') + '" required></label>' +
      '<label class="chk"><input type="checkbox" name="age"' + (pp.phone ? ' checked' : '') + '><span>Am cel puțin 16 ani și am citit <span data-act="privacy" class="link" style="padding:0;min-height:0">politica de confidențialitate</span>.</span></label>' +
      '<button type="submit" class="btn">Gata</button>' +
      '<button type="button" class="link" data-act="logout">Folosește alt cont</button>' +
      '</form>';
  }

  // ---------- join screen ----------
  function slotsHtml(cafe, card, pop) {
    const p = prog(cafe);
    const live = card ? liveOf(cafe, card) : 0;
    const full = live >= p.stamps;
    const slots = p.stamps + 1;
    const cols = slots > 7 ? Math.ceil(slots / 2) : slots;
    let h = '<div class="stamps" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))" role="img" aria-label="' + live + ' din ' + p.stamps + ' ștampile">';
    for (let i = 0; i < slots; i++) {
      const gift = i === p.stamps;
      const on = gift ? full : i < live;
      const popped = pop && on && (gift ? pop.to >= p.stamps && pop.from < p.stamps : i >= pop.from && i < pop.to);
      h += '<span class="slot' + (gift ? ' gift' : '') + (on ? ' on' : '') + (popped ? ' just' : '') + '"' + (popped && gift ? ' style="animation-delay:.25s"' : '') + '>' + (gift ? GIFT : on ? CUP : '') + '</span>';
    }
    return h + '</div>';
  }
  function programText(cafe) {
    const p = prog(cafe);
    return p.stamps + ' ștampile = ' + p.reward;
  }
  async function viewJoin(main, token) {
    const j = getJoin();
    main.innerHTML = splashHtml('Se încarcă cafeneaua…');
    let cafe;
    try { cafe = await getCafe(j.cafeId); } catch (e) { console.error(e); cafe = undefined; }
    if (token !== renderToken) return;
    const cancel = '<button type="button" class="btn ghost" data-act="join-cancel">' + (S.user ? 'Înapoi la carduri' : 'Nu acum') + '</button>';
    if (cafe === undefined) { main.innerHTML = '<div class="empty">' + EMPTY_ART + '<h2>Nu am putut încărca cafeneaua</h2><p>Verifică conexiunea la internet și încearcă din nou.</p><button type="button" class="btn" data-act="join-retry">Încearcă din nou</button>' + cancel + '</div>'; return; }
    if (cafe === null) { main.innerHTML = '<div class="empty">' + EMPTY_ART + '<h2>Nu am găsit cafeneaua</h2><p>Linkul sau codul QR nu mai este valabil. Întreabă la casă de cardul de fidelitate.</p>' + cancel + '</div>'; return; }
    const paused = cafe.status !== 'active' || S.joinError === 'paused';
    const info = cafe.info || {};
    const where = [info.address, info.city].filter(Boolean).join(', ');
    main.innerHTML = '<div id="cv">' +
      '<div class="top"><h1>Adaugă cardul<span class="sub">' + esc(cafe.name) + '</span></h1></div>' +
      '<div class="card big" style="' + Boabe.cardStyle(cafe.brand) + '"><div class="ctop">' + Boabe.logoHtml(cafe) + '<span class="cname">' + esc(cafe.name) + '</span></div>' +
      slotsHtml(cafe, null) + '<div class="rew">' + esc(programText(cafe)) + '</div></div>' +
      (where || info.hours ? '<div class="blk info">' + (where ? '<div><span>Adresă</span>' + esc(where) + '</div>' : '') + (info.hours ? '<div><span>Program</span>' + esc(info.hours) + '</div>' : '') + '</div>' : '') +
      (paused
        ? '<div class="blk"><h2>Momentan nu se pot adăuga carduri</h2><p class="note">' + esc(cafe.name) + ' nu primește carduri noi acum. Încearcă din nou mai târziu.</p></div><div class="stack" style="margin-top:16px">' + cancel + '</div>'
        : '<form class="stack" id="f-join" style="margin-top:16px">' +
          (S.joinError ? '<div class="msg err">' + esc(S.joinError) + '</div>' : '') +
          '<label class="chk"><input type="checkbox" name="consent"' + (j.consent ? ' checked' : '') + '><span>Vreau oferte de la ' + esc(cafe.name) + ' pe email și notificări. Pot renunța oricând. (opțional)</span></label>' +
          '<button type="submit" class="btn">' + (S.user ? 'Adaugă cardul' : 'Continuă') + '</button>' +
          (S.user ? '' : '<p class="note center">Îți faci cont o singură dată și îl folosești la toate cafenelele din Boabe.</p>') +
          cancel + '</form>') +
      '</div>';
    Boabe.applyTheme($('cv'), cafe.brand);
  }

  // ---------- wallet ----------
  function cardFace(id) {
    const cafe = S.cafes.get(id), card = S.cards.get(id);
    if (!cafe || !card) return '<div class="card skel" aria-hidden="true"><div class="ctop"><span class="logo" style="background:var(--line)"></span><span class="cname">Se încarcă…</span></div><div class="cfoot"></div></div>';
    const p = prog(cafe);
    const live = liveOf(cafe, card);
    const ready = live >= p.stamps;
    let dots = '';
    for (let i = 0; i < p.stamps; i++) dots += '<i' + (i < live ? ' class="on"' : '') + '></i>';
    return '<button type="button" class="card" data-open="' + esc(id) + '" style="' + Boabe.cardStyle(cafe.brand) + '" aria-label="' + esc(cafe.name + ', ' + (ready ? 'recompensă gata' : live + ' din ' + p.stamps + ' ștampile')) + '">' +
      '<div class="ctop">' + Boabe.logoHtml(cafe) + '<span class="cname">' + esc(cafe.name) + '</span></div>' +
      '<div class="cfoot"><span>' + (ready ? '<span class="badge">Recompensă gata</span>' : live + ' / ' + p.stamps + ' ștampile') + '</span><span class="dots" aria-hidden="true">' + dots + '</span></div></button>';
  }
  function qrBlockHtml() {
    return '<button type="button" class="blk qr" data-act="qr-open" aria-label="Mărește codul QR"><img src="' + qrDataUrl(S.me.code, 300) + '" alt=""><span><b>Arată codul la casă</b><span>Același cod la toate cafenelele. Atinge ca să-l mărești.</span><span class="code">' + esc(S.me.code) + '</span></span></button>';
  }
  function viewWallet(main) {
    const ids = S.me.cafes || [];
    let h = topHtml('Cardurile mele', '', { bell: true, avatar: true });
    if (!ids.length) {
      h += '<div class="blk empty">' + EMPTY_ART + '<h2>Încă nu ai niciun card</h2><p>La cafenea, scanează codul QR de pe tejghea: cardul apare aici pe loc, iar ștampilele vin de la casă.</p>' +
        '<button type="button" class="btn" data-nav="#/descopera">Descoperă cafenele</button></div>';
    } else {
      h += '<div class="wallet">' + ids.map(cardFace).join('') + '</div>';
      h += '<p class="note center" style="margin-top:12px">Atinge un card ca să-l deschizi.</p>';
    }
    h += qrBlockHtml() + installHtml();
    main.innerHTML = h;
  }

  // ---------- card detail ----------
  const HISTORY_LABELS = {
    join: () => 'Card creat',
    stamp: e => e.n > 1 ? '+' + e.n + ' ștampile' : '+1 ștampilă',
    bonus: e => e.n > 1 ? '+' + e.n + ' ștampile bonus' : 'Ștampilă bonus',
    redeem: () => 'Recompensă primită',
    'redeem-undo': () => 'Recompensă anulată',
    offer: (e, cafe) => {
      const o = ((cafe && cafe.offers) || []).find(x => x && x.id === e.offerId);
      return o ? 'Ofertă: ' + Boabe.offerRewardText(o) : 'Ofertă folosită';
    }
  };
  const TRIGGER_TAGS = { welcome: 'Bun venit', inactive: 'Revino', campaign: 'Campanie' };
  function instagramUrl(raw) {
    let h = String(raw || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
    return /^[A-Za-z0-9._]{1,30}$/.test(h) ? { url: 'https://instagram.com/' + h, handle: '@' + h } : null;
  }
  function viewCard(main, id) {
    const cafe = S.cafes.get(id), card = S.cards.get(id);
    if (!(S.me.cafes || []).includes(id)) {
      main.innerHTML = backHtml('Cardurile mele') + '<div class="empty">' + EMPTY_ART + '<h2>Nu ai card aici</h2><p>Cardul acestei cafenele nu e în portofelul tău.</p><button type="button" class="btn" data-join="' + esc(id) + '">Adaugă cardul</button><button type="button" class="btn ghost" data-nav="#/">Cardurile mele</button></div>';
      return;
    }
    if (!cafe || !card) { main.innerHTML = backHtml('Cardurile mele') + splashHtml('Se încarcă cardul…'); return; }
    const p = prog(cafe);
    const live = liveOf(cafe, card);
    const full = live >= p.stamps;
    const left = p.stamps - live;
    const pop = S.pop && S.pop.id === id ? S.pop : null;
    S.pop = null;
    const rew = full ? 'Ai strâns toate ștampilele. Recompensa te așteaptă: ' + p.reward + '. Arată codul la casă.'
      : live === 0 ? 'Arată codul la casă și strânge prima ștampilă. La ' + p.stamps + ' ștampile: ' + p.reward + '.'
      : 'Încă ' + left + ' ' + plural(left, 'ștampilă', 'ștampile') + ' până la: ' + p.reward + '.';
    const offers = Boabe.eligibleOffers(cafe.offers, card);
    const all = ((card.history || []).filter(e => e && HISTORY_LABELS[e.type])).slice().reverse();
    const shown = S.historyOpen ? all : all.slice(0, HISTORY_PREVIEW);
    const info = cafe.info || {};
    const where = [info.address, info.city].filter(Boolean).join(', ');
    const ig = instagramUrl(info.instagram);
    const tel = String(info.phone || '').replace(/[^\d+]/g, '');
    const expire = p.expireMonths ? 'Ștampilele expiră după ' + p.expireMonths + ' luni fără vizită.' : 'Ștampilele nu expiră.';
    const legalName = (cafe.legal && cafe.legal.company) || cafe.name;

    let h = '<div id="cv">' + backHtml('Cardurile mele') +
      '<div class="card big" style="' + Boabe.cardStyle(cafe.brand) + '"><div class="ctop">' + Boabe.logoHtml(cafe) + '<span class="cname">' + esc(cafe.name) + '</span><span class="count">' + live + ' / ' + p.stamps + '</span></div>' +
      slotsHtml(cafe, card, pop) + '<div class="rew">' + esc(rew) + '</div></div>';
    if (cafe.status === 'paused') h += '<div class="blk"><p class="note">' + esc(cafe.name) + ' a pus programul de fidelitate pe pauză. Ștampilele tale rămân pe card.</p></div>';
    if (offers.length) {
      h += '<div class="blk" id="offers"><h2>Oferte pentru tine</h2>' + offers.map(o =>
        '<div class="off"><span class="tag">' + esc(TRIGGER_TAGS[o.trigger] || 'Ofertă') + '</span><div><b>' + esc(Boabe.offerTitle(o)) + '</b>' + esc(Boabe.offerRewardText(o)) +
        '<small>' + esc(['Arată codul la casă.', Boabe.offerUntilText(o)].filter(Boolean).join(' ')) + '</small></div></div>').join('') + '</div>';
    }
    h += qrBlockHtml();
    h += '<div class="blk"><h2>Activitate</h2>' +
      (shown.length ? '<ul class="hist">' + shown.map(e => '<li><span>' + esc(HISTORY_LABELS[e.type](e, cafe)) + '</span><span class="when">' + esc(formatWhen(e.at)) + '</span></li>').join('') + '</ul>'
        : '<p class="note">Încă nu ai activitate aici. Prima ștampilă te așteaptă!</p>') +
      (all.length > HISTORY_PREVIEW ? '<button type="button" class="link" data-act="history">' + (S.historyOpen ? 'Arată mai puțin' : 'Vezi tot (' + all.length + ')') + '</button>' : '') +
      '<p class="note" style="margin-top:8px">Recompense primite: ' + (card.rewardsRedeemed || 0) + '</p></div>';
    h += '<div class="blk info"><h2>Despre cafenea</h2>' +
      '<div><span>Recompensă</span>' + esc(programText(cafe)) + '</div>' +
      '<div><span>Ștampile</span>' + esc(expire) + '</div>' +
      (where ? '<div><span>Adresă</span><a href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(cafe.name + ' ' + where) + '" target="_blank" rel="noopener">' + esc(where) + '</a></div>' : '') +
      (info.hours ? '<div><span>Program</span>' + esc(info.hours) + '</div>' : '') +
      (tel ? '<div><span>Telefon</span><a href="tel:' + esc(tel) + '">' + esc(info.phone) + '</a></div>' : '') +
      (ig ? '<div><span>Instagram</span><a href="' + esc(ig.url) + '" target="_blank" rel="noopener">' + esc(ig.handle) + '</a></div>' : '') +
      '</div>';
    h += '<div class="blk" id="consent-row"><label class="row"><span><strong>Oferte de la ' + esc(cafe.name) + '</strong><small>Pe email și notificări. Poți renunța oricând.</small></span>' +
      '<input type="checkbox" class="switch" data-consent="' + esc(id) + '"' + (card.consentMarketing ? ' checked' : '') + ' aria-label="Oferte de la ' + esc(cafe.name) + '"></label>' +
      '<p class="note">Datele acestui card le administrează ' + esc(legalName) + '. ' + privacyLink('Detalii') + '</p></div>';
    h += '<div class="blk"><button type="button" class="btn ghost" data-act="remove" data-cafe="' + esc(id) + '" style="color:var(--danger)">Elimină cardul</button></div>';
    h += '</div>';
    main.innerHTML = h;
    Boabe.applyTheme($('cv'), cafe.brand);
    if (S.focusConsent === id) {
      S.focusConsent = null;
      setTimeout(() => { const el = $('consent-row'); if (el) { el.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' }); el.querySelector('input').focus({ preventScroll: true }); } }, 80);
    }
  }
  async function setConsent(id, on, input) {
    if (!S.user) return;
    input.disabled = true;
    try {
      await db.collection('cafes').doc(id).collection('cards').doc(S.user.uid).update({
        consentMarketing: !!on,
        consentMarketingAt: FieldValue.serverTimestamp()
      });
      const cafe = S.cafes.get(id);
      toast(on ? 'Gata, vei primi ofertele ' + (cafe ? 'de la ' + cafe.name : '') + '.' : 'Gata, nu mai primești oferte ' + (cafe ? 'de la ' + cafe.name : '') + '.');
    } catch (e) {
      console.error(e);
      input.checked = !on;
      toast('Nu am putut salva alegerea. Verifică conexiunea și încearcă din nou.');
    } finally {
      input.disabled = false;
    }
  }
  async function removeCard(id) {
    const cafe = S.cafes.get(id);
    const name = cafe ? cafe.name : 'această cafenea';
    const card = S.cards.get(id);
    const n = card ? (card.stamps || 0) : 0;
    const ok = await ask({
      title: 'Elimini cardul?',
      text: 'Se șterg cardul de la ' + name + (n ? ', cele ' + n + ' ' + plural(n, 'ștampilă', 'ștampile') : ', ștampilele') + ' și istoricul. Nu se poate anula.',
      ok: 'Elimină', danger: true
    });
    if (!ok || !S.user) return;
    S.leaving.add(id);
    try {
      const batch = db.batch();
      batch.delete(db.collection('cafes').doc(id).collection('cards').doc(S.user.uid));
      batch.update(db.collection('users').doc(S.user.uid), { cafes: FieldValue.arrayRemove(id) });
      await batch.commit();
      go('#/');
      toast('Cardul ' + name + ' a fost eliminat.');
    } catch (e) {
      console.error(e);
      S.leaving.delete(id);
      toast('Nu am putut elimina cardul. Încearcă din nou.');
    }
  }

  // ---------- discover ----------
  async function viewDiscover(main, token) {
    const head = topHtml('Descoperă', 'Cafenele din Boabe', { bell: true, avatar: true });
    const fresh = S.discover && Date.now() - S.discoverAt < 5 * 60 * 1000;
    main.innerHTML = head + (S.discover ? discoverList() : splashHtml('Se încarcă cafenelele…'));
    if (fresh) return;
    try {
      const snap = await db.collection('cafes').where('status', '==', 'active').limit(50).get();
      S.discover = snap.docs.map(d => { S.cafeCache.set(d.id, d.data()); return Object.assign({ id: d.id }, d.data()); })
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ro'));
      S.discoverAt = Date.now();
      S.discoverErr = false;
    } catch (e) {
      console.error(e);
      S.discoverErr = true;
    }
    if (token !== renderToken) return;
    main.innerHTML = head + discoverList();
  }
  function discoverList() {
    if (S.discoverErr && !S.discover) return '<div class="empty"><h2>Nu am putut încărca lista</h2><p>Verifică conexiunea la internet și încearcă din nou.</p><button type="button" class="btn" data-act="discover-retry">Încearcă din nou</button></div>';
    const list = S.discover || [];
    if (!list.length) return '<div class="empty">' + EMPTY_ART + '<h2>Încă nicio cafenea</h2><p>Revino în curând: cafenelele se alătură pe rând.</p></div>';
    const mine = new Set((S.me && S.me.cafes) || []);
    return '<div class="disc">' + list.map(c => {
      const sub = [(c.info && c.info.city) || '', programText(c)].filter(Boolean).join(' · ');
      const has = mine.has(c.id);
      return '<div class="dc">' + Boabe.logoHtml(c) + '<div><b style="font-family:' + esc(Boabe.FONTS[(c.brand || {}).font] || Boabe.FONTS.Manrope) + '">' + esc(c.name) + '</b><small>' + esc(sub) + '</small></div>' +
        (has ? '<button type="button" class="btn small has" data-open="' + esc(c.id) + '">Ai cardul</button>'
          : '<button type="button" class="btn small" data-join="' + esc(c.id) + '" aria-label="Adaugă cardul ' + esc(c.name) + '">Adaugă</button>') + '</div>';
    }).join('') + '</div><p class="note center" style="margin-top:14px">Sau scanează codul QR de pe tejgheaua cafenelei.</p>';
  }

  // ---------- account ----------
  function viewAccount(main) {
    const me = S.me;
    main.innerHTML = topHtml('Contul meu', '', { bell: true }) +
      '<div class="blk" id="ac-head"></div>' +
      '<form class="blk stack" id="f-account" novalidate><h2>Datele tale</h2>' +
      '<div class="msg" id="account-msg" hidden></div>' +
      '<label class="field">Nume<input name="name" autocomplete="name" maxlength="80" value="' + esc(me.name) + '" required></label>' +
      '<label class="field">Telefon<input name="phone" type="tel" autocomplete="tel" inputmode="tel" value="' + esc(me.phone) + '" required></label>' +
      '<button type="submit" class="btn">Salvează</button></form>' +
      '<div class="blk" id="ac-push"></div>' +
      '<div class="blk list">' +
      '<button type="button" data-act="download"><span>Descarcă datele mele</span><i>↓</i></button>' +
      '<button type="button" data-act="privacy"><span>Politica de confidențialitate</span><i>→</i></button>' +
      '<button type="button" data-act="logout"><span>Ieși din cont</span><i>↗</i></button>' +
      '<button type="button" data-act="delete-account" class="red"><span>Șterge contul</span><i>×</i></button>' +
      '</div>' + installHtml();
    updateAccountLive();
  }
  function updateAccountLive() {
    const head = $('ac-head');
    if (!head || !S.me) return;
    const created = Boabe.toDate(S.me.createdAt);
    head.innerHTML = '<div class="ctop"><span class="avatar" aria-hidden="true">' + esc(initials(S.me.name)) + '</span><div><b style="font-size:18px">' + esc(S.me.name) + '</b><div class="note">' + esc(S.me.email || '') + '</div></div></div>' +
      '<p class="note" style="margin-top:10px">Cod client <b style="color:var(--ink);letter-spacing:.06em">' + esc(S.me.code) + '</b>' + (created ? ' · membru din ' + esc(created.toLocaleDateString('ro-RO', { month: 'long', year: 'numeric' })) : '') + ' · ' + (S.me.cafes || []).length + ' ' + plural((S.me.cafes || []).length, 'card', 'carduri') + '</p>';
    renderPushRow();
  }
  async function saveAccount(form) {
    const name = form.name.value.trim();
    const phone = normalizePhone(form.phone.value);
    if (!name) return showMsg('account-msg', 'Scrie-ți numele.');
    if (name.length > 80) return showMsg('account-msg', 'Numele e prea lung.');
    if (!phone) return showMsg('account-msg', 'Numărul de telefon nu pare valid (ex: 07xx xxx xxx).');
    const btn = form.querySelector('[type=submit]');
    setBusy(btn, true, 'Se salvează…');
    try {
      const uid = S.user.uid;
      const batch = db.batch();
      batch.update(db.collection('users').doc(uid), { name, phone });
      // The cards carry a copy of the name for the café staff; keep it in step.
      if (name !== S.me.name) for (const id of (S.me.cafes || [])) if (S.cards.has(id)) batch.update(db.collection('cafes').doc(id).collection('cards').doc(uid), { name });
      await batch.commit();
      form.phone.value = phone;
      showMsg('account-msg', 'Datele au fost salvate.', true);
    } catch (e) {
      console.error(e);
      showMsg('account-msg', 'Nu am putut salva. Verifică conexiunea și încearcă din nou.');
    } finally {
      setBusy(btn, false);
    }
  }

  // ---------- GDPR: download, delete ----------
  function cleanData(v) {
    if (v && typeof v.toDate === 'function') return v.toDate().toISOString();
    if (Array.isArray(v)) return v.map(cleanData);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanData(x)]));
    return v;
  }
  async function downloadMyData(btn) {
    const user = auth.currentUser;
    if (!user) return;
    setBusy(btn, true, 'Se pregătește…');
    try {
      const snap = await db.collection('users').doc(user.uid).get();
      const me = snap.exists ? snap.data() : {};
      const cards = [];
      for (const id of (me.cafes || [])) {
        const [c, f] = await Promise.all([
          db.collection('cafes').doc(id).collection('cards').doc(user.uid).get().catch(() => null),
          getCafe(id).catch(() => null)
        ]);
        cards.push({
          cafenea: f ? f.name : id,
          operator: f && f.legal ? cleanData(f.legal) : null,
          card: c && c.exists ? cleanData(c.data()) : null
        });
      }
      const data = {
        platforma: BOABE.company + ', ' + BOABE.email,
        exportat_la: new Date().toISOString(),
        autentificare: { email: user.email, metode: user.providerData.map(p => p.providerId), creat_la: user.metadata && user.metadata.creationTime },
        cont: cleanData(me),
        carduri: cards
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'boabe-datele-mele-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      console.error(e);
      toast('Nu am putut pregăti fișierul. Încearcă din nou.');
    } finally {
      setBusy(btn, false);
    }
  }
  // Firebase asks for a recent sign-in before deleting the login. Returns false if the person gave up.
  async function reauth() {
    const user = auth.currentUser;
    const hasPassword = user.providerData.some(p => p.providerId === 'password');
    try {
      if (hasPassword) {
        const pw = await ask({ title: 'Confirmă cu parola', text: 'Ca să ștergi contul, scrie parola contului ' + user.email + '.', input: { label: 'Parola', type: 'password' }, ok: 'Confirmă' });
        if (!pw) return false;
        await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, pw));
      } else {
        const ok = await ask({ title: 'Confirmă cu Google', text: 'Ca să ștergi contul, alege din nou contul Google ' + user.email + '.', ok: 'Continuă' });
        if (!ok) return false;
        await user.reauthenticateWithPopup(googleProvider());
      }
      return true;
    } catch (e) {
      if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return false;
      toast(authErrorMsg(e));
      return false;
    }
  }
  async function deleteAccount() {
    const user = auth.currentUser;
    if (!user || !S.me) return;
    const n = (S.me.cafes || []).length;
    const ok = await ask({
      title: 'Ștergi contul Boabe?',
      text: 'Se șterg definitiv contul, ' + (n ? 'toate cele ' + n + ' ' + plural(n, 'card', 'carduri') + ', ' : '') + 'ștampilele și istoricul. Nu se poate anula.',
      ok: 'Șterge contul', danger: true
    });
    if (!ok) return;
    const last = Date.parse(user.metadata.lastSignInTime || 0);
    if (!(Date.now() - last < 4 * 60 * 1000) && !(await reauth())) return;
    const cafes = (S.me.cafes || []).slice();
    S.deleting = true;
    render(true);
    try {
      await pushUnsubscribe();
      stopAll();
      const batch = db.batch();
      for (const id of cafes) batch.delete(db.collection('cafes').doc(id).collection('cards').doc(user.uid));
      batch.delete(db.collection('users').doc(user.uid));
      await batch.commit();
      try {
        await user.delete();
      } catch (e) {
        if (e.code !== 'auth/requires-recent-login' || !(await reauth())) throw e;
        await user.delete();
      }
      S.deleting = false;
      clearJoin();
      history.replaceState(null, '', location.pathname);
      toast('Contul a fost șters. Îți poți face oricând unul nou.');
    } catch (e) {
      console.error(e);
      S.deleting = false;
      toast('Nu am putut șterge contul complet. Verifică conexiunea și încearcă din nou.');
      if (auth.currentUser) startMe(auth.currentUser.uid);
    } finally {
      render(true);
    }
  }

  // ========== IN-APP NOTIFICATIONS ==========
  // Built from what the cards already know (offers, rewards ready). "Seen" is per phone and per account.
  function seenKey() { return 'boabe_notif_seen_' + (S.user ? S.user.uid : ''); }
  function seenList() { try { return JSON.parse(lsGet(seenKey()) || '[]'); } catch (_) { return []; } }
  function markSeen(ids) {
    const seen = new Set(seenList());
    ids.forEach(id => seen.add(id));
    lsSet(seenKey(), JSON.stringify([...seen].slice(-100)));
  }
  function notifications() {
    const list = [];
    if (!S.me) return list;
    for (const id of (S.me.cafes || [])) {
      const cafe = S.cafes.get(id), card = S.cards.get(id);
      if (!cafe || !card) continue;
      for (const o of Boabe.eligibleOffers(cafe.offers, card)) {
        list.push({ id: 'offer:' + id + ':' + o.id + ':' + (o.until ? o.until.toISOString().slice(0, 10) : 'open'), cafeId: id, kind: 'offer',
          kicker: cafe.name, title: Boabe.offerTitle(o) + ': ' + Boabe.offerRewardText(o), text: ['Arată codul la casă.', Boabe.offerUntilText(o)].filter(Boolean).join(' ') });
      }
      const p = prog(cafe);
      if (liveOf(cafe, card) >= p.stamps) {
        list.push({ id: 'reward:' + id + ':' + (card.rewardsRedeemed || 0), cafeId: id, kind: 'reward',
          kicker: cafe.name, title: 'Recompensa te așteaptă', text: p.reward + '. Arată codul la casă.' });
      }
    }
    return list;
  }
  const popped = new Set();
  let popItem = null, popTimer = null;
  function refreshNotifications() {
    const btn = $('notif-btn');
    const items = notifications();
    const seen = new Set(seenList());
    const unseen = items.filter(n => !seen.has(n.id));
    if (btn) btn.classList.toggle('unseen', unseen.length > 0);
    const ul = $('notif-list');
    ul.innerHTML = items.length
      ? items.map((n, i) => '<li><button type="button" data-notif="' + i + '"><span>' + esc(n.kicker) + '</span><strong>' + esc(n.title) + '</strong><p>' + esc(n.text) + '</p></button></li>').join('')
      : '<li class="none">Nimic nou deocamdată. Când ai o ofertă sau o recompensă, apare aici.</li>';
    ul._items = items;
    if (S.me && unseen.some(n => !popped.has(n.id))) schedulePop();
  }
  function schedulePop() {
    if (popTimer || $('notif-pop').classList.contains('on') || $('push-sheet').classList.contains('on')) return;
    popTimer = setTimeout(() => {
      popTimer = null;
      if (!S.me || $('push-sheet').classList.contains('on')) return;
      const seen = new Set(seenList());
      const next = notifications().find(n => !seen.has(n.id) && !popped.has(n.id));
      if (next) showPop(next);
    }, 1200);
  }
  function showPop(n) {
    popped.add(n.id);
    popItem = n;
    $('pop-k').textContent = n.kicker;
    $('pop-t').textContent = n.title;
    $('pop-p').textContent = n.text;
    $('notif-pop').classList.add('on');
    const btn = $('notif-btn');
    if (btn) { btn.classList.remove('ring'); void btn.offsetWidth; btn.classList.add('ring'); }
    try { navigator.vibrate && navigator.vibrate([60, 40, 60]); } catch (_) {}
  }
  function dismissPop(silent) {
    $('notif-pop').classList.remove('on');
    if (!silent && popItem) markSeen([popItem.id]);
    popItem = null;
    if (!silent) setTimeout(refreshNotifications, 700);
  }
  function openNotif(n) {
    if (!n) return;
    go('#/card/' + encodeURIComponent(n.cafeId));
    if (n.kind === 'offer') setTimeout(() => { const el = $('offers'); if (el) el.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); }, 250);
  }
  function togglePanel(force) {
    const panel = $('notif-panel');
    const open = typeof force === 'boolean' ? force : !panel.classList.contains('on');
    panel.classList.toggle('on', open);
    const btn = $('notif-btn');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (open) {
      dismissPop(true);
      markSeen(notifications().map(n => n.id));
      if (btn) btn.classList.remove('unseen');
    }
  }

  // ========== PUSH (installed app) ==========
  function isInstalled() {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
      || (Boabe.IS_LOCAL && /[?&]standalone=1/.test(location.search));   // local preview
  }
  function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function pushKeyOk() { return !!CFG.vapidPublicKey && CFG.vapidPublicKey !== 'REPLACE_ME'; }
  function pushKeyBytes(b64) {
    const pad = '='.repeat((4 - b64.length % 4) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  function maybeAskPush() {
    if (!S.me || !isInstalled() || !pushSupported() || !pushKeyOk()) return;
    if (Notification.permission === 'granted') { syncPushSubscription(false).catch(e => console.error(e)); return; }
    if (Notification.permission !== 'default' || !(S.me.cafes || []).length) return;
    if (Date.now() - (+lsGet(PUSH_LATER_KEY) || 0) < 7 * 864e5) return;   // "Mai târziu" waits a week
    dismissPop(true);
    $('push-sheet').classList.add('on');
  }
  function hidePushSheet() { $('push-sheet').classList.remove('on'); }
  async function enablePush(btn) {
    if (!pushSupported() || !pushKeyOk()) return;
    setBusy(btn, true, 'Un moment…');
    try {
      const perm = await Notification.requestPermission();
      hidePushSheet();
      if (perm !== 'granted') { toast('Le poți porni oricând din setările telefonului.'); return; }
      await syncPushSubscription(true);
      toast('Gata! Îți dăm de veste când ai ceva nou pe carduri.');
    } catch (e) {
      console.error(e);
      hidePushSheet();
      toast('Nu am putut porni notificările. Încearcă din nou din Cont.');
    } finally {
      setBusy(btn, false);
      renderPushRow();
    }
  }
  // Saves this phone's subscription on the server (at most once a day unless forced).
  async function syncPushSubscription(force) {
    if (!auth.currentUser || !pushSupported() || !pushKeyOk() || Notification.permission !== 'granted') return;
    const key = 'boabe_push_synced_' + auth.currentUser.uid;
    const today = new Date().toDateString();
    if (!force && lsGet(key) === today) return;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(CFG.vapidPublicKey) });
    const token = await auth.currentUser.getIdToken();
    const res = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ subscription: sub.toJSON() }) });
    if (!res.ok) throw new Error('push save failed: ' + res.status);
    lsSet(key, today);
  }
  // A shared phone must not keep getting the previous customer's notifications.
  async function pushUnsubscribe() {
    try {
      if (!auth.currentUser || !pushSupported()) return;
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      if (!sub) return;
      const token = await auth.currentUser.getIdToken();
      await Promise.race([
        fetch('/api/push', { method: 'DELETE', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ subscription: sub.toJSON() }) }),
        new Promise(r => setTimeout(r, 2500))
      ]);
      await sub.unsubscribe();
      lsDel('boabe_push_synced_' + auth.currentUser.uid);
    } catch (e) { console.error(e); }
  }
  async function pushStatus() {
    if (isIOS() && !isInstalled()) return 'install';
    if (!pushSupported()) return 'unsupported';
    if (!pushKeyOk()) return 'unavailable';
    if (Notification.permission === 'denied') return 'denied';
    if (Notification.permission !== 'granted') return 'off';
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      return sub ? 'on' : 'off';
    } catch (_) { return 'off'; }
  }
  const PUSH_TEXT = {
    on: 'Primești notificări pe acest telefon: ștampile și oferte.',
    off: 'Află pe loc când primești o ștampilă sau o ofertă.',
    install: 'Pe iPhone, notificările merg după ce adaugi Boabe pe ecranul principal (Partajează, apoi Adaugă pe ecranul principal).',
    unsupported: 'Browserul acesta nu suportă notificări.',
    unavailable: 'Notificările nu sunt disponibile încă.',
    denied: 'Notificările sunt blocate. Le poți porni din setările telefonului, la Boabe.'
  };
  async function renderPushRow() {
    const box = $('ac-push');
    if (!box) return;
    const st = await pushStatus();
    if (!$('ac-push')) return;
    const can = st === 'on' || st === 'off';
    box.innerHTML = '<label class="row"><span><strong>Notificări pe telefon</strong><small>' + esc(PUSH_TEXT[st]) + '</small></span>' +
      '<input type="checkbox" class="switch" id="push-toggle"' + (st === 'on' ? ' checked' : '') + (can ? '' : ' disabled') + ' aria-label="Notificări pe telefon"></label>';
  }
  async function togglePush(input) {
    input.disabled = true;
    if (input.checked) await enablePush(null);
    else { await pushUnsubscribe(); toast('Notificările sunt oprite pe acest telefon.'); renderPushRow(); }
  }

  // ========== INSTALL (PWA) ==========
  let installPrompt = null;   // Android / Chrome: the browser's own install dialog
  function installHtml() {
    if (isInstalled() || lsGet(INSTALL_KEY)) return '';
    const ios = isIOS();
    return '<div class="blk install"><button type="button" class="x" data-act="install-x" aria-label="Închide">×</button>' +
      '<div class="install-head"><img src="/icons/apple-touch-icon.png" alt=""><span><b>Pune Boabe pe ecranul telefonului</b><span class="note">Se deschide dintr-o atingere, ca o aplicație, chiar și cu semnal slab.</span></span></div>' +
      (ios ? '<ol><li>Apasă butonul <b>Partajează</b> ' + SHARE + ' din bara browserului.</li><li>Alege <b>Adaugă pe ecranul principal</b> (Add to Home Screen). Dacă nu-l vezi, derulează lista.</li><li>Apasă <b>Adaugă</b>. Gata, Boabe are iconiță proprie.</li></ol>'
        : installPrompt ? '<button type="button" class="btn" data-act="install">Instalează aplicația</button>'
        : '<p class="note">Din meniul browserului (⋮), alege <b>Instalează aplicația</b> sau <b>Adaugă pe ecranul principal</b>.</p>') +
      '</div>';
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    if (viewKey === 'wallet') render(true);
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    toast('Gata! Găsești Boabe pe ecranul principal.');
    if (viewKey === 'wallet' || viewKey === 'account') render(true);
  });

  // ========== PRIVACY ==========
  function privacyHtml() {
    const ids = (S.me && S.me.cafes) || [];
    const ctl = ids.map(id => S.cafes.get(id)).filter(Boolean).map(c => {
      const l = c.legal || {};
      const parts = [l.company ? '<b>' + esc(l.company) + '</b>' : '<b>' + esc(c.name) + '</b>', l.company ? 'cafeneaua ' + esc(c.name) : '', l.cui ? 'CUI ' + esc(l.cui) : '', l.address ? esc(l.address) : '',
        l.email ? '<a href="mailto:' + esc(l.email) + '">' + esc(l.email) + '</a>' : ''].filter(Boolean);
      return '<div class="ctl">' + parts.join(' · ') + (l.company ? '' : '<br><span class="note">Cafeneaua nu și-a completat încă datele de firmă. Le poți cere la casă sau de la noi.</span>') + '</div>';
    }).join('');
    const boabeId = ['<b>' + esc(BOABE.company) + '</b>', BOABE.cui ? 'CUI ' + esc(BOABE.cui) : '', BOABE.address ? esc(BOABE.address) : '', '<a href="mailto:' + esc(BOABE.email) + '">' + esc(BOABE.email) + '</a>'].filter(Boolean).join(' · ');
    return '<p class="note">Versiunea ' + esc(CFG.privacyVersion) + '</p>' +
      '<h2 id="privacy-title">Politica de confidențialitate</h2>' +
      '<p>Boabe este o aplicație de carduri de fidelitate pentru mai multe cafenele. Ai un singur cont și un singur cod QR, iar fiecare cafenea la care îți faci card vede doar cardul de la ea.</p>' +
      '<h3>1. Cine se ocupă de datele tale</h3>' +
      '<p><b>Pentru cont</b> (email, nume, telefon, codul de client și lista cafenelelor tale), operatorul datelor este Boabe:</p><div class="ctl">' + boabeId + '</div>' +
      '<p><b>Pentru fiecare card de fidelitate</b>, operatorul este cafeneaua respectivă. Boabe prelucrează datele cardului doar în numele ei, ca persoană împuternicită, pe baza unui contract.</p>' +
      (S.user ? (ctl ? '<p>Cafenelele la care ai card:</p>' + ctl : '<p>Încă nu ai card la nicio cafenea. Când adaugi unul, aici apar datele cafenelei.</p>') : '<p>După ce intri în cont, aici apar datele cafenelelor la care ai card.</p>') +
      '<h3>2. Ce date prelucrăm</h3><ul>' +
      '<li><b>Contul:</b> email, nume, telefon, codul de client, confirmarea că ai cel puțin 16 ani și versiunea acestei politici. Parola e gestionată de Firebase Authentication (Google); nimeni din Boabe sau din cafenele nu o vede. Dacă intri cu Google, primim de la Google doar emailul și numele.</li>' +
      '<li><b>Cardul de la fiecare cafenea:</b> codul de client, numele și telefonul (copiate din cont), ștampilele, recompensele primite, istoricul vizitelor (data și ora fiecărei ștampile, recompense și oferte folosite) și acordul tău pentru ofertele acelei cafenele, cu data la care l-ai dat sau retras.</li>' +
      '<li><b>Notificări:</b> dacă le pornești, adresa tehnică de notificări a telefonului (dată de Apple, Google sau Mozilla).</li>' +
      '<li><b>Pe telefonul tău:</b> sesiunea de autentificare, o copie a cardurilor ca să meargă și fără semnal și câteva preferințe (de exemplu ce notificări ai văzut). Nu folosim cookie-uri de publicitate sau de analiză.</li></ul>' +
      '<h3>3. De ce și pe ce temei</h3><ul>' +
      '<li><b>Contul și cardurile</b> (ștampile, recompense, istoric): sunt necesare pentru serviciul cerut de tine (art. 6 alin. 1 lit. b GDPR).</li>' +
      '<li><b>Oferte în aplicație</b> (de exemplu o reducere dacă n-ai mai trecut de ceva vreme pe la o cafenea): interesul legitim al cafenelei de a-ți răsplăti fidelitatea (art. 6 alin. 1 lit. f). Se calculează automat doar din istoricul tău de la acea cafenea și nu au efecte juridice.</li>' +
      '<li><b>Oferte pe email de la o cafenea:</b> doar cu acordul tău, separat pentru fiecare cafenea (art. 6 alin. 1 lit. a). Îl retragi oricând din cardul cafenelei, la fel de ușor cum l-ai dat.</li>' +
      '<li><b>Notificări pe telefon:</b> doar dacă le pornești; le oprești oricând din Cont sau din setările telefonului.</li>' +
      '<li><b>Securitate și prevenirea abuzurilor</b> (de exemplu ștampile date greșit): interes legitim.</li></ul>' +
      '<h3>4. Cine are acces</h3>' +
      '<p>Personalul unei cafenele vede doar cardul tău de la acea cafenea (nume, telefon, cod, ștampile, istoric) și nu vede celelalte carduri. Furnizorii care prelucrează datele pentru noi: <b>Google (Firebase)</b>, pentru conturi și baza de date; <b>Cloudflare</b>, pentru găzduirea aplicației și trimiterea notificărilor; <b>Brevo</b> (Franța), pentru emailurile cu oferte, doar dacă ai dat acordul. Google și Cloudflare sunt companii din SUA, așa că datele pot ajunge și acolo, cu garanțiile prevăzute de GDPR (cadrul UE-SUA privind protecția datelor sau clauze contractuale standard). Nu vindem datele tale.</p>' +
      '<h3>5. Cât timp le păstrăm</h3><ul>' +
      '<li>Contul, cât timp îl ai. Când îți ștergi contul, contul și toate cardurile se șterg imediat.</li>' +
      '<li>Un card, până îl elimini din aplicație sau până îți ștergi contul.</li></ul>' +
      '<h3>6. Drepturile tale</h3>' +
      '<p>Ai dreptul de acces, rectificare, ștergere, restricționare, opoziție, portabilitate și dreptul de a-ți retrage acordul. Direct din aplicație poți:</p><ul>' +
      '<li>descărca toate datele (Cont, <b>Descarcă datele mele</b>);</li><li>schimba numele și telefonul (Cont);</li><li>porni sau opri ofertele fiecărei cafenele (din cardul ei);</li><li>elimina un card sau șterge contul.</li></ul>' +
      '<p>Pentru orice altceva, scrie-ne la ' + '<a href="mailto:' + esc(BOABE.email) + '">' + esc(BOABE.email) + '</a> sau cafenelei respective; răspundem în cel mult o lună. Poți depune plângere la Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal (<a href="https://www.dataprotection.ro" target="_blank" rel="noopener">www.dataprotection.ro</a>).</p>' +
      '<h3>7. Vârsta minimă</h3><p>Boabe este pentru persoane de cel puțin 16 ani.</p>';
  }
  function openPrivacy() {
    $('privacy-body').innerHTML = privacyHtml();
    $('privacy').classList.add('on');
    $('privacy').scrollTop = 0;
  }
  function closePrivacy() { $('privacy').classList.remove('on'); }

  // ========== SERVICE WORKER + UPDATE BANNER ==========
  let swReg = null, swReloading = false;
  function showUpdate(reg) { swReg = reg; $('update-bar').hidden = false; }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg); });
        });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      } catch (e) { console.error(e); }
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (swReloading) location.reload(); });
  }
  function applyUpdate() {
    swReloading = true;
    if (swReg && swReg.waiting) swReg.waiting.postMessage({ type: 'skipWaiting' });
    else location.reload();
  }

  // ========== EVENTS ==========
  document.addEventListener('click', e => {
    const panel = $('notif-panel');
    if (panel.classList.contains('on') && !panel.contains(e.target) && !e.target.closest('[data-act="notif"]')) togglePanel(false);
    const t = e.target.closest('[data-act],[data-nav],[data-open],[data-join],[data-notif]');
    if (!t) return;
    const d = t.dataset;
    if (d.nav) return go(d.nav);
    if (d.open) return go('#/card/' + encodeURIComponent(d.open));
    if (d.join) return startJoin(d.join);
    if (d.notif != null) { const n = ($('notif-list')._items || [])[+d.notif]; togglePanel(false); return openNotif(n); }
    switch (d.act) {
      case 'google': return signInGoogle();
      case 'mode-login': S.authMode = 'login'; return render(true);
      case 'mode-register': S.authMode = 'register'; return render(true);
      case 'reset': return resetPassword(t.closest('form'));
      case 'pw': {
        e.preventDefault();
        const input = t.parentElement.querySelector('input');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        t.textContent = show ? 'Ascunde' : 'Arată';
        return;
      }
      case 'privacy': e.preventDefault(); return openPrivacy();
      case 'privacy-close': return closePrivacy();
      case 'logout': return logout();
      case 'join-cancel': clearJoin(); return S.user ? go('#/') : render(true);
      case 'join-retry': return render(true);
      case 'qr-open': return openQr();
      case 'qr-close': return closeQr();
      case 'history': S.historyOpen = !S.historyOpen; return render(true);
      case 'remove': return removeCard(d.cafe);
      case 'notif': return togglePanel();
      case 'notif-close': return togglePanel(false);
      case 'pop-close': return dismissPop();
      case 'pop-open': { const n = popItem; dismissPop(); return openNotif(n); }
      case 'push-on': return enablePush(t);
      case 'push-later': lsSet(PUSH_LATER_KEY, String(Date.now())); return hidePushSheet();
      case 'download': return downloadMyData(t);
      case 'delete-account': return deleteAccount();
      case 'discover-retry': S.discover = null; return render(true);
      case 'install': if (installPrompt) { installPrompt.prompt(); installPrompt.userChoice.catch(() => {}).then(() => { installPrompt = null; render(true); }); } return;
      case 'install-x': lsSet(INSTALL_KEY, String(Date.now())); t.closest('.install').remove(); return;
      case 'update': return applyUpdate();
    }
  });
  // The QR overlay closes on any tap.
  $('qr-zoom').addEventListener('click', e => { if (!e.target.closest('[data-act="qr-close"]')) closeQr(); });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.consent) return setConsent(t.dataset.consent, t.checked, t);
    if (t.id === 'push-toggle') return togglePush(t);
  });
  document.addEventListener('submit', e => {
    const f = e.target;
    if (f.id === 'dlg-form') return;
    e.preventDefault();
    if (f.id === 'f-login') return loginUser(f);
    if (f.id === 'f-register') return registerUser(f);
    if (f.id === 'f-profile') return saveProfileForm(f);
    if (f.id === 'f-join') return confirmJoin(f);
    if (f.id === 'f-account') return saveAccount(f);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeQr(); togglePanel(false); closePrivacy(); dismissPop(true);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) refreshNotifications(); });

  // ========== BOOT ==========
  readUrlParams();
  render(true);
})();
