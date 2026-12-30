// Portafiltru Casă: "Rezervări" and "Recenzii" tabs. Uses window.BoabeStaff from staff.js.
// Contract: ARCHITECTURE.md, "Rezervări și închirierea localului" and "Recenzii".
(function () {
  'use strict';
  const S = window.BoabeStaff;
  if (!S) return;
  const { B, auth, FieldValue, state, $, el, esc } = S;

  function todayIso() { return S.isoDay(new Date()); }
  function longDay(iso) {
    const d = B.parseDay(iso);
    if (!d) return iso || '';
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString('ro-RO', { weekday: 'short', day: 'numeric', month: 'long', year: sameYear ? undefined : 'numeric' });
  }
  function endTime(start, hours) {
    const m = /^(\d{2}):(\d{2})$/.exec(start || '');
    if (!m) return '';
    const t = (+m[1] * 60 + +m[2] + (Number(hours) || 0) * 60) % (24 * 60);
    return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }
  function when(v) {
    const d = B.toDate(v);
    if (!d) return '';
    return S.agoText(d) + ', ' + d.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  }
  function filterBar(box, options, current, onPick) {
    box.innerHTML = '';
    for (const [key, label, n] of options) {
      const b = el('button', 'filter', label);
      b.type = 'button';
      if (n != null) b.appendChild(el('span', 'filter-n', String(n)));
      b.setAttribute('aria-pressed', key === current ? 'true' : 'false');
      b.addEventListener('click', () => onPick(key));
      box.appendChild(b);
    }
  }

  // ===================== REZERVĂRI =====================
  const BK_STATUS = { pending: 'În așteptare', confirmed: 'Confirmată', declined: 'Refuzată', cancelled: 'Anulată de client' };
  const BK_FILTERS = [['pending', 'În așteptare'], ['upcoming', 'Viitoare'], ['past', 'Trecute'], ['all', 'Toate']];
  const bk = { unsub: null, list: [], loaded: false, error: null, filter: 'pending', open: new Set(), busy: new Set() };

  function bookingsRef() { return S.cafeRef().collection('bookings'); }
  function bkStart() {
    bkStop();
    bk.loaded = false; bk.error = null; bk.list = [];
    bk.unsub = bookingsRef().orderBy('createdAt', 'desc').limit(300).onSnapshot(snap => {
      bk.list = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
      bk.loaded = true; bk.error = null;
      const pending = bk.list.filter(b => b.status === 'pending' && (b.date || '') >= todayIso()).length;
      S.setBadge('bookings', pending);
      if (state.tab === 'bookings') bkRender();
    }, e => {
      console.error(e);
      bk.error = e; bk.loaded = true;
      if (state.tab === 'bookings') bkRender();
    });
  }
  function bkStop() { if (bk.unsub) { try { bk.unsub(); } catch (_) {} } bk.unsub = null; S.setBadge('bookings', 0); }

  function bkFiltered(key) {
    const today = todayIso();
    const byDate = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
    switch (key) {
      case 'pending': return bk.list.filter(b => b.status === 'pending').sort(byDate);
      case 'upcoming': return bk.list.filter(b => b.status === 'confirmed' && (b.date || '') >= today).sort(byDate);
      case 'past': return bk.list.filter(b => (b.date || '') < today).sort((a, b) => byDate(b, a));
      default: return bk.list.slice();
    }
  }
  function bkRender() {
    const manage = S.canManage();
    $('bk-note').textContent = manage
      ? 'Cereri de rezervare și de închiriere a localului, trimise de clienți din pagina cafenelei. Clientul primește notificare când confirmi sau refuzi.'
      : 'Cererile de rezervare ale clienților. Doar proprietarul sau managerul le poate confirma sau refuza.';
    // First view: with nothing pending, start on upcoming (or all).
    if (bk.loaded && !bk.autoPicked) {
      bk.autoPicked = true;
      if (bk.filter === 'pending' && !bkFiltered('pending').length) bk.filter = bkFiltered('upcoming').length ? 'upcoming' : 'all';
    }
    filterBar($('bk-filters'), BK_FILTERS.map(([k, l]) => [k, l, bkFiltered(k).length]), bk.filter, k => { bk.filter = k; bkRender(); });
    const box = $('bk-list');
    if (!bk.loaded) { box.innerHTML = '<p class="note">Se încarcă…</p>'; return; }
    if (bk.error) { box.innerHTML = ''; box.appendChild(el('p', 'note', S.fsErrorMsg(bk.error, 'Nu pot încărca rezervările.'))); return; }
    const rows = bkFiltered(bk.filter);
    box.innerHTML = '';
    if (!rows.length) {
      const empty = { pending: 'Nicio cerere în așteptare.', upcoming: 'Nicio rezervare confirmată pentru zilele următoare.', past: 'Nicio rezervare trecută.', all: 'Nicio rezervare încă. Clienții pot trimite cereri din secțiunea Rezervări a paginii voastre (o adaugi din tabul Pagina).' };
      box.appendChild(el('div', 'empty-box', empty[bk.filter]));
      return;
    }
    const wrap = el('div', 'bk-list');
    for (const b of rows) wrap.appendChild(bkCard(b, manage));
    box.appendChild(wrap);
  }
  function bkCard(b, manage) {
    const today = todayIso();
    const past = (b.date || '') < today;
    const card = el('article', 'bk-card st-' + (b.status || 'pending') + (past ? ' past' : ''));
    const head = el('div', 'bk-head');
    head.append(el('span', 'st-chip st-' + (b.status || 'pending'), BK_STATUS[b.status] || b.status || ''));
    if (b.type) head.append(el('span', 'bk-type', b.type));
    if (past && b.status === 'pending') head.append(el('span', 'st-chip st-late', 'Data a trecut'));
    card.appendChild(head);
    const end = endTime(b.start, b.hours);
    card.appendChild(el('h3', 'bk-when', longDay(b.date) + (b.start ? ', ' + b.start + (end ? '–' + end : '') : '')));
    const facts = [S.plural(Number(b.guests) || 0, 'o persoană', 'persoane'), b.hours ? S.plural(Number(b.hours), 'o oră', 'ore') : ''].filter(Boolean).join(' · ');
    card.appendChild(el('p', 'bk-facts', facts));
    const who = el('p', 'bk-who');
    who.appendChild(el('b', null, b.name || 'Client'));
    if (b.phone) { who.append(' · '); const a = el('a', null, b.phone); a.href = 'tel:' + String(b.phone).replace(/[^0-9+]/g, ''); who.appendChild(a); }
    if (b.email) { who.append(' · '); const a = el('a', null, b.email); a.href = 'mailto:' + b.email; who.appendChild(a); }
    card.appendChild(who);
    if (b.details) card.appendChild(el('p', 'bk-details', b.details));
    card.appendChild(el('p', 'bk-meta', 'Trimisă ' + when(b.createdAt) + (b.decidedBy && b.updatedAt && b.status !== 'pending' ? ' · decizie ' + when(b.updatedAt) : '')));
    if (b.reply) {
      const r = el('div', 'bk-reply');
      r.append(el('span', 'f-label', 'Mesajul vostru'), el('p', null, b.reply));
      card.appendChild(r);
    }
    if (!manage || b.status === 'cancelled') return card;
    const formOpen = b.status === 'pending' || bk.open.has(b.id);
    if (!formOpen) {
      const again = el('button', 'btn btn-line btn-sm', 'Schimbă decizia');
      again.type = 'button';
      again.addEventListener('click', () => { bk.open.add(b.id); bkRender(); });
      const acts = el('div', 'bk-actions'); acts.appendChild(again);
      card.appendChild(acts);
      return card;
    }
    const form = el('div', 'bk-form');
    let msg = b.reply || '';
    form.appendChild(S.textField({ label: 'Mesaj pentru client', hint: 'opțional', rows: 2, max: 500, value: msg,
      placeholder: 'Ex: Vă așteptăm! Avem nevoie de un avans de 100 lei.', onInput: v => { msg = v; } }));
    const acts = el('div', 'bk-actions');
    const yes = el('button', 'btn btn-acc', 'Confirmă');
    const no = el('button', 'btn btn-line', 'Refuză');
    yes.type = no.type = 'button';
    yes.addEventListener('click', () => bkDecide(b, 'confirmed', msg, [yes, no]));
    no.addEventListener('click', () => bkDecide(b, 'declined', msg, [yes, no]));
    acts.append(yes, no);
    if (b.status !== 'pending') {
      const cancel = el('button', 'btn-link', 'Renunță');
      cancel.type = 'button';
      cancel.addEventListener('click', () => { bk.open.delete(b.id); bkRender(); });
      acts.appendChild(cancel);
    }
    form.appendChild(acts);
    card.appendChild(form);
    return card;
  }
  async function bkDecide(b, status, reply, btns) {
    if (bk.busy.has(b.id)) return;
    reply = String(reply || '').trim().slice(0, 500);
    if (status === 'declined' && !confirm('Refuzi cererea lui ' + (b.name || 'client') + '? Clientul primește o notificare.')) return;
    bk.busy.add(b.id);
    btns.forEach(x => { x.disabled = true; });
    try {
      await bookingsRef().doc(b.id).update({ status, reply, decidedBy: auth.currentUser.uid, updatedAt: FieldValue.serverTimestamp() });
    } catch (e) {
      bk.busy.delete(b.id);
      btns.forEach(x => { x.disabled = false; });
      return S.fail(S.fsErrorMsg(e, 'Nu am putut salva decizia. Încearcă din nou.'));
    }
    bk.busy.delete(b.id);
    bk.open.delete(b.id);
    let notified = true;
    try { await S.api('POST', '/api/notify', { type: 'booking', bookingId: b.id }); }
    catch (e) { notified = false; console.warn('booking notify failed', e && e.code); }
    S.ok((status === 'confirmed' ? 'Rezervarea a fost confirmată.' : 'Cererea a fost refuzată.') +
      (notified ? ' Clientul a fost anunțat.' : ' Clientul vede decizia în aplicație.'));
    bkRender();
  }

  S.register('bookings', {
    start: bkStart,
    open: bkRender,
    teardown: () => { bkStop(); bk.list = []; bk.loaded = false; bk.open.clear(); bk.filter = 'pending'; bk.autoPicked = false; }
  });

  // ===================== RECENZII =====================
  const RV_FILTERS = [['all', 'Toate'], ['open', 'Fără răspuns'], ['replied', 'Cu răspuns']];
  const rv = { list: null, loading: false, error: null, filter: 'all', editing: new Set(), busy: new Set(), drafts: {} };

  function reviewsRef() { return S.cafeRef().collection('reviews'); }
  function starsHtml(n) {
    n = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    return '<span class="stars" role="img" aria-label="' + n + ' din 5 stele">' + '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i></span>';
  }
  async function rvLoad() {
    rv.loading = true; rv.error = null;
    rvRender();
    try {
      const snap = await reviewsRef().orderBy('createdAt', 'desc').limit(300).get();
      rv.list = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    } catch (e) { rv.error = e; console.error(e); }
    rv.loading = false;
    if (state.tab === 'reviews') rvRender();
  }
  function rvFiltered(key) {
    const list = rv.list || [];
    if (key === 'open') return list.filter(r => !r.hidden && !(r.reply && r.reply.text));
    if (key === 'replied') return list.filter(r => r.reply && r.reply.text);
    if (key === 'hidden') return list.filter(r => r.hidden);
    return list;
  }
  function rvSummary() {
    const box = $('rv-summary');
    box.innerHTML = '';
    const visible = (rv.list || []).filter(r => !r.hidden);
    const rating = (state.cafe && state.cafe.rating) || null;
    const count = rating && Number.isFinite(rating.count) ? rating.count : visible.length;
    const avg = rating && Number.isFinite(rating.avg) ? rating.avg
      : visible.length ? Math.round(visible.reduce((s, r) => s + (Number(r.stars) || 0), 0) / visible.length * 10) / 10 : 0;
    const card = el('div', 'rv-sum');
    const big = el('div', 'rv-big');
    big.innerHTML = '<b>' + (count ? String(avg).replace('.', ',') : '–') + '</b>' + starsHtml(avg) + '<span>' + esc(count ? S.plural(count, 'o recenzie', 'recenzii') : 'Nicio recenzie încă') + '</span>';
    const dist = el('div', 'rv-dist');
    for (let s = 5; s >= 1; s--) {
      const n = visible.filter(r => Math.round(r.stars) === s).length;
      const pct = visible.length ? Math.round(n / visible.length * 100) : 0;
      const row = el('div', 'rv-row');
      row.innerHTML = '<span>' + s + ' ★</span><span class="rv-bar"><i style="width:' + pct + '%"></i></span><span>' + n + '</span>';
      dist.appendChild(row);
    }
    const open = rvFiltered('open').length;
    const side = el('p', 'note rv-hint', open ? S.plural(open, 'O recenzie așteaptă', 'recenzii așteaptă') + ' răspunsul vostru. Un răspuns scurt și politicos contează mult pentru cine citește.' : 'Ați răspuns la toate recenziile.');
    card.append(big, dist);
    box.append(card, side);
  }
  function rvRender() {
    const box = $('rv-list');
    if (rv.loading && !rv.list) { $('rv-summary').innerHTML = ''; $('rv-filters').innerHTML = ''; box.innerHTML = '<p class="note">Se încarcă…</p>'; return; }
    if (rv.error) { box.innerHTML = ''; box.appendChild(el('p', 'note', S.fsErrorMsg(rv.error, 'Nu pot încărca recenziile.'))); return; }
    rvSummary();
    const opts = RV_FILTERS.map(([k, l]) => [k, l, rvFiltered(k).length]);
    if (rvFiltered('hidden').length) opts.push(['hidden', 'Ascunse', rvFiltered('hidden').length]);
    filterBar($('rv-filters'), opts, rv.filter, k => { rv.filter = k; rvRender(); });
    const rows = rvFiltered(rv.filter);
    box.innerHTML = '';
    if (!rows.length) {
      box.appendChild(el('div', 'empty-box', !(rv.list || []).length
        ? 'Nicio recenzie încă. Clienții care au primit cel puțin o ștampilă pot lăsa o recenzie din aplicația Portafiltru.'
        : 'Nicio recenzie aici.'));
      return;
    }
    const wrap = el('div', 'rv-list');
    for (const r of rows) wrap.appendChild(rvCard(r));
    box.appendChild(wrap);
  }
  function rvCard(r) {
    const card = el('article', 'rv-card' + (r.hidden ? ' hidden-rv' : ''));
    const head = el('div', 'rv-head');
    const name = el('b', null, r.name || 'Client');
    const date = B.toDate(r.createdAt);
    const edited = B.toDate(r.updatedAt) && date && B.toDate(r.updatedAt) - date > 60000;
    head.innerHTML = starsHtml(r.stars);
    head.append(name, el('span', 'rv-date', (date ? date.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' }) : '') + (edited ? ' · modificată' : '')));
    if (r.hidden) head.append(el('span', 'st-chip st-declined', 'Ascunsă de Portafiltru'));
    card.appendChild(head);
    if (r.text) card.appendChild(el('p', 'rv-text', r.text));
    else card.appendChild(el('p', 'rv-text muted', 'Fără text, doar stele.'));
    const has = r.reply && r.reply.text;
    const editing = rv.editing.has(r.id);
    if (has && !editing) {
      const rep = el('div', 'rv-reply');
      const at = B.toDate(r.reply.at);
      rep.append(el('span', 'f-label', 'Răspunsul cafenelei' + (at ? ' · ' + at.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }) : '')), el('p', null, r.reply.text));
      const acts = el('div', 'rv-actions');
      const edit = el('button', 'btn btn-line btn-sm', 'Editează'); edit.type = 'button';
      const del = el('button', 'btn btn-line btn-sm', 'Șterge răspunsul'); del.type = 'button';
      edit.addEventListener('click', () => { rv.editing.add(r.id); rv.drafts[r.id] = r.reply.text; rvRender(); focusReply(r.id); });
      del.addEventListener('click', () => { if (confirm('Ștergi răspunsul la recenzia lui ' + (r.name || 'client') + '?')) rvSend(r, '', [edit, del]); });
      acts.append(edit, del);
      rep.appendChild(acts);
      card.appendChild(rep);
      return card;
    }
    if (!editing) {
      const acts = el('div', 'rv-actions');
      const btn = el('button', 'btn btn-line btn-sm', 'Răspunde'); btn.type = 'button';
      btn.addEventListener('click', () => { rv.editing.add(r.id); rv.drafts[r.id] = rv.drafts[r.id] || ''; rvRender(); focusReply(r.id); });
      acts.appendChild(btn);
      card.appendChild(acts);
      return card;
    }
    const form = el('div', 'rv-form');
    form.dataset.id = r.id;
    form.appendChild(S.textField({ label: 'Răspunsul cafenelei', rows: 3, max: 600, value: rv.drafts[r.id] || '',
      placeholder: 'Mulțumim, ' + String(r.name || '').split(' ')[0] + '! Ne bucurăm că…', onInput: v => { rv.drafts[r.id] = v; } }));
    const acts = el('div', 'rv-actions');
    const send = el('button', 'btn btn-acc btn-sm', has ? 'Salvează răspunsul' : 'Trimite răspunsul'); send.type = 'button';
    const cancel = el('button', 'btn btn-line btn-sm', 'Renunță'); cancel.type = 'button';
    send.addEventListener('click', () => {
      const text = String(rv.drafts[r.id] || '').trim();
      if (!text) return S.fail('Scrie răspunsul înainte să-l trimiți.');
      rvSend(r, text, [send, cancel]);
    });
    cancel.addEventListener('click', () => { rv.editing.delete(r.id); delete rv.drafts[r.id]; rvRender(); });
    acts.append(send, cancel);
    form.appendChild(acts);
    card.appendChild(form);
    return card;
  }
  function focusReply(id) {
    const t = document.querySelector('.rv-form[data-id="' + CSS.escape(id) + '"] textarea');
    if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }
  async function rvSend(r, text, btns) {
    if (rv.busy.has(r.id)) return;
    rv.busy.add(r.id);
    btns.forEach(b => { b.disabled = true; });
    try {
      await S.api('POST', '/api/reviews/reply', { uid: r.uid || r.id, text: text.slice(0, 600) });
      r.reply = text ? { text, at: new Date(), by: auth.currentUser.uid } : null;
      rv.editing.delete(r.id);
      delete rv.drafts[r.id];
      S.ok(text ? 'Răspunsul a fost publicat.' : 'Răspunsul a fost șters.');
      rvRender();
      // Refresh this review from the server (timestamps written by the Worker).
      reviewsRef().doc(r.id).get().then(s => {
        if (!s.exists || !rv.list) return;
        const i = rv.list.findIndex(x => x.id === r.id);
        if (i >= 0) { rv.list[i] = Object.assign({ id: s.id }, s.data()); if (state.tab === 'reviews' && !rv.editing.has(r.id)) rvRender(); }
      }).catch(() => {});
    } catch (e) {
      btns.forEach(b => { b.disabled = false; });
      S.fail(S.apiErrorMsg(e));
    } finally { rv.busy.delete(r.id); }
  }
  $('rv-reload').addEventListener('click', rvLoad);

  S.register('reviews', {
    open() { if (!rv.list) rvLoad(); else rvRender(); },
    dirty() { return Object.values(rv.drafts).some(v => String(v || '').trim()); },
    discard() { rv.editing.clear(); rv.drafts = {}; },
    onCafe(cafe, prev) {
      if (state.tab === 'reviews' && rv.list && JSON.stringify((prev && prev.rating) || null) !== JSON.stringify(cafe.rating || null)) rvSummary();
    },
    teardown() { rv.list = null; rv.error = null; rv.editing.clear(); rv.drafts = {}; rv.filter = 'all'; }
  });
})();
