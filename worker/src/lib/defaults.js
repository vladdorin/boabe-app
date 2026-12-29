// Defaults and allowed values, copied from public/shared/boabe.js (Boabe.defaultCafe, Boabe.LIMITS): keep both the same.

export const LIMITS = { stampsMin: 5, stampsMax: 12, nameMax: 40, rewardMax: 60, offersMax: 20, logoMax: 60000, historyMax: 200,
  reviewMax: 1000, replyMax: 600 };
export const FONTS = ['Manrope', 'Fraunces', 'Space Grotesk', 'Playfair Display', 'Caveat', 'Bebas Neue', 'DM Serif Display', 'Lora', 'Pacifico', 'Quicksand'];
export const PATTERNS = ['simplu', 'dungi', 'boabe', 'puncte', 'valuri', 'grila', 'frunze', 'zigzag', 'carouri', 'terrazzo'];
// Card v2 (ARCHITECTURE.md, "Cardul, versiunea 2"): optional brand fields and the value a missing field means.
export const BRAND_V2_DEFAULTS = { c1b: '', text: '', layout: 'clasic', stampIcon: 'cana', stampShape: 'cerc', radius: 'mare', bgImage: '', bgDim: 40, showName: true };
export const LAYOUTS = ['clasic', 'centrat', 'minimal', 'poza', 'bilet', 'polaroid', 'premium', 'impartit'];
export const STAMP_ICONS = ['cana', 'boaba', 'inima', 'stea', 'frunza', 'croissant', 'ceainic', 'briosa', 'coroana', 'logo'];
export const STAMP_SHAPES = ['cerc', 'rotunjit', 'patrat', 'picatura', 'hexagon', 'floare'];
export const RADII = ['fara', 'mic', 'mediu', 'mare', 'extra'];
// Café page (site/page): template enum, same as firestore.rules and BoabePage.TEMPLATES.
export const PAGE_TEMPLATES = ['clasic', 'minimal', 'indraznet', 'poveste', 'elegant', 'retro', 'natura', 'urban', 'pastel', 'noapte'];
// R2 media (POST /api/media).
export const MEDIA_KINDS = ['cover', 'gallery', 'menu', 'card', 'logo', 'section'];
export const MEDIA_MAX_BYTES = 1.5 * 1024 * 1024;
export const MEDIA_MAX_FILES = 300;
export const PLANS = ['start', 'pro', 'retea'];
export const STATUSES = ['active', 'paused'];
export const ROLES = ['owner', 'manager', 'barista'];

export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
}

export function defaultCafe(name) {
  const n = String(name || 'Cafeneaua mea').trim().slice(0, LIMITS.nameMax);
  return {
    name: n,
    status: 'active',
    plan: 'start',
    brand: Object.assign({ c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: initials(n), logo: '' }, BRAND_V2_DEFAULTS),
    program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
    info: { address: '', city: '', hours: '', instagram: '', phone: '' },
    legal: { company: '', cui: '', address: '', email: '' },
    offers: []
  };
}

// Text colour (dark or white) readable on a #rrggbb background, same formula as Boabe.onColor.
export function onColor(hex) {
  const h = /^#[0-9a-fA-F]{6}$/.test(hex || '') ? hex : '#000000';
  const n = parseInt(h.slice(1), 16);
  const f = c => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const l = 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255);
  return l > 0.45 ? '#1b1714' : '#ffffff';
}
