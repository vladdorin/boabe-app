// Portafiltru console (/admin/): list, create, pause and re-plan cafés. Only for platformAdmins.
// Every write goes through the Worker (/api/admin/*); this page only reads platformAdmins/{uid} directly.
(function () {
  'use strict';

  const B = window.Boabe;
  const { auth, db } = B.initFirebase();
  const esc = B.esc;
  const $ = id => document.getElementById(id);
  const PLANS = { start: 'Start', pro: 'Pro', retea: 'Rețea' };
  const STATUS = { active: 'Activă', paused: 'Pe pauză' };
  let cafes = [];
  let listPartial = false;
  let slugTouched = false;

  // ---------- helpers ----------
  let toastTimer = 0;
  function toast(msg, kind) {
    const t = $('toast');
    t.textContent = msg; t.className = 'toast' + (kind ? ' ' + kind : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 7000 : 3500);
  }
  const ok = m => toast(m, 'ok');
  const fail = m => toast(m, 'err');
  function setBusy(btn, busy, label) {
    if (busy) { btn._label = btn.textContent; btn.disabled = true; if (label) btn.textContent = label; }
    else { btn.disabled = false; if (btn._label != null) btn.textContent = btn._label; }
  }
  function showScreen(name) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'screen-' + name;
    $('top-user').hidden = name !== 'app';
  }
  function loginError(msg) { $('login-error').textContent = msg || ''; $('login-error').hidden = !msg; }
  // "Cafeneaua Ță" -> "cafeneaua-ta"
  function slugify(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  }
  function genPassword() {
    const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const a = new Uint32Array(12); crypto.getRandomValues(a);
    return Array.from(a, x => abc[x % abc.length]).join('');
  }
  function fmtDate(v) {
    const d = B.toDate(v && typeof v === 'object' && typeof v._seconds === 'number' ? v._seconds * 1000 : v && typeof v === 'object' && typeof v.seconds === 'number' ? v.seconds * 1000 : v);
    return d ? d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }
  function authErrorMsg(e) {
    switch (e && e.code) {
      case 'auth/invalid-email': return 'Adresa de email nu pare validă.';
      case 'auth/invalid-credential': case 'auth/invalid-login-credentials': case 'auth/wrong-password': case 'auth/user-not-found': return 'Email sau parolă greșită.';
      case 'auth/too-many-requests': return 'Prea multe încercări. Așteaptă puțin.';
      case 'auth/network-request-failed': return 'Nu există conexiune la internet.';
      default: console.error(e); return 'Eroare. Încearcă din nou.';
    }
  }

  // ---------- API ----------
  const API_ERRORS = {
    'slug-taken': 'Slugul e deja folosit de altă cafenea.',
    'slug-exists': 'Slugul e deja folosit de altă cafenea.',
    'invalid-slug': 'Slugul trebuie să aibă 3–40 de caractere: litere mici, cifre și cratime.',
    'invalid-name': 'Numele cafenelei trebuie să aibă 1–40 de caractere.',
    'invalid-plan': 'Planul ales nu e valid.',
    'invalid-status': 'Starea aleasă nu e validă.',
    'email-exists': 'Există deja un cont cu acest email.',
    'invalid-email': 'Emailul proprietarului nu pare valid.',
    'weak-password': 'Parola temporară e prea slabă (minimum 8 caractere).',
    'invalid-password': 'Parola temporară e prea slabă (minimum 8 caractere).',
    'invalid-body': 'Date incomplete.',
    'forbidden': 'Contul tău nu e în echipa Portafiltru.',
    'unauthorized': 'Sesiunea a expirat. Ieși și intră din nou.',
    'unauthenticated': 'Sesiunea a expirat. Ieși și intră din nou.',
    'not-found': 'Cafeneaua nu există.',
    'network': 'Nu există conexiune la internet sau API-ul nu răspunde.',
    'server': 'Eroare pe server.'
  };
  const FIELD_LABEL = { name: 'numele cafenelei', slug: 'slugul', plan: 'planul', status: 'starea', ownerName: 'numele proprietarului', ownerEmail: 'emailul proprietarului', ownerPassword: 'parola temporară' };
  function apiErrorMsg(e) {
    const c = (e && e.code) || 'unknown';
    if (c === 'invalid') return 'Valoare invalidă: ' + (FIELD_LABEL[e.field] || e.field || 'date') + '.';
    return API_ERRORS[c] || 'Eroare: ' + c;
  }
  // Every call goes through Boabe.api (apiBase + ID token); errors keep { code, field }.
  async function api(method, path, body) {
    try { return await B.api(path, body === undefined ? { method } : { method, body }); }
    catch (e) { throw Object.assign(new Error((e && e.code) || 'unknown'), { code: (e && e.code) || 'unknown', field: e && e.field }); }
  }

  // ---------- auth ----------
  auth.onAuthStateChanged(async user => {
    if (!user) { showScreen('login'); return; }
    showScreen('loading');
    let allowed = false;
    try { allowed = (await db.collection('platformAdmins').doc(user.uid).get()).exists; }
    catch (e) { if (e.code !== 'permission-denied') { console.error(e); } }
    if (!allowed) {
      await auth.signOut();
      loginError('Acces doar pentru echipa Portafiltru.');
      return;
    }
    $('top-email').textContent = user.email || '';
    showScreen('app');
    loadCafes();
  });
  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('login-email').value.trim(), password = $('login-password').value;
    if (!email || !password) return loginError('Introdu emailul și parola.');
    loginError('');
    const btn = $('btn-login');
    setBusy(btn, true, 'Se verifică…');
    try { await auth.signInWithEmailAndPassword(email, password); $('login-password').value = ''; }
    catch (ex) { loginError(authErrorMsg(ex)); }
    finally { setBusy(btn, false); }
  });

  // ---------- list ----------
  async function loadCafes() {
    const box = $('cafes-body');
    box.innerHTML = '<p class="note">Se încarcă…</p>';
    try {
      const data = await api('GET', '/api/admin/cafes');
      cafes = Array.isArray(data.cafes) ? data.cafes : [];
      listPartial = !!data.partial;
      render();
    } catch (e) { box.innerHTML = '<p class="note">Nu am putut încărca lista: ' + esc(apiErrorMsg(e)) + '</p>'; }
  }
  function render() {
    const q = ($('filter').value || '').trim().toLowerCase();
    const list = cafes
      .filter(c => !q || [c.name, c.slug, c.plan, PLANS[c.plan], STATUS[c.status], c.id].some(v => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ro'));
    const box = $('cafes-body');
    if (!cafes.length) { box.innerHTML = '<p class="note">Nicio cafenea încă. Apasă „Cafenea nouă”.</p>'; return; }
    const total = cafes.reduce((s, c) => s + (Number(c.cards) || 0), 0);
    const unknown = cafes.some(c => c.cards == null);
    let h = '<p class="note">' + list.length + ' din ' + cafes.length + ' cafenele · ' + total + (unknown ? '+' : '') + ' carduri în total' +
      (listPartial ? ' · lista poate fi incompletă' : '') + '</p>';
    h += '<div class="table-wrap"><table><thead><tr><th>Cafenea</th><th>Stare</th><th>Plan</th><th>Carduri</th><th>Creată</th><th>Acțiuni</th></tr></thead><tbody>';
    for (const c of list) {
      const paused = c.status === 'paused';
      h += '<tr><td><b>' + esc(c.name || '') + '</b><small>/j/' + esc(c.slug || '') + (c.city ? ' · ' + esc(c.city) : '') + '</small></td>' +
        '<td><span class="status ' + (paused ? 'paused' : 'active') + '">' + esc(STATUS[c.status] || c.status || '') + '</span></td>' +
        '<td><select class="input" data-action="plan" data-id="' + esc(c.id) + '" aria-label="Planul pentru ' + esc(c.name || '') + '">' +
          Object.keys(PLANS).map(p => '<option value="' + p + '"' + (p === c.plan ? ' selected' : '') + '>' + PLANS[p] + '</option>').join('') + '</select></td>' +
        '<td>' + (c.cards == null ? '–' : esc(Number(c.cards) || 0)) + '</td><td>' + esc(fmtDate(c.createdAt)) + '</td>' +
        '<td><div class="row-actions">' +
          '<button type="button" class="btn btn-line btn-small" data-action="toggle" data-id="' + esc(c.id) + '">' + (paused ? 'Reactivează' : 'Pune pe pauză') + '</button>' +
          '<button type="button" class="btn btn-line btn-small" data-action="links" data-id="' + esc(c.id) + '">Linkuri</button>' +
          '<button type="button" class="btn btn-line btn-small" data-action="reviews" data-id="' + esc(c.id) + '">Recenzii' + (c.rating && c.rating.count ? ' (' + esc(c.rating.count) + ')' : '') + '</button>' +
        '</div></td></tr>';
    }
    box.innerHTML = h + '</tbody></table></div>';
  }
  $('filter').addEventListener('input', render);

  async function patchCafe(id, body, btn) {
    if (btn) setBusy(btn, true, '…');
    try {
      await api('PATCH', '/api/admin/cafes/' + encodeURIComponent(id), body);
      const c = cafes.find(x => x.id === id);
      if (c) Object.assign(c, body);
      render();
      ok('Salvat.');
    } catch (e) { fail(apiErrorMsg(e)); render(); }
  }

  // ---------- create ----------
  function openNew() {
    $('new-form').hidden = false;
    $('create-result').hidden = true;
    slugTouched = false;
    for (const id of ['n-name', 'n-slug', 'n-owner-name', 'n-owner-email']) $(id).value = '';
    $('n-plan').value = 'start';
    $('n-owner-password').value = genPassword();
    $('n-name').focus();
  }
  $('n-name').addEventListener('input', () => { if (!slugTouched) $('n-slug').value = slugify($('n-name').value); });
  $('n-slug').addEventListener('input', () => { slugTouched = true; });
  $('n-slug').addEventListener('blur', () => { $('n-slug').value = slugify($('n-slug').value); });

  $('new-form').addEventListener('submit', async e => {
    e.preventDefault();
    const body = {
      name: $('n-name').value.trim(),
      slug: slugify($('n-slug').value),
      plan: $('n-plan').value,
      ownerName: $('n-owner-name').value.trim(),
      ownerEmail: $('n-owner-email').value.trim().toLowerCase(),
      ownerPassword: $('n-owner-password').value
    };
    $('n-slug').value = body.slug;
    if (!body.name || body.name.length > 40) return fail(API_ERRORS['invalid-name']);
    if (!/^[a-z0-9-]{3,40}$/.test(body.slug)) return fail(API_ERRORS['invalid-slug']);
    if (!PLANS[body.plan]) return fail(API_ERRORS['invalid-plan']);
    if (!body.ownerName) return fail('Scrie numele proprietarului.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.ownerEmail)) return fail(API_ERRORS['invalid-email']);
    if (body.ownerPassword.length < 8) return fail(API_ERRORS['weak-password']);
    const btn = $('btn-create');
    setBusy(btn, true, 'Se creează…');
    try {
      const res = await api('POST', '/api/admin/cafes', body);
      $('new-form').hidden = true;
      showLinks({ name: body.name, slug: res.slug || body.slug, joinPath: res.joinPath, ownerEmail: body.ownerEmail, ownerPassword: body.ownerPassword, ownerName: body.ownerName, cafeId: res.cafeId });
      loadCafes();
    } catch (ex) { fail(apiErrorMsg(ex)); }
    finally { setBusy(btn, false); }
  });

  // Links (and, right after creation, the owner's credentials) to send to the café.
  function showLinks(c) {
    const staffUrl = location.origin + '/staff/';
    const joinUrl = location.origin + (c.joinPath && c.joinPath.charAt(0) === '/' ? c.joinPath : '/j/' + c.slug);
    const lines = [
      'Bună' + (c.ownerName ? ', ' + c.ownerName.split(' ')[0] : '') + '!',
      '',
      '„' + c.name + '” e gata în Portafiltru.',
      '',
      'Aplicația de staff și consola cafenelei: ' + staffUrl
    ];
    if (c.ownerEmail) lines.push('Email: ' + c.ownerEmail);
    if (c.ownerPassword) lines.push('Parolă temporară: ' + c.ownerPassword + ' (o poți schimba cu „Am uitat parola”)');
    lines.push('', 'Linkul de aderare pentru clienți (îl găsești și ca QR, cu afiș de tipărit, în secțiunea „Link de aderare”): ' + joinUrl,
      '', 'Primii pași: Brand și program (culori, logo, recompensă), apoi Date cafenea (datele firmei pentru politica de confidențialitate).');
    const text = lines.join('\n');
    const r = $('create-result');
    r.innerHTML = (c.ownerPassword ? '<p><b>„' + esc(c.name) + '” a fost creată.</b>' + (c.cafeId ? ' ID: <code>' + esc(c.cafeId) + '</code>' : '') + '</p>' : '<p><b>' + esc(c.name) + '</b></p>') +
      '<p>Aplicația de staff: <code>' + esc(staffUrl) + '</code></p>' +
      '<p>Link de aderare: <code>' + esc(joinUrl) + '</code></p>' +
      (c.ownerPassword ? '<p>Proprietar: <code>' + esc(c.ownerEmail) + '</code> · parola temporară <code>' + esc(c.ownerPassword) + '</code></p>' : '') +
      '<label class="f">Mesaj pentru proprietar<textarea id="owner-message" readonly></textarea></label>' +
      '<div class="form-actions"><button type="button" class="btn btn-acc" data-action="copy-message">Copiază mesajul</button><button type="button" class="btn btn-line" data-action="close-result">Închide</button></div>';
    $('owner-message').value = text;
    r.hidden = false;
    r.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- reviews (moderation) ----------
  let rvCafe = null, rvList = [];
  function starsText(n) { n = Math.max(0, Math.min(5, Math.round(Number(n) || 0))); return '★'.repeat(n) + '☆'.repeat(5 - n); }
  async function openReviews(id) {
    const c = cafes.find(x => x.id === id);
    if (!c) return;
    rvCafe = c;
    const box = $('reviews-box');
    box.hidden = false;
    $('rv-title').textContent = 'Recenzii: ' + (c.name || '');
    $('rv-body').innerHTML = '<p class="note">Se încarcă…</p>';
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      const snap = await db.collection('cafes').doc(id).collection('reviews').orderBy('createdAt', 'desc').limit(300).get();
      rvList = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
      renderReviews();
    } catch (e) { console.error(e); $('rv-body').innerHTML = '<p class="note">Nu am putut încărca recenziile.</p>'; }
  }
  function renderReviews() {
    const body = $('rv-body');
    const visible = rvList.filter(r => !r.hidden);
    const avg = visible.length ? (visible.reduce((s, r) => s + (Number(r.stars) || 0), 0) / visible.length).toFixed(1).replace('.', ',') : '–';
    const reported = rvList.filter(r => Number(r.reportCount) > 0).length;
    let h = '<p class="note">' + rvList.length + ' recenzii · ' + (rvList.length - visible.length) + ' ascunse · ' + reported + ' raportate · media afișată ' + avg + '</p>';
    if (!rvList.length) { body.innerHTML = h + '<p class="note">Nicio recenzie.</p>'; return; }
    h += '<div class="rv-list">';
    for (const r of rvList) {
      const d = B.toDate(r.createdAt);
      h += '<div class="rv' + (r.hidden ? ' is-hidden' : '') + '"><div class="rv-top"><span class="stars" aria-label="' + esc(r.stars) + ' din 5">' + starsText(r.stars) + '</span><b>' + esc(r.name || 'Client') + '</b>' +
        '<small>' + esc(d ? d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', year: 'numeric' }) : '') + ' · uid ' + esc(r.uid || r.id) + '</small>' +
        (r.hidden ? '<span class="status paused">Ascunsă</span>' : '') +
        (Number(r.reportCount) > 0 ? '<span class="status reported">' + esc(Number(r.reportCount)) + (Number(r.reportCount) === 1 ? ' raportare' : ' raportări') + '</span>' : '') +
        '<button type="button" class="btn btn-line btn-small" data-action="hide-review" data-id="' + esc(r.id) + '">' + (r.hidden ? 'Reafișează' : 'Ascunde') + '</button></div>' +
        (r.text ? '<p>' + esc(r.text) + '</p>' : '<p class="muted">Fără text.</p>') +
        (r.reply && r.reply.text ? '<p class="rv-reply"><b>Răspunsul cafenelei:</b> ' + esc(r.reply.text) + '</p>' : '') + '</div>';
    }
    body.innerHTML = h + '</div>';
  }
  async function toggleReview(id, btn) {
    const r = rvList.find(x => x.id === id);
    if (!r || !rvCafe) return;
    const hidden = !r.hidden;
    if (hidden && !confirm('Ascunzi recenzia lui ' + (r.name || 'client') + '? Nu va mai apărea și nu va mai intra în medie.')) return;
    setBusy(btn, true, '…');
    try {
      const res = await api('POST', '/api/admin/reviews/hide', { cafeId: rvCafe.id, uid: r.uid || r.id, hidden });
      r.hidden = res && typeof res.hidden === 'boolean' ? res.hidden : hidden;
      if (res && res.rating) rvCafe.rating = res.rating;
      renderReviews();
      render();
      ok(r.hidden ? 'Recenzia a fost ascunsă.' : 'Recenzia e din nou vizibilă.');
    } catch (e) { setBusy(btn, false); fail(apiErrorMsg(e)); }
  }

  // ---------- events ----------
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-action]');
    if (!t || t.disabled || t.tagName === 'SELECT') return;
    const id = t.dataset.id;
    switch (t.dataset.action) {
      case 'logout': if (confirm('Ieși din consolă?')) await auth.signOut(); return;
      case 'reload': return loadCafes();
      case 'new-cafe': return openNew();
      case 'cancel-new': $('new-form').hidden = true; return;
      case 'gen-password': $('n-owner-password').value = genPassword(); return;
      case 'close-result': $('create-result').hidden = true; return;
      case 'copy-message': {
        const ta = $('owner-message');
        try { await navigator.clipboard.writeText(ta.value); ok('Mesajul a fost copiat.'); }
        catch (_) { ta.select(); try { document.execCommand('copy'); ok('Mesajul a fost copiat.'); } catch (__) { fail('Copiază mesajul manual.'); } }
        return;
      }
      case 'toggle': {
        const c = cafes.find(x => x.id === id);
        if (!c) return;
        const pause = c.status !== 'paused';
        if (!confirm(pause ? 'Pui pe pauză ' + c.name + '? Nu va mai putea da ștampile și nu va mai primi clienți noi.' : 'Reactivezi ' + c.name + '?')) return;
        return patchCafe(id, { status: pause ? 'paused' : 'active' }, t);
      }
      case 'reviews': return openReviews(id);
      case 'close-reviews': $('reviews-box').hidden = true; rvCafe = null; return;
      case 'hide-review': return toggleReview(id, t);
      case 'links': {
        const c = cafes.find(x => x.id === id);
        if (c) showLinks({ name: c.name, slug: c.slug });
        return;
      }
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.action === 'plan') {
      const c = cafes.find(x => x.id === t.dataset.id);
      if (!c || c.plan === t.value) return;
      if (!confirm('Schimbi planul pentru ' + c.name + ' în ' + PLANS[t.value] + '?')) { t.value = c.plan; return; }
      patchCafe(c.id, { plan: t.value });
    }
  });
})();
