// Boabe: shared browser helpers (classic script, no build). Defines window.Boabe.
// Used by the customer app (/), the staff app (/staff/) and the Boabe console (/admin/).
// Contract: ARCHITECTURE.md. The offer rules are copied in worker/src/lib/offers.js: keep both the same.
(function () {
  'use strict';

  const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

  // ---------- Firebase ----------
  let fb = null;
  function initFirebase() {
    if (fb) return fb;
    const cfg = Object.assign({}, window.BOABE_CONFIG.firebase);
    // In production the Worker serves Firebase's /__/auth pages from our own host (see worker/src/index.js).
    if (!IS_LOCAL && window.BOABE_CONFIG.authOnSameHost) cfg.authDomain = location.host;
    if (IS_LOCAL) { cfg.projectId = window.BOABE_CONFIG.emulatorProjectId; cfg.apiKey = cfg.apiKey === 'REPLACE_ME' ? 'demo-key' : cfg.apiKey; }
    firebase.initializeApp(cfg);
    const auth = firebase.auth();
    const db = firebase.firestore();
    if (IS_LOCAL) {
      auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
      db.useEmulator('127.0.0.1', 8080);
    }
    fb = { auth, db, FieldValue: firebase.firestore.FieldValue, Timestamp: firebase.firestore.Timestamp };
    return fb;
  }

  // ---------- allowed values (same as firestore.rules) ----------
  const FONTS = {
    'Manrope': "'Manrope', system-ui, sans-serif",
    'Fraunces': "'Fraunces', Georgia, serif",
    'Space Grotesk': "'Space Grotesk', system-ui, sans-serif"
  };
  const LIMITS = { stampsMin: 5, stampsMax: 12, nameMax: 40, rewardMax: 60, offersMax: 20, logoMax: 60000, historyMax: 200 };

  const BEAN = "<svg xmlns='http://www.w3.org/2000/svg' width='56' height='56' viewBox='0 0 56 56'><g fill='#fff' fill-opacity='.2'><ellipse cx='15' cy='16' rx='7' ry='10' transform='rotate(-30 15 16)'/><ellipse cx='42' cy='40' rx='7' ry='10' transform='rotate(30 42 40)'/></g><g fill='none' stroke='#000' stroke-opacity='.22' stroke-width='1.6' stroke-linecap='round'><path d='M11 9c5 4 6 10 8 14'/><path d='M46 33c-5 4-6 10-8 14'/></g></svg>";
  // Single quotes inside url() so the value is safe inside a style="..." attribute.
  const svgUrl = svg => "url('data:image/svg+xml," + encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29') + "')";
  const PATTERNS = {
    simplu: 'none',
    dungi: 'repeating-linear-gradient(135deg, rgba(255,255,255,.1) 0 14px, transparent 14px 28px)',
    boabe: svgUrl(BEAN)
  };

  function defaultCafe(name) {
    const n = String(name || 'Cafeneaua mea').trim().slice(0, LIMITS.nameMax);
    return {
      name: n,
      status: 'active',
      plan: 'start',
      brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: initials(n), logo: '' },
      program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
      info: { address: '', city: '', hours: '', instagram: '', phone: '' },
      legal: { company: '', cui: '', address: '', email: '' },
      offers: []
    };
  }

  function initials(name) {
    const w = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  }

  // ---------- look ----------
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const safeHex = (h, d) => HEX.test(h || '') ? h : d;
  function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const f = c => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255);
  }
  function onColor(hex) { return luminance(safeHex(hex, '#000000')) > 0.45 ? '#1b1714' : '#ffffff'; }
  function patternImage(name) { return PATTERNS[name] || 'none'; }

  // CSS for a card element: background, text colour, and --c2 / --onc2 / --font for the children.
  function cardStyle(brand) {
    const b = brand || {};
    const c1 = safeHex(b.c1, '#0e4a43'), c2 = safeHex(b.c2, '#ffb347');
    return 'background-color:' + c1 + ';background-image:' + patternImage(b.pattern) + ';background-size:56px 56px;color:' + onColor(c1) +
      ';--c1:' + c1 + ';--c2:' + c2 + ';--onc2:' + onColor(c2) + ';--font:' + (FONTS[b.font] || FONTS.Manrope);
  }
  // Same values as CSS custom properties on an element (for whole screens themed by one cafe).
  function applyTheme(el, brand) {
    const b = brand || {};
    const c1 = safeHex(b.c1, '#0e4a43'), c2 = safeHex(b.c2, '#ffb347');
    el.style.setProperty('--c1', c1);
    el.style.setProperty('--c2', c2);
    el.style.setProperty('--onc1', onColor(c1));
    el.style.setProperty('--onc2', onColor(c2));
    el.style.setProperty('--pattern', patternImage(b.pattern));
    el.style.setProperty('--font', FONTS[b.font] || FONTS.Manrope);
  }
  function logoHtml(cafe) {
    const b = (cafe && cafe.brand) || {};
    const c2 = safeHex(b.c2, '#ffb347');
    const inner = b.logo && /^data:image\/(jpeg|png|webp);base64,/.test(b.logo)
      ? '<img src="' + esc(b.logo) + '" alt="">'
      : esc(b.ini || initials(cafe && cafe.name));
    return '<span class="logo" style="background:' + c2 + ';color:' + onColor(c2) + '">' + inner + '</span>';
  }

  // ---------- offers (from the pilot; keep in sync with worker/src/lib/offers.js) ----------
  const VISIT_TYPES = ['stamp', 'redeem', 'offer'];
  const DEFAULT_TITLES = { inactive: 'Ne-a fost dor de tine!', welcome: 'Bun venit!', campaign: 'Ofertă specială' };
  function toDate(v) {
    if (!v) return null;
    if (typeof v.toDate === 'function') return v.toDate();
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }
  function parseDay(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function dayStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function dayEnd(d) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function lastVisit(card) {
    let last = null;
    for (const e of (card && card.history) || []) if (VISIT_TYPES.includes(e.type)) { const d = toDate(e.at); if (d && (!last || d > last)) last = d; }
    return last;
  }
  function eligibleOffers(offers, card, now) {
    now = now || new Date();
    const h = (card && card.history) || [];
    const visit = lastVisit(card);
    const out = [];
    for (const o of offers || []) {
      if (!o || !o.active) continue;
      const uses = h.filter(e => e.type === 'offer' && e.offerId === o.id).map(e => toDate(e.at)).filter(Boolean);
      const lastUse = uses.length ? new Date(Math.max(...uses)) : null;
      let from = null, until = null;
      if (o.trigger === 'inactive') {
        if (!visit || !(o.days > 0)) continue;
        if (lastUse && lastUse >= visit) continue;              // already used during this pause
        from = addDays(dayStart(visit), o.days);
      } else if (o.trigger === 'welcome') {
        const created = toDate(card && card.createdAt);
        if (visit || lastUse || !created) continue;
        from = dayStart(created);
      } else if (o.trigger === 'campaign') {
        if (lastUse) continue;
        from = parseDay(o.start);
        const end = parseDay(o.end);
        if (!from || !end) continue;
        until = dayEnd(end);
      } else continue;
      if (o.trigger !== 'campaign' && o.validDays > 0) until = dayEnd(addDays(from, o.validDays - 1));
      if (now < from || (until && now > until)) continue;
      out.push(Object.assign({}, o, { until }));
    }
    return out;
  }
  function offerRewardText(o) {
    const product = (o.product || '').trim();
    switch (o.reward) {
      case 'percent': return o.value + '% reducere' + (product ? ' la ' + product : '');
      case 'amount': return o.value + ' lei reducere' + (product ? ' la ' + product : '');
      case 'free': return (product || 'o băutură') + ' din partea casei';
      case 'stamp': return o.value > 1 ? o.value + ' ștampile bonus' : 'o ștampilă bonus';
      default: return '';
    }
  }
  function offerTitle(o) { return (o.title || '').trim() || DEFAULT_TITLES[o.trigger] || 'O surpriză pentru tine'; }
  function offerUntilText(o) {
    return o.until ? 'Valabilă până pe ' + o.until.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' }) : '';
  }

  // Stamps expire after program.expireMonths without a visit (0 = never). Returns the stamps that still count.
  function liveStamps(card, program, now) {
    const s = (card && card.stamps) || 0;
    const m = (program && program.expireMonths) || 0;
    if (!m || !s) return s;
    const v = lastVisit(card);
    if (!v) return s;
    const limit = new Date(v); limit.setMonth(limit.getMonth() + m);
    return (now || new Date()) > limit ? 0 : s;
  }

  function newCustomerCode() {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    return 'BOA-' + String(100000 + (n[0] % 900000));
  }

  window.Boabe = {
    IS_LOCAL, initFirebase, FONTS, PATTERNS, LIMITS, VISIT_TYPES,
    defaultCafe, initials, esc, onColor, patternImage, cardStyle, applyTheme, logoHtml,
    toDate, parseDay, dayStart, dayEnd, addDays, lastVisit, eligibleOffers, offerRewardText, offerTitle, offerUntilText,
    liveStamps, newCustomerCode
  };
})();
