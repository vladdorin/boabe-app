// Reviews: cafes/{cafeId}/reviews/{uid}, written only here. cafes/{cafeId}.rating = { avg, count } (hidden excluded).
//   POST   /api/reviews              { cafeId, stars, text }  customer with a card and at least one stamp
//   DELETE /api/reviews              { cafeId }               the customer removes their review
//   POST   /api/reviews/reply        { uid, text }            owner/manager ('' removes the reply)
//   POST   /api/admin/reviews/hide   { cafeId, uid, hidden }  platform admin (moderation)
//   POST   /api/reviews/report       { cafeId, uid, reason }  any signed-in user except the author (App Store 1.2)
import { firestore, FirestoreError } from '../lib/firestore.js';
import { requireUser, requireStaff, requirePlatformAdmin } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { cleanDocId, cleanUid, cleanMultiline } from '../lib/validate.js';
import { LIMITS } from '../lib/defaults.js';

const iso = d => d instanceof Date ? d.toISOString() : (d || null);

// 'Maria Popescu' -> 'Maria P.'; 'Maria' -> 'Maria'; '' -> 'Client'.
export function reviewerName(full) {
  const w = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return 'Client';
  const first = w[0].slice(0, 40);
  return w.length > 1 ? first + ' ' + Array.from(w[w.length - 1])[0].toUpperCase() + '.' : first;
}

export function reviewOut(r) {
  if (!r) return null;
  return {
    uid: r.uid, name: r.name, stars: r.stars, text: r.text || '',
    createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
    reply: r.reply ? { text: r.reply.text || '', at: iso(r.reply.at), by: r.reply.by || '' } : null,
    hidden: !!r.hidden
  };
}

// Recomputes cafes/{cafeId}.rating from the visible reviews (one aggregation query, one update).
export async function recomputeRating(db, cafeId) {
  const agg = await db.aggregate('cafes/' + cafeId + '/reviews', { where: [['hidden', '==', false]] }, { n: 'count', a: ['avg', 'stars'] });
  const count = agg.n || 0;
  const rating = { avg: count && agg.a !== null ? Math.round(agg.a * 10) / 10 : 0, count };
  try { await db.update('cafes/' + cafeId, { rating }, { exists: true }); }
  catch (e) { if (!(e instanceof FirestoreError && e.code === 'NOT_FOUND')) throw e; }
  return rating;
}

export async function postReviewRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const cafeId = cleanDocId(body.cafeId); if (!cafeId) badRequest('cafeId');
  const stars = body.stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) badRequest('stars');
  const text = body.text === undefined || body.text === null ? '' : cleanMultiline(body.text, 0, LIMITS.reviewMax);
  if (text === null) badRequest('text');

  const db = firestore(io);
  const paths = { cafe: 'cafes/' + cafeId, card: 'cafes/' + cafeId + '/cards/' + user.uid, user: 'users/' + user.uid, review: 'cafes/' + cafeId + '/reviews/' + user.uid };
  const docs = await db.batchGet(Object.values(paths));
  if (!docs.get(paths.cafe)) fail(404, 'not-found');
  const card = docs.get(paths.card);
  if (!card || !card.data.lastStampAt) fail(403, 'no-visit');
  const u = docs.get(paths.user), old = docs.get(paths.review);
  const now = new Date();
  const review = {
    uid: user.uid,
    name: reviewerName((u && u.data.name) || card.data.name),
    stars, text,
    createdAt: (old && old.data.createdAt) || now,
    updatedAt: now,
    reply: (old && old.data.reply) || null,
    hidden: !!(old && old.data.hidden),
    reportCount: (old && old.data.reportCount) || 0
  };
  await db.set(paths.review, review);
  const rating = await recomputeRating(db, cafeId);
  return json(200, { ok: true, review: reviewOut(review), rating });
}

export async function deleteReviewRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const cafeId = cleanDocId(body.cafeId); if (!cafeId) badRequest('cafeId');
  const db = firestore(io);
  const path = 'cafes/' + cafeId + '/reviews/' + user.uid;
  const old = await db.get(path);
  if (!old) return json(200, { ok: true, deleted: false });
  await db.delete(path);
  const rating = await recomputeRating(db, cafeId);
  return json(200, { ok: true, deleted: true, rating });
}

export async function replyReviewRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const db = firestore(io);
  const me = await requireStaff(io, db, user, ['owner', 'manager']);
  const uid = cleanUid(body.uid); if (!uid) badRequest('uid');
  const text = body.text === undefined || body.text === null ? '' : cleanMultiline(body.text, 0, LIMITS.replyMax);
  if (text === null) badRequest('text');
  const reply = text ? { text, at: new Date(), by: user.uid } : null;
  try { await db.update('cafes/' + me.cafeId + '/reviews/' + uid, { reply }, { exists: true }); }
  catch (e) { if (e instanceof FirestoreError && e.code === 'NOT_FOUND') fail(404, 'not-found'); throw e; }
  return json(200, { ok: true, reply: reply ? { text: reply.text, at: iso(reply.at), by: reply.by } : null });
}

export async function hideReviewRoute(io, request) {
  const user = await requireUser(io, request);
  const db = firestore(io);
  await requirePlatformAdmin(io, db, user);
  const body = await readJson(request);
  const cafeId = cleanDocId(body.cafeId); if (!cafeId) badRequest('cafeId');
  const uid = cleanUid(body.uid); if (!uid) badRequest('uid');
  if (typeof body.hidden !== 'boolean') badRequest('hidden');
  try { await db.update('cafes/' + cafeId + '/reviews/' + uid, { hidden: body.hidden }, { exists: true }); }
  catch (e) { if (e instanceof FirestoreError && e.code === 'NOT_FOUND') fail(404, 'not-found'); throw e; }
  const rating = await recomputeRating(db, cafeId);
  console.log('[admin] review ' + cafeId + '/' + uid + ' hidden=' + body.hidden + ' by ' + user.uid);
  return json(200, { ok: true, hidden: body.hidden, rating });
}

// One report per user and review: cafes/{cafeId}/reviews/{uid}/reports/{reporterUid} (no client access).
// The review keeps reportCount so the Portafiltru console can sort what to look at first.
export async function reportReviewRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const cafeId = cleanDocId(body.cafeId); if (!cafeId) badRequest('cafeId');
  const uid = cleanUid(body.uid); if (!uid) badRequest('uid');
  if (uid === user.uid) badRequest('uid');
  const reason = body.reason === undefined || body.reason === null ? '' : cleanMultiline(body.reason, 0, 300);
  if (reason === null) badRequest('reason');
  const db = firestore(io);
  const reviewPath = 'cafes/' + cafeId + '/reviews/' + uid;
  if (!await db.get(reviewPath)) fail(404, 'not-found');
  await db.set(reviewPath + '/reports/' + user.uid, { reporter: user.uid, reason, at: new Date() });
  const agg = await db.aggregate(reviewPath + '/reports', {}, { n: 'count' });
  await db.update(reviewPath, { reportCount: agg.n || 0 }, { exists: true });
  console.log('[report] review ' + cafeId + '/' + uid + ' by ' + user.uid);
  return json(200, { ok: true });
}
