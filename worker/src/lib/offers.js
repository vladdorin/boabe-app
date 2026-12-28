// Offer rules, copied from public/shared/boabe.js (Boabe.eligibleOffers and friends): keep both the same.
// The only difference: the browser counts days in the phone's local time, the Worker in Europe/Bucharest
// (dates.js), so a Worker in UTC decides exactly like a phone in Romania.
import { TZ, wall, fromWall } from './dates.js';

export const VISIT_TYPES = ['stamp', 'redeem', 'offer'];
const DEFAULT_TITLES = { inactive: 'Ne-a fost dor de tine!', welcome: 'Bun venit!', campaign: 'Ofertă specială' };

export function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate();
  const d = new Date(v);
  return isNaN(d) ? null : d;
}
export function parseDay(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? fromWall(+m[1], +m[2] - 1, +m[3]) : null; }
export function dayStart(d) { const w = wall(new Date(d)); return fromWall(w.y, w.m, w.d, 0, 0, 0, 0); }
export function dayEnd(d) { const w = wall(new Date(d)); return fromWall(w.y, w.m, w.d, 23, 59, 59, 999); }
export function addDays(d, n) { const w = wall(new Date(d)); return fromWall(w.y, w.m, w.d + n, w.h, w.mi, w.s, w.ms); }

export function lastVisit(card) {
  let last = null;
  for (const e of (card && card.history) || []) if (VISIT_TYPES.includes(e.type)) { const d = toDate(e.at); if (d && (!last || d > last)) last = d; }
  return last;
}

export function eligibleOffers(offers, card, now) {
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

export function offerRewardText(o) {
  const product = (o.product || '').trim();
  switch (o.reward) {
    case 'percent': return o.value + '% reducere' + (product ? ' la ' + product : '');
    case 'amount': return o.value + ' lei reducere' + (product ? ' la ' + product : '');
    case 'free': return (product || 'o băutură') + ' din partea casei';
    case 'stamp': return o.value > 1 ? o.value + ' ștampile bonus' : 'o ștampilă bonus';
    default: return '';
  }
}
export function offerTitle(o) { return (o.title || '').trim() || DEFAULT_TITLES[o.trigger] || 'O surpriză pentru tine'; }
export function offerUntilText(o) {
  return o.until ? 'Valabilă până pe ' + o.until.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', timeZone: TZ }) : '';
}
