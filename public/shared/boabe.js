// Portafiltru: shared browser helpers (classic script, no build). Defines window.Boabe.
// Used by the customer app (/), the staff app (/staff/) and the Portafiltru console (/admin/).
// Contract: ARCHITECTURE.md. The offer rules are copied in worker/src/lib/offers.js: keep both the same.
(function () {
  'use strict';

  // Inside the Capacitor apps the host is also 'localhost', but they talk to production.
  const IS_LOCAL = !(window.BOABE_CONFIG && window.BOABE_CONFIG.native) && ['localhost', '127.0.0.1'].includes(location.hostname);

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
    'Space Grotesk': "'Space Grotesk', system-ui, sans-serif",
    'Playfair Display': "'Playfair Display', Georgia, serif",
    'Caveat': "'Caveat', 'Segoe Print', cursive",
    'Bebas Neue': "'Bebas Neue', Impact, 'Arial Narrow', sans-serif",
    'DM Serif Display': "'DM Serif Display', Georgia, serif",
    'Lora': "'Lora', Georgia, serif",
    'Pacifico': "'Pacifico', 'Brush Script MT', cursive",
    'Quicksand': "'Quicksand', system-ui, sans-serif"
  };
  // Picker labels (Romanian), shared by the card designer and the page editor.
  const FONT_LABELS = {
    'Manrope': 'Modern (Manrope)', 'Fraunces': 'Clasic (Fraunces)', 'Space Grotesk': 'Tehnic (Space Grotesk)',
    'Playfair Display': 'Elegant (Playfair Display)', 'Caveat': 'De mână (Caveat)', 'Bebas Neue': 'Afiș (Bebas Neue)',
    'DM Serif Display': 'Editorial (DM Serif Display)', 'Lora': 'Carte (Lora)', 'Pacifico': 'Retro (Pacifico)', 'Quicksand': 'Rotunjit (Quicksand)'
  };
  const LIMITS = { stampsMin: 5, stampsMax: 12, nameMax: 40, rewardMax: 60, offersMax: 20, logoMax: 60000, historyMax: 200, reviewMax: 1000, replyMax: 600, sectionsMax: 30, mediaMax: 1.5 * 1024 * 1024 };

  const BEAN = "<svg xmlns='http://www.w3.org/2000/svg' width='56' height='56' viewBox='0 0 56 56'><g fill='#fff' fill-opacity='.2'><ellipse cx='15' cy='16' rx='7' ry='10' transform='rotate(-30 15 16)'/><ellipse cx='42' cy='40' rx='7' ry='10' transform='rotate(30 42 40)'/></g><g fill='none' stroke='#000' stroke-opacity='.22' stroke-width='1.6' stroke-linecap='round'><path d='M11 9c5 4 6 10 8 14'/><path d='M46 33c-5 4-6 10-8 14'/></g></svg>";
  const WAVES = "<svg xmlns='http://www.w3.org/2000/svg' width='56' height='28' viewBox='0 0 56 28'><path d='M0 14c7-8 21-8 28 0s21 8 28 0' fill='none' stroke='#fff' stroke-opacity='.16' stroke-width='2'/></svg>";
  const LEAVES = "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'><g fill='#fff' fill-opacity='.17'><path d='M10 30c0-11 7-18 18-19-1 11-8 18-18 19z'/><path d='M54 58c-10-1-16-8-16-18 10 1 16 8 16 18z'/></g><g fill='none' stroke='#000' stroke-opacity='.16' stroke-width='1.3' stroke-linecap='round'><path d='M11 29l14-15'/><path d='M53 57L40 42'/></g></svg>";
  const ZIGZAG = "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20' viewBox='0 0 40 20'><path d='M0 15l10-10 10 10 10-10 10 10' fill='none' stroke='#fff' stroke-opacity='.15' stroke-width='2' stroke-linejoin='round'/></svg>";
  const TERRAZZO = "<svg xmlns='http://www.w3.org/2000/svg' width='90' height='90' viewBox='0 0 90 90'><g fill='#fff'><path fill-opacity='.24' d='M12 10l7-3 3 6-6 4z'/><path fill-opacity='.15' d='M52 8l10 2-3 7-9-2z'/><path fill-opacity='.2' d='M74 30l6 1 1 6-7 1z'/><path fill-opacity='.13' d='M30 36l12-4 3 9-10 4z'/><path fill-opacity='.22' d='M8 56l6-2 2 5-5 3z'/><path fill-opacity='.16' d='M58 52l8 3-4 8-7-4z'/><path fill-opacity='.24' d='M24 74l9 1-2 7-8-2z'/><path fill-opacity='.13' d='M70 76l6-4 4 6-6 3z'/><circle fill-opacity='.2' cx='44' cy='66' r='2'/><circle fill-opacity='.22' cx='84' cy='12' r='1.6'/><circle fill-opacity='.18' cx='18' cy='40' r='1.8'/></g><g fill='#000'><path fill-opacity='.13' d='M40 18l5 1-1 4-5-1z'/><path fill-opacity='.11' d='M80 56l4 2-2 4-4-2z'/><circle fill-opacity='.13' cx='60' cy='36' r='1.6'/></g></svg>";
  // Single quotes inside url() so the value is safe inside a style="..." attribute.
  const svgUrl = svg => "url('data:image/svg+xml," + encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29') + "')";
  const PATTERNS = {
    simplu: 'none',
    dungi: 'repeating-linear-gradient(135deg, rgba(255,255,255,.1) 0 14px, transparent 14px 28px)',
    boabe: svgUrl(BEAN),
    puncte: 'radial-gradient(rgba(255,255,255,.2) 2.5px, transparent 3px)',
    valuri: svgUrl(WAVES),
    grila: 'linear-gradient(rgba(255,255,255,.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.1) 1px, transparent 1px)',
    frunze: svgUrl(LEAVES),
    zigzag: svgUrl(ZIGZAG),
    carouri: 'repeating-linear-gradient(0deg, rgba(255,255,255,.08) 0 12px, transparent 12px 24px), repeating-linear-gradient(90deg, rgba(255,255,255,.08) 0 12px, transparent 12px 24px)',
    terrazzo: svgUrl(TERRAZZO)
  };
  // Dark-ink versions for light cards: white becomes black at 60% of the opacity.
  const inkDark = v => v.replace(/rgba\(255,255,255,([.0-9]+)\)/g, (m, a) => 'rgba(0,0,0,' + +(a * 0.6).toFixed(3) + ')');
  const svgDark = v => v.replace(/#fff'/g, "#000'").replace(/(fill|stroke)-opacity='([.0-9]+)'/g, (m, k, a) => k + "-opacity='" + +(a * 0.6).toFixed(3) + "'");
  const PATTERNS_DARK = Object.assign({}, ...Object.keys(PATTERNS).map(k => ({ [k]: inkDark(PATTERNS[k]) })),
    { boabe: svgUrl(svgDark(BEAN)), valuri: svgUrl(svgDark(WAVES)), frunze: svgUrl(svgDark(LEAVES)), zigzag: svgUrl(svgDark(ZIGZAG)), terrazzo: svgUrl(svgDark(TERRAZZO)) });
  const PATTERN_LABELS = { simplu: 'Simplu', dungi: 'Dungi', boabe: 'Boabe', puncte: 'Puncte', valuri: 'Valuri', grila: 'Grilă', frunze: 'Frunze', zigzag: 'Zigzag', carouri: 'Carouri', terrazzo: 'Terrazzo' };
  // Tile size per pattern (the card background uses it), and how many comma-separated layers a pattern has.
  const PATTERN_SIZE = { puncte: '18px 18px', grila: '22px 22px', valuri: '56px 28px', frunze: '64px 64px', zigzag: '40px 20px', carouri: '24px 24px', terrazzo: '90px 90px' };
  const PATTERN_LAYERS = { grila: 2, carouri: 2 };
  // Card v2 values (same as firestore.rules and worker/src/lib/defaults.js).
  const LAYOUTS = ['clasic', 'centrat', 'minimal', 'poza', 'bilet', 'polaroid', 'premium', 'impartit'];
  const LAYOUT_LABELS = { clasic: 'Clasic', centrat: 'Centrat', minimal: 'Minimal', poza: 'Poză mare', bilet: 'Bilet', polaroid: 'Polaroid', premium: 'Premium', impartit: 'Împărțit' };
  const STAMP_ICONS = ['cana', 'boaba', 'inima', 'stea', 'frunza', 'croissant', 'ceainic', 'briosa', 'coroana', 'logo'];
  const STAMP_ICON_LABELS = { cana: 'Cană', boaba: 'Boabă', inima: 'Inimă', stea: 'Stea', frunza: 'Frunză', croissant: 'Croissant', ceainic: 'Ceainic', briosa: 'Brioșă', coroana: 'Coroană', logo: 'Logo' };
  const STAMP_SHAPES = ['cerc', 'rotunjit', 'patrat', 'picatura', 'hexagon', 'floare'];
  const STAMP_SHAPE_LABELS = { cerc: 'Cerc', rotunjit: 'Rotunjit', patrat: 'Pătrat', picatura: 'Picătură', hexagon: 'Hexagon', floare: 'Floare' };
  const RADII = { fara: '0px', mic: '10px', mediu: '16px', mare: '22px', extra: '32px' };
  const RADIUS_LABELS = { fara: 'Fără', mic: 'Mici', mediu: 'Medii', mare: 'Mari', extra: 'Extra' };
  const MEDIA_KINDS = { cover: 1600, gallery: 1600, card: 1600, section: 1600, menu: 800, logo: 320 };
  const MEDIA_RE = /^\/m\/cafes\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{10,40}[.](webp|jpg|png)$/;
  const DATA_IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/;

  function defaultCafe(name) {
    const n = String(name || 'Cafeneaua mea').trim().slice(0, LIMITS.nameMax);
    return {
      name: n,
      status: 'active',
      plan: 'start',
      brand: {
        c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: initials(n), logo: '',
        c1b: '', text: '', layout: 'clasic', stampIcon: 'cana', stampShape: 'cerc', radius: 'mare', bgImage: '', bgDim: 40, showName: true
      },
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

  // Text colour on the card: brand.text, or automatic from c1 (and c1b, and a dimmed photo).
  function cardText(b) {
    if (HEX.test(b.text || '')) return b.text;
    if (b.bgImage && mediaUrl(b.bgImage) && (+b.bgDim || 0) >= 30) return '#ffffff';
    const c1 = safeHex(b.c1, '#0e4a43');
    if (HEX.test(b.c1b || '')) return (luminance(c1) + luminance(b.c1b)) / 2 > 0.45 ? '#1b1714' : '#ffffff';
    return onColor(c1);
  }
  function cardRadius(b) { return RADII[b && b.radius] || RADII.mare; }
  // Background layers of a v2 card: pattern on top, then the dimmed photo or the gradient.
  function cardBackground(b) {
    const c1 = safeHex(b.c1, '#0e4a43');
    const layers = [], sizes = [];
    // Patterns are drawn in white; on a light card (dark text) they switch to a softer dark ink so they stay visible.
    const darkInk = luminance(cardText(b)) < 0.2 && !(b.bgImage && mediaUrl(b.bgImage));
    const pat = darkInk && PATTERNS_DARK[b.pattern] ? PATTERNS_DARK[b.pattern] : patternImage(b.pattern);
    if (pat !== 'none') {
      // A pattern can be several comma-separated layers (grila, carouri): each needs its own size.
      const n = PATTERN_LAYERS[b.pattern] || 1;
      layers.push(pat);
      for (let i = 0; i < n; i++) sizes.push(PATTERN_SIZE[b.pattern] || '56px 56px');
    }
    const img = b.bgImage ? mediaUrl(b.bgImage) : '';
    if (img) {
      const dim = Math.max(0, Math.min(90, +b.bgDim || 0)) / 100;
      layers.push('linear-gradient(rgba(0,0,0,' + dim + '),rgba(0,0,0,' + dim + '))', "url('" + img.replace(/['()\\]/g, '') + "')");
      sizes.push('cover', 'cover');
    } else if (HEX.test(b.c1b || '')) {
      layers.push('linear-gradient(135deg,' + c1 + ',' + b.c1b + ')');
      sizes.push('cover');
    }
    return { color: c1, image: layers.length ? layers.join(',') : 'none', size: sizes.length ? sizes.join(',') : 'auto' };
  }

  // CSS for a card element: background, text colour, and --c1 / --c2 / --onc2 / --font / --r for the children.
  function cardStyle(brand) {
    const b = brand || {};
    const c1 = safeHex(b.c1, '#0e4a43'), c2 = safeHex(b.c2, '#ffb347');
    const bg = cardBackground(b);
    return 'background-color:' + bg.color + ';background-image:' + bg.image + ';background-size:' + bg.size + ';background-position:center;color:' + cardText(b) +
      ';--c1:' + c1 + ';--c2:' + c2 + ';--onc2:' + onColor(c2) + ';--font:' + (FONTS[b.font] || FONTS.Manrope) + ';--r:' + cardRadius(b);
  }
  // Same values as CSS custom properties on an element (for whole screens themed by one cafe).
  function applyTheme(el, brand) {
    const b = brand || {};
    const c1 = safeHex(b.c1, '#0e4a43'), c2 = safeHex(b.c2, '#ffb347');
    el.style.setProperty('--c1', c1);
    el.style.setProperty('--c1b', HEX.test(b.c1b || '') ? b.c1b : c1);
    el.style.setProperty('--c2', c2);
    el.style.setProperty('--onc1', cardText(b));
    el.style.setProperty('--onc2', onColor(c2));
    el.style.setProperty('--pattern', patternImage(b.pattern));
    el.style.setProperty('--font', FONTS[b.font] || FONTS.Manrope);
    el.style.setProperty('--r', cardRadius(b));
  }
  function logoHtml(cafe) {
    const b = (cafe && cafe.brand) || {};
    const c2 = safeHex(b.c2, '#ffb347');
    const src = mediaUrl(b.logo);
    const inner = src ? '<img src="' + esc(src) + '" alt="">' : esc(b.ini || initials(cafe && cafe.name));
    return '<span class="logo" style="background:' + c2 + ';color:' + onColor(c2) + '">' + inner + '</span>';
  }

  // ---------- API, media, URLs (v2) ----------
  function apiBase() { return String((window.BOABE_CONFIG && window.BOABE_CONFIG.apiBase) || '').replace(/\/+$/, ''); }
  // Calls the Worker. opts: { method, body (object -> JSON; Blob/ArrayBuffer -> raw), headers, auth (default true), contentType, timeout }.
  // Returns the parsed JSON. Throws an Error with .code ('network', 'unauthenticated', ...), .status and .field.
  async function api(path, opts) {
    opts = opts || {};
    const headers = Object.assign({}, opts.headers || {});
    let body = opts.body;
    const raw = body != null && (body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body));
    if (body != null && !raw && typeof body !== 'string') body = JSON.stringify(body);
    if (body != null && !headers['content-type'] && !headers['Content-Type']) {
      headers['content-type'] = opts.contentType || (raw ? (body.type || 'application/octet-stream') : 'application/json');
    }
    if (opts.auth !== false && window.firebase && firebase.apps && firebase.apps.length) {
      const u = firebase.auth().currentUser;
      if (u) headers.authorization = 'Bearer ' + await u.getIdToken();
    }
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeout || 20000) : null;
    let res;
    try {
      res = await fetch(apiBase() + path, { method: opts.method || (body != null ? 'POST' : 'GET'), headers, body, signal: ctl ? ctl.signal : undefined });
    } catch (e) {
      const err = new Error('network');
      err.code = 'network'; err.status = 0; err.cause = e;
      throw err;
    } finally { if (timer) clearTimeout(timer); }
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok || !data || data.ok === false) {
      const code = (data && data.error) || (res.status === 401 ? 'unauthenticated' : res.status === 403 ? 'forbidden' : res.status === 404 ? 'not-found' : 'http-' + res.status);
      const err = new Error(code);
      err.code = code; err.status = res.status; err.field = data && data.field; err.data = data;
      throw err;
    }
    return data;
  }
  // A stored picture (R2 path, or the old data URL logo) as a URL the page can load; '' for anything else.
  function mediaUrl(path) {
    const p = String(path || '');
    if (MEDIA_RE.test(p)) return apiBase() + p;
    if (DATA_IMG_RE.test(p) && p.length < 200000) return p;
    return '';
  }
  // A URL from café content, or '' when it is not allowed. Allowed: https, http, mailto, tel, own R2 paths.
  function safeUrl(url) {
    const u = String(url == null ? '' : url).trim();
    if (!u || u.length > 2000 || /[\u0000-\u001f\u007f\s]/.test(u.replace(/ /g, ''))) return '';
    if (MEDIA_RE.test(u)) return apiBase() + u;
    const m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
    if (!m) return '';
    const scheme = m[1].toLowerCase();
    if (scheme === 'https' || scheme === 'http') return /^https?:\/\/[^\s/?#]+/i.test(u) && !/ /.test(u) ? u : '';
    if (scheme === 'mailto' || scheme === 'tel') return u.replace(/ /g, '');
    return '';
  }
  // Decodes an image file (with EXIF rotation where supported).
  async function decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) { /* fall through */ }
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); const e = new Error('bad-image'); e.code = 'bad-image'; reject(e); };
      img.src = url;
    });
  }
  function canvasBlob(canvas, type, q) { return new Promise(r => canvas.toBlob(r, type, q)); }
  // Resizes the picture (long side per kind), encodes WebP (JPEG where WebP is missing) under 1.5 MB, uploads it.
  // Returns the R2 path ('/m/cafes/{cafeId}/{id}.webp'). Throws like api() (codes: bad-image, too-large, media-limit, ...).
  async function resizeImage(file, kind) {
    const max = MEDIA_KINDS[kind] || 1600;
    const img = await decodeImage(file);
    const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    if (!w0 || !h0) { const e = new Error('bad-image'); e.code = 'bad-image'; throw e; }
    const scale = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, w, h);
    if (img.close) img.close();
    let blob = null;
    for (const q of [0.82, 0.7, 0.55]) {
      blob = await canvasBlob(c, 'image/webp', q);
      if (!blob || blob.type !== 'image/webp') blob = await canvasBlob(c, 'image/jpeg', q);
      if (blob && blob.size <= 1.5 * 1024 * 1024) break;
    }
    if (!blob) { const e = new Error('bad-image'); e.code = 'bad-image'; throw e; }
    return blob;
  }
  async function uploadImage(file, kind) {
    if (!MEDIA_KINDS[kind]) throw Object.assign(new Error('invalid'), { code: 'invalid' });
    const blob = await resizeImage(file, kind);
    if (blob.size > 1.5 * 1024 * 1024) throw Object.assign(new Error('too-large'), { code: 'too-large' });
    const res = await api('/api/media?kind=' + encodeURIComponent(kind), { method: 'POST', body: blob, contentType: blob.type, timeout: 60000 });
    return res.url;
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
    return 'PF-' + String(100000 + (n[0] % 900000));
  }

  window.Boabe = {
    IS_LOCAL, initFirebase, FONTS, FONT_LABELS, PATTERNS, PATTERN_LABELS, PATTERN_SIZE, PATTERN_LAYERS, LIMITS, VISIT_TYPES,
    LAYOUTS, LAYOUT_LABELS, STAMP_ICONS, STAMP_ICON_LABELS, STAMP_SHAPES, STAMP_SHAPE_LABELS, RADII, RADIUS_LABELS, MEDIA_KINDS, MEDIA_RE,
    defaultCafe, initials, esc, onColor, luminance, safeHex, patternImage, cardStyle, cardText, cardBackground, cardRadius, applyTheme, logoHtml,
    api, apiBase, mediaUrl, safeUrl, uploadImage, resizeImage,
    toDate, parseDay, dayStart, dayEnd, addDays, lastVisit, eligibleOffers, offerRewardText, offerTitle, offerUntilText,
    liveStamps, newCustomerCode
  };
})();
