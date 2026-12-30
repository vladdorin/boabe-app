// Portafiltru demo showcase: the REAL apps in two iframes (same origin), signed in automatically.
// Portafiltru Casă (/staff/) as the Cafeneaua Demo owner on the left, the customer app (/) as Maria on a phone
// on the right. The demo shim keeps data in localStorage, so every change shows up live in the other frame.
(function () {
  'use strict';
  const A = window.VITRINA_ACCOUNTS || {};
  const DB_KEY = 'boabe-demo-db-v2';
  const $ = id => document.getElementById(id);
  const PHONE_W = 390, PHONE_H = 844;
  let consoleFrame, phoneFrame;

  // ---------- sign in both apps (the shim reads these keys) ----------
  function signIn() {
    try {
      if (A.staff) localStorage.setItem('boabe-demo-auth:staff', A.staff);
      if (A.client) localStorage.setItem('boabe-demo-auth:client', A.client);
    } catch (_) {}
  }
  function resetData() {
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('boabe-demo-')) drop.push(k); }
      drop.forEach(k => localStorage.removeItem(k));
    } catch (_) {}
  }

  // ---------- frames ----------
  function makeFrames() {
    signIn();
    consoleFrame = document.createElement('iframe');
    consoleFrame.title = 'Portafiltru Casă, consola cafenelei';
    consoleFrame.src = '/staff/?embed=1';
    $('host-console').appendChild(consoleFrame);
    phoneFrame = document.createElement('iframe');
    phoneFrame.title = 'Aplicația clientului pe telefon';
    phoneFrame.src = '/?embed=1&cafe=' + encodeURIComponent(A.cafeId || 'cafeDemo01');
    phoneFrame.width = PHONE_W; phoneFrame.height = PHONE_H;
    $('host-phone').appendChild(phoneFrame);
    fit();
  }
  // The phone renders at a real phone size (390 x 844) and is scaled to the available height.
  function fit() {
    const stage = document.querySelector('.stage');
    const avail = stage.clientHeight - 18 - 20 - 30 - 46 - 24;   // paddings, label, buttons, bezel
    const s = Math.max(.55, Math.min(1, avail / PHONE_H));
    const screen = $('host-phone');
    screen.style.width = Math.round(PHONE_W * s) + 'px';
    screen.style.height = Math.round(PHONE_H * s) + 'px';
    screen.style.borderRadius = Math.round(40 * s) + 'px';
    if (phoneFrame) phoneFrame.style.transform = 'scale(' + s + ')';
    document.documentElement.style.setProperty('--phone-w', (Math.round(PHONE_W * s) + 24) + 'px');
  }
  window.addEventListener('resize', fit);

  // ---------- driving the apps ----------
  const win = f => { try { return f && f.contentWindow && f.contentWindow.document ? f.contentWindow : null; } catch (_) { return null; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 6000)) { try { const v = fn(); if (v) return v; } catch (_) {} await sleep(120); } return null; }
  function phoneGo(hash) {
    const w = win(phoneFrame); if (!w) return;
    if (w.location.hash === hash) { w.dispatchEvent(new HashChangeEvent('hashchange')); }
    else w.location.hash = hash;
    w.scrollTo(0, 0);
  }
  async function phoneScrollTo(sectionType) {
    const w = win(phoneFrame); if (!w) return;
    const el = await until(() => w.document.querySelector('.bp-sec-' + sectionType), 3000);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function consoleTab(tab) {
    const w = win(consoleFrame); if (!w) return null;
    const b = await until(() => { const x = w.document.querySelector('#tabs [data-tab="' + tab + '"]'); return x && !x.hidden ? x : null; }, 8000);
    if (b) { b.click(); w.scrollTo(0, 0); }
    return b;
  }
  async function findCustomer(code) {
    if (!await consoleTab('casa')) return;
    const w = win(consoleFrame);
    const q = await until(() => w.document.getElementById('search-q'), 4000);
    const form = w.document.getElementById('search-form');
    if (!q || !form) return;
    q.value = code; q.dispatchEvent(new w.Event('input', { bubbles: true }));
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    const plus = await until(() => w.document.querySelector('[data-action="stamp"][data-n="1"]'), 5000);
    if (!w.document.getElementById('vitrina-css')) {
      const st = w.document.createElement('style'); st.id = 'vitrina-css';
      st.textContent = '@keyframes vitrinaPulse{50%{box-shadow:0 0 0 4px rgba(255,90,54,.9),0 0 0 14px rgba(255,90,54,.12)}}.vitrina-hint{box-shadow:0 0 0 4px rgba(255,90,54,.9),0 0 0 8px rgba(255,90,54,.25)!important;animation:vitrinaPulse 1.2s ease-in-out 4}';
      w.document.head.appendChild(st);
    }
    if (plus) { plus.scrollIntoView({ block: 'center', behavior: 'smooth' }); plus.classList.add('vitrina-hint'); flash('Apasă „+1 ștampilă” în consolă și urmărește telefonul.'); }
  }
  function flash(msg) {
    const f = $('flash'); f.textContent = msg; f.hidden = false;
    clearTimeout(flash.t); flash.t = setTimeout(() => { f.hidden = true; }, 3800);
  }

  // ---------- guided tour ----------
  const STEPS = [
    { title: 'Cardul clientului', focus: 'phone', phone: '#/card/cafeDemo01',
      body: '<p><span class="where">Telefon</span>Așa arată cardul Mariei la Cafeneaua Demo: <mark>ștampilele, recompensa și ofertele active</mark>, în culorile cafenelei.</p><p>Clientul își face cont o singură dată și are <b>un singur cod QR</b> pentru toate cafenelele Portafiltru.</p>',
      actions: [['Arată codul QR', () => { const w = win(phoneFrame); const b = w && w.document.querySelector('[data-act="qr-open"]'); if (b) b.click(); else phoneGo('#/'); }]] },
    { title: 'Dă o ștampilă', focus: 'console', phone: '#/card/cafeDemo01', tab: 'casa',
      body: '<ol><li>În consolă, tabul <b>Casă</b>.</li><li>Caută codul Mariei: <b>PF-104512</b> (sau scanează QR-ul).</li><li>Apasă <mark>+1 ștampilă</mark> și urmărește telefonul: ștampila apare pe loc.</li></ol>',
      actions: [['Caută-o pe Maria pentru mine', () => findCustomer('PF-104512')]] },
    { title: 'Schimbă cardul', focus: 'console', phone: '#/card/cafeDemo01', tab: 'brand',
      body: '<p>În tabul <b>Card</b> alegi <mark>așezarea, culorile, modelul, fontul și forma ștampilelor</mark> (câte 10 variante la fiecare), cu previzualizare.</p><p>Apasă <b>Salvează</b>: cardul de pe telefon se schimbă imediat.</p>' },
    { title: 'Pagina cafenelei', focus: 'both', phone: '#/cafe/cafeDemo01', tab: 'page',
      body: '<p>Tabul <b>Pagina</b>: alegi unul din <mark>10 șabloane</mark>, apoi schimbi tema, fontul, coperta și secțiunile (poveste, galerie, program, linkuri sociale…).</p><p>Salvează și uită-te pe telefon: <b>pagina publică</b> a cafenelei s-a actualizat.</p>' },
    { title: 'Meniu, recenzii, rezervări', focus: 'both', phone: '#/cafe/cafeDemo01', tab: 'menu',
      body: '<p><b>Meniu</b> cu poze, prețuri și etichete. <b>Recenzii</b> cu stele, la care cafeneaua răspunde. <b>Rezervări</b> și închirierea localului, confirmate din consolă.</p><p>Pe telefon, Maria poate <mark>lăsa o recenzie</mark> și <mark>face o rezervare</mark> chiar acum.</p>',
      actions: [['Meniu', () => { consoleTab('menu'); phoneGo('#/cafe/cafeDemo01'); setTimeout(() => phoneScrollTo('menu'), 500); }], ['Recenzii', () => { consoleTab('reviews'); setTimeout(() => phoneScrollTo('reviews'), 300); }], ['Rezervări', () => { consoleTab('bookings'); setTimeout(() => phoneScrollTo('booking'), 300); }]] },
    { title: 'Oferte automate și statistici', focus: 'console', phone: '#/card/cafeDemo01', tab: 'offers',
      body: '<p><b>Oferte</b>: „Revino după pauză” pleacă singură clienților care nu au mai venit, plus <mark>bun venit și campanii</mark> cu notificare pe telefon.</p><p><b>Statistici</b>: vizite, clienți activi și recompense, zi de zi.</p>',
      actions: [['Oferte', () => consoleTab('offers')], ['Statistici', () => consoleTab('stats')], ['Clienți', () => consoleTab('clients')]] }
  ];
  let step = 0;
  function showStep(i, drive) {
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[step];
    $('tour-count').textContent = 'Pasul ' + (step + 1) + ' din ' + STEPS.length;
    $('tour-pill-n').textContent = (step + 1) + '/' + STEPS.length;
    $('tour-title').textContent = s.title;
    $('tour-body').innerHTML = s.body;
    $('tour-dots').innerHTML = STEPS.map((_, k) => '<i class="' + (k <= step ? 'on' : '') + '"></i>').join('');
    const doEl = $('tour-do'); doEl.innerHTML = '';
    for (const [label, fn] of s.actions || []) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = () => { try { fn(); } catch (e) { console.warn(e); } }; doEl.appendChild(b); }
    $('tour-prev').disabled = step === 0;
    $('tour-next').textContent = step === STEPS.length - 1 ? 'Gata' : 'Înainte';
    $('pane-console').classList.toggle('focus', s.focus === 'console' || s.focus === 'both');
    $('pane-phone').classList.toggle('focus', s.focus === 'phone' || s.focus === 'both');
    if (drive !== false) {
      if (s.phone) phoneGo(s.phone);
      if (s.tab) consoleTab(s.tab);
    }
    try { sessionStorage.setItem('vitrina-step', String(step)); } catch (_) {}
  }
  function openTour() { $('tour').hidden = false; $('tour-pill').hidden = true; showStep(step); }
  function closeTour() {
    $('tour').hidden = true; $('tour-pill').hidden = false;
    $('pane-console').classList.remove('focus'); $('pane-phone').classList.remove('focus');
    try { sessionStorage.setItem('vitrina-tour', 'off'); } catch (_) {}
  }
  $('tour-next').onclick = () => { if (step === STEPS.length - 1) { closeTour(); flash('Gata! Acum încearcă singur: totul se poate modifica.'); } else showStep(step + 1); };
  $('tour-prev').onclick = () => showStep(step - 1);
  $('tour-close').onclick = closeTour;
  $('tour-open').onclick = () => { try { sessionStorage.removeItem('vitrina-tour'); } catch (_) {} if ($('tour').hidden) openTour(); else showStep(0); };
  $('tour-pill').onclick = openTour;
  document.addEventListener('keydown', e => {
    if ($('tour').hidden || e.target.closest && e.target.closest('input,textarea,select')) return;
    if (e.key === 'ArrowRight') $('tour-next').click();
    if (e.key === 'ArrowLeft' && step > 0) showStep(step - 1);
    if (e.key === 'Escape') closeTour();
  });

  // ---------- header ----------
  $('reset').onclick = () => {
    if (!confirm('Ștergi toate modificările și revii la datele demo inițiale?')) return;
    resetData();
    try { sessionStorage.removeItem('vitrina-step'); } catch (_) {}
    location.reload();
  };
  const appsBtn = $('apps-btn'), appsMenu = $('apps-menu');
  appsBtn.onclick = e => { e.stopPropagation(); appsMenu.hidden = !appsMenu.hidden; appsBtn.setAttribute('aria-expanded', String(!appsMenu.hidden)); };
  document.addEventListener('click', e => { if (!appsMenu.hidden && !appsMenu.contains(e.target)) { appsMenu.hidden = true; appsBtn.setAttribute('aria-expanded', 'false'); } });
  for (const b of document.querySelectorAll('[data-phone]')) b.onclick = () => phoneGo(b.dataset.phone);

  // ---------- start ----------
  makeFrames();
  try { step = +(sessionStorage.getItem('vitrina-step') || 0) || 0; } catch (_) {}
  let tourOff = false; try { tourOff = sessionStorage.getItem('vitrina-tour') === 'off'; } catch (_) {}
  if (tourOff) { $('tour').hidden = true; $('tour-pill').hidden = false; $('tour-pill-n').textContent = (step + 1) + '/' + STEPS.length; }
  else showStep(step, false);
  // Once both apps are up, drive them to the current step (first visit: the card on the phone, Casă in the console).
  (async () => {
    await until(() => { const w = win(consoleFrame); return w && w.document.querySelector('#tabs [data-tab="casa"]:not([hidden])'); }, 12000);
    await sleep(800);   // the staff app picks its start tab right after sign-in
    if (!tourOff && step) { const s = STEPS[step]; if (s.tab) consoleTab(s.tab); if (s.phone) phoneGo(s.phone); }
  })();
  // The app's in-app offer pop-up covers the card: let it show for a few seconds, then close it.
  let popSince = 0;
  setInterval(() => {
    const w = win(phoneFrame); const pop = w && w.document.getElementById('notif-pop');
    if (!pop || !pop.classList.contains('on')) { popSince = 0; return; }
    if (!popSince) popSince = Date.now();
    else if (Date.now() - popSince > 4500) { const x = pop.querySelector('[data-act="pop-close"]'); if (x) x.click(); popSince = 0; }
  }, 500);
  window.VITRINA = { consoleFrame: () => consoleFrame, phoneFrame: () => phoneFrame, showStep, consoleTab, phoneGo, findCustomer };
})();
