// Sending offers to the customers of one café, shared by POST /api/notify and the daily cron.
//  - Push goes to the browsers in users/{uid}.pushSubs (Web Push, only when PUSH_ENABLED === 'true') and to the
//    native apps in users/{uid}.fcmTokens (FCM HTTP v1, only when FCM_ENABLED === 'true').
//  - Email goes only to cards with consentMarketing and users with an email (only when EMAIL_ENABLED === 'true').
//  - Every delivery is recorded in cafes/{cafeId}/sends/{uid}_{offerId} = { at, lastVisit, kind, offerId, push, email }.
//    This server-only collection makes sending idempotent: a campaign interrupted by the subrequest budget
//    resumes without sending twice, and a win-back goes out once per pause (lastVisit changes after a visit).
//  - Dead push subscriptions (404/410) and dead FCM tokens are removed from users/{uid}.
import { eligibleOffers, lastVisit, offerRewardText, offerTitle } from './offers.js';
import { fmtDayRo } from './dates.js';
import { sendPush } from './webpush.js';
import { sendFcm, fcmEnabled } from './fcm.js';
import { buildEmail, sendEmail } from './brevo.js';

const RESERVE = 3;   // subrequests kept back for the final commits

const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';

// ---------- notification texts ----------
export function winbackPush(cafeId, cafe, offer, name) {
  const first = firstName(name);
  return {
    title: offerTitle(offer),
    body: (first ? first + ', ai ' : 'Ai ') + offerRewardText(offer) + ' la ' + cafe.name + '. Arată QR-ul la casă.',
    url: '/?cafe=' + encodeURIComponent(cafeId), cafeId, tag: 'winback-' + cafeId + '-' + offer.id
  };
}

export function campaignPush(cafeId, cafe, offer) {
  const period = offer.start && offer.end ? 'Valabilă între ' + fmtDayRo(offer.start) + ' și ' + fmtDayRo(offer.end) + '.' : '';
  return {
    title: cafe.name + ': ' + offerTitle(offer),
    body: [offerRewardText(offer), period, 'Arată QR-ul la casă.'].filter(Boolean).join(' '),
    url: '/?cafe=' + encodeURIComponent(cafeId), cafeId, tag: 'campaign-' + cafeId + '-' + offer.id
  };
}

export function stampPush(cafeId, cafe, card) {
  const total = (cafe.program && cafe.program.stamps) || 9;
  const stamps = Math.min(card.stamps || 0, total);
  const body = stamps >= total
    ? 'Ai toate cele ' + total + ' ștampile: ' + ((cafe.program && cafe.program.reward) || 'recompensa te așteaptă') + '.'
    : 'Ai ' + stamps + ' din ' + total + ' ștampile.';
  return { title: cafe.name + ': ștampilă nouă', body, url: '/?cafe=' + encodeURIComponent(cafeId), cafeId, tag: 'stamp-' + cafeId };
}

// Decision on a booking: "Rezervare confirmată" / "Rezervare refuzată", the details and the café's reply.
export function bookingPush(cafeId, cafe, bookingId, b) {
  const ok = b.status === 'confirmed';
  const when = [b.date ? fmtDayRo(b.date) : '', b.start ? 'ora ' + b.start : ''].filter(Boolean).join(', ');
  const guests = b.guests ? b.guests + (b.guests === 1 ? ' persoană' : ' persoane') : '';
  const what = [b.type, when, guests].filter(Boolean).join(' · ');
  const reply = String(b.reply || '').trim();
  const body = (ok ? 'Te așteptăm! ' : 'Din păcate nu putem onora cererea. ') + what + (reply ? '\n„' + reply.slice(0, 300) + '”' : '');
  return {
    title: cafe.name + ': ' + (ok ? 'rezervare confirmată' : 'rezervare refuzată'),
    body: body.trim(),
    url: '/?cafe=' + encodeURIComponent(cafeId), cafeId, tag: 'booking-' + bookingId
  };
}

// ---------- push to one user, pruning dead subscriptions and tokens ----------
const webSubs = data => Array.isArray(data.pushSubs) ? data.pushSubs.filter(s => s && s.endpoint && s.keys) : [];
const fcmTokens = data => Array.isArray(data.fcmTokens) ? data.fcmTokens.filter(t => typeof t === 'string' && t) : [];

// How many sends a push to this user costs with the channels that are switched on.
export function pushCost(env, data) {
  return (env.PUSH_ENABLED === 'true' ? webSubs(data).length : 0) + (fcmEnabled(env) ? fcmTokens(data).length : 0);
}

export async function pushToUser(io, db, userDoc, payload, opts) {
  const env = io.env;
  const subs = env.PUSH_ENABLED === 'true' ? webSubs(userDoc.data) : [];
  const tokens = fcmEnabled(env) ? fcmTokens(userDoc.data) : [];
  const out = { sent: 0, gone: 0 };
  if (!subs.length && !tokens.length) return out;
  const keepSubs = [], keepTokens = [];
  let goneSubs = 0, goneTokens = 0;
  for (const sub of subs) {
    const r = await sendPush(io, sub, payload, opts);
    if (r.ok) out.sent++;
    if (r.gone) goneSubs++; else keepSubs.push(sub);
  }
  for (const t of tokens) {
    const r = await sendFcm(io, t, payload, opts);
    if (r.ok) out.sent++;
    if (r.gone) goneTokens++; else keepTokens.push(t);
  }
  out.gone = goneSubs + goneTokens;
  if (out.gone) {
    const data = {};
    if (goneSubs) data.pushSubs = keepSubs;
    if (goneTokens) data.fcmTokens = keepTokens;
    const restSubs = goneSubs ? keepSubs : webSubs(userDoc.data), restTokens = goneTokens ? keepTokens : fcmTokens(userDoc.data);
    data.pushOn = restSubs.length + restTokens.length > 0;
    await prune(io, db, userDoc, data);
  }
  return out;
}

async function prune(io, db, userDoc, data) {
  if (io.left() < 1) return;
  try {
    await db.update(userDoc.path, data, { updateTime: userDoc.updateTime });
  } catch (e) {
    if (e && e.name === 'BudgetError') return;
    console.log('[push] prune skipped for ' + userDoc.id + ': ' + e.message);   // retried on the next send
  }
}

// ---------- the paged sender ----------
// jobs: [{ kind: 'winback', offers: [inactive offers] }, { kind: 'campaign', offer }]
// Returns { done, checked, candidates, push, email, delivered, already, noChannel }.
// done = false means the subrequest budget ran out; calling again later continues where it matters.
export async function sendToCards(io, db, { cafeId, cafe, jobs, now = new Date(), pageSize = 100 }) {
  const stats = { done: false, checked: 0, candidates: 0, push: 0, email: 0, delivered: 0, already: 0, noChannel: 0 };
  const emailOn = io.env.EMAIL_ENABLED === 'true';
  let cursor = null;
  for (;;) {
    if (io.left() < RESERVE + 1) return stats;
    const cards = await db.query('cafes/' + cafeId + '/cards', { orderBy: [['__name__', 'asc']], limit: pageSize, startAfter: cursor });
    if (!cards.length) { stats.done = true; return stats; }
    cursor = cards[cards.length - 1].path;
    stats.checked += cards.length;

    // 1. who should get what
    const cands = [];
    for (const doc of cards) {
      const card = doc.data;
      const uid = doc.id;
      const lv = lastVisit(card);
      for (const job of jobs) {
        if (job.kind === 'winback') {
          const offer = eligibleOffers(job.offers, card, now).find(o => o.trigger === 'inactive');
          if (offer) cands.push({ uid, card, kind: 'winback', offer, lastVisit: lv ? lv.toISOString() : '' });
        } else if (job.kind === 'campaign') {
          const used = (card.history || []).some(e => e && e.type === 'offer' && e.offerId === job.offer.id);
          if (!used) cands.push({ uid, card, kind: 'campaign', offer: job.offer, lastVisit: lv ? lv.toISOString() : '' });
        }
      }
    }
    stats.candidates += cands.length;
    if (cards.length < pageSize && !cands.length) { stats.done = true; return stats; }
    if (!cands.length) continue;

    // 2. drop the ones already sent (one batchGet per 100)
    const sendPath = c => 'cafes/' + cafeId + '/sends/' + c.uid + '_' + c.offer.id;
    if (io.left() < Math.ceil(cands.length / 100) * 2 + RESERVE) return stats;
    const sends = await db.batchGet(cands.map(sendPath));
    const todo = cands.filter(c => {
      const s = sends.get(sendPath(c));
      if (!s) return true;
      const again = c.kind === 'winback' && s.data.lastVisit !== c.lastVisit;   // a new pause since that send
      if (!again) stats.already++;
      return again;
    });
    if (!todo.length) { if (cards.length < pageSize) { stats.done = true; return stats; } continue; }

    // 3. customer accounts (push subscriptions and email)
    const users = await db.batchGet(todo.map(c => 'users/' + c.uid), { select: ['email', 'name', 'pushSubs', 'fcmTokens'] });

    // 4. deliver
    const writes = [];
    let stopped = false;
    for (const c of todo) {
      const user = users.get('users/' + c.uid);
      if (!user) { stats.noChannel++; continue; }
      const subs = pushCost(io.env, user.data);
      const wantEmail = emailOn && c.card.consentMarketing === true && typeof user.data.email === 'string' && user.data.email.includes('@');
      const cost = subs + (wantEmail ? 1 : 0);
      if (!cost) { stats.noChannel++; continue; }
      if (io.left() < cost + RESERVE + 1) { stopped = true; break; }
      const name = c.card.name || user.data.name;
      const payload = c.kind === 'winback' ? winbackPush(cafeId, cafe, c.offer, name) : campaignPush(cafeId, cafe, c.offer);
      const p = subs ? await pushToUser(io, db, user, payload) : { sent: 0 };
      let mailed = false;
      if (wantEmail && io.left() >= RESERVE + 1) {
        const mail = buildEmail({ env: io.env, cafeId, cafe, kind: c.kind, offer: c.offer, card: c.card, name });
        mailed = await sendEmail(io, { cafeId, cafe, to: user.data.email, name, mail });
      }
      stats.push += p.sent;
      if (mailed) stats.email++;
      if (p.sent || mailed) {
        stats.delivered++;
        writes.push({ op: 'set', path: sendPath(c), data: { at: now, lastVisit: c.lastVisit, kind: c.kind, offerId: c.offer.id, push: p.sent, email: mailed } });
      }
    }
    if (writes.length) await db.commit(writes);
    if (stopped) return stats;
    if (cards.length < pageSize) { stats.done = true; return stats; }
  }
}

// Sets offers[i].notifiedAt for a campaign, re-reading the café so a concurrent save by the staff app is kept.
// Returns the notifiedAt string written, or '' when nothing changed.
export async function markNotified(io, db, cafeId, offerId, now = new Date()) {
  const at = now.toISOString();
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await db.get('cafes/' + cafeId);
    if (!doc) return '';
    const offers = Array.isArray(doc.data.offers) ? doc.data.offers : [];
    if (!offers.some(o => o && o.id === offerId && !o.notifiedAt)) return '';
    const next = offers.map(o => o && o.id === offerId && !o.notifiedAt ? Object.assign({}, o, { notifiedAt: at }) : o);
    try { await db.update(doc.path, { offers: next }, { updateTime: doc.updateTime }); return at; }
    catch (e) { if (e.code !== 'FAILED_PRECONDITION' && e.status !== 409 && e.status !== 412) throw e; }
  }
  return '';
}

