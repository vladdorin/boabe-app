// Portafiltru Casă: "Pagina" tab, the café page editor (cafes/{cafeId}/site/page).
// Section forms are generated from BoabePage.SECTION_TYPES so editor and renderer stay in sync.
// Contract: ARCHITECTURE.md, "Pagina cafenelei".
(function () {
  'use strict';
  const S = window.BoabeStaff;
  if (!S) return;
  const { B, auth, FieldValue, state, $, el, esc } = S;
  const P = () => window.BoabePage || null;

  const MAX_SECTIONS = 30;
  // Same as firestore.rules (page template enum).
  const TEMPLATE_IDS = ['clasic', 'minimal', 'indraznet', 'poveste', 'elegant', 'retro', 'natura', 'urban', 'pastel', 'noapte'];
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const MODE_LABEL = { light: 'Luminos', dark: 'Întunecat' };
  const COLOR_LABEL = { bg: 'Fundal', surface: 'Suprafețe', text: 'Text', accent: 'Accent' };
  // Fallback names and blurbs, used when page.js does not provide them.
  const TYPE_INFO = {
    text: ['Text', 'Titlu și paragrafe'], story: ['Poveste', 'Capitole cu istoria voastră'], quote: ['Citat', 'O frază care vă descrie'],
    image: ['Poză', 'O poză cu descriere'], gallery: ['Galerie', 'Până la 12 poze'], menu: ['Meniu', 'Meniul din tabul Meniu'],
    hours: ['Program', 'Zile și ore'], location: ['Locație', 'Adresă și hartă'], social: ['Social media', 'Instagram, TikTok, site…'],
    buttons: ['Butoane', 'Linkuri mari'], booking: ['Rezervări', 'Cereri de rezervare sau închiriere'], reviews: ['Recenzii', 'Ce spun clienții'],
    faq: ['Întrebări', 'Întrebări frecvente'], wifi: ['Wi-Fi', 'Rețea și parolă'], announcement: ['Anunț', 'Un mesaj scurt, evidențiat']
  };
  const TYPE_ICON = {
    text: '<path d="M5 6h14M5 10h14M5 14h10M5 18h7"/>',
    story: '<path d="M5 4h10l4 4v12H5z"/><path d="M8 11h8M8 15h5"/>',
    quote: '<path d="M6 17c3-1 4-3 4-6H6V7h5v4c0 4-2 6-5 7zM14 17c3-1 4-3 4-6h-4V7h5v4c0 4-2 6-5 7z"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    gallery: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    menu: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 8h6M9 12h6"/>',
    hours: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    location: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    social: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6"/>',
    buttons: '<rect x="3.5" y="5" width="17" height="5" rx="2.5"/><rect x="3.5" y="14" width="17" height="5" rx="2.5"/>',
    booking: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    reviews: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8L3.5 9.7l5.9-.9z"/>',
    faq: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7M12 17h.01"/>',
    wifi: '<path d="M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0M12 19.5h.01"/>',
    announcement: '<path d="M4 10v4h3l6 4V6L7 10zM16 9a4 4 0 0 1 0 6"/>'
  };
  function icon(type) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (TYPE_ICON[type] || TYPE_ICON.text) + '</svg>'; }

  const pg = { saved: null, base: null, draft: null, loading: false, error: null, openId: null, picker: false, mode: 'edit', menu: null, reviews: null, renderTimer: 0 };

  function pageRef() { return S.cafeRef().collection('site').doc('page'); }
  function stripMeta(d) {
    if (!d) return null;
    const o = S.clone(d);
    delete o.updatedAt; delete o.updatedBy;
    return o;
  }
  function cafeForPage() { return Object.assign({ id: state.cafeId }, state.cafe || {}); }

  // ---------- schema adapter (BoabePage.SECTION_TYPES) ----------
  function sectionTypes() {
    const T = P() && P().SECTION_TYPES;
    if (!T) return {};
    if (Array.isArray(T)) { const o = {}; for (const t of T) o[t.type || t.id || t.key] = t; return o; }
    return T;
  }
  function typeLabel(type) { const t = sectionTypes()[type] || {}; return t.label || t.name || (TYPE_INFO[type] || [type])[0]; }
  function typeDesc(type) { const t = sectionTypes()[type] || {}; return t.desc || t.description || t.hint || (TYPE_INFO[type] || [])[1] || ''; }
  // Normalized field list: [{ key, kind, label, max, min, options, fields, placeholder, hint, rows }]
  function normFields(raw) {
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : Object.keys(raw).map(k => Object.assign({ key: k }, raw[k]));
    return list.map(f => {
      const key = f.key || f.name || f.id;
      let kind = f.kind || f.type || 'text';
      if (kind === 'string') kind = f.multiline || f.rows || (f.max || 0) > 200 ? 'textarea' : 'text';
      if (kind === 'list' && !f.itemFields && !f.fields && !(f.item && typeof f.item === 'object') && !(f.of && typeof f.of === 'object')) kind = 'strings';
      if (kind === 'list' && (f.of === 'image' || f.item === 'image')) kind = 'images';
      if (kind === 'list' && (f.of === 'text' || f.of === 'string' || f.item === 'text' || f.item === 'string')) kind = 'strings';
      const opts = f.options || f.values || f.enum || null;
      return {
        key, kind, label: f.label || key, max: f.max != null ? f.max : f.maxLength, min: f.min, options: opts,
        fields: f.itemFields || f.fields || (f.item && typeof f.item === 'object' ? f.item.fields || f.item : null) || (f.of && typeof f.of === 'object' ? f.of.fields || f.of : null),
        placeholder: f.placeholder || '', hint: f.hint || f.help || '', rows: f.rows, itemMax: f.itemMax || f.textMax, itemLabel: f.itemLabel || f.addLabel,
        mediaKind: f.mediaKind
      };
    }).filter(f => f.key);
  }
  function fieldsOf(type) { const t = sectionTypes()[type] || {}; return normFields(t.fields || t.schema); }
  function optionPairs(options) {
    if (!options) return [];
    if (Array.isArray(options)) return options.map(o => Array.isArray(o) ? o : typeof o === 'object' ? [o.value, o.label || o.value, o.pic || ''] : [o, o]);
    return Object.keys(options).map(k => [k, options[k]]);
  }
  function emptyValue(f) {
    switch (f.kind) {
      case 'list': case 'images': case 'strings': return [];
      case 'number': case 'int': return f.min != null ? f.min : 1;
      case 'bool': case 'boolean': case 'toggle': return true;
      case 'select': case 'enum': case 'choice': { const o = optionPairs(f.options); return o.length ? o[0][0] : ''; }
      default: return '';
    }
  }
  function newSection(type) {
    const t = sectionTypes()[type] || {};
    let s = null;
    const P_ = P();
    if (P_ && typeof P_.makeSection === 'function') { try { s = P_.makeSection(type, cafeForPage()); } catch (e) { console.error(e); } }
    if (!s && t.defaults) s = S.clone(typeof t.defaults === 'function' ? t.defaults(cafeForPage()) : t.defaults);
    if (!s) { s = {}; for (const f of fieldsOf(type)) s[f.key] = emptyValue(f); }
    return Object.assign(s, { id: s.id || newId(), type, on: true });
  }
  function newId() { return P() && typeof P().newId === 'function' ? P().newId() : S.newId('s'); }

  // ---------- load ----------
  async function load() {
    if (!P()) { $('pg-editor').innerHTML = '<p class="note">Editorul paginii nu s-a încărcat (lipsește /shared/page.js). Reîncarcă aplicația.</p>'; return; }
    pg.loading = true; pg.error = null;
    $('pg-editor').innerHTML = '<p class="note">Se încarcă…</p>';
    try {
      const snap = await pageRef().get();
      pg.saved = snap.exists ? stripMeta(snap.data()) : null;
      pg.base = pg.saved ? S.clone(pg.saved) : stripMeta(P().defaultPage(cafeForPage()));
      if (!pg.draft) pg.draft = S.clone(pg.base);
    } catch (e) { pg.error = e; console.error(e); }
    pg.loading = false;
    // Preview data (best effort).
    try { pg.menu = S.menuData ? await S.menuData() : null; } catch (_) {}
    try {
      const r = await S.cafeRef().collection('reviews').orderBy('createdAt', 'desc').limit(20).get();
      pg.reviews = r.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(x => !x.hidden);
    } catch (_) { pg.reviews = []; }
    if (state.tab === 'page') render();
  }
  function dirty() { return !!(pg.draft && pg.base) && !S.same(pg.draft, pg.base); }
  function stateText() {
    const d = dirty();
    $('pg-state').textContent = d ? 'Modificări nesalvate' : pg.saved ? 'Salvat' : 'Pagina implicită, nesalvată';
    $('pg-state').classList.toggle('dirty', d);
  }
  function changed() { stateText(); schedulePreview(); }

  // ---------- render ----------
  function render() {
    const box = $('pg-editor');
    $('pg-view').href = viewUrl();
    if (pg.error) { box.innerHTML = ''; box.appendChild(el('p', 'note', S.fsErrorMsg(pg.error, 'Nu pot încărca pagina.'))); return; }
    if (!pg.draft) return;
    const y = window.scrollY;
    const openGroups = new Set(Array.from(box.querySelectorAll('details.pe-group[open]'), d => d.dataset.key));
    box.innerHTML = '';
    box.append(templateGroup(), themeGroup(), coverGroup(), sectionsGroup());
    for (const d of box.querySelectorAll('details.pe-group')) if (openGroups.has(d.dataset.key)) d.open = true;
    setMode(pg.mode);
    stateText();
    renderPreview();
    window.scrollTo(0, y);
  }
  function viewUrl() {
    const origin = (B.apiBase && B.apiBase()) || location.origin;
    return origin + '/#/cafe/' + encodeURIComponent(state.cafeId || '');   // public page in the customer app
  }
  function group(key, title, sub) {
    const d = document.createElement('details');
    d.className = 'pe-group';
    d.dataset.key = key;
    const s = document.createElement('summary');
    s.appendChild(el('span', 'pe-g-title', title));
    if (sub) s.appendChild(el('span', 'pe-g-sub', sub));
    d.appendChild(s);
    const body = el('div', 'pe-g-body');
    d.appendChild(body);
    return { d, body };
  }
  let segN = 0;
  function seg(pairs, value, onPick, cls) {
    const name = 'pseg' + (++segN);
    const w = el('div', 'seg ' + (cls || 'seg-sm'));
    w.setAttribute('role', 'radiogroup');
    for (const [v, label, pic] of pairs) {
      const l = el('label');
      const r = document.createElement('input'); r.type = 'radio'; r.name = name; r.value = v; r.checked = v === value;
      r.addEventListener('change', () => { if (r.checked) onPick(v); });
      l.appendChild(r);
      // pic: our own markup (schema wireframes or previews built here), never café content.
      if (pic) { const pv = el('span', 'vpic'); pv.innerHTML = pic; l.appendChild(pv); }
      l.appendChild(el('span', null, label));
      w.appendChild(l);
    }
    return w;
  }
  function labeled(label, control) { const w = el('div', 'f'); w.append(el('span', 'f-label', label), control); return w; }

  // Template picker
  function templateList() {
    const T = P().TEMPLATES || {};
    const names = Array.isArray(T) ? T.map(t => t.id || t.key || t.name) : Object.keys(T);
    const get = n => (Array.isArray(T) ? T.find(t => (t.id || t.key || t.name) === n) : T[n]) || {};
    return { names, get };
  }
  function templateGroup() {
    const { names, get } = templateList();
    const cur = pg.draft.template;
    const g = group('tpl', 'Șablon', cur ? (get(cur).label || get(cur).name || cur) : '');
    g.body.appendChild(el('p', 'note', 'Un punct de plecare. Alegerea unui șablon înlocuiește tema și secțiunile; poza și titlul copertei rămân.'));
    const grid = el('div', 'tpl-grid');
    for (const n of names) {
      const t = get(n);
      let th = {};
      try { th = (typeof t.theme === 'function' ? t.theme(cafeForPage()) : t.theme) || {}; } catch (_) {}
      const b = el('button', 'tpl' + (n === cur ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', n === cur ? 'true' : 'false');
      b.append(tplThumb(th, (t.cover && t.cover.style) || 'poza'), el('span', 'tpl-name', t.label || t.name || n));
      if (t.desc || t.description) b.appendChild(el('span', 'tpl-desc', t.desc || t.description));
      b.addEventListener('click', () => applyTemplate(n, t.label || t.name || n));
      grid.appendChild(b);
    }
    g.body.appendChild(grid);
    return g.d;
  }
  // A miniature of a template: cover style, heading font, a surface card and a button in the theme's style.
  function tplThumb(th, coverStyle) {
    const c = k => HEX.test(th[k] || '') ? th[k] : ({ bg: '#faf7f2', surface: '#ffffff', text: '#1b1714', accent: '#0e4a43' })[k];
    const r = (P().RADIUS_PX || {})[th.radius];
    const sw = el('span', 'tpl-sw tpl-c-' + coverStyle + ' tpl-b-' + (th.buttons || 'plin'));
    sw.style.cssText = '--bg:' + c('bg') + ';--sf:' + c('surface') + ';--tx:' + c('text') + ';--ac:' + c('accent') + ';--onac:' + B.onColor(c('accent')) +
      ';--r:' + Math.round((r == null ? 22 : r) / 2.5) + 'px;--hf:' + (B.FONTS[th.headFont] || B.FONTS.Fraunces) + ';--bf:' + (B.FONTS[th.bodyFont] || B.FONTS.Manrope);
    const brand = (state.cafe && state.cafe.brand) || {};
    sw.innerHTML = '<span class="tpl-cov"><i class="tpl-logo" style="background:' + esc(HEX.test(brand.c2 || '') ? brand.c2 : '#ffb347') + '"></i></span>' +
      '<b class="tpl-h">' + esc((state.cafe && state.cafe.name) || 'Cafeneaua') + '</b><span class="tpl-l"></span><span class="tpl-l s"></span>' +
      '<span class="tpl-card"></span><em class="tpl-btn"></em>';
    return sw;
  }
  function applyTemplate(name, label) {
    if (!confirm('Aplici șablonul „' + label + '”? Tema și secțiunile de acum vor fi înlocuite.')) return;
    let t;
    try { t = stripMeta(P().applyTemplate(name, cafeForPage())); } catch (e) { console.error(e); return S.fail('Nu am putut aplica șablonul.'); }
    const cover = pg.draft.cover || {};
    const tc = t.cover || {};
    pg.draft = Object.assign({}, t, {
      template: name,
      cover: Object.assign({}, tc, { image: cover.image || tc.image || '', title: cover.title || tc.title || '', subtitle: cover.subtitle || tc.subtitle || '' })
    });
    pg.openId = null;
    render();
    S.ok('Șablonul a fost aplicat. Salvează ca să-l publici.');
  }

  // Theme
  function themeGroup() {
    const th = pg.draft.theme = pg.draft.theme || {};
    const g = group('theme', 'Temă', 'culori, fonturi, colțuri');
    // Switching the mode also flips the base colours when they do not match it (accent stays).
    g.body.appendChild(labeled('Mod', seg(Object.entries(MODE_LABEL), th.mode || 'light', v => {
      th.mode = v;
      const lightBg = HEX.test(th.bg || '') ? B.luminance(th.bg) > 0.4 : v === 'dark';
      if (v === 'dark' && lightBg) Object.assign(th, { bg: '#121110', surface: '#1f1c1a', text: '#f6f0e9' });
      if (v === 'light' && !lightBg) Object.assign(th, { bg: '#faf7f2', surface: '#ffffff', text: '#1b1714' });
      changed(); render();
    })));
    const colors = el('div', 'pe-colors');
    for (const k of Object.keys(COLOR_LABEL)) {
      const l = el('label', 'f');
      l.appendChild(document.createTextNode(COLOR_LABEL[k]));
      const c = document.createElement('input'); c.type = 'color'; c.value = HEX.test(th[k] || '') ? th[k] : '#888888';
      c.addEventListener('input', () => { th[k] = c.value; changed(); });
      l.appendChild(c);
      colors.appendChild(l);
    }
    g.body.appendChild(colors);
    const fontPairs = Object.keys(B.FONTS).map(f => {
      const m = /^(.*) \((.*)\)$/.exec((B.FONT_LABELS || {})[f] || '') || [0, f, f];
      return [f, m[2], '<span class="fnt" style="font-family:' + esc(B.FONTS[f]) + '">Aa</span>'];
    });
    g.body.appendChild(labeled('Font pentru titluri', seg(fontPairs, B.FONTS[th.headFont] ? th.headFont : 'Fraunces', v => { th.headFont = v; changed(); }, 'seg-fonts')));
    g.body.appendChild(labeled('Font pentru text', seg(fontPairs, B.FONTS[th.bodyFont] ? th.bodyFont : 'Manrope', v => { th.bodyFont = v; changed(); }, 'seg-fonts')));
    const radii = P().RADIUS_PX || {};
    g.body.appendChild(labeled('Colțuri', seg(Object.keys(radii).map(k => [k, (B.RADIUS_LABELS || {})[k] || k, '<span class="rad" style="border-top-left-radius:' + radii[k] + 'px"></span>']),
      th.radius in radii ? th.radius : 'mare', v => { th.radius = v; changed(); render(); })));
    const acc = HEX.test(th.accent || '') ? th.accent : '#0e4a43';
    const btnVars = '--ac:' + acc + ';--onac:' + B.onColor(acc) + ';--tx:' + (HEX.test(th.text || '') ? th.text : '#1b1714') + ';--sf:' + (HEX.test(th.bg || '') ? th.bg : '#faf7f2') +
      ';--r:' + Math.max(0, Math.round(((radii[th.radius] == null ? 22 : radii[th.radius]) * 0.6))) + 'px';
    g.body.appendChild(labeled('Butoane', seg((P().BUTTON_STYLES || []).map(k => [k, P().BUTTON_LABELS[k], '<span class="bsty" style="' + btnVars + '"><em class="bs-' + k + '">Rezervă</em></span>']),
      (P().BUTTON_STYLES || []).includes(th.buttons) ? th.buttons : 'plin', v => { th.buttons = v; changed(); }, 'seg-pics')));
    return g.d;
  }

  // Cover
  function coverGroup() {
    const c = pg.draft.cover = pg.draft.cover || {};
    const g = group('cover', 'Copertă', 'poza și titlul de sus');
    const styleField = (P().COVER_FIELDS || []).find(f => f.key === 'style');
    g.body.appendChild(labeled('Stil', seg(optionPairs(styleField && styleField.options), c.style || 'poza', v => { c.style = v; changed(); render(); }, 'seg-pics')));
    if ((P().COVER_WITH_IMAGE || ['poza']).includes(c.style || 'poza')) {
      g.body.appendChild(S.imageField({ label: 'Poza de copertă', hint: 'lată, minimum 1200 px', kind: 'cover', shape: 'wide', value: c.image || '',
        inUse: imageInUse, onChange: v => { c.image = v; changed(); } }));
    }
    g.body.appendChild(S.textField({ label: 'Titlu', hint: 'gol = numele cafenelei', value: c.title || '', max: 80, placeholder: (state.cafe && state.cafe.name) || '', onInput: v => { c.title = v; changed(); } }));
    g.body.appendChild(S.textField({ label: 'Subtitlu', value: c.subtitle || '', max: 160, rows: 2, placeholder: 'Cafea de specialitate, la două minute de parc.', onInput: v => { c.subtitle = v; changed(); } }));
    return g.d;
  }
  // An image is "in use" if the saved page references it anywhere (then it is never deleted from R2 here).
  function imageInUse(p) { return !!pg.saved && JSON.stringify(pg.saved).indexOf(p) >= 0; }

  // Sections
  function sectionsGroup() {
    const wrap = el('div', 'pe-sections');
    const head = el('div', 'pe-sec-head');
    head.append(el('h3', null, 'Secțiuni'), el('span', 'pe-g-sub', pg.draft.sections.length + ' / ' + MAX_SECTIONS));
    wrap.appendChild(head);
    const list = el('div', 'pe-sec-list');
    pg.draft.sections.forEach((s, i) => list.appendChild(sectionItem(s, i)));
    if (!pg.draft.sections.length) list.appendChild(el('div', 'empty-box', 'Nicio secțiune. Adaugă una de mai jos sau alege un șablon.'));
    wrap.appendChild(list);
    const add = el('button', 'btn btn-dark pe-add', pg.picker ? 'Închide lista' : '+ Adaugă secțiune');
    add.type = 'button';
    add.disabled = pg.draft.sections.length >= MAX_SECTIONS && !pg.picker;
    add.addEventListener('click', () => {
      pg.picker = !pg.picker; render();
      const g = document.querySelector('.type-grid'); if (g) g.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    wrap.appendChild(add);
    if (pg.picker) wrap.appendChild(typePicker());
    return wrap;
  }
  function typePicker() {
    const grid = el('div', 'type-grid');
    for (const type of Object.keys(sectionTypes())) {
      const b = el('button', 'type-btn');
      b.type = 'button';
      const taken = sectionTypes()[type].unique && pg.draft.sections.some(x => x.type === type);
      if (taken) { b.disabled = true; b.title = 'Pagina are deja această secțiune'; }
      b.innerHTML = icon(type);
      b.append(el('span', 'type-name', typeLabel(type)), el('span', 'type-desc', typeDesc(type)));
      b.addEventListener('click', () => addSection(type));
      grid.appendChild(b);
    }
    return grid;
  }
  function addSection(type) {
    if (pg.draft.sections.length >= MAX_SECTIONS) return S.fail('Cel mult ' + MAX_SECTIONS + ' de secțiuni.');
    const s = newSection(type);
    const at = pg.openId ? pg.draft.sections.findIndex(x => x.id === pg.openId) + 1 : pg.draft.sections.length;
    pg.draft.sections.splice(at > 0 ? at : pg.draft.sections.length, 0, s);
    pg.openId = s.id; pg.picker = false;
    render();
    focusSection(s.id);
  }
  function focusSection(id) {
    const item = document.querySelector('.pe-sec[data-id="' + CSS.escape(id) + '"]');
    if (!item) return;
    const top = item.getBoundingClientRect().top + window.scrollY - 150;
    window.scrollTo({ top, behavior: 'smooth' });
    const f = item.querySelector('.pe-form input:not([type=file]):not([type=radio]):not([type=checkbox]), .pe-form textarea');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 250);
  }
  function summaryOf(s) {
    const t = s.title || s.text || s.caption || s.network || s.kicker || s.address || '';
    if (t) return String(t).replace(/\*\*/g, '').slice(0, 60);
    if (Array.isArray(s.items) && s.items.length) return S.plural(s.items.length, 'un element', 'elemente');
    if (Array.isArray(s.images) && s.images.length) return S.plural(s.images.length, 'o poză', 'poze');
    if (Array.isArray(s.links) && s.links.length) return S.plural(s.links.length, 'un link', 'linkuri');
    return '';
  }
  function sectionItem(s, i) {
    const secs = pg.draft.sections;
    const open = pg.openId === s.id;
    const item = el('div', 'pe-sec' + (open ? ' open' : '') + (s.on === false ? ' off' : ''));
    item.dataset.id = s.id;
    const bar = el('div', 'pe-sec-bar');
    const ic = el('span', 'pe-sec-ic'); ic.innerHTML = icon(s.type);
    const title = el('button', 'pe-sec-title');
    title.type = 'button';
    title.setAttribute('aria-expanded', open ? 'true' : 'false');
    const sumEl = el('span', 'pe-sec-sum', summaryOf(s));
    title.append(el('span', 'pe-sec-type', typeLabel(s.type)), sumEl);
    title.addEventListener('click', () => { pg.openId = open ? null : s.id; render(); if (!open) focusSection(s.id); });
    const sw = el('label', 'pe-vis');
    sw.title = s.on === false ? 'Ascunsă' : 'Vizibilă';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = s.on !== false;
    cb.setAttribute('aria-label', 'Vizibilă pe pagină: ' + typeLabel(s.type));
    cb.addEventListener('change', () => { s.on = cb.checked; item.classList.toggle('off', !s.on); sw.title = s.on ? 'Vizibilă' : 'Ascunsă'; changed(); });
    sw.append(cb, el('span', 'pe-vis-ui'));
    const up = el('button', 'icon-btn sm', '↑'); up.type = 'button'; up.title = 'Mută mai sus'; up.setAttribute('aria-label', 'Mută mai sus'); up.disabled = i === 0;
    const down = el('button', 'icon-btn sm', '↓'); down.type = 'button'; down.title = 'Mută mai jos'; down.setAttribute('aria-label', 'Mută mai jos'); down.disabled = i === secs.length - 1;
    up.addEventListener('click', () => { secs.splice(i - 1, 0, secs.splice(i, 1)[0]); render(); });
    down.addEventListener('click', () => { secs.splice(i + 1, 0, secs.splice(i, 1)[0]); render(); });
    bar.append(ic, title, sw, up, down);
    item.appendChild(bar);
    if (!open) return item;
    const form = el('div', 'pe-form');
    const fields = fieldsOf(s.type);
    if (s.type === 'menu') form.appendChild(linkNote('Produsele vin din tabul Meniu.', 'menu', 'Deschide Meniul'));
    if (s.type === 'reviews') form.appendChild(linkNote('Recenziile le scriu clienții; răspunsurile le dai din tabul Recenzii.', 'reviews', 'Deschide Recenziile'));
    if (s.type === 'booking') form.appendChild(linkNote('Cererile ajung în tabul Rezervări, unde le confirmi sau le refuzi.', 'bookings', 'Deschide Rezervările'));
    for (const f of fields) form.appendChild(fieldControl(s, f, () => { sumEl.textContent = summaryOf(s); changed(); }));
    if (!fields.length && !['menu', 'reviews'].includes(s.type)) form.appendChild(el('p', 'note', 'Secțiunea nu are setări.'));
    const acts = el('div', 'pe-sec-actions');
    const done = el('button', 'btn btn-line btn-sm', 'Gata'); done.type = 'button';
    done.addEventListener('click', () => { pg.openId = null; render(); });
    const dup = el('button', 'btn btn-line btn-sm', 'Duplică'); dup.type = 'button';
    dup.disabled = secs.length >= MAX_SECTIONS;
    dup.addEventListener('click', () => { const c = Object.assign(S.clone(s), { id: newId() }); secs.splice(i + 1, 0, c); pg.openId = c.id; render(); focusSection(c.id); });
    const del = el('button', 'btn btn-line btn-sm danger', 'Șterge secțiunea'); del.type = 'button';
    del.addEventListener('click', () => { if (!confirm('Ștergi secțiunea „' + typeLabel(s.type) + '”?')) return; secs.splice(i, 1); pg.openId = null; render(); });
    acts.append(done, dup, del);
    form.appendChild(acts);
    item.appendChild(form);
    return item;
  }
  function linkNote(text, tab, label) {
    const p = el('p', 'note pe-link-note', text + ' ');
    const b = el('button', 'btn-link', label); b.type = 'button';
    b.addEventListener('click', () => S.switchTab(tab));
    p.appendChild(b);
    return p;
  }

  // ---------- field controls (generated from the schema) ----------
  function fieldControl(obj, f, onChange) {
    const set = v => { obj[f.key] = v; onChange(); };
    const val = obj[f.key];
    switch (f.kind) {
      case 'textarea': case 'longtext': case 'markdown':
        return S.textField({ label: f.label, hint: f.hint, value: val, max: f.max, rows: f.rows || (f.max > 600 ? 6 : 3), placeholder: f.placeholder, onInput: set });
      case 'url': case 'link': {
        const warn = el('small', 'f-warn', 'Linkul trebuie să înceapă cu https://, mailto: sau tel:');
        // Social links accept @handles, emails and phone numbers (page.js turns them into links).
        const social = 'kind' in obj && P() && typeof P().socialHref === 'function';
        if (social) warn.textContent = 'Nu recunosc linkul. Scrie un link https://, un @cont, un email sau un telefon.';
        const check = () => { const v = String(obj[f.key] || '').trim(); warn.hidden = !v || !!(social ? P().socialHref(obj.kind, v) : B.safeUrl(v)); };
        const w = S.textField({ label: f.label, hint: f.hint, value: val, max: f.max || 500, type: 'url', placeholder: f.placeholder || 'https://', onInput: v => { set(v.trim()); check(); } });
        w.appendChild(warn);
        check();
        return w;
      }
      case 'image':
        return S.imageField({ label: f.label, hint: f.hint, kind: f.mediaKind || 'section', shape: 'wide', value: val || '', inUse: imageInUse, onChange: set });
      case 'images': return imagesControl(obj, f, onChange);
      case 'number': case 'int': {
        const w = el('label', 'f');
        w.appendChild(document.createTextNode(f.label + (f.min != null && f.max != null ? ' (' + f.min + '–' + f.max + ')' : '')));
        const i = document.createElement('input'); i.type = 'number'; i.className = 'input'; i.inputMode = 'numeric';
        if (f.min != null) i.min = f.min;
        if (f.max != null) i.max = f.max;
        i.value = val == null ? '' : val;
        i.addEventListener('input', () => { const n = parseInt(i.value, 10); set(Number.isFinite(n) ? n : ''); });
        w.appendChild(i);
        return w;
      }
      case 'time': {
        const w = el('label', 'f');
        w.appendChild(document.createTextNode(f.label));
        const i = document.createElement('input'); i.type = 'time'; i.className = 'input'; i.step = 900; i.value = val || '';
        i.addEventListener('input', () => set(i.value));
        w.appendChild(i);
        return w;
      }
      case 'select': case 'enum': case 'choice': {
        const pairs = optionPairs(f.options);
        if (pairs.length <= 4) return labeled(f.label, seg(pairs, val == null || val === '' ? pairs[0][0] : val, set, pairs.some(x => x[2]) ? 'seg-pics' : null));
        const w = el('label', 'f');
        w.appendChild(document.createTextNode(f.label));
        const s = document.createElement('select'); s.className = 'input';
        for (const [v, l] of pairs) { const o = document.createElement('option'); o.value = v; o.textContent = l; s.appendChild(o); }
        s.value = val;
        s.addEventListener('change', () => set(s.value));
        w.appendChild(s);
        return w;
      }
      case 'bool': case 'boolean': case 'toggle': {
        const l = el('label', 'chk');
        const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!val;
        c.addEventListener('change', () => set(c.checked));
        l.append(c, document.createTextNode(' ' + f.label));
        return l;
      }
      case 'strings': return stringsControl(obj, f, onChange);
      case 'list': return listControl(obj, f, onChange);
      default:
        return S.textField({ label: f.label, hint: f.hint, value: val, max: f.max, placeholder: f.placeholder, onInput: set });
    }
  }
  function listHead(f, n) {
    const h = el('div', 'pf-list-head');
    h.append(el('span', 'f-label', f.label), el('span', 'count', n + (f.max ? ' / ' + f.max : '')));
    return h;
  }
  function imagesControl(obj, f, onChange) {
    const arr = Array.isArray(obj[f.key]) ? obj[f.key] : (obj[f.key] = []);
    const w = el('div', 'f pf-list');
    w.appendChild(listHead(f, arr.length));
    const grid = el('div', 'pf-images');
    arr.forEach((p, i) => {
      const cell = el('div', 'pf-img');
      const img = document.createElement('img'); img.src = S.mediaUrl(p); img.alt = '';
      const tools = el('div', 'pf-img-tools');
      const l = el('button', 'icon-btn sm', '←'); l.type = 'button'; l.title = 'Mută la stânga'; l.setAttribute('aria-label', 'Mută la stânga'); l.disabled = i === 0;
      const r = el('button', 'icon-btn sm', '→'); r.type = 'button'; r.title = 'Mută la dreapta'; r.setAttribute('aria-label', 'Mută la dreapta'); r.disabled = i === arr.length - 1;
      const x = el('button', 'icon-btn sm', '×'); x.type = 'button'; x.title = 'Scoate poza'; x.setAttribute('aria-label', 'Scoate poza');
      l.addEventListener('click', () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); onChange(); render(); });
      r.addEventListener('click', () => { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); onChange(); render(); });
      x.addEventListener('click', () => { const [old] = arr.splice(i, 1); S.forgetImage(old, imageInUse); onChange(); render(); });
      tools.append(l, r, x);
      cell.append(img, tools);
      grid.appendChild(cell);
    });
    if (!f.max || arr.length < f.max) {
      const add = el('label', 'pf-img add');
      const inner = el('span', null, '+ Poze');
      const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp'; input.multiple = true;
      add.append(inner, input);
      input.addEventListener('change', async () => {
        const files = Array.from(input.files || []).slice(0, f.max ? f.max - arr.length : 12);
        input.value = '';
        if (!files.length) return;
        add.classList.add('busy'); input.disabled = true;
        let failed = null;
        for (let k = 0; k < files.length; k++) {
          inner.textContent = 'Se încarcă ' + (k + 1) + '/' + files.length + '…';
          try { arr.push(await S.uploadImage(files[k], f.mediaKind || 'gallery')); onChange(); }
          catch (e) { if (!['bad-type', 'bad-image', 'too-large', 'media-limit', 'network'].includes(e && e.code)) console.error(e); failed = e; }
        }
        if (failed) S.fail(failed.code === 'unavailable' ? 'Încărcarea pozelor nu e disponibilă încă.' : S.uploadErrorMsg(failed));
        render();
      });
      grid.appendChild(add);
    }
    w.appendChild(grid);
    return w;
  }
  function stringsControl(obj, f, onChange) {
    const arr = Array.isArray(obj[f.key]) ? obj[f.key] : (obj[f.key] = []);
    const w = el('div', 'f pf-list');
    w.appendChild(listHead(f, arr.length));
    arr.forEach((v, i) => {
      const row = el('div', 'pf-str');
      const inp = document.createElement('input'); inp.className = 'input'; inp.value = v; if (f.itemMax) inp.maxLength = f.itemMax;
      inp.placeholder = f.placeholder || '';
      inp.setAttribute('aria-label', f.label + ' ' + (i + 1));
      inp.addEventListener('input', () => { arr[i] = inp.value; onChange(); });
      const x = el('button', 'icon-btn sm', '×'); x.type = 'button'; x.title = 'Șterge'; x.setAttribute('aria-label', 'Șterge');
      x.addEventListener('click', () => { arr.splice(i, 1); onChange(); render(); });
      row.append(inp, x);
      w.appendChild(row);
    });
    if (!f.max || arr.length < f.max) {
      const add = el('button', 'btn btn-line btn-sm', '+ ' + (f.itemLabel || 'Adaugă')); add.type = 'button';
      add.addEventListener('click', () => { arr.push(''); onChange(); render(); const ins = document.querySelectorAll('.pe-sec.open .pf-str input'); if (ins.length) ins[ins.length - 1].focus(); });
      w.appendChild(add);
    }
    return w;
  }
  function listControl(obj, f, onChange) {
    const arr = Array.isArray(obj[f.key]) ? obj[f.key] : (obj[f.key] = []);
    const sub = normFields(f.fields);
    const w = el('div', 'f pf-list');
    w.appendChild(listHead(f, arr.length));
    arr.forEach((it, i) => {
      const card = el('div', 'pf-item');
      const head = el('div', 'pf-item-head');
      head.appendChild(el('span', 'pf-item-n', String(i + 1)));
      const sp = el('span', 'pf-item-sp');
      const up = el('button', 'icon-btn sm', '↑'); up.type = 'button'; up.title = 'Mută mai sus'; up.setAttribute('aria-label', 'Mută mai sus'); up.disabled = i === 0;
      const dn = el('button', 'icon-btn sm', '↓'); dn.type = 'button'; dn.title = 'Mută mai jos'; dn.setAttribute('aria-label', 'Mută mai jos'); dn.disabled = i === arr.length - 1;
      const x = el('button', 'icon-btn sm', '×'); x.type = 'button'; x.title = 'Șterge'; x.setAttribute('aria-label', 'Șterge elementul ' + (i + 1));
      up.addEventListener('click', () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); onChange(); render(); });
      dn.addEventListener('click', () => { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); onChange(); render(); });
      x.addEventListener('click', () => { arr.splice(i, 1); onChange(); render(); });
      head.append(sp, up, dn, x);
      card.appendChild(head);
      const simple = sub.length <= 3 && sub.every(s => !s.hint && !['textarea', 'longtext', 'image', 'list', 'images', 'strings'].includes(s.kind));
      const body = el('div', 'pf-item-body' + (simple ? ' inline' : ''));
      for (const sf of sub) body.appendChild(fieldControl(it, sf, onChange));
      card.appendChild(body);
      w.appendChild(card);
    });
    if (!f.max || arr.length < f.max) {
      const add = el('button', 'btn btn-line btn-sm', '+ ' + (f.itemLabel || 'Adaugă')); add.type = 'button';
      add.addEventListener('click', () => {
        const o = {}; for (const sf of sub) o[sf.key] = emptyValue(sf);
        arr.push(o); onChange(); render();
        const items = document.querySelectorAll('.pe-sec.open .pf-item');
        const last = items[items.length - 1];
        if (last) { const inp = last.querySelector('input:not([type=radio]), textarea, select'); if (inp) inp.focus(); }
      });
      w.appendChild(add);
    }
    return w;
  }

  // ---------- preview ----------
  function schedulePreview() { clearTimeout(pg.renderTimer); pg.renderTimer = setTimeout(renderPreview, 160); }
  function renderPreview() {
    const box = $('pg-preview');
    if (!pg.draft || !P()) return;
    const scroll = box.scrollTop;
    try {
      P().renderPage(box, {
        cafe: cafeForPage(), page: pg.draft, menu: pg.menu, reviews: pg.reviews || [],
        card: { uid: 'preview', name: 'Maria P.', code: 'PF-123456', stamps: 3, rewardsRedeemed: 0, history: [] }, user: null, mode: 'preview'
      });
    } catch (e) {
      console.error(e);
      box.innerHTML = '<p class="note" style="padding:20px">Previzualizarea nu a putut fi afișată.</p>';
    }
    box.scrollTop = scroll;
    // Opening a section scrolls the preview to it.
    if (pg.openId && pg.openId !== pg.shownId) {
      const target = box.querySelector('[data-bp-sec="' + CSS.escape(pg.openId) + '"]');
      if (target) { box.scrollTop = Math.max(0, target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 16); pg.shownId = pg.openId; }
    }
    if (!pg.openId) pg.shownId = null;
  }
  function setMode(mode) {
    pg.mode = mode;
    $('pg-grid').classList.toggle('show-preview', mode === 'preview');
    $('pg-mode-edit').setAttribute('aria-pressed', mode === 'edit' ? 'true' : 'false');
    $('pg-mode-preview').setAttribute('aria-pressed', mode === 'preview' ? 'true' : 'false');
  }
  $('pg-mode-edit').addEventListener('click', () => setMode('edit'));
  $('pg-mode-preview').addEventListener('click', () => {
    setMode('preview'); renderPreview();
    const top = $('pg-grid').getBoundingClientRect().top + window.scrollY - 200;
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  });
  // In preview, links and forms do nothing (page.js should already block them).
  $('pg-preview').addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a) e.preventDefault(); }, true);
  $('pg-preview').addEventListener('submit', e => e.preventDefault(), true);

  // ---------- validate and save ----------
  function errText(e) {
    if (typeof e === 'string') return e;
    if (!e) return '';
    return e.msg || e.message || e.text || e.error || JSON.stringify(e);
  }
  function errSectionId(e) {
    if (!e || typeof e !== 'object') return null;
    if (e.sectionId) return e.sectionId;
    if (Number.isInteger(e.section) && pg.draft.sections[e.section]) return pg.draft.sections[e.section].id;
    if (Number.isInteger(e.index) && pg.draft.sections[e.index]) return pg.draft.sections[e.index].id;
    const m = /sections\.(\d+)|sections\[(\d+)\]/.exec(e.path || '');
    if (m) { const s = pg.draft.sections[+(m[1] || m[2])]; return s ? s.id : null; }
    return null;
  }
  function showErrors(list) {
    const box = $('pg-errors');
    if (!list.length) { box.hidden = true; return; }
    box.innerHTML = '<b>Verifică pagina înainte de salvare:</b>';
    const ul = el('ul');
    for (const e of list.slice(0, 12)) {
      const li = el('li', null, errText(e));
      const id = errSectionId(e);
      if (id) {
        const go = el('button', 'btn-link', 'Deschide'); go.type = 'button';
        go.addEventListener('click', () => { pg.openId = id; setMode('edit'); render(); focusSection(id); });
        li.append(' ', go);
      }
      ul.appendChild(li);
    }
    if (list.length > 12) ul.appendChild(el('li', null, 'și încă ' + (list.length - 12) + '…'));
    box.appendChild(ul);
    box.hidden = false;
    box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  // Firestore rejects undefined; drop it everywhere.
  function noUndef(v) {
    if (Array.isArray(v)) return v.map(noUndef);
    if (v && typeof v === 'object' && typeof v.toDate !== 'function') {
      const o = {};
      for (const k of Object.keys(v)) if (v[k] !== undefined) o[k] = noUndef(v[k]);
      return o;
    }
    return v;
  }
  async function save() {
    if (!pg.draft) return;
    if (S.uploadsPending()) return S.fail('Așteaptă să se încarce pozele.');
    const page = noUndef(S.clone(pg.draft));
    if (!TEMPLATE_IDS.includes(page.template)) page.template = 'clasic';
    // Only the keys the rules allow.
    const doc = { template: page.template, theme: page.theme || {}, cover: page.cover || {}, sections: page.sections || [] };
    let errors = [];
    if (P() && typeof P().validatePage === 'function') {
      try { errors = P().validatePage(doc, state.cafeId) || []; } catch (e) { console.error(e); errors = ['Pagina nu a putut fi verificată.']; }
    }
    if (doc.sections.length > MAX_SECTIONS) errors.push('Cel mult ' + MAX_SECTIONS + ' de secțiuni.');
    showErrors(errors);
    if (errors.length) return;
    const btn = $('pg-save');
    S.setBusy(btn, true, 'Se salvează…');
    try {
      await pageRef().set(Object.assign({}, doc, { updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.currentUser.uid }));
      pg.saved = S.clone(doc);
      pg.base = S.clone(doc);
      // Keep the same draft object: open controls hold references to it. Swap it (and re-render) only when
      // saving normalised something, e.g. an unknown template fell back to 'clasic'.
      if (!S.same(pg.draft, doc)) { pg.draft = S.clone(doc); render(); }
      stateText();
      S.ok('Pagina a fost salvată. Clienții o văd imediat.');
    } catch (e) { S.fail(S.fsErrorMsg(e, 'Nu am putut salva pagina. Încearcă din nou.')); }
    finally { S.setBusy(btn, false); }
  }
  $('pg-save').addEventListener('click', save);
  $('pg-discard').addEventListener('click', () => {
    if (dirty() && !confirm('Renunți la modificările paginii?')) return;
    pg.draft = pg.base ? S.clone(pg.base) : null; pg.openId = null; $('pg-errors').hidden = true; render();
  });
  // Android back button (native app): close the type list, then the open section, then preview mode.
  window.addEventListener('boabe:back', e => {
    if (state.tab !== 'page' || e.defaultPrevented) return;
    if (pg.picker) { pg.picker = false; render(); e.preventDefault(); }
    else if (pg.openId) { pg.openId = null; render(); e.preventDefault(); }
    else if (pg.mode === 'preview') { setMode('edit'); e.preventDefault(); }
  });
  document.addEventListener('boabe:menu-saved', async () => { if (S.menuData) { pg.menu = await S.menuData(); if (state.tab === 'page') schedulePreview(); } });

  S.register('page', {
    async open() {
      if (!pg.base && !pg.loading) return load();
      if (!pg.draft && pg.base) pg.draft = S.clone(pg.base);
      if (S.menuData) { try { pg.menu = await S.menuData(); } catch (_) {} }
      render();
    },
    dirty,
    discard() { pg.draft = null; pg.openId = null; pg.picker = false; },
    onCafe() { if (state.tab === 'page' && pg.draft) schedulePreview(); },
    teardown() { Object.assign(pg, { saved: null, base: null, draft: null, error: null, openId: null, picker: false, menu: null, reviews: null }); }
  });
})();
