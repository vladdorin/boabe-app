// Portafiltru: café page and loyalty card v2 renderer (classic script, no build). Defines window.BoabePage.
// Needs /shared/boabe.js (window.Boabe) loaded first, and /shared/page.css for the styles (all under .bp / .bpc).
// Used by the customer app (real page) and the staff console (live preview, editor forms from SECTION_TYPES).
// Contract: ARCHITECTURE.md, "Versiunea 2". Page and menu content is untrusted: every text goes through esc(),
// every URL through Boabe.safeUrl(), every picture through Boabe.mediaUrl().
(function () {
  'use strict';

  const B = window.Boabe;
  const esc = B.esc;
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const ID_RE = /^[a-z0-9]{4,20}$/;
  const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
  const has = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
  const str = (v, max) => String(v == null ? '' : v).slice(0, max || 10000);
  const arr = v => Array.isArray(v) ? v : [];
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};

  function newId() {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    return Array.from(a, n => 'abcdefghijklmnopqrstuvwxyz0123456789'[n % 36]).join('');
  }
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- icons (our own SVG, safe to inject) ----------
  const svg = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICONS = {
    text: svg('<path d="M5 6h14M5 11h14M5 16h9"/>'),
    story: svg('<path d="M5 4h10l4 4v12H5z"/><path d="M9 11h6M9 15h6"/>'),
    quote: svg('<path d="M7 17c-2 0-3-1.5-3-4 0-3 2-6 5-7M16 17c-2 0-3-1.5-3-4 0-3 2-6 5-7"/>'),
    image: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>'),
    gallery: svg('<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>'),
    menu: svg('<path d="M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H16.5"/><path d="M8.5 3.5c0 1.5 1 1.5 1 3M12.5 3.5c0 1.5 1 1.5 1 3"/>'),
    hours: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    location: svg('<circle cx="12" cy="10" r="3"/><path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/>'),
    social: svg('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>'),
    buttons: svg('<rect x="3" y="6" width="18" height="5" rx="2.5"/><rect x="3" y="14" width="18" height="5" rx="2.5"/>'),
    booking: svg('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3"/>'),
    reviews: svg('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>'),
    faq: svg('<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.4M12 16.8v.2"/>'),
    wifi: svg('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.5a5 5 0 0 1 6.8 0"/><circle cx="12" cy="18.8" r=".9" fill="currentColor"/>'),
    announcement: svg('<path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>'),
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.8l2.85 5.8 6.4.93-4.63 4.5 1.1 6.37L12 17.4l-5.72 3 1.1-6.37-4.63-4.5 6.4-.93z"/></svg>',
    arrow: svg('<path d="M7 17L17 7M9 7h8v8"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>')
  };
  const SOCIAL_ICONS = {
    instagram: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".8" fill="currentColor"/>'),
    facebook: svg('<path d="M14 8h2.5V4.5H14A4 4 0 0 0 10 8.5V11H7.5v3.5H10V21h3.5v-6.5H16l.5-3.5h-3V8.8c0-.5.3-.8.5-.8z"/>'),
    tiktok: svg('<path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 4c.5 2.8 2.3 4.3 5 4.5"/>'),
    youtube: svg('<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10.5 9.5v5l4.3-2.5z" fill="currentColor"/>'),
    website: svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 2.5 14.4 0 17M12 3.5c-2.5 2.6-2.5 14.4 0 17"/>'),
    whatsapp: svg('<path d="M4 20l1.2-4.1A8.5 8.5 0 1 1 8.4 19z"/><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2-1-1 .8a4.6 4.6 0 0 1-2.2-2.2l.8-1-1-2z"/>'),
    email: svg('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/>'),
    phone: svg('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>'),
    maps: ICONS.location,
    custom: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>')
  };
  // Stamp icons for the loyalty card (brand.stampIcon). 'logo' uses the café logo.
  const STAMP_SVG = {
    cana: ICONS.menu,
    boaba: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="6.5" ry="9" transform="rotate(-28 12 12)" fill="currentColor"/><path d="M8.3 5.6c3.8 3.8 3.6 9 7.4 12.8" stroke="rgba(0,0,0,.35)" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
    inima: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>',
    stea: ICONS.star,
    frunza: svg('<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l8-8"/>'),
    croissant: svg('<path d="M3.5 14.5c1-4 4.5-7 8.5-7s7.5 3 8.5 7l-3 1.5-2-4-3.5 4.5-3.5-4.5-2 4z"/>'),
    ceainic: svg('<path d="M6.5 10.5h11c.5 5-1.8 8.5-5.5 8.5s-6-3.5-5.5-8.5z"/><path d="M17.3 12.2c2-.5 3.4.6 3.4 2.2s-1.4 2.8-4 2.4"/><path d="M6.8 12.6 3.6 10.8c-.4 2.2.8 4.6 3.8 5.4"/><path d="M9 10.5a3 3 0 0 1 6 0M12 7.5V6"/>'),
    briosa: svg('<path d="M6.5 13h11l-1.6 7H8.1z"/><path d="M10 13.4l.4 6.4M14 13.4l-.4 6.4"/><path d="M5.6 13c-1-3 1.4-5.6 4-5 .9-2.2 4-2.2 4.8 0 2.6-.6 5 2 4 5"/><circle cx="12" cy="4.8" r="1.1"/>'),
    coroana: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 8.2l4.3 3.5L12 5l3.7 6.7L20 8.2l-1.7 9H5.7z"/><rect fill="currentColor" x="5.7" y="18.4" width="12.6" height="2.1" rx="1"/></svg>'
  };
  const GIFT = svg('<path d="M4.5 11h15v9h-15zM3.5 7.5h17V11h-17zM12 7.5V20"/><path d="M12 7.5C10 4 6.5 4 6.5 6s3.5 1.5 5.5 1.5zm0 0C14 4 17.5 4 17.5 6S14 7.5 12 7.5z"/>');

  // ---------- schema ----------
  const SOCIAL_KINDS = [
    { value: 'instagram', label: 'Instagram' }, { value: 'facebook', label: 'Facebook' }, { value: 'tiktok', label: 'TikTok' },
    { value: 'youtube', label: 'YouTube' }, { value: 'website', label: 'Site' }, { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'email', label: 'Email' }, { value: 'phone', label: 'Telefon' }, { value: 'maps', label: 'Hartă' }, { value: 'custom', label: 'Alt link' }
  ];
  const MENU_TAGS = { nou: 'Nou', popular: 'Popular', vegan: 'Vegan', 'fara-lactoza': 'Fără lactoză', 'fara-gluten': 'Fără gluten', picant: 'Picant' };
  const BOOKING_STATUS = { pending: 'În așteptare', confirmed: 'Confirmată', declined: 'Refuzată', cancelled: 'Anulată' };
  const T = (key, label, max, extra) => Object.assign({ key, label, kind: 'text', max }, extra || {});
  const TA = (key, label, max, extra) => Object.assign({ key, label, kind: 'textarea', max }, extra || {});
  const TITLE = T('title', 'Titlu', 80);

  // Wireframe pictures for the editor's visual pickers (section variants, cover styles). Our own SVG, safe to inject.
  const wf = d => '<svg viewBox="0 0 48 32" fill="currentColor" aria-hidden="true">' + d + '</svg>';
  const rc = (x, y, w, h, o, rx, fill) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (rx == null ? 1.5 : rx) + '"' +
    (o != null ? ' opacity="' + o + '"' : '') + (fill ? ' fill="' + fill + '"' : '') + '/>';
  const ci = (x, y, r, o) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"' + (o != null ? ' opacity="' + o + '"' : '') + '/>';
  const rows = (ys, f) => ys.map(f).join('');
  const PICS = {
    'menu.lista': wf(rows([4, 13, 22], y => rc(4, y, 6, 6, .45) + rc(13, y + .5, 20, 2.5) + rc(13, y + 4, 13, 1.8, .4) + rc(38, y + .5, 6, 2.5))),
    'menu.carduri': wf(rc(4, 3, 19, 15, .45, 2) + rc(4, 21, 14, 2.6) + rc(4, 25.5, 8, 2, .5) + rc(25, 3, 19, 15, .45, 2) + rc(25, 21, 14, 2.6) + rc(25, 25.5, 8, 2, .5)),
    'menu.tabla': wf('<rect x="5.5" y="3.5" width="37" height="25" rx="1" fill="none" stroke="currentColor" stroke-width="3"/>' + rows([9.5, 14.5, 19.5], y => rc(10, y, 15, 2) + rc(33, y, 5, 2))),
    'menu.compact': wf(rows([5, 11.5, 18, 24.5], y => rc(4, y, 13, 2.6) + rc(19, y + 1.4, 16, .9, .45, 0) + rc(37, y, 7, 2.6))),
    'gallery.grila': wf(rc(4, 2, 19, 13, .5) + rc(25, 2, 19, 13, .5) + rc(4, 17, 19, 13, .5) + rc(25, 17, 19, 13, .5)),
    'gallery.carusel': wf(rc(2, 3, 32, 22, .55, 2) + rc(36, 3, 12, 22, .3, 2) + ci(20, 29, 1.3) + ci(24, 29, 1.3, .4) + ci(28, 29, 1.3, .4)),
    'gallery.mozaic': wf(rc(4, 2, 23, 28, .55) + rc(29, 2, 15, 13, .4) + rc(29, 17, 15, 13, .4)),
    'reviews.lista': wf(rc(4, 3, 40, 12, .3, 2) + rc(7, 6, 12, 2.5) + rc(7, 10, 28, 1.8, .5) + rc(4, 17, 40, 12, .3, 2) + rc(7, 20, 12, 2.5) + rc(7, 24, 24, 1.8, .5)),
    'reviews.carusel': wf(rc(2, 4, 32, 24, .3, 2) + rc(6, 8, 14, 3) + rc(6, 14, 24, 2, .5) + rc(6, 18, 20, 2, .5) + rc(36, 4, 12, 24, .18, 2)),
    'hours.lista': wf(rows([6, 14, 22], y => rc(4, y, 16, 2.6) + rc(30, y, 14, 2.6, .55)) + rc(4, 11, 40, .6, .3, 0) + rc(4, 19, 40, .6, .3, 0)),
    'hours.blocuri': wf(rc(4, 3, 19, 12, .25, 2) + rc(7, 6, 9, 1.8, .6) + rc(7, 10, 13, 3) + rc(25, 3, 19, 12, .25, 2) + rc(28, 6, 9, 1.8, .6) + rc(28, 10, 13, 3) + rc(4, 17, 19, 12, .25, 2) + rc(7, 20, 9, 1.8, .6) + rc(7, 24, 13, 3)),
    'hours.centrat': wf(rc(17, 4, 14, 1.8, .55) + rc(10, 7.5, 28, 4) + ci(24, 16, 1) + rc(17, 19.5, 14, 1.8, .55) + rc(10, 23, 28, 4)),
    'social.pastile': wf(rc(4, 6, 14, 7, .5, 3.5) + rc(20, 6, 12, 7, .5, 3.5) + rc(34, 6, 10, 7, .5, 3.5) + rc(4, 16, 17, 7, .5, 3.5) + rc(23, 16, 12, 7, .5, 3.5)),
    'social.butoane': wf(rows([3, 12.5, 22], y => rc(4, y, 40, 7, .3, 2) + ci(8.5, y + 3.5, 2) + rc(13, y + 2.4, 16, 2.2))),
    'social.iconite': wf(ci(11, 16, 5.5, .55) + ci(24, 16, 5.5, .55) + ci(37, 16, 5.5, .55)),
    'buttons.lista': wf(rc(4, 3, 40, 7, .8, 2) + rc(4, 12.5, 40, 7, .8, 2) + rc(4, 22, 40, 7, .8, 2)),
    'buttons.grila': wf(rc(4, 3, 19, 12, .75, 2) + rc(25, 3, 19, 12, .75, 2) + rc(4, 17, 19, 12, .75, 2) + rc(25, 17, 19, 12, .75, 2)),
    'buttons.pastile': wf(rc(5, 7, 17, 7, .8, 3.5) + rc(24, 7, 19, 7, .8, 3.5) + rc(13, 17, 22, 7, .8, 3.5)),
    'text.simplu': wf(rc(4, 5, 22, 4) + rc(4, 13, 40, 2, .5) + rc(4, 17, 40, 2, .5) + rc(4, 21, 30, 2, .5)),
    'text.centrat': wf(rc(13, 5, 22, 4) + rc(20, 11, 8, .9, .6, 0) + rc(6, 15, 36, 2, .5) + rc(8, 19, 32, 2, .5) + rc(13, 23, 22, 2, .5)),
    'text.evidentiat': wf(rc(4, 3, 40, 26, .14, 2) + rc(4, 3, 2.5, 26, .9, 0) + rc(10, 8, 22, 3.5) + rc(10, 15, 30, 2, .5) + rc(10, 19, 30, 2, .5) + rc(10, 23, 20, 2, .5)),
    'quote.accent': wf(rc(0, 3, 48, 26, .85, 0) + rc(7, 10, 32, 3.5, null, 1, '#fff') + rc(7, 16, 26, 3.5, null, 1, '#fff') + rc(7, 23, 12, 2, .7, 1, '#fff')),
    'quote.simplu': wf(rc(4, 6, 2.5, 20, .9, 0) + rc(10, 8, 32, 3.5) + rc(10, 14, 26, 3.5) + rc(10, 22, 12, 2, .5)),
    'quote.card': wf(rc(4, 3, 40, 26, .14, 3) + '<path d="M19 8h4v4c0 2-1 3.5-3 4l-.6-1.2c1-.4 1.5-1.2 1.6-2.3H19zM25 8h4v4c0 2-1 3.5-3 4l-.6-1.2c1-.4 1.5-1.2 1.6-2.3H25z" opacity=".8"/>' + rc(11, 19, 26, 2.6) + rc(17, 24, 14, 1.8, .5)),
    'announcement.info': wf(rc(4, 9, 40, 14, .18, 2.5) + ci(10, 16, 2.2, .7) + rc(15, 14.7, 24, 2.6)),
    'announcement.accent': wf(rc(4, 9, 40, 14, .85, 2.5) + ci(10, 16, 2.2, null).replace('/>', ' fill="#fff"/>') + rc(15, 14.7, 24, 2.6, null, 1, '#fff')),
    'cover.poza': wf(rc(0, 0, 48, 32, .22, 0) + ci(36, 9, 4, .45) + '<path d="M0 23l12-9 10 7 8-5 18 11v5H0z" opacity=".35"/>' + rc(5, 20, 22, 4) + rc(5, 26, 14, 2, .7)),
    'cover.culoare': wf(rc(0, 0, 48, 32, .85, 0) + rc(5, 6, 7, 7, null, 2, '#fff') + rc(5, 18, 24, 4, null, 1, '#fff') + rc(5, 24.5, 16, 2, .7, 1, '#fff')),
    'cover.card': wf(rc(5, 3, 22, 3.5) + rc(5, 8.5, 14, 2, .5) + rc(5, 13, 38, 17, .8, 3) + rows([17.5, 23.5], y => rows([10, 16, 22, 28, 34], x => ci(x, y, 2, .35).replace('/>', ' fill="#fff"/>'))))
      .replace(/fill="#fff" opacity/g, 'opacity'),
    'cover.split': wf(rc(3, 2, 42, 15, .38, 2.5) + ci(11, 17, 5.5) + ci(11, 17, 4, null).replace('/>', ' fill="#fff"/>') + rc(5, 24.5, 22, 3.5) + rc(5, 29.2, 14, 1.8, .5)),
    'cover.centrat': wf(ci(24, 7.5, 4.5) + rc(11, 14.5, 26, 4.5) + rc(19, 21.5, 10, .9, .6, 0) + ci(24, 22, 1.2) + rc(14, 25.5, 20, 2, .5))
  };
  // A select option with a wireframe picture (key into PICS).
  const V = (field, value, label) => ({ value, label, pic: PICS[field + '.' + value] || '' });
  const VARIANT = (type, opts) => ({ key: 'variant', label: 'Aspect', kind: 'select', options: opts.map(([v, l]) => V(type, v, l)) });

  // Field kinds: text, textarea, url, image (R2 path), images (list of R2 paths, max = count), select (options),
  // number (min, max), time ('HH:MM'), list (max = item count; itemFields = fields of each object item,
  // or no itemFields = list of strings, each at most itemMax). `max` on text kinds = maximum length.
  // mediaKind = the ?kind= for Boabe.uploadImage. unique = at most one section of this type makes sense.
  const SECTION_TYPES = {
    announcement: {
      label: 'Anunț', icon: ICONS.announcement, desc: 'Un mesaj scurt, evidențiat, sus în pagină.',
      fields: [TA('text', 'Mesaj', 200), { key: 'tone', label: 'Stil', kind: 'select', options: [V('announcement', 'info', 'Discret'), V('announcement', 'accent', 'Culoarea accent')] }],
      defaults: { text: 'Avem boabe noi de sezon. Întreabă barista!', tone: 'accent' }
    },
    text: {
      label: 'Text', icon: ICONS.text, desc: 'Un titlu și câteva paragrafe.',
      fields: [VARIANT('text', [['simplu', 'Simplu'], ['centrat', 'Centrat'], ['evidentiat', 'Evidențiat']]), TITLE, TA('body', 'Text', 2000, { hint: 'Paragrafele se despart printr-un rând gol. **text** devine îngroșat.' })],
      defaults: { variant: 'simplu', title: 'Despre noi', body: 'Scrie aici câteva rânduri despre cafeneaua ta.' }
    },
    story: {
      label: 'Povestea', icon: ICONS.story, desc: 'Capitole scurte, ca o cronologie.',
      fields: [T('kicker', 'Supratitlu', 40), TITLE, { key: 'chapters', label: 'Capitole', kind: 'list', max: 6, itemFields: [T('k', 'Etichetă', 40), T('title', 'Titlu', 80), TA('body', 'Text', 400), { key: 'image', label: 'Poză', hint: 'opțional', kind: 'image', mediaKind: 'section' }] }],
      defaults: {
        kicker: 'Povestea noastră', title: 'Cum am ajuns aici',
        chapters: [
          { k: 'Începutul', title: 'O idee simplă', body: 'Am vrut un loc unde cafeaua bună nu vine cu reguli.' },
          { k: 'Azi', title: 'Cafeaua ta, cum o vrei', body: 'Boabe proaspăt prăjite, oameni relaxați și loc de stat.' }
        ]
      }
    },
    quote: {
      label: 'Citat', icon: ICONS.quote, desc: 'O frază mare, pe culoarea accent.',
      fields: [VARIANT('quote', [['accent', 'Pe accent'], ['simplu', 'Simplu'], ['card', 'Casetă']]), TA('text', 'Citat', 300), T('author', 'Autor', 80)],
      defaults: { variant: 'accent', text: 'Cafeaua e mai bună când o bei cum îți place.', author: '' }
    },
    image: {
      label: 'Poză', icon: ICONS.image, desc: 'O poză mare, cu o descriere.',
      fields: [{ key: 'image', label: 'Poză', kind: 'image', mediaKind: 'section' }, T('caption', 'Descriere', 120)],
      defaults: { image: '', caption: '' }
    },
    gallery: {
      label: 'Galerie', icon: ICONS.gallery, desc: 'Până la 12 poze.',
      fields: [VARIANT('gallery', [['grila', 'Grilă'], ['carusel', 'Carusel'], ['mozaic', 'Mozaic']]), TITLE, { key: 'images', label: 'Poze', kind: 'images', max: 12, mediaKind: 'gallery' }],
      defaults: { variant: 'grila', title: 'Galerie', images: [] }
    },
    menu: {
      label: 'Meniu', icon: ICONS.menu, desc: 'Meniul cafenelei, din tabul Meniu.', unique: true,
      fields: [VARIANT('menu', [['lista', 'Listă'], ['carduri', 'Carduri cu poze'], ['tabla', 'Table'], ['compact', 'Compact']]), TITLE],
      defaults: { variant: 'lista', title: 'Meniu' }
    },
    hours: {
      label: 'Program', icon: ICONS.hours, desc: 'Zilele și orele de deschidere.',
      fields: [VARIANT('hours', [['lista', 'Listă'], ['blocuri', 'Blocuri'], ['centrat', 'Centrat']]), TITLE, { key: 'rows', label: 'Rânduri', kind: 'list', max: 8, itemFields: [T('days', 'Zile', 40), T('hours', 'Ore', 40)] }, T('note', 'Notă', 120)],
      defaults: { variant: 'lista', title: 'Program', rows: [{ days: 'Luni - Vineri', hours: '08:00 - 20:00' }, { days: 'Sâmbătă - Duminică', hours: '09:00 - 18:00' }], note: '' }
    },
    location: {
      label: 'Locație', icon: ICONS.location, desc: 'Adresa și linkul de hartă.',
      fields: [TITLE, T('address', 'Adresă', 120), T('city', 'Oraș', 60), { key: 'mapsUrl', label: 'Link Google Maps', kind: 'url', max: 500, hint: 'Gol = căutăm adresa pe hartă.' }, TA('note', 'Notă', 200)],
      defaults: { title: 'Vino pe la noi', address: '', city: '', mapsUrl: '', note: '' }
    },
    social: {
      label: 'Social media', icon: ICONS.social, desc: 'Instagram, Facebook, TikTok, site, telefon...',
      fields: [VARIANT('social', [['pastile', 'Pastile'], ['butoane', 'Butoane'], ['iconite', 'Doar iconițe']]), TITLE, { key: 'links', label: 'Linkuri', kind: 'list', max: 10, itemFields: [{ key: 'kind', label: 'Tip', kind: 'select', options: SOCIAL_KINDS }, { key: 'url', label: 'Link, cont, email sau telefon', kind: 'url', max: 500, hint: 'Merge și @cont, email sau număr de telefon.' }, T('label', 'Text afișat', 40)] }],
      defaults: { variant: 'pastile', title: 'Ne găsești și aici', links: [] }
    },
    buttons: {
      label: 'Butoane', icon: ICONS.buttons, desc: 'Butoane mari spre orice link.',
      fields: [VARIANT('buttons', [['lista', 'Unul sub altul'], ['grila', 'Grilă'], ['pastile', 'Pastile']]), { key: 'items', label: 'Butoane', kind: 'list', max: 6, itemFields: [T('label', 'Text', 40), { key: 'url', label: 'Link', kind: 'url', max: 500 }] }],
      defaults: { variant: 'lista', items: [{ label: 'Comandă online', url: '' }] }
    },
    booking: {
      label: 'Rezervări', icon: ICONS.booking, desc: 'Închirierea localului sau rezervări de evenimente.', unique: true,
      fields: [TITLE, TA('body', 'Descriere', 600), { key: 'images', label: 'Poze cu spațiul', hint: 'opțional, până la 6', kind: 'images', max: 6, mediaKind: 'gallery' }, { key: 'types', label: 'Tipuri de eveniment', kind: 'list', max: 8, itemMax: 40 },
        { key: 'open', label: 'De la ora', kind: 'time' }, { key: 'close', label: 'Până la ora', kind: 'time' },
        { key: 'maxHours', label: 'Durata maximă (ore)', kind: 'number', min: 1, max: 12 }, { key: 'maxGuests', label: 'Maximum persoane', kind: 'number', min: 1, max: 500 },
        TA('note', 'Notă', 300)],
      defaults: { title: 'Închiriază localul', body: 'Ateliere, aniversări sau întâlniri de echipă. Trimite o cerere și revenim cu confirmarea.', types: ['Atelier', 'Eveniment privat', 'Corporate'], open: '09:00', close: '21:00', maxHours: 4, maxGuests: 30, note: '' }
    },
    reviews: {
      label: 'Recenzii', icon: ICONS.reviews, desc: 'Stelele și părerile clienților.', unique: true,
      fields: [VARIANT('reviews', [['lista', 'Listă'], ['carusel', 'Carusel']]), TITLE],
      defaults: { variant: 'lista', title: 'Ce spun clienții' }
    },
    faq: {
      label: 'Întrebări', icon: ICONS.faq, desc: 'Întrebări frecvente, cu răspunsuri.',
      fields: [TITLE, { key: 'items', label: 'Întrebări', kind: 'list', max: 12, itemFields: [T('q', 'Întrebare', 120), TA('a', 'Răspuns', 600)] }],
      defaults: { title: 'Întrebări frecvente', items: [{ q: 'Aveți lapte vegetal?', a: 'Da, ovăz și migdale, fără cost în plus.' }] }
    },
    wifi: {
      label: 'Wi-Fi', icon: ICONS.wifi, desc: 'Rețeaua și parola, cu buton de copiere.', unique: true,
      fields: [TITLE, T('network', 'Rețea', 60), T('password', 'Parolă', 60)],
      defaults: { title: 'Wi-Fi', network: '', password: '' }
    }
  };
  // Editor schema for theme and cover (same field format as the sections).
  const FONT_OPTIONS = Object.keys(B.FONTS).map(f => ({ value: f, label: (B.FONT_LABELS && B.FONT_LABELS[f]) || f }));
  const RADIUS_PX = { fara: 0, mic: 8, mediu: 14, mare: 22, extra: 30 };
  const RADIUS_OPTIONS = Object.keys(RADIUS_PX).map(k => ({ value: k, label: (B.RADIUS_LABELS && B.RADIUS_LABELS[k]) || k }));
  const BUTTON_STYLES = ['plin', 'contur', 'pastila', 'umbra'];
  const BUTTON_LABELS = { plin: 'Plin', contur: 'Contur', pastila: 'Pastilă', umbra: 'Cu umbră' };
  const COVER_STYLES = ['poza', 'culoare', 'card', 'split', 'centrat'];
  const COVER_LABELS = { poza: 'Poză mare', culoare: 'Culoare', card: 'Cardul de fidelitate', split: 'Poză și logo', centrat: 'Centrat' };
  const COVER_WITH_IMAGE = ['poza', 'split'];
  const THEME_FIELDS = [
    { key: 'mode', label: 'Mod', kind: 'select', options: [{ value: 'light', label: 'Deschis' }, { value: 'dark', label: 'Întunecat' }] },
    { key: 'bg', label: 'Fundal', kind: 'color' }, { key: 'surface', label: 'Casete', kind: 'color' },
    { key: 'text', label: 'Text', kind: 'color' }, { key: 'accent', label: 'Accent', kind: 'color' },
    { key: 'headFont', label: 'Font titluri', kind: 'select', options: FONT_OPTIONS },
    { key: 'bodyFont', label: 'Font text', kind: 'select', options: FONT_OPTIONS },
    { key: 'radius', label: 'Colțuri', kind: 'select', options: RADIUS_OPTIONS },
    { key: 'buttons', label: 'Butoane', kind: 'select', options: BUTTON_STYLES.map(k => ({ value: k, label: BUTTON_LABELS[k] })) }
  ];
  const COVER_FIELDS = [
    { key: 'style', label: 'Stil', kind: 'select', options: COVER_STYLES.map(k => V('cover', k, COVER_LABELS[k])) },
    { key: 'image', label: 'Poză', kind: 'image', mediaKind: 'cover' },
    T('title', 'Titlu (gol = numele cafenelei)', 80), TA('subtitle', 'Subtitlu', 160)
  ];

  // ---------- templates ----------
  function brandOf(cafe) { return obj(cafe && cafe.brand); }
  function infoOf(cafe) { return obj(cafe && cafe.info); }
  function igHandle(raw) {
    const h = str(raw).trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
    return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h : '';
  }
  // A section of `type` with its defaults, filled from cafe.info where it makes sense.
  function makeSection(type, cafe, id) {
    const def = SECTION_TYPES[type];
    if (!def) return null;
    const s = Object.assign({ id: id || newId(), type, on: true }, clone(def.defaults));
    const info = infoOf(cafe);
    if (type === 'hours' && info.hours) s.rows = [{ days: 'Zilnic', hours: str(info.hours, 40) }];
    if (type === 'location') { s.address = str(info.address, 120); s.city = str(info.city, 60); }
    if (type === 'social') {
      const links = [];
      const ig = igHandle(info.instagram);
      if (ig) links.push({ kind: 'instagram', url: 'https://instagram.com/' + ig, label: '@' + ig });
      if (info.phone) links.push({ kind: 'phone', url: str(info.phone, 40), label: str(info.phone, 40) });
      s.links = links;
    }
    return s;
  }
  function baseTheme(cafe, over) {
    const b = brandOf(cafe);
    return Object.assign({ mode: 'light', bg: '#faf7f2', surface: '#ffffff', text: '#1b1714', accent: HEX.test(b.c1 || '') ? b.c1 : '#0e4a43', headFont: 'Fraunces', bodyFont: 'Manrope', radius: 'mare', buttons: 'plin' }, over || {});
  }
  // Each template: a full theme, a cover style and a starting section list ('type' or ['type', { field overrides }]).
  const TEMPLATES = {
    clasic: {
      label: 'Clasic', desc: 'Copertă cu poză, program, locație, meniu și recenzii.',
      theme: cafe => baseTheme(cafe),
      cover: { style: 'poza' },
      sections: ['announcement', 'hours', 'location', 'menu', 'reviews', 'social']
    },
    minimal: {
      label: 'Minimal', desc: 'Curat, fără poze: text, program, locație.',
      theme: cafe => baseTheme(cafe, { bg: '#ffffff', surface: '#f4f2ef', text: '#161412', headFont: 'Space Grotesk', radius: 'mic', buttons: 'contur' }),
      cover: { style: 'culoare' },
      sections: ['text', 'hours', 'location', ['social', { variant: 'butoane' }]]
    },
    indraznet: {
      label: 'Îndrăzneț', desc: 'Întunecat, cu accent puternic și cardul în prim-plan.',
      theme: cafe => { const b = brandOf(cafe); return baseTheme(cafe, { mode: 'dark', bg: '#121110', surface: '#1f1c1a', text: '#f6f0e9', accent: HEX.test(b.c2 || '') ? b.c2 : '#ffb347', headFont: 'Bebas Neue', radius: 'mediu' }); },
      cover: { style: 'card' },
      sections: [['gallery', { variant: 'mozaic' }], 'menu', 'reviews', 'location', 'social']
    },
    poveste: {
      label: 'Poveste', desc: 'Ca o revistă: povestea, un citat, meniul și rezervări.',
      theme: cafe => baseTheme(cafe, { bg: '#f4ebe6', surface: '#fffaf6', text: '#1f130e', headFont: 'Playfair Display' }),
      cover: { style: 'poza' },
      sections: ['story', 'quote', 'menu', 'booking', 'location', 'social']
    },
    elegant: {
      label: 'Elegant', desc: 'Ivoriu și bronz, titluri editoriale, meniu ca o listă de prețuri.',
      theme: cafe => baseTheme(cafe, { bg: '#f6f1e9', surface: '#fffcf7', text: '#2b2621', accent: '#8c6b3f', headFont: 'DM Serif Display', bodyFont: 'Lora', radius: 'fara', buttons: 'contur' }),
      cover: { style: 'centrat' },
      sections: [['text', { variant: 'centrat' }], ['quote', { variant: 'simplu' }], ['menu', { variant: 'compact' }], 'gallery', ['hours', { variant: 'centrat' }], 'location', ['social', { variant: 'iconite' }]]
    },
    retro: {
      label: 'Retro', desc: 'Crem și roșu de bistro, scris de mână, meniul pe table.',
      theme: cafe => baseTheme(cafe, { bg: '#f6e7c8', surface: '#fff6e3', text: '#3a2316', accent: '#c8423b', headFont: 'Pacifico', bodyFont: 'Manrope', radius: 'mare', buttons: 'pastila' }),
      cover: { style: 'culoare' },
      sections: ['announcement', ['menu', { variant: 'tabla' }], ['hours', { variant: 'blocuri' }], 'reviews', 'location', 'social']
    },
    natura: {
      label: 'Natură', desc: 'Verde de frunză, colțuri moi, meniu cu poze și galerie mozaic.',
      theme: cafe => baseTheme(cafe, { bg: '#eef0e5', surface: '#fafbf5', text: '#1f2a1d', accent: '#3d6b3f', headFont: 'Lora', bodyFont: 'Manrope', radius: 'extra' }),
      cover: { style: 'split' },
      sections: ['story', ['gallery', { variant: 'mozaic' }], ['menu', { variant: 'carduri' }], 'hours', 'location', 'social']
    },
    urban: {
      label: 'Urban', desc: 'Beton și galben, colțuri drepte, butoane cu umbră.',
      theme: cafe => baseTheme(cafe, { bg: '#ecebe7', surface: '#ffffff', text: '#111111', accent: '#ffd23f', headFont: 'Space Grotesk', bodyFont: 'Manrope', radius: 'fara', buttons: 'umbra' }),
      cover: { style: 'poza' },
      sections: ['announcement', ['gallery', { variant: 'carusel' }], ['menu', { variant: 'compact' }], ['buttons', { variant: 'grila' }], 'location', ['social', { variant: 'butoane' }]]
    },
    pastel: {
      label: 'Pastel', desc: 'Roz pudrat, litere rotunde, carduri moi și recenzii în carusel.',
      theme: cafe => baseTheme(cafe, { bg: '#fdf2f5', surface: '#ffffff', text: '#3b2a3a', accent: '#b4527a', headFont: 'Quicksand', bodyFont: 'Quicksand', radius: 'extra', buttons: 'pastila' }),
      cover: { style: 'centrat' },
      sections: [['announcement', { tone: 'info' }], ['text', { variant: 'centrat' }], ['menu', { variant: 'carduri' }], 'gallery', ['reviews', { variant: 'carusel' }], 'faq']
    },
    noapte: {
      label: 'Noapte', desc: 'Albastru de miezul nopții și auriu, pentru seri și evenimente.',
      theme: cafe => baseTheme(cafe, { mode: 'dark', bg: '#0e1020', surface: '#191c33', text: '#eceaf6', accent: '#d9b25f', headFont: 'Playfair Display', bodyFont: 'Manrope', radius: 'mediu', buttons: 'contur' }),
      cover: { style: 'split' },
      sections: ['announcement', 'menu', ['gallery', { variant: 'carusel' }], 'booking', ['reviews', { variant: 'carusel' }], ['hours', { variant: 'centrat' }], 'location']
    }
  };
  const TEMPLATE_LIST = Object.keys(TEMPLATES).map(k => ({ value: k, label: TEMPLATES[k].label, desc: TEMPLATES[k].desc }));

  // New page from a template (replaces theme, cover and sections). Fresh section ids.
  function applyTemplate(name, cafe, ids) {
    const t = TEMPLATES[name] || TEMPLATES.clasic;
    return {
      template: TEMPLATES[name] ? name : 'clasic',
      theme: t.theme(cafe),
      cover: Object.assign({ image: '', title: '', subtitle: '', style: 'poza' }, t.cover),
      sections: t.sections.map((spec, i) => {
        const [type, over] = Array.isArray(spec) ? spec : [spec, null];
        return Object.assign(makeSection(type, cafe, ids ? ids(type, i) : undefined), over || {});
      })
    };
  }
  // The page shown when cafes/{id}/site/page is missing: built from info, no pictures, stable ids.
  function defaultPage(cafe) {
    const p = applyTemplate('clasic', cafe, type => 'def' + type.slice(0, 10));
    p.cover.style = 'card';
    p.sections = p.sections.filter(s => s.type !== 'announcement'
      && !(s.type === 'hours' && !infoOf(cafe).hours)
      && !(s.type === 'location' && !s.address && !s.city)
      && !(s.type === 'social' && !s.links.length));
    return p;
  }

  // Page with safe defaults for every missing piece (render never trusts the shape).
  function normalizePage(page, cafe) {
    const p = obj(page);
    const theme = Object.assign(baseTheme(cafe), obj(p.theme));
    const t = baseTheme(cafe);
    for (const k of ['bg', 'surface', 'text', 'accent']) if (!HEX.test(theme[k] || '')) theme[k] = t[k];
    if (!B.FONTS[theme.headFont]) theme.headFont = t.headFont;
    if (!B.FONTS[theme.bodyFont]) theme.bodyFont = t.bodyFont;
    if (!has(RADIUS_PX, theme.radius)) theme.radius = 'mare';
    if (!BUTTON_STYLES.includes(theme.buttons)) theme.buttons = 'plin';
    if (theme.mode !== 'dark') theme.mode = 'light';
    const cover = Object.assign({ image: '', title: '', subtitle: '', style: 'poza' }, obj(p.cover));
    if (!COVER_STYLES.includes(cover.style)) cover.style = 'poza';
    const sections = arr(p.sections).slice(0, B.LIMITS.sectionsMax || 30)
      .filter(s => s && typeof s === 'object' && SECTION_TYPES[s.type])
      .map((s, i) => Object.assign({}, s, { id: ID_RE.test(s.id || '') ? s.id : 'sec' + i }));
    return { template: TEMPLATES[p.template] ? p.template : 'clasic', theme, cover, sections };
  }

  // ---------- theme ----------
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function mix(a, b, t) {
    const x = hexRgb(a), y = hexRgb(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  // CSS custom properties for a page theme (put them in a style attribute or on .bp).
  function themeVars(theme) {
    const t = Object.assign(baseTheme(null), obj(theme));
    const ok = k => HEX.test(t[k] || '');
    const bg = ok('bg') ? t.bg : '#faf7f2', surface = ok('surface') ? t.surface : '#ffffff';
    const text = ok('text') ? t.text : '#1b1714', accent = ok('accent') ? t.accent : '#0e4a43';
    const r = has(RADIUS_PX, t.radius) ? RADIUS_PX[t.radius] : 22;
    return '--bp-bg:' + bg + ';--bp-surface:' + surface + ';--bp-text:' + text + ';--bp-muted:' + mix(text, bg, 0.38) +
      ';--bp-line:' + mix(bg, text, 0.13) + ';--bp-soft:' + mix(bg, text, 0.06) + ';--bp-accent:' + accent + ';--bp-on-accent:' + B.onColor(accent) +
      ';--bp-accent-text:' + (Math.abs(B.luminance(accent) - B.luminance(bg)) < 0.18 ? text : accent) +
      ';--bp-head:' + (B.FONTS[t.headFont] || B.FONTS.Fraunces) + ';--bp-body:' + (B.FONTS[t.bodyFont] || B.FONTS.Manrope) +
      ';--bp-r:' + r + 'px;--bp-r-sm:' + (r ? Math.max(6, Math.round(r * 0.6)) : 0) + 'px;color-scheme:' + (t.mode === 'dark' ? 'dark' : 'light');
  }

  // ---------- links ----------
  // A social link (kind + what the café typed: URL, @handle, email, phone) as a safe href, or ''.
  function socialHref(kind, raw) {
    const v = str(raw).trim();
    if (!v) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return B.safeUrl(v);
    const digits = v.replace(/[^\d+]/g, '');
    switch (kind) {
      case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? B.safeUrl('mailto:' + v) : '';
      case 'phone': return digits.length >= 6 ? B.safeUrl('tel:' + digits) : '';
      case 'whatsapp': { let d = digits.replace(/^\+/, ''); if (/^07\d{8}$/.test(d)) d = '4' + d; return d.length >= 8 ? 'https://wa.me/' + d : ''; }
      case 'instagram': { const h = igHandle(v); return h ? 'https://instagram.com/' + h : ''; }
      case 'tiktok': { const h = v.replace(/^@/, ''); return /^[A-Za-z0-9._]{1,30}$/.test(h) ? 'https://www.tiktok.com/@' + h : ''; }
      case 'facebook': { const h = v.replace(/^@/, ''); return /^[A-Za-z0-9.]{1,60}$/.test(h) ? 'https://facebook.com/' + h : ''; }
      default: return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]\S*)?$/i.test(v) ? B.safeUrl('https://' + v) : '';
    }
  }
  function linkAttrs(href) {
    if (!href) return '';
    const ext = /^https?:/i.test(href);
    return ' href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : '');
  }
  function mapsHref(s, cafe) {
    const u = B.safeUrl(s.mapsUrl);
    if (u) return u;
    const q = [cafe && cafe.name, s.address, s.city].filter(Boolean).join(' ');
    return s.address || s.city ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q) : '';
  }

  // ---------- loyalty card v2 ----------
  function program(cafe) {
    const p = obj(cafe && cafe.program);
    const L = B.LIMITS;
    const n = Number.isInteger(p.stamps) ? Math.min(L.stampsMax, Math.max(L.stampsMin, p.stamps)) : 9;
    return { stamps: n, reward: str(p.reward || 'O cafea din partea casei', 60), expireMonths: p.expireMonths || 0 };
  }
  function cardLogo(cafe, cls) {
    const b = brandOf(cafe);
    const c2 = HEX.test(b.c2 || '') ? b.c2 : '#ffb347';
    const src = B.mediaUrl(b.logo);
    return '<span class="bpc-logo' + (cls ? ' ' + cls : '') + '" style="background:' + c2 + ';color:' + B.onColor(c2) + '">' +
      (src ? '<img src="' + esc(src) + '" alt="">' : esc(str(b.ini || B.initials(cafe && cafe.name), 3))) + '</span>';
  }
  function stampIcon(cafe) {
    const b = brandOf(cafe);
    if (b.stampIcon === 'logo') { const src = B.mediaUrl(b.logo); if (src) return '<img src="' + esc(src) + '" alt="">'; }
    return STAMP_SVG[b.stampIcon] || STAMP_SVG.cana;
  }
  // The stamp slots (n + 1 gift slot). pop = { from, to } animates the new ones.
  function slotsHtml(cafe, live, pop, maxCols) {
    const p = program(cafe), b = brandOf(cafe);
    const shape = B.STAMP_SHAPES.includes(b.stampShape) ? b.stampShape : 'cerc';
    const full = live >= p.stamps, slots = p.stamps + 1;
    let cols = slots > 7 ? Math.ceil(slots / 2) : slots;
    if (maxCols && cols > maxCols) cols = slots > 2 * maxCols ? maxCols + 1 : maxCols;
    const icon = stampIcon(cafe);
    let h = '<div class="bpc-stamps" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))" role="img" aria-label="' + live + ' din ' + p.stamps + ' ștampile">';
    for (let i = 0; i < slots; i++) {
      const gift = i === p.stamps;
      const on = gift ? full : i < live;
      const popped = pop && on && (gift ? pop.to >= p.stamps && pop.from < p.stamps : i >= pop.from && i < pop.to);
      h += '<span class="bpc-slot bpc-' + shape + (gift ? ' bpc-gift' : '') + (on ? ' bpc-on' : '') + (popped ? ' bpc-just' : '') + '"' +
        (popped && gift ? ' style="animation-delay:.25s"' : '') + '>' + (gift ? GIFT : on ? icon : '') + '</span>';
    }
    return h + '</div>';
  }
  // Card v2. opts: { size: 'big' | 'small', tag: 'div' | 'button', attrs (extra HTML attributes, already escaped),
  // stamps (override, e.g. a demo count in the editor), pop, rewardText (big card line under the stamps), label }.
  function cardHtml(cafe, card, opts) {
    opts = opts || {};
    const b = brandOf(cafe), p = program(cafe);
    const name = str(cafe && cafe.name, 40);
    const live = Math.min(p.stamps, typeof opts.stamps === 'number' ? opts.stamps : card ? B.liveStamps(card, p) : 0);
    const ready = live >= p.stamps;
    const layout = B.LAYOUTS.includes(b.layout) ? b.layout : 'clasic';
    const showName = b.showName !== false;
    const small = opts.size === 'small';
    const tag = opts.tag === 'button' ? 'button' : 'div';
    const label = opts.label || (name + ', ' + (ready ? 'recompensă gata' : live + ' din ' + p.stamps + ' ștampile'));
    let inner;
    const nameHtml = showName ? '<span class="bpc-name">' + esc(name) + '</span>' : '<span class="bpc-name bpc-sr">' + esc(name) + '</span>';
    const deco = layout === 'premium' ? '<span class="bpc-shine" aria-hidden="true"></span>' : '';
    if (small) {
      let dots = '';
      for (let i = 0; i < p.stamps; i++) dots += '<i' + (i < live ? ' class="bpc-on"' : '') + '></i>';
      const status = '<span>' + (ready ? '<span class="bpc-badge">Recompensă gata</span>' : live + ' / ' + p.stamps + ' ștampile') + '</span>';
      const foot = '<div class="bpc-foot">' + status + '<span class="bpc-dots" aria-hidden="true">' + dots + '</span></div>';
      if (layout === 'polaroid') {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + '</div><div class="bpc-cap">' + nameHtml + foot + '</div>';
      } else if (layout === 'impartit') {
        inner = '<div class="bpc-side">' + cardLogo(cafe) + '<span class="bpc-big">' + live + '<small>/' + p.stamps + '</small></span></div>' +
          '<div class="bpc-main">' + nameHtml + '<div class="bpc-foot">' + (ready ? '<span class="bpc-badge">Recompensă gata</span>' : '<span>ștampile</span>') + '<span class="bpc-dots" aria-hidden="true">' + dots + '</span></div></div>';
      } else {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + nameHtml + '</div>' + (layout === 'bilet' ? '<div class="bpc-tear" aria-hidden="true"></div>' : '') + foot;
      }
    } else {
      const reward = opts.rewardText != null ? opts.rewardText : p.stamps + ' ștampile = ' + p.reward;
      const count = '<span class="bpc-count">' + live + ' / ' + p.stamps + '</span>';
      const rew = reward ? '<div class="bpc-rew">' + esc(reward) + '</div>' : '';
      if (layout === 'minimal') {
        inner = '<div class="bpc-top">' + nameHtml + '<span class="bpc-big">' + live + '<small>/' + p.stamps + '</small></span></div>' +
          '<div class="bpc-bar" aria-hidden="true"><i style="width:' + Math.round(live / p.stamps * 100) + '%"></i></div>' + slotsHtml(cafe, live, opts.pop) + rew;
      } else if (layout === 'centrat') {
        inner = '<div class="bpc-top">' + cardLogo(cafe, 'bpc-logo-l') + nameHtml + count + '</div>' + slotsHtml(cafe, live, opts.pop) + rew;
      } else if (layout === 'poza') {
        inner = '<div class="bpc-space"></div><div class="bpc-top">' + cardLogo(cafe) + nameHtml + count + '</div>' + slotsHtml(cafe, live, opts.pop) + rew;
      } else if (layout === 'bilet') {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + nameHtml + count + '</div><div class="bpc-tear" aria-hidden="true"></div>' + slotsHtml(cafe, live, opts.pop) + rew;
      } else if (layout === 'polaroid') {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + count + '</div>' + slotsHtml(cafe, live, opts.pop) + rew +
          '<div class="bpc-cap">' + nameHtml + '</div>';
      } else if (layout === 'premium') {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + nameHtml + count + '</div><span class="bpc-chip" aria-hidden="true"></span>' + slotsHtml(cafe, live, opts.pop) + rew;
      } else if (layout === 'impartit') {
        inner = '<div class="bpc-split"><div class="bpc-side">' + cardLogo(cafe) + nameHtml + '<span class="bpc-big">' + live + '<small>/' + p.stamps + '</small></span></div>' +
          '<div class="bpc-main">' + slotsHtml(cafe, live, opts.pop, 4) + rew + '</div></div>';
      } else {
        inner = '<div class="bpc-top">' + cardLogo(cafe) + nameHtml + count + '</div>' + slotsHtml(cafe, live, opts.pop) + rew;
      }
    }
    return '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="bpc bpc-' + layout + (small ? ' bpc-small' : ' bpc-big') + (ready ? ' bpc-ready' : '') + (showName ? '' : ' bpc-noname') + '"' +
      ' style="' + B.cardStyle(b) + '" aria-label="' + esc(label) + '"' + (opts.attrs ? ' ' + opts.attrs : '') + '>' + inner + deco + '</' + tag + '>';
  }

  // ---------- section renderers ----------
  function richText(body) {
    return str(body, 2000).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
      .map(p => '<p>' + esc(p).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>') + '</p>').join('');
  }
  const head = (title, kicker) => (kicker ? '<span class="bp-kicker">' + esc(str(kicker, 40)) + '</span>' : '') + (title ? '<h2 class="bp-h">' + esc(str(title, 80)) + '</h2>' : '');
  function starsHtml(n, cls) {
    let h = '<span class="bp-stars' + (cls ? ' ' + cls : '') + '" role="img" aria-label="' + esc(String(n)) + ' din 5 stele">';
    for (let i = 1; i <= 5; i++) h += '<span class="' + (n >= i - 0.25 ? 'bp-on' : n >= i - 0.75 ? 'bp-half' : '') + '">' + ICONS.star + '</span>';
    return h + '</span>';
  }
  function fmtDay(v) {
    const d = B.toDate(v);
    return d ? d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }
  function todayStr(now) {
    const d = now || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const mins = t => TIME_RE.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : null;
  const plural = (n, one, many) => n === 1 ? one : many;
  const formErr = id => '<p class="bp-err" data-bp-err="' + esc(id) + '" hidden></p>';
  // The section's display variant, or the first option of its schema (the original look).
  function variantOf(s) {
    const f = (SECTION_TYPES[s.type] && SECTION_TYPES[s.type].fields || []).find(x => x.key === 'variant');
    if (!f) return '';
    return f.options.some(o => o.value === s.variant) ? s.variant : f.options[0].value;
  }

  const R = {};
  R.announcement = s => s.text ? '<div class="bp-ann bp-ann-' + (s.tone === 'info' ? 'info' : 'accent') + '">' + ICONS.announcement + '<p>' + esc(str(s.text, 200)) + '</p></div>' : '';
  R.text = s => s.title || s.body ? '<div class="bp-text bp-text-' + variantOf(s) + '">' + head(s.title) + '<div class="bp-rich">' + richText(s.body) + '</div></div>' : '';
  R.story = s => {
    const ch = arr(s.chapters).slice(0, 6).filter(c => c && (c.title || c.body));
    return head(s.title, s.kicker) + (ch.length ? '<ol class="bp-chapters">' + ch.map(c =>
      '<li>' + (B.mediaUrl(c.image) ? '<img class="bp-chimg" src="' + esc(B.mediaUrl(c.image)) + '" alt="" loading="lazy" data-bp-act="zoom" data-src="' + esc(B.mediaUrl(c.image)) + '">' : '') + (c.k ? '<span class="bp-k">' + esc(str(c.k, 40)) + '</span>' : '') + (c.title ? '<h3>' + esc(str(c.title, 80)) + '</h3>' : '') + (c.body ? '<p>' + esc(str(c.body, 400)) + '</p>' : '') + '</li>').join('') + '</ol>' : '');
  };
  R.quote = s => s.text ? '<blockquote class="bp-quote bp-quote-' + variantOf(s) + '"><span aria-hidden="true">“</span><p>' + esc(str(s.text, 300)) + '</p>' + (s.author ? '<cite>' + esc(str(s.author, 80)) + '</cite>' : '') + '</blockquote>' : '';
  R.image = (s, c) => {
    const src = B.mediaUrl(s.image);
    if (!src) return c.mode === 'preview' ? '<div class="bp-ph">' + ICONS.image + 'Adaugă o poză</div>' : '';
    return '<figure class="bp-fig"><img src="' + esc(src) + '" alt="' + esc(str(s.caption, 120)) + '" loading="lazy" data-bp-act="zoom" data-src="' + esc(src) + '">' + (s.caption ? '<figcaption>' + esc(str(s.caption, 120)) + '</figcaption>' : '') + '</figure>';
  };
  R.gallery = (s, c) => {
    const imgs = arr(s.images).slice(0, 12).map(B.mediaUrl).filter(Boolean);
    if (!imgs.length) return c.mode === 'preview' ? head(s.title) + '<div class="bp-ph">' + ICONS.gallery + 'Adaugă poze în galerie</div>' : '';
    const v = variantOf(s);
    const cls = v === 'grila' ? 'bp-gal bp-gal-' + Math.min(imgs.length, 3) : v === 'carusel' ? 'bp-gcar' : 'bp-gmoz bp-gmoz-' + Math.min(imgs.length, 5);
    return head(s.title) + '<div class="' + cls + '">' + imgs.map(u => '<img src="' + esc(u) + '" alt="" loading="lazy" data-bp-act="zoom" data-src="' + esc(u) + '">').join('') + '</div>';
  };
  R.hours = s => {
    const rows = arr(s.rows).slice(0, 8).filter(r => r && (r.days || r.hours));
    if (!rows.length && !s.note) return '';
    const v = variantOf(s);
    const note = s.note ? '<p class="bp-note">' + esc(str(s.note, 120)) + '</p>' : '';
    const dl = cls => '<dl class="' + cls + '">' + rows.map(r => '<div><dt>' + esc(str(r.days, 40)) + '</dt><dd>' + esc(str(r.hours, 40)) + '</dd></div>').join('') + '</dl>';
    if (v === 'blocuri') return head(s.title) + dl('bp-hblocks') + note;
    if (v === 'centrat') return '<div class="bp-hcenter">' + head(s.title) + dl('bp-hcen') + note + '</div>';
    return head(s.title) + '<div class="bp-card">' + dl('bp-hours') + note + '</div>';
  };
  R.location = (s, c) => {
    if (!s.address && !s.city && !s.note) return c.mode === 'preview' ? head(s.title) + '<div class="bp-ph">' + ICONS.location + 'Completează adresa</div>' : '';
    const href = mapsHref(s, c.cafe);
    return head(s.title) + '<div class="bp-card bp-loc"><span class="bp-ico">' + ICONS.location + '</span><div><strong>' + esc(str(s.address, 120)) + '</strong>' +
      (s.city ? '<small>' + esc(str(s.city, 60)) + '</small>' : '') + '</div></div>' +
      (s.note ? '<p class="bp-note">' + esc(str(s.note, 200)) + '</p>' : '') +
      (href ? '<a class="bp-btn"' + linkAttrs(href) + '>Deschide harta ' + ICONS.arrow + '</a>' : '');
  };
  R.social = (s, c) => {
    const links = arr(s.links).slice(0, 10).map(l => ({ l: obj(l), href: socialHref(obj(l).kind, obj(l).url) })).filter(x => x.href);
    if (!links.length) return c.mode === 'preview' ? head(s.title) + '<div class="bp-ph">' + ICONS.social + 'Adaugă linkuri</div>' : '';
    const v = variantOf(s);
    return head(s.title) + '<div class="bp-social bp-social-' + v + '">' + links.map(({ l, href }) => {
      const kind = SOCIAL_ICONS[l.kind] ? l.kind : 'custom';
      const lab = str(l.label, 40) || (SOCIAL_KINDS.find(k => k.value === kind) || {}).label || 'Link';
      if (v === 'iconite') return '<a class="bp-icon-link"' + linkAttrs(href) + ' aria-label="' + esc(lab) + '" title="' + esc(lab) + '">' + SOCIAL_ICONS[kind] + '</a>';
      if (v === 'butoane') return '<a class="bp-row-link"' + linkAttrs(href) + '><span class="bp-ico">' + SOCIAL_ICONS[kind] + '</span><span>' + esc(lab) + '</span>' + ICONS.arrow + '</a>';
      return '<a class="bp-chip-link"' + linkAttrs(href) + '>' + SOCIAL_ICONS[kind] + '<span>' + esc(lab) + '</span></a>';
    }).join('') + '</div>';
  };
  R.buttons = (s, c) => {
    const items = arr(s.items).slice(0, 6).map(i => ({ i: obj(i), href: B.safeUrl(obj(i).url) })).filter(x => x.i.label && (x.href || c.mode === 'preview'));
    if (!items.length) return '';
    return '<div class="bp-btns bp-btns-' + variantOf(s) + '">' + items.map(({ i, href }) => '<a class="bp-btn"' + (href ? linkAttrs(href) : ' role="link" aria-disabled="true"') + '>' + esc(str(i.label, 40)) + ' ' + ICONS.arrow + '</a>').join('') + '</div>';
  };
  R.faq = s => {
    const items = arr(s.items).slice(0, 12).filter(i => i && i.q);
    if (!items.length) return '';
    return head(s.title) + '<div class="bp-faq">' + items.map(i => '<details><summary>' + esc(str(i.q, 120)) + '</summary><p>' + esc(str(i.a, 600)) + '</p></details>').join('') + '</div>';
  };
  R.wifi = (s, c) => {
    if (!s.network && !s.password) return c.mode === 'preview' ? head(s.title) + '<div class="bp-ph">' + ICONS.wifi + 'Completează rețeaua și parola</div>' : '';
    return head(s.title) + '<div class="bp-card bp-wifi"><span class="bp-ico">' + ICONS.wifi + '</span><div><small>Rețea</small><strong>' + esc(str(s.network, 60)) + '</strong>' +
      (s.password ? '<small>Parolă</small><strong class="bp-mono">' + esc(str(s.password, 60)) + '</strong>' : '') + '</div>' +
      (s.password ? '<button type="button" class="bp-btn bp-btn-sm" data-bp-act="copy" data-text="' + esc(str(s.password, 60)) + '">' + ICONS.copy + 'Copiază</button>' : '') + '</div>';
  };

  // Menu: category chips + items. The open category is local UI state (works in preview too).
  function normalizeMenu(menu) {
    const m = obj(menu);
    return {
      currency: str(m.currency || 'lei', 8),
      categories: arr(m.categories).slice(0, 30).map(c => obj(c)).filter(c => c.name).map((c, i) => ({
        id: str(c.id || 'c' + i, 20), name: str(c.name, 40),
        items: arr(c.items).slice(0, 60).map(x => obj(x)).filter(x => x.name)
      }))
    };
  }
  function menuItemHtml(it, m) {
    const img = B.mediaUrl(it.image);
    const off = it.available === false;
    const tags = arr(it.tags).slice(0, 4).filter(t => MENU_TAGS[t]);
    return '<div class="bp-item' + (off ? ' bp-off' : '') + '">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" data-bp-act="zoom" data-src="' + esc(img) + '">' : '') +
      '<div class="bp-item-main"><div class="bp-item-row"><strong>' + esc(str(it.name, 60)) + '</strong>' +
      (it.price ? '<span class="bp-price">' + esc(str(it.price, 20)) + ' <small>' + esc(m.currency) + '</small></span>' : '') + '</div>' +
      (it.desc ? '<p>' + esc(str(it.desc, 200)) + '</p>' : '') + tagsHtml(tags, off) + '</div></div>';
  }
  function tagsHtml(tags, off) {
    return tags.length || off ? '<div class="bp-tags">' + (off ? '<span class="bp-tag bp-tag-off">Indisponibil acum</span>' : '') + tags.map(t => '<span class="bp-tag bp-tag-' + t + '">' + esc(MENU_TAGS[t]) + '</span>').join('') + '</div>' : '';
  }
  // Product card (variant 'carduri'): photo on top, or the first letter on a soft tile.
  function menuCardHtml(it, m) {
    const img = B.mediaUrl(it.image);
    const off = it.available === false;
    const tags = arr(it.tags).slice(0, 4).filter(t => MENU_TAGS[t]);
    const name = str(it.name, 60);
    return '<div class="bp-mcard' + (off ? ' bp-off' : '') + '">' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" data-bp-act="zoom" data-src="' + esc(img) + '">' : '<span class="bp-mcard-ph" aria-hidden="true">' + esc(name.slice(0, 1).toUpperCase()) + '</span>') +
      '<div class="bp-mcard-b"><strong>' + esc(name) + '</strong>' + (it.desc ? '<p>' + esc(str(it.desc, 200)) + '</p>' : '') + tagsHtml(tags, off) +
      (it.price ? '<span class="bp-price">' + esc(str(it.price, 20)) + ' <small>' + esc(m.currency) + '</small></span>' : '') + '</div></div>';
  }
  function catChips(cats, cur, act) {
    return cats.length > 1 ? '<div class="bp-chips" role="tablist" aria-label="Categorii">' + cats.map(x =>
      '<button type="button" role="tab" class="bp-chip' + (x === cur ? ' bp-on' : '') + '" aria-selected="' + (x === cur) + '" data-bp-act="' + act + '" data-cat="' + esc(x.id) + '">' + esc(x.name) + '</button>').join('') + '</div>' : '';
  }
  R.menu = (s, c) => {
    const m = normalizeMenu(c.menu);
    const cats = m.categories.filter(x => x.items.length);
    if (!cats.length) return c.mode === 'preview' ? head(s.title) + '<div class="bp-ph">' + ICONS.menu + 'Meniul se completează din tabul Meniu</div>' : '';
    const st = c.st.menuCat || (c.st.menuCat = {});
    const cur = cats.find(x => x.id === st[s.id]) || cats[0];
    const v = variantOf(s);
    if (v === 'tabla') {
      // Swipeable boards, like the menu boards of the pilot (one per category).
      return head(s.title) + catChips(cats, cur, 'board-cat') + '<div class="bp-boards">' + cats.map(x =>
        '<section class="bp-board" data-cat="' + esc(x.id) + '"><h3>' + esc(x.name) + '</h3>' + x.items.map(it =>
          '<div class="bp-board-row' + (it.available === false ? ' bp-off' : '') + '"><span>' + esc(str(it.name, 60)) + '</span>' + (it.price ? '<span>' + esc(str(it.price, 20)) + '</span>' : '') + '</div>').join('') +
        '<p class="bp-board-foot">' + esc(str(c.cafe && c.cafe.name, 40)) + ' · ' + esc(m.currency) + '</p></section>').join('') + '</div>';
    }
    if (v === 'compact') {
      return head(s.title) + '<div class="bp-card bp-mcompact">' + cats.map(x => '<h3 class="bp-menu-cat">' + esc(x.name) + '</h3>' + x.items.map(it =>
        '<div class="bp-crow' + (it.available === false ? ' bp-off' : '') + '"><span class="bp-crow-n">' + esc(str(it.name, 60)) + '</span><i aria-hidden="true"></i>' +
        (it.price ? '<span class="bp-price">' + esc(str(it.price, 20)) + ' <small>' + esc(m.currency) + '</small></span>' : '') + '</div>' +
        (it.desc ? '<p class="bp-crow-d">' + esc(str(it.desc, 200)) + '</p>' : '')).join('')).join('') + '</div>';
    }
    if (v === 'carduri') {
      return head(s.title) + catChips(cats, cur, 'menu-cat') + '<div class="bp-mcards" role="tabpanel">' + cur.items.map(it => menuCardHtml(it, m)).join('') + '</div>';
    }
    return head(s.title) + catChips(cats, cur, 'menu-cat') +
      '<div class="bp-card bp-menu" role="tabpanel"><h3 class="bp-menu-cat">' + esc(cur.name) + '</h3>' + cur.items.map(it => menuItemHtml(it, m)).join('') + '</div>';
  };

  // Reviews: summary, list (hidden skipped, replies shown), write / edit / delete through onAction.
  function visibleReviews(list) {
    return arr(list).filter(r => r && !r.hidden && r.stars >= 1 && r.stars <= 5)
      .sort((a, b) => (B.toDate(b.updatedAt || b.createdAt) || 0) - (B.toDate(a.updatedAt || a.createdAt) || 0));
  }
  function ratingOf(cafe, list) {
    const r = obj(cafe && cafe.rating);
    if (r.count > 0 && r.avg > 0) return { avg: +r.avg, count: r.count };
    const v = visibleReviews(list);
    return v.length ? { avg: Math.round(v.reduce((a, x) => a + x.stars, 0) / v.length * 10) / 10, count: v.length } : { avg: 0, count: 0 };
  }
  function reviewForm(s, mine, c) {
    const stars = c.st.reviewStars || (mine ? mine.stars : 0);
    let pick = '<div class="bp-pick" role="radiogroup" aria-label="Câte stele">';
    for (let i = 1; i <= 5; i++) pick += '<label class="' + (i <= stars ? 'bp-on' : '') + '"><input type="radio" name="stars" value="' + i + '" data-bp-f="rv-stars"' + (i === stars ? ' checked' : '') + '><span class="bp-sr">' + i + ' ' + plural(i, 'stea', 'stele') + '</span>' + ICONS.star + '</label>';
    pick += '</div>';
    return '<form class="bp-form bp-rv-form" data-bp-form="review" data-sec="' + esc(s.id) + '">' + pick +
      '<label class="bp-field">Părerea ta (opțional)<textarea name="text" rows="4" maxlength="' + (B.LIMITS.reviewMax || 1000) + '" data-bp-f="rv-text" placeholder="Ce ți-a plăcut? Ce am putea face mai bine?">' + esc(mine ? str(mine.text, 1000) : '') + '</textarea></label>' +
      formErr('review') +
      '<div class="bp-row"><button type="submit" class="bp-btn bp-btn-acc">' + (mine ? 'Salvează recenzia' : 'Trimite recenzia') + '</button>' +
      '<button type="button" class="bp-btn bp-btn-ghost" data-bp-act="review-cancel">Renunță</button></div>' +
      (mine ? '<button type="button" class="bp-link bp-danger" data-bp-act="review-delete">Șterge recenzia</button>' : '') + '</form>';
  }
  R.reviews = (s, c) => {
    const list = visibleReviews(c.reviews);
    const rating = ratingOf(c.cafe, c.reviews);
    const uid = c.user && c.user.uid;
    const mine = uid ? arr(c.reviews).find(r => r && (r.uid === uid || r.id === uid)) : null;
    let h = head(s.title);
    if (rating.count) {
      const dist = [5, 4, 3, 2, 1].map(n => list.filter(r => Math.round(r.stars) === n).length);
      const max = Math.max(1, ...dist);
      h += '<div class="bp-card bp-rsum"><div class="bp-rsum-l"><strong>' + esc(rating.avg.toFixed(1).replace('.', ',')) + '</strong>' + starsHtml(rating.avg) +
        '<small>' + rating.count + ' ' + plural(rating.count, 'recenzie', 'recenzii') + '</small></div><div class="bp-bars">' +
        dist.map((n, i) => '<div><span>' + (5 - i) + '</span><i><b style="width:' + Math.round(n / max * 100) + '%"></b></i></div>').join('') + '</div></div>';
    } else {
      h += '<p class="bp-note">Încă nu sunt recenzii. Poți fi primul care spune cum e.</p>';
    }
    // Who can write: signed in, with a card here, after the first stamp.
    let write;
    if (c.mode === 'preview') write = '<button type="button" class="bp-btn bp-btn-acc" data-bp-act="review-open">Scrie o recenzie</button>';
    else if (!uid) write = '<p class="bp-note">Intră în cont ca să lași o recenzie.</p><button type="button" class="bp-btn bp-btn-ghost" data-bp-act="login">Intră în cont</button>';
    else if (!c.card) write = '<p class="bp-note">Adaugă cardul cafenelei. După prima ștampilă poți lăsa o recenzie.</p>';
    else if (!c.card.lastStampAt) write = '<p class="bp-note">După prima ștampilă poți lăsa o recenzie.</p>';
    else if (c.st.reviewOpen) write = reviewForm(s, mine, c);
    else write = '<button type="button" class="bp-btn bp-btn-acc" data-bp-act="review-open">' + (mine ? 'Editează recenzia ta' : 'Scrie o recenzie') + '</button>';
    h += '<div class="bp-rv-write">' + write + '</div>';
    if (list.length) {
      const car = variantOf(s) === 'carusel';
      const shown = c.st.reviewsAll || car ? list.slice(0, 20) : list.slice(0, 4);
      h += '<div class="bp-rv-list' + (car ? ' bp-rv-car' : '') + '">' + shown.map(r => {
        const own = uid && (r.uid === uid || r.id === uid);
        const reply = r.reply && typeof r.reply === 'object' && r.reply.text ? r.reply : null;
        return '<article class="bp-rv' + (own ? ' bp-rv-own' : '') + '"><header><strong>' + esc(str(r.name || 'Client', 80)) + '</strong>' + (own ? '<span class="bp-pill">Recenzia ta</span>' : '') +
          '<small>' + esc(fmtDay(r.updatedAt || r.createdAt)) + '</small></header>' + starsHtml(r.stars, 'bp-stars-sm') +
          (r.text ? '<p>' + esc(str(r.text, 1000)) + '</p>' : '') +
          (reply ? '<div class="bp-reply"><span>Răspunsul cafenelei</span><p>' + esc(str(reply.text, 600)) + '</p></div>' : '') +
          (own ? '' : '<button type="button" class="bp-report" data-bp-act="review-report" data-uid="' + esc(str(r.uid || r.id, 128)) + '">Raportează</button>') + '</article>';
      }).join('') + '</div>' +
        (list.length > 4 && !car ? '<button type="button" class="bp-link" data-bp-act="reviews-all">' + (c.st.reviewsAll ? 'Arată mai puține' : 'Vezi toate recenziile (' + list.length + ')') + '</button>' : '');
    }
    return h;
  };

  // Booking / venue rental. Returns '' when the request fits the section's rules, else the message to show.
  function validateBooking(s, d, now) {
    s = obj(s); d = obj(d);
    const types = arr(s.types).filter(Boolean);
    if (types.length ? !types.includes(d.type) : !str(d.type).trim()) return 'Alege tipul evenimentului.';
    if (str(d.type).length > 40) return 'Tipul evenimentului e prea lung.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '') || isNaN(new Date(d.date + 'T00:00:00'))) return 'Alege data.';
    if (d.date < todayStr(now)) return 'Alege o dată de azi încolo.';
    const st = mins(d.start), open = mins(s.open) == null ? 0 : mins(s.open);
    let close = mins(s.close) == null ? 24 * 60 : mins(s.close);
    if (close <= open) close += 24 * 60;
    if (st == null) return 'Alege ora de început.';
    const start = st < open ? st + 24 * 60 : st;
    const maxH = Math.min(12, Math.max(1, parseInt(s.maxHours, 10) || 12));
    const maxG = Math.min(500, Math.max(1, parseInt(s.maxGuests, 10) || 500));
    if (start < open || start >= close) return 'Ora de început trebuie să fie între ' + (s.open || '00:00') + ' și ' + (s.close || '24:00') + '.';
    const h = +d.hours;
    if (!Number.isInteger(h) || h < 1 || h > maxH) return 'Durata poate fi între 1 și ' + maxH + ' ' + plural(maxH, 'oră', 'ore') + '.';
    if (start + h * 60 > close) return 'Evenimentul trebuie să se termine până la ' + (s.close || '24:00') + '.';
    const g = +d.guests;
    if (!Number.isInteger(g) || g < 1 || g > maxG) return 'Numărul de persoane poate fi între 1 și ' + maxG + '.';
    if (str(d.details).length > 1000) return 'Detaliile pot avea cel mult 1000 de caractere.';
    return '';
  }
  function bookingWhen(b) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? new Date(b.date + 'T00:00:00') : null;
    return (d ? d.toLocaleDateString('ro-RO', { weekday: 'short', day: 'numeric', month: 'long' }) : str(b.date, 10)) + ', ' + esc(str(b.start, 5));
  }
  R.booking = (s, c) => {
    const types = arr(s.types).slice(0, 8).map(t => str(t, 40)).filter(Boolean);
    const maxH = Math.min(12, Math.max(1, parseInt(s.maxHours, 10) || 4));
    const maxG = Math.min(500, Math.max(1, parseInt(s.maxGuests, 10) || 30));
    const open = TIME_RE.test(s.open || '') ? s.open : '', close = TIME_RE.test(s.close || '') ? s.close : '';
    const pics = arr(s.images).slice(0, 6).map(B.mediaUrl).filter(Boolean);
    let h = head(s.title) + (s.body ? '<div class="bp-rich">' + richText(s.body) + '</div>' : '') +
      (pics.length ? '<div class="' + (pics.length === 1 ? 'bp-gal bp-gal-1 bp-bkpics' : 'bp-gcar bp-bkpics') + '">' + pics.map(u => '<img src="' + esc(u) + '" alt="" loading="lazy" data-bp-act="zoom" data-src="' + esc(u) + '">').join('') + '</div>' : '') +
      '<div class="bp-tiles">' + (open && close ? '<div><span>Program</span><strong>' + esc(open) + ' - ' + esc(close) + '</strong></div>' : '') +
      '<div><span>Cel mult</span><strong>' + maxH + ' ' + plural(maxH, 'oră', 'ore') + '</strong><small>' + maxG + ' ' + plural(maxG, 'persoană', 'persoane') + '</small></div></div>';
    const uid = c.user && c.user.uid;
    const done = (c.st.bookingDone || {})[s.id];
    if (c.mode !== 'preview' && !uid) {
      h += '<div class="bp-card"><p class="bp-note">Intră în cont ca să trimiți o cerere de rezervare.</p><button type="button" class="bp-btn bp-btn-acc" data-bp-act="login">Intră în cont</button></div>';
    } else if (done) {
      h += '<div class="bp-card bp-thanks">' + ICONS.check + '<strong>Am trimis cererea.</strong><p>Cafeneaua îți răspunde aici și primești o notificare când e confirmată.</p><button type="button" class="bp-btn bp-btn-ghost" data-bp-act="booking-new">Altă rezervare</button></div>';
    } else {
      const sel = (name, f, opts, ph) => '<select name="' + name + '" data-bp-f="' + f + '" required><option value="">' + esc(ph) + '</option>' + opts.map(o => '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>').join('') + '</select>';
      const hrs = []; for (let i = 1; i <= maxH; i++) hrs.push([String(i), i + ' ' + plural(i, 'oră', 'ore')]);
      h += '<form class="bp-card bp-form" data-bp-form="booking" data-sec="' + esc(s.id) + '" novalidate>' +
        (types.length ? '<label class="bp-field">Tipul evenimentului' + sel('type', 'bk-type', types.map(t => [t, t]), 'Alege tipul') + '</label>'
          : '<label class="bp-field">Tipul evenimentului<input name="type" maxlength="40" data-bp-f="bk-type" required></label>') +
        '<div class="bp-2"><label class="bp-field">Data<input type="date" name="date" min="' + todayStr() + '" data-bp-f="bk-date" required></label>' +
        '<label class="bp-field">Ora de început<input type="time" name="start" step="900"' + (open ? ' min="' + esc(open) + '"' : '') + (close && close > open ? ' max="' + esc(close) + '"' : '') + ' data-bp-f="bk-start" required></label></div>' +
        '<div class="bp-2"><label class="bp-field">Durata' + sel('hours', 'bk-hours', hrs, 'Alege') + '</label>' +
        '<label class="bp-field">Persoane<input type="number" name="guests" min="1" max="' + maxG + '" inputmode="numeric" data-bp-f="bk-guests" required></label></div>' +
        '<label class="bp-field">Detalii<textarea name="details" rows="3" maxlength="1000" data-bp-f="bk-details" placeholder="Ce vreți să faceți, de ce aveți nevoie…"></textarea></label>' +
        (s.note ? '<p class="bp-note">' + esc(str(s.note, 300)) + '</p>' : '') + formErr('booking-' + s.id) +
        '<button type="submit" class="bp-btn bp-btn-acc">Trimite cererea</button></form>';
    }
    const mine = arr(c.bookings).filter(b => b && b.status);
    if (uid && mine.length) {
      const today = todayStr();
      h += '<h3 class="bp-h3">Rezervările mele</h3><div class="bp-card bp-bk-list">' + mine.map(b => {
        const st = BOOKING_STATUS[b.status] ? b.status : 'pending';
        const can = (st === 'pending' || st === 'confirmed') && str(b.date) >= today;
        return '<div class="bp-bk"><div><strong>' + esc(str(b.type, 40)) + '</strong><small>' + bookingWhen(b) + ' · ' + (+b.hours || 1) + ' ' + plural(+b.hours, 'oră', 'ore') + ' · ' + (+b.guests || 1) + ' pers.</small>' +
          (b.reply ? '<p class="bp-bk-reply">' + esc(str(b.reply, 500)) + '</p>' : '') + '</div>' +
          '<div class="bp-bk-side"><span class="bp-status bp-st-' + st + '">' + esc(BOOKING_STATUS[st]) + '</span>' +
          (can ? '<button type="button" class="bp-link bp-danger" data-bp-act="booking-cancel" data-id="' + esc(str(b.id, 128)) + '">Anulează</button>' : '') + '</div></div>';
      }).join('') + '</div>';
    }
    return h;
  };

  // ---------- cover + page ----------
  function coverHtml(p, c) {
    const cafe = c.cafe || {};
    const cv = p.cover;
    const img = B.mediaUrl(cv.image);
    const style = cv.style === 'poza' && !img ? 'culoare' : cv.style;
    const title = str(cv.title, 80) || str(cafe.name, 40);
    const info = infoOf(cafe);
    const rating = ratingOf(cafe, c.reviews);
    const meta = [];
    if (rating.count) meta.push('<span class="bp-meta-r">' + ICONS.star + esc(rating.avg.toFixed(1).replace('.', ',')) + ' · ' + rating.count + ' ' + plural(rating.count, 'recenzie', 'recenzii') + '</span>');
    if (info.city) meta.push('<span>' + esc(str(info.city, 60)) + '</span>');
    const text = '<h1 class="bp-title">' + esc(title) + '</h1>' + (cv.subtitle ? '<p class="bp-sub">' + esc(str(cv.subtitle, 160)) + '</p>' : '') +
      (meta.length ? '<div class="bp-meta">' + meta.join('') + '</div>' : '');
    let h;
    if (style === 'card') {
      h = '<header class="bp-cover bp-cover-card">' + text + '<div class="bp-cover-cardwrap">' + cardHtml(cafe, c.card, { size: 'big' }) + '</div></header>';
    } else if (style === 'poza') {
      h = '<header class="bp-cover bp-cover-poza"><img class="bp-cover-img" src="' + esc(img) + '" alt=""><div class="bp-cover-in">' + cardLogo(cafe, 'bp-cover-logo') + text + '</div></header>';
    } else if (style === 'split') {
      h = '<header class="bp-cover bp-cover-split"><div class="bp-split-media">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') + '</div>' +
        '<div class="bp-cover-in">' + cardLogo(cafe, 'bp-cover-logo') + text + '</div></header>';
    } else if (style === 'centrat') {
      h = '<header class="bp-cover bp-cover-centrat"><div class="bp-cover-in">' + cardLogo(cafe, 'bp-cover-logo') + text.replace('</h1>', '</h1><i class="bp-orn" aria-hidden="true"></i>') + '</div></header>';
    } else {
      h = '<header class="bp-cover bp-cover-culoare"><div class="bp-cover-in">' + cardLogo(cafe, 'bp-cover-logo') + text + '</div></header>';
    }
    // Join / open card call to action (hidden with opts.cta === false).
    if (c.cta !== false) {
      const pr = program(cafe);
      if (!c.card) {
        h += cafe.status && cafe.status !== 'active'
          ? '<div class="bp-cta"><p>' + esc(str(cafe.name, 40)) + ' nu primește carduri noi acum.</p></div>'
          : '<div class="bp-cta"><div><strong>Cardul de fidelitate</strong><small>' + esc(pr.stamps + ' ștampile = ' + pr.reward) + '</small></div><button type="button" class="bp-btn bp-btn-acc" data-bp-act="join">Adaugă cardul</button></div>';
      } else if (style !== 'card') {
        const live = Math.min(pr.stamps, B.liveStamps(c.card, pr));
        h += '<div class="bp-cta"><div><strong>Cardul tău</strong><small>' + live + ' / ' + pr.stamps + ' ștampile</small></div><button type="button" class="bp-btn bp-btn-ghost" data-bp-act="open-card">Deschide cardul</button></div>';
      }
    }
    return h;
  }
  const JUMP = { menu: 'Meniu', booking: 'Rezervă', reviews: 'Recenzii', location: 'Locație', hours: 'Program' };
  function pageHtml(p, c) {
    const blocks = [];
    for (const s of p.sections) {
      if (s.on === false) continue;
      let inner = '';
      try { inner = R[s.type](s, c); } catch (e) { console.error(e); inner = ''; }
      if (inner) blocks.push({ s, html: '<section class="bp-sec bp-sec-' + s.type + '" id="bp-' + esc(s.id) + '" data-bp-sec="' + esc(s.id) + '">' + inner + '</section>' });
    }
    const jumps = blocks.filter(b => JUMP[b.s.type]);
    const nav = jumps.length >= 2 ? '<nav class="bp-jump" aria-label="Secțiuni">' + jumps.map(b => '<button type="button" data-bp-act="jump" data-to="' + esc(b.s.id) + '">' + esc(JUMP[b.s.type]) + '</button>').join('') + '</nav>' : '';
    return coverHtml(p, c) + nav + '<div class="bp-body">' + (blocks.length ? blocks.map(b => b.html).join('') : (c.mode === 'preview' ? '<div class="bp-ph">Adaugă secțiuni din editor</div>' : '')) + '</div>' +
      (c.mode === 'preview' ? '' : '<p class="bp-foot">Pagină pe Portafiltru</p>');
  }

  // ---------- renderPage + events ----------
  // renderPage(el, { cafe, page, menu, reviews, card, user, bookings, mode: 'app' | 'preview', onAction, cta }).
  // Renders into el (keeps typed form values, open menu category and review form across re-renders).
  // mode 'preview': no network, links and buttons do nothing. mode 'app': actions go to onAction(name, data),
  // which may return a Promise; a rejection shows err.message next to the form, a resolved false means "cancelled".
  // Actions: join, open-card, login, menu-category {sectionId, categoryId}, review-save {stars, text}, review-delete,
  // booking-submit {sectionId, type, date, start, hours, guests, details}, booking-cancel {id}, review-report {uid}.
  function renderPage(el, opts) {
    opts = Object.assign({ mode: 'app' }, opts || {});
    const prev = el._bp || { st: {} };
    const st = prev.st;
    const vals = {};
    for (const i of el.querySelectorAll('[data-bp-f]')) {
      const sec = (i.closest('[data-sec]') || { dataset: {} }).dataset.sec || '';
      if (i.type === 'radio') { if (i.checked) vals[sec + '|' + i.dataset.bpF] = i.value; } else vals[sec + '|' + i.dataset.bpF] = i.value;
    }
    const focused = document.activeElement && el.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.bpF : null;
    const p = normalizePage(opts.page || defaultPage(opts.cafe), opts.cafe);
    const ctx = { cafe: opts.cafe || {}, menu: opts.menu, reviews: opts.reviews, card: opts.card || null, user: opts.user || null, bookings: opts.bookings, mode: opts.mode === 'preview' ? 'preview' : 'app', cta: opts.cta, st };
    el.innerHTML = '<div class="bp bp-' + p.theme.mode + ' bp-tpl-' + p.template + ' bp-b-' + p.theme.buttons + (ctx.mode === 'preview' ? ' bp-preview' : '') + '" style="' + themeVars(p.theme) + '">' + pageHtml(p, ctx) + '</div>';
    for (const i of el.querySelectorAll('[data-bp-f]')) {
      const sec = (i.closest('[data-sec]') || { dataset: {} }).dataset.sec || '';
      const v = vals[sec + '|' + i.dataset.bpF];
      if (v == null) continue;
      if (i.type === 'radio') i.checked = i.value === v; else i.value = v;
      if (focused === i.dataset.bpF && i.type !== 'radio') i.focus({ preventScroll: true });
    }
    el._bp = { st, opts };
    if (!el._bpBound) {
      el._bpBound = true;
      el.addEventListener('click', e => onClick(el, e));
      el.addEventListener('submit', e => onSubmit(el, e));
      el.addEventListener('change', e => onChange(el, e));
    }
    return { root: el.firstElementChild, rerender: () => renderPage(el, el._bp.opts) };
  }
  const rerender = el => renderPage(el, el._bp.opts);
  function note(btn, text) {
    if (!btn || !btn.parentNode) return;
    const n = document.createElement('span');
    n.className = 'bp-flash';
    n.textContent = text;
    btn.insertAdjacentElement('afterend', n);
    setTimeout(() => n.remove(), 2200);
  }
  function showErr(el, id, msg) {
    const e = el.querySelector('[data-bp-err="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (!e) return;
    e.textContent = msg || '';
    e.hidden = !msg;
  }
  async function act(el, name, data, btn, errId) {
    const o = el._bp.opts;
    if (o.mode !== 'app' || typeof o.onAction !== 'function') { note(btn, 'Doar previzualizare'); return false; }
    if (errId) showErr(el, errId, '');
    if (btn) { btn.disabled = true; btn.classList.add('bp-busy'); }
    try {
      const r = await o.onAction(name, data || {});
      return r !== false;
    } catch (e) {
      if (errId) showErr(el, errId, (e && e.message) || 'A apărut o eroare. Încearcă din nou.');
      else note(btn, (e && e.message) || 'A apărut o eroare.');
      return false;
    } finally {
      if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('bp-busy'); }
    }
  }
  function zoom(el, src) {
    const root = el.firstElementChild;
    const z = document.createElement('div');
    z.className = 'bp-zoom';
    z.setAttribute('role', 'dialog');
    z.setAttribute('aria-label', 'Poză mărită');
    z.dataset.bpAct = 'zoom-close';
    z.innerHTML = '<img src="' + esc(src) + '" alt=""><button type="button" class="bp-zoom-x" data-bp-act="zoom-close" aria-label="Închide">' + ICONS.close + '</button>';
    root.appendChild(z);
  }
  async function onClick(el, e) {
    const o = el._bp.opts, st = el._bp.st;
    const a = e.target.closest('a[href]');
    if (a && o.mode === 'preview') { e.preventDefault(); note(a, 'Doar previzualizare'); return; }
    const t = e.target.closest('[data-bp-act]');
    if (!t || !el.contains(t)) return;
    const d = t.dataset, sec = (t.closest('[data-bp-sec]') || { dataset: {} }).dataset.bpSec;
    switch (d.bpAct) {
      case 'menu-cat':
        (st.menuCat || (st.menuCat = {}))[sec] = d.cat;
        rerender(el);
        if (o.mode === 'app' && typeof o.onAction === 'function') { try { o.onAction('menu-category', { sectionId: sec, categoryId: d.cat }); } catch (_) {} }
        return;
      case 'board-cat': {
        (st.menuCat || (st.menuCat = {}))[sec] = d.cat;
        const wrap = t.closest('[data-bp-sec]');
        for (const b of wrap.querySelectorAll('.bp-chip')) { const on = b === t; b.classList.toggle('bp-on', on); b.setAttribute('aria-selected', String(on)); }
        const board = wrap.querySelector('.bp-board[data-cat="' + (window.CSS && CSS.escape ? CSS.escape(d.cat) : d.cat) + '"]');
        const row = board && board.parentElement;
        if (row) row.scrollTo({ left: row.scrollLeft + board.getBoundingClientRect().left - row.getBoundingClientRect().left - 16, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      case 'zoom': return zoom(el, d.src);
      case 'zoom-close': { const z = t.closest('.bp-zoom'); if (z) z.remove(); return; }
      case 'copy':
        try { await navigator.clipboard.writeText(d.text); note(t, 'Copiat'); } catch (_) { note(t, 'Nu s-a putut copia'); }
        return;
      case 'jump': {
        const target = el.querySelector('[data-bp-sec="' + (window.CSS && CSS.escape ? CSS.escape(d.to) : d.to) + '"]');
        if (target) target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        return;
      }
      case 'review-open':
        if (o.mode !== 'app') return note(t, 'Doar previzualizare');
        st.reviewOpen = true; st.reviewStars = 0; rerender(el);
        return;
      case 'review-cancel': st.reviewOpen = false; return rerender(el);
      case 'review-delete':
        if (await act(el, 'review-delete', {}, t, 'review')) { st.reviewOpen = false; rerender(el); }
        return;
      case 'reviews-all': st.reviewsAll = !st.reviewsAll; return rerender(el);
      case 'booking-new': (st.bookingDone || (st.bookingDone = {}))[sec] = false; return rerender(el);
      case 'booking-cancel': return act(el, 'booking-cancel', { id: d.id }, t);
      case 'review-report': return act(el, 'review-report', { uid: d.uid }, t);
      case 'join': case 'open-card': case 'login': return act(el, d.bpAct, {}, t);
    }
  }
  function onChange(el, e) {
    const t = e.target;
    if (t.dataset && t.dataset.bpF === 'rv-stars') {
      el._bp.st.reviewStars = +t.value;
      for (const l of t.closest('.bp-pick').querySelectorAll('label')) l.classList.toggle('bp-on', +l.querySelector('input').value <= +t.value);
    }
  }
  async function onSubmit(el, e) {
    const f = e.target.closest('[data-bp-form]');
    if (!f) return;
    e.preventDefault();
    const st = el._bp.st, btn = f.querySelector('[type=submit]');
    if (f.dataset.bpForm === 'review') {
      const star = f.querySelector('input[name=stars]:checked');
      if (!star) return showErr(el, 'review', 'Alege câte stele dai.');
      const text = f.text.value.trim();
      if (text.length > (B.LIMITS.reviewMax || 1000)) return showErr(el, 'review', 'Textul e prea lung.');
      if (await act(el, 'review-save', { stars: +star.value, text }, btn, 'review')) { st.reviewOpen = false; rerender(el); }
      return;
    }
    if (f.dataset.bpForm === 'booking') {
      const sec = f.dataset.sec;
      const page = normalizePage(el._bp.opts.page || defaultPage(el._bp.opts.cafe), el._bp.opts.cafe);
      const s = page.sections.find(x => x.id === sec) || {};
      const data = { sectionId: sec, type: f.type.value.trim(), date: f.date.value, start: f.start.value, hours: parseInt(f.hours.value, 10), guests: parseInt(f.guests.value, 10), details: f.details.value.trim() };
      const err = validateBooking(s, data);
      if (err) return showErr(el, 'booking-' + sec, err);
      if (await act(el, 'booking-submit', data, btn, 'booking-' + sec)) {
        (st.bookingDone || (st.bookingDone = {}))[sec] = true;
        f.reset();
        rerender(el);
      }
    }
  }

  // ---------- validation (editor, before saving) ----------
  // Returns a list of { path, message } (empty = valid). cafeId (optional) also checks that pictures belong to the café.
  function checkImage(v, cafeId) {
    if (v === '' || v == null) return true;
    if (typeof v !== 'string' || !B.MEDIA_RE.test(v)) return false;
    return !cafeId || v.startsWith('/m/cafes/' + cafeId + '/');
  }
  function validateFields(fields, data, path, errs, cafeId) {
    data = obj(data);
    for (const f of fields) {
      const v = data[f.key], p = path + f.key, lab = f.label;
      if (v == null || v === '') continue;
      switch (f.kind) {
        case 'text': case 'textarea':
          if (typeof v !== 'string') errs.push({ path: p, message: lab + ': trebuie să fie text.' });
          else if (f.max && v.length > f.max) errs.push({ path: p, message: lab + ': cel mult ' + f.max + ' caractere (acum ' + v.length + ').' });
          break;
        case 'url':
          if (typeof v !== 'string' || v.length > (f.max || 500)) errs.push({ path: p, message: lab + ': linkul e prea lung.' });
          else if (path.indexOf('links') >= 0 ? !socialHref(data.kind, v) : !B.safeUrl(v)) errs.push({ path: p, message: lab + ': linkul nu e valid (folosește https://…).' });
          break;
        case 'image':
          if (!checkImage(v, cafeId)) errs.push({ path: p, message: lab + ': poza nu e validă.' });
          break;
        case 'images':
          if (!Array.isArray(v)) errs.push({ path: p, message: lab + ': listă invalidă.' });
          else {
            if (v.length > f.max) errs.push({ path: p, message: lab + ': cel mult ' + f.max + ' poze.' });
            v.forEach((x, i) => { if (!x || !checkImage(x, cafeId)) errs.push({ path: p + '[' + i + ']', message: lab + ': o poză nu e validă.' }); });
          }
          break;
        case 'select':
          if (!f.options.some(o => o.value === v)) errs.push({ path: p, message: lab + ': alege o variantă din listă.' });
          break;
        case 'number':
          if (!Number.isInteger(v) || v < f.min || v > f.max) errs.push({ path: p, message: lab + ': un număr între ' + f.min + ' și ' + f.max + '.' });
          break;
        case 'time':
          if (!TIME_RE.test(v)) errs.push({ path: p, message: lab + ': ora în forma HH:MM.' });
          break;
        case 'color':
          if (!HEX.test(v)) errs.push({ path: p, message: lab + ': culoare invalidă.' });
          break;
        case 'list':
          if (!Array.isArray(v)) { errs.push({ path: p, message: lab + ': listă invalidă.' }); break; }
          if (v.length > f.max) errs.push({ path: p, message: lab + ': cel mult ' + f.max + '.' });
          v.forEach((item, i) => {
            if (f.itemFields) validateFields(f.itemFields, item, p + '[' + i + '].', errs, cafeId);
            else if (typeof item !== 'string' || !item.trim()) errs.push({ path: p + '[' + i + ']', message: lab + ': un element e gol.' });
            else if (f.itemMax && item.length > f.itemMax) errs.push({ path: p + '[' + i + ']', message: lab + ': cel mult ' + f.itemMax + ' caractere fiecare.' });
          });
          break;
      }
    }
  }
  const PAGE_KEYS = ['template', 'theme', 'cover', 'sections', 'updatedAt', 'updatedBy'];
  function validatePage(page, cafeId) {
    const errs = [];
    const p = obj(page);
    for (const k of Object.keys(p)) if (!PAGE_KEYS.includes(k)) errs.push({ path: k, message: 'Câmp necunoscut: ' + k + '.' });
    if (!TEMPLATES[p.template]) errs.push({ path: 'template', message: 'Alege un șablon.' });
    validateFields(THEME_FIELDS, p.theme, 'theme.', errs, cafeId);
    validateFields(COVER_FIELDS, p.cover, 'cover.', errs, cafeId);
    const secs = p.sections;
    if (!Array.isArray(secs)) { errs.push({ path: 'sections', message: 'Lista de secțiuni lipsește.' }); return errs; }
    if (secs.length > (B.LIMITS.sectionsMax || 30)) errs.push({ path: 'sections', message: 'Cel mult ' + (B.LIMITS.sectionsMax || 30) + ' secțiuni.' });
    const seen = new Set();
    secs.forEach((s, i) => {
      const path = 'sections[' + i + '].';
      if (!s || typeof s !== 'object') { errs.push({ path: 'sections[' + i + ']', message: 'Secțiune invalidă.' }); return; }
      const def = SECTION_TYPES[s.type];
      if (!def) { errs.push({ path: path + 'type', message: 'Tip de secțiune necunoscut.' }); return; }
      if (!ID_RE.test(s.id || '') || seen.has(s.id)) errs.push({ path: path + 'id', message: def.label + ': id invalid sau repetat.' });
      seen.add(s.id);
      const before = errs.length;
      validateFields(def.fields, s, path, errs, cafeId);
      for (let j = before; j < errs.length; j++) errs[j].message = def.label + ' · ' + errs[j].message;
      if (s.type === 'booking') {
        const o = mins(s.open), c = mins(s.close);
        if (o != null && c != null && o === c) errs.push({ path: path + 'close', message: 'Rezervări · ora de închidere trebuie să fie diferită de cea de deschidere.' });
      }
    });
    return errs;
  }
  const MENU_ITEM_FIELDS = [T('name', 'Nume', 60), TA('desc', 'Descriere', 200), T('price', 'Preț', 20), { key: 'image', label: 'Poză', kind: 'image', mediaKind: 'menu' }];
  function validateMenu(menu, cafeId) {
    const errs = [];
    const m = obj(menu);
    if (m.currency != null && (typeof m.currency !== 'string' || m.currency.length > 8)) errs.push({ path: 'currency', message: 'Moneda: cel mult 8 caractere.' });
    const cats = m.categories;
    if (!Array.isArray(cats)) { errs.push({ path: 'categories', message: 'Lista de categorii lipsește.' }); return errs; }
    if (cats.length > 30) errs.push({ path: 'categories', message: 'Cel mult 30 de categorii.' });
    cats.forEach((c, i) => {
      const p = 'categories[' + i + ']';
      c = obj(c);
      if (!ID_RE.test(c.id || '')) errs.push({ path: p + '.id', message: 'Categorie: id invalid.' });
      if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 40) errs.push({ path: p + '.name', message: 'Categorie ' + (i + 1) + ': numele are 1-40 de caractere.' });
      const items = c.items;
      if (!Array.isArray(items)) { errs.push({ path: p + '.items', message: 'Categorie ' + (i + 1) + ': lista de produse lipsește.' }); return; }
      if (items.length > 60) errs.push({ path: p + '.items', message: (c.name || 'Categorie') + ': cel mult 60 de produse.' });
      items.forEach((it, j) => {
        const ip = p + '.items[' + j + ']';
        it = obj(it);
        if (!ID_RE.test(it.id || '')) errs.push({ path: ip + '.id', message: 'Produs: id invalid.' });
        if (typeof it.name !== 'string' || !it.name.trim()) errs.push({ path: ip + '.name', message: (c.name || 'Categorie') + ': un produs nu are nume.' });
        validateFields(MENU_ITEM_FIELDS, it, ip + '.', errs, cafeId);
        if (it.tags != null && (!Array.isArray(it.tags) || it.tags.length > 4 || it.tags.some(t => !MENU_TAGS[t]))) errs.push({ path: ip + '.tags', message: (it.name || 'Produs') + ': cel mult 4 etichete din listă.' });
        if (it.available != null && typeof it.available !== 'boolean') errs.push({ path: ip + '.available', message: (it.name || 'Produs') + ': disponibilitate invalidă.' });
      });
    });
    return errs;
  }

  window.BoabePage = {
    TEMPLATES, TEMPLATE_LIST, SECTION_TYPES, THEME_FIELDS, COVER_FIELDS, MENU_ITEM_FIELDS, MENU_TAGS, SOCIAL_KINDS, BOOKING_STATUS, ICONS, STAMP_SVG, PICS,
    BUTTON_STYLES, BUTTON_LABELS, COVER_STYLES, COVER_LABELS, COVER_WITH_IMAGE, RADIUS_PX, variantOf,
    newId, makeSection, defaultPage, applyTemplate, normalizePage, normalizeMenu, renderPage, cardHtml, themeVars,
    validatePage, validateMenu, validateBooking, socialHref, ratingOf, visibleReviews, todayStr
  };
})();
