// Daily job (07:00 UTC, see wrangler.toml), for every active café:
//  - "Revino după pauză" (trigger 'inactive'): push, and email with consent, once per pause per card and offer.
//  - Campaigns not announced yet whose day has come: (notifyOn || start) <= today (Europe/Bucharest) and the
//    campaign has not ended. Using <= instead of == lets a campaign cut short by the budget resume the next day.
//    When every card was reached the offer gets notifiedAt.
// Subrequests are limited per invocation (50 free / 1000 paid, see io.js): cafés are processed in turn and the
// job stops with a log line when the budget is nearly used; the next run continues, and the sends collection
// keeps it from sending anything twice. The starting café rotates daily so no café waits forever.
import { createIO, BudgetError } from './lib/io.js';
import { firestore } from './lib/firestore.js';
import { todayBucharest } from './lib/dates.js';
import { sendToCards, markNotified } from './lib/deliver.js';

const CAFE_FIELDS = ['name', 'slug', 'status', 'brand.c1', 'brand.c2', 'brand.ini', 'program', 'info', 'legal', 'offers'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function dueCampaigns(offers, today) {
  return (offers || []).filter(o => o && o.active && o.trigger === 'campaign' && o.id && !o.notifiedAt &&
    DAY.test(o.start || '') && DAY.test(o.end || '') && (DAY.test(o.notifyOn || '') ? o.notifyOn : o.start) <= today && o.end >= today);
}

export function winbackOffers(offers) {
  return (offers || []).filter(o => o && o.active && o.trigger === 'inactive' && o.days > 0 && o.id);
}

export async function runCron(env, { now = new Date(), fetchImpl, limit } = {}) {
  const io = createIO(env, { fetchImpl, limit });
  const db = firestore(io);
  const today = todayBucharest(now);
  const summary = { today, cafes: 0, processed: 0, push: 0, email: 0, campaignsDone: [], stoppedEarly: false, used: 0 };
  try {
    const cafes = [];
    let cursor = null;
    for (;;) {
      const page = await db.query('cafes', { where: [['status', '==', 'active']], orderBy: [['__name__', 'asc']], limit: 200, startAfter: cursor, select: CAFE_FIELDS });
      cafes.push(...page);
      if (page.length < 200) break;
      cursor = page[page.length - 1].path;
    }
    summary.cafes = cafes.length;
    const dayNo = Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000);
    const start = cafes.length ? dayNo % cafes.length : 0;
    const ordered = cafes.slice(start).concat(cafes.slice(0, start));

    for (const doc of ordered) {
      const cafe = doc.data;
      const jobs = [];
      const wb = winbackOffers(cafe.offers);
      if (wb.length) jobs.push({ kind: 'winback', offers: wb });
      for (const offer of dueCampaigns(cafe.offers, today)) jobs.push({ kind: 'campaign', offer });
      if (!jobs.length) continue;
      if (io.left() < 6) { summary.stoppedEarly = true; break; }
      const stats = await sendToCards(io, db, { cafeId: doc.id, cafe, jobs, now });
      summary.processed++;
      summary.push += stats.push;
      summary.email += stats.email;
      if (!stats.done) { summary.stoppedEarly = true; break; }
      for (const j of jobs) {
        if (j.kind === 'campaign' && io.left() >= 2 && await markNotified(io, db, doc.id, j.offer.id, now)) summary.campaignsDone.push(doc.id + '/' + j.offer.id);
      }
    }
  } catch (e) {
    if (!(e instanceof BudgetError)) { summary.used = io.used; console.error('[cron] failed: ' + (e && e.stack || e)); throw e; }
    summary.stoppedEarly = true;
  }
  summary.used = io.used;
  if (summary.stoppedEarly) console.log('[cron] stopped early near the subrequest budget (' + io.used + '/' + io.limit + '); the next run continues');
  console.log('[cron] ' + JSON.stringify(summary));
  return summary;
}
