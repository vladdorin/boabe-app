// Portafiltru Casă: "Meniu" tab (cafes/{cafeId}/site/menu). Uses window.BoabeStaff from staff.js.
// Contract: ARCHITECTURE.md, "Meniul".
(function () {
  'use strict';
  const S = window.BoabeStaff;
  if (!S) return;
  const { B, auth, FieldValue, state, $, el } = S;

  const LIM = { currency: 8, categories: 30, catName: 40, items: 60, name: 60, desc: 200, price: 20, tags: 4 };
  const TAG_LABEL = { nou: 'Nou', popular: 'Popular', vegan: 'Vegan', 'fara-lactoza': 'Fără lactoză', 'fara-gluten': 'Fără gluten', picant: 'Picant' };
  const EXAMPLE = [
    { name: 'Cafea', items: [['Espresso', 'Dublu, din boabe prăjite local', '10'], ['Cappuccino', '', '14 / 17'], ['Flat white', '', '16']] },
    { name: 'Răcoritoare', items: [['Limonadă', 'Cu mentă și lime', '16'], ['Cold brew', '12 ore la rece', '17']] },
    { name: 'Dulciuri', items: [['Croissant cu unt', '', '11'], ['Cheesecake', 'Felie', '19']] }
  ];

  const m = { saved: null, draft: null, loading: false, error: null, open: new Set(), collapsed: new Set() };

  function menuRef() { return S.cafeRef().collection('site').doc('menu'); }
  function tagKeys() {
    const t = window.BoabePage && BoabePage.MENU_TAGS;
    if (Array.isArray(t)) return t;
    if (t && typeof t === 'object') return Object.keys(t);
    return Object.keys(TAG_LABEL);
  }
  function tagLabel(k) {
    const t = window.BoabePage && BoabePage.MENU_TAGS;
    if (t && !Array.isArray(t) && typeof t === 'object' && typeof t[k] === 'string') return t[k];
    return TAG_LABEL[k] || k;
  }
  function normalize(d) {
    d = d || {};
    return {
      currency: typeof d.currency === 'string' ? d.currency : 'lei',
      categories: (Array.isArray(d.categories) ? d.categories : []).map(c => ({
        id: c.id || S.newId('c'), name: String(c.name || ''),
        items: (Array.isArray(c.items) ? c.items : []).map(i => ({
          id: i.id || S.newId('i'), name: String(i.name || ''), desc: String(i.desc || ''), price: String(i.price == null ? '' : i.price),
          image: String(i.image || ''), tags: Array.isArray(i.tags) ? i.tags.filter(t => typeof t === 'string') : [], available: i.available !== false
        }))
      }))
    };
  }
  async function load() {
    m.loading = true; m.error = null;
    render();
    try {
      const snap = await menuRef().get();
      m.saved = normalize(snap.exists ? snap.data() : null);
      if (!m.draft) m.draft = S.clone(m.saved);
    } catch (e) { m.error = e; console.error(e); }
    m.loading = false;
    if (state.tab === 'menu') render();
  }
  function dirty() { return !!(m.draft && m.saved) && !S.same(m.draft, m.saved); }
  function itemCount(d) { return (d || m.draft).categories.reduce((s, c) => s + c.items.length, 0); }
  function stateText() {
    $('mn-state').textContent = dirty() ? 'Modificări nesalvate' : m.saved && m.saved.categories.length ? 'Salvat' : '';
    $('mn-state').classList.toggle('dirty', dirty());
  }

  // ---------- render ----------
  function render() {
    const box = $('mn-editor');
    $('mn-errors').hidden = true;
    if (m.loading && !m.draft) { box.innerHTML = '<p class="note">Se încarcă…</p>'; return; }
    if (m.error) { box.innerHTML = ''; box.appendChild(el('p', 'note', S.fsErrorMsg(m.error, 'Nu pot încărca meniul.'))); return; }
    if (!m.draft) return;
    const d = m.draft;
    box.innerHTML = '';
    const top = el('div', 'mn-top');
    const cur = S.textField({ label: 'Moneda', value: d.currency, max: LIM.currency, placeholder: 'lei', onInput: v => { d.currency = v; stateText(); } });
    cur.classList.add('mn-currency');
    top.append(cur, el('p', 'note mn-count', S.plural(d.categories.length, 'o categorie', 'categorii') + ' · ' + S.plural(itemCount(), 'un produs', 'produse')));
    box.appendChild(top);
    if (itemCount()) {
      const withPic = d.categories.reduce((n, c) => n + c.items.filter(i => i.image).length, 0);
      const tip = el('p', 'mn-photos' + (withPic < itemCount() ? ' todo' : ''));
      tip.append(el('b', null, withPic + ' din ' + itemCount() + ' produse au poză. '),
        document.createTextNode(withPic < itemCount() ? 'Apasă pe pătratul din stânga unui produs ca să pui o poză făcută de voi. Pozele reale cu produsele vând mai bine.' : 'Apasă pe o poză ca s-o schimbi.'));
      box.appendChild(tip);
    }
    if (!d.categories.length) {
      const empty = el('div', 'empty-box');
      empty.append(el('p', null, 'Meniul e gol. Adaugă o categorie (de exemplu Cafea), apoi produsele din ea.'));
      const ex = el('button', 'btn btn-line', 'Pornește cu un exemplu');
      ex.type = 'button';
      ex.addEventListener('click', () => {
        d.categories = EXAMPLE.map(c => ({ id: S.newId('c'), name: c.name, items: c.items.map(([name, desc, price]) => ({ id: S.newId('i'), name, desc, price, image: '', tags: [], available: true })) }));
        render();
      });
      empty.appendChild(ex);
      box.appendChild(empty);
    }
    d.categories.forEach((c, ci) => box.appendChild(categoryCard(c, ci)));
    const add = el('button', 'btn btn-line mn-add-cat', '+ Categorie');
    add.type = 'button';
    add.disabled = d.categories.length >= LIM.categories;
    add.addEventListener('click', () => {
      const c = { id: S.newId('c'), name: '', items: [] };
      d.categories.push(c);
      render();
      const inp = document.querySelector('.mn-cat[data-id="' + c.id + '"] .mn-cat-name');
      if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    });
    box.appendChild(add);
    stateText();
  }
  function iconBtn(label, title, fn, disabled) {
    const b = el('button', 'icon-btn sm', label);
    b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
    b.disabled = !!disabled;
    b.addEventListener('click', fn);
    return b;
  }
  function move(arr, i, j) { if (j < 0 || j >= arr.length) return; const [x] = arr.splice(i, 1); arr.splice(j, 0, x); render(); }

  function categoryCard(c, ci) {
    const d = m.draft;
    const card = el('section', 'mn-cat');
    card.dataset.id = c.id;
    const collapsed = m.collapsed.has(c.id);
    const head = el('div', 'mn-cat-head');
    const name = document.createElement('input');
    name.className = 'mn-cat-name'; name.maxLength = LIM.catName; name.value = c.name; name.placeholder = 'Numele categoriei (ex: Cafea)';
    name.setAttribute('aria-label', 'Numele categoriei');
    name.addEventListener('input', () => { c.name = name.value; stateText(); });
    const count = el('span', 'mn-cat-count', String(c.items.length));
    count.title = S.plural(c.items.length, 'un produs', 'produse');
    const tools = el('div', 'mn-tools');
    tools.append(
      iconBtn('↑', 'Mută categoria mai sus', () => move(d.categories, ci, ci - 1), ci === 0),
      iconBtn('↓', 'Mută categoria mai jos', () => move(d.categories, ci, ci + 1), ci === d.categories.length - 1),
      iconBtn(collapsed ? '▸' : '▾', collapsed ? 'Arată produsele' : 'Ascunde produsele', () => { collapsed ? m.collapsed.delete(c.id) : m.collapsed.add(c.id); render(); }),
      iconBtn('×', 'Șterge categoria', () => {
        if (c.items.length && !confirm('Ștergi categoria „' + (c.name || 'fără nume') + '” cu ' + S.plural(c.items.length, 'un produs', 'produse') + '?')) return;
        d.categories.splice(ci, 1); render();
      })
    );
    head.append(name, count, tools);
    card.appendChild(head);
    if (collapsed) return card;
    const list = el('div', 'mn-items');
    c.items.forEach((it, ii) => list.appendChild(itemRow(c, ci, it, ii)));
    if (!c.items.length) list.appendChild(el('p', 'note', 'Niciun produs în categorie.'));
    card.appendChild(list);
    const add = el('button', 'btn btn-line btn-sm', '+ Produs');
    add.type = 'button';
    add.disabled = c.items.length >= LIM.items;
    add.addEventListener('click', () => {
      const it = { id: S.newId('i'), name: '', desc: '', price: '', image: '', tags: [], available: true };
      c.items.push(it); m.open.add(it.id); render();
      const inp = document.querySelector('.mn-item[data-id="' + it.id + '"] input');
      if (inp) { inp.focus(); }
    });
    card.appendChild(add);
    return card;
  }

  function savedImage(p) {
    return !!m.saved && m.saved.categories.some(c => c.items.some(i => i.image === p));
  }
  // The square at the left of a product: shows its photo and uploads a new one in one tap (no need to open the product).
  function thumbPicker(it) {
    const lab = el('label', 'mn-thumb');
    lab.title = it.image ? 'Schimbă poza' : 'Adaugă o poză';
    const img = document.createElement('img'); img.alt = '';
    const add = el('span', 'mn-thumb-add', '+ Poză');
    const busy = el('span', 'mn-thumb-busy'); busy.hidden = true;
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp';
    input.setAttribute('aria-label', (it.name || 'Produs') + ': ' + lab.title.toLowerCase());
    lab.append(img, add, busy, input);
    lab.show = src => { img.hidden = !src; if (src) img.src = src; else img.removeAttribute('src'); add.hidden = !!src; lab.classList.toggle('empty', !src); lab.title = src ? 'Schimbă poza' : 'Adaugă o poză'; };
    lab.show(S.mediaUrl(it.image));
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      const local = URL.createObjectURL(file);
      lab.show(local); busy.hidden = false; lab.classList.add('busy'); input.disabled = true;
      try {
        const path = await S.uploadImage(file, 'menu');
        const old = it.image;
        it.image = path;
        if (old && old !== path) S.forgetImage(old, savedImage);
        render();
      } catch (e) {
        if (!['bad-type', 'bad-image', 'too-large', 'media-limit', 'network'].includes(e && e.code)) console.error(e);
        S.fail(e && e.code === 'unavailable' ? 'Încărcarea pozelor nu e disponibilă încă.' : S.uploadErrorMsg(e));
        lab.show(S.mediaUrl(it.image));
      } finally {
        busy.hidden = true; lab.classList.remove('busy'); input.disabled = false;
        setTimeout(() => URL.revokeObjectURL(local), 4000);
      }
    });
    return lab;
  }
  function itemRow(c, ci, it, ii) {
    const d = m.draft;
    const row = el('div', 'mn-item' + (it.available ? '' : ' off'));
    row.dataset.id = it.id;
    const open = m.open.has(it.id);
    // Compact line: thumb, name, price, availability, expand.
    const line = el('div', 'mn-line');
    const thumb = thumbPicker(it);
    const title = el('button', 'mn-title');
    title.type = 'button';
    title.setAttribute('aria-expanded', open ? 'true' : 'false');
    const nm = el('span', 'mn-name', it.name || 'Produs fără nume');
    const meta = el('span', 'mn-meta', [it.price ? it.price + ' ' + (d.currency || '') : 'fără preț', it.available ? '' : 'indisponibil'].concat(it.tags.map(tagLabel)).filter(Boolean).join(' · '));
    title.append(nm, meta);
    title.addEventListener('click', () => { open ? m.open.delete(it.id) : m.open.add(it.id); render(); });
    const tools = el('div', 'mn-tools');
    tools.append(
      iconBtn('↑', 'Mută produsul mai sus', () => move(c.items, ii, ii - 1), ii === 0),
      iconBtn('↓', 'Mută produsul mai jos', () => move(c.items, ii, ii + 1), ii === c.items.length - 1)
    );
    line.append(thumb, title, tools);
    row.appendChild(line);
    if (!open) return row;

    const body = el('div', 'mn-body');
    const grid = el('div', 'mn-grid');
    const refreshLine = () => {
      nm.textContent = it.name || 'Produs fără nume';
      meta.textContent = [it.price ? it.price + ' ' + (d.currency || '') : 'fără preț', it.available ? '' : 'indisponibil'].concat(it.tags.map(tagLabel)).filter(Boolean).join(' · ');
      stateText();
    };
    grid.append(
      S.textField({ label: 'Nume', value: it.name, max: LIM.name, placeholder: 'Cappuccino', onInput: v => { it.name = v; refreshLine(); } }),
      S.textField({ label: 'Preț', hint: 'fără monedă', value: it.price, max: LIM.price, placeholder: '14 sau 14 / 18', inputmode: 'text', onInput: v => { it.price = v; refreshLine(); } })
    );
    body.appendChild(grid);
    body.appendChild(S.textField({ label: 'Descriere', hint: 'opțional', rows: 2, value: it.desc, max: LIM.desc, placeholder: 'Ingrediente, gramaj, origine…', onInput: v => { it.desc = v; stateText(); } }));
    const lower = el('div', 'mn-lower');
    lower.appendChild(S.imageField({
      label: 'Poză', hint: 'opțional', kind: 'menu', shape: 'square', value: it.image, inUse: savedImage,
      onChange: v => {
        it.image = v;
        thumb.show(S.mediaUrl(v));
        stateText();
      }
    }));
    const right = el('div', 'mn-right');
    const tagsBox = el('div', 'f');
    tagsBox.appendChild(el('span', 'f-label', 'Etichete (maximum ' + LIM.tags + ')'));
    const chips = el('div', 'tag-chips');
    for (const k of tagKeys()) {
      const lab = el('label', 'tag-chip');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = it.tags.includes(k);
      cb.addEventListener('change', () => {
        if (cb.checked && it.tags.length >= LIM.tags) { cb.checked = false; return S.fail('Cel mult ' + LIM.tags + ' etichete pe produs.'); }
        it.tags = cb.checked ? it.tags.concat(k) : it.tags.filter(t => t !== k);
        refreshLine();
      });
      lab.append(cb, el('span', null, tagLabel(k)));
      chips.appendChild(lab);
    }
    tagsBox.appendChild(chips);
    const avail = el('label', 'chk');
    const acb = document.createElement('input'); acb.type = 'checkbox'; acb.checked = it.available;
    acb.addEventListener('change', () => { it.available = acb.checked; row.classList.toggle('off', !it.available); refreshLine(); });
    avail.append(acb, document.createTextNode(' Disponibil acum'));
    const mv = el('label', 'f');
    mv.appendChild(document.createTextNode('Categoria'));
    const sel = document.createElement('select'); sel.className = 'input';
    d.categories.forEach((cc, k) => { const o = document.createElement('option'); o.value = String(k); o.textContent = cc.name || 'Categorie fără nume'; sel.appendChild(o); });
    sel.value = String(ci);
    sel.addEventListener('change', () => {
      const to = d.categories[+sel.value];
      if (!to || to === c) return;
      if (to.items.length >= LIM.items) { sel.value = String(ci); return S.fail('Categoria are deja ' + LIM.items + ' de produse.'); }
      c.items.splice(ii, 1); to.items.push(it); m.collapsed.delete(to.id); render();
    });
    mv.appendChild(sel);
    right.append(tagsBox, avail, mv);
    lower.appendChild(right);
    body.appendChild(lower);
    const acts = el('div', 'mn-actions');
    const done = el('button', 'btn btn-line btn-sm', 'Gata'); done.type = 'button';
    done.addEventListener('click', () => { m.open.delete(it.id); render(); });
    const dup = el('button', 'btn btn-line btn-sm', 'Duplică'); dup.type = 'button';
    dup.disabled = c.items.length >= LIM.items;
    dup.addEventListener('click', () => { const copy = Object.assign(S.clone(it), { id: S.newId('i') }); c.items.splice(ii + 1, 0, copy); m.open.add(copy.id); render(); });
    const del = el('button', 'btn btn-line btn-sm danger', 'Șterge produsul'); del.type = 'button';
    del.addEventListener('click', () => {
      if (!confirm('Ștergi „' + (it.name || 'produsul') + '”?')) return;
      c.items.splice(ii, 1); m.open.delete(it.id);
      if (it.image) S.forgetImage(it.image, savedImage);
      render();
    });
    acts.append(done, dup, del);
    body.appendChild(acts);
    row.appendChild(body);
    return row;
  }

  // ---------- validate and save ----------
  function errText(e) { return typeof e === 'string' ? e : (e && (e.msg || e.message || e.text || e.error)) || String(e); }
  function localValidate(d) {
    const out = [];
    if (d.currency.length > LIM.currency) out.push('Moneda are cel mult ' + LIM.currency + ' caractere.');
    if (d.categories.length > LIM.categories) out.push('Cel mult ' + LIM.categories + ' de categorii.');
    d.categories.forEach((c, i) => {
      const cn = c.name || 'Categoria ' + (i + 1);
      if (!c.name) out.push('Categoria ' + (i + 1) + ' nu are nume.');
      if (c.name.length > LIM.catName) out.push(cn + ': numele are cel mult ' + LIM.catName + ' de caractere.');
      if (c.items.length > LIM.items) out.push(cn + ': cel mult ' + LIM.items + ' de produse.');
      c.items.forEach((it, j) => {
        const n = it.name || cn + ', produsul ' + (j + 1);
        if (!it.name) out.push(cn + ': produsul ' + (j + 1) + ' nu are nume.');
        if (it.name.length > LIM.name) out.push(n + ': numele e prea lung.');
        if (it.desc.length > LIM.desc) out.push(n + ': descrierea are cel mult ' + LIM.desc + ' de caractere.');
        if (it.price.length > LIM.price) out.push(n + ': prețul are cel mult ' + LIM.price + ' de caractere.');
        if (it.tags.length > LIM.tags) out.push(n + ': cel mult ' + LIM.tags + ' etichete.');
        if (it.image && !(B.MEDIA_RE ? B.MEDIA_RE.test(it.image) : true)) out.push(n + ': poza nu e validă, încarc-o din nou.');
      });
    });
    return out;
  }
  function cleaned() {
    const d = S.clone(m.draft);
    d.currency = d.currency.trim().slice(0, LIM.currency) || 'lei';
    for (const c of d.categories) {
      c.name = c.name.trim();
      for (const it of c.items) { it.name = it.name.trim(); it.desc = it.desc.trim(); it.price = it.price.trim(); it.available = !!it.available; }
    }
    return d;
  }
  function showErrors(list) {
    const box = $('mn-errors');
    if (!list.length) { box.hidden = true; return; }
    box.innerHTML = '<b>Verifică meniul înainte de salvare:</b>';
    const ul = el('ul');
    for (const e of list.slice(0, 12)) ul.appendChild(el('li', null, errText(e)));
    if (list.length > 12) ul.appendChild(el('li', null, 'și încă ' + (list.length - 12) + '…'));
    box.appendChild(ul);
    box.hidden = false;
    box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  async function save() {
    if (!m.draft) return;
    if (S.uploadsPending()) return S.fail('Așteaptă să se încarce pozele.');
    const d = cleaned();
    let errors = localValidate(d);
    if (!errors.length && window.BoabePage && typeof BoabePage.validateMenu === 'function') {
      try { errors = BoabePage.validateMenu(d, state.cafeId) || []; } catch (e) { console.error(e); }
    }
    showErrors(errors);
    if (errors.length) return;
    const btn = $('mn-save');
    S.setBusy(btn, true, 'Se salvează…');
    try {
      await menuRef().set({ currency: d.currency, categories: d.categories, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.currentUser.uid });
      m.saved = normalize(d);
      m.draft = S.clone(m.saved);
      render();
      S.ok('Meniul a fost salvat. Apare imediat pe pagina cafenelei.');
      document.dispatchEvent(new CustomEvent('boabe:menu-saved'));
    } catch (e) { S.fail(S.fsErrorMsg(e, 'Nu am putut salva meniul. Încearcă din nou.')); }
    finally { S.setBusy(btn, false); }
  }
  $('mn-save').addEventListener('click', save);
  $('mn-discard').addEventListener('click', () => {
    if (dirty() && !confirm('Renunți la modificările meniului?')) return;
    m.draft = m.saved ? S.clone(m.saved) : null; m.open.clear(); render();
  });

  // Android back button (native app): collapse open products first.
  window.addEventListener('boabe:back', e => {
    if (state.tab !== 'menu' || e.defaultPrevented || !m.open.size) return;
    m.open.clear(); render(); e.preventDefault();
  });

  // The page editor shows the menu in its preview (draft if open, else saved).
  S.menuData = async function () {
    if (m.draft) return m.draft;
    if (!m.saved && !m.loading) { try { const s = await menuRef().get(); m.saved = normalize(s.exists ? s.data() : null); } catch (_) { return null; } }
    return m.saved;
  };

  S.register('menu', {
    open() { if (!m.saved && !m.loading) load(); else { if (!m.draft) m.draft = S.clone(m.saved); render(); } },
    dirty,
    discard() { m.draft = null; m.open.clear(); },
    teardown() { m.saved = null; m.draft = null; m.error = null; m.open.clear(); m.collapsed.clear(); }
  });
})();
