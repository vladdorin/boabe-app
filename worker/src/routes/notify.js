// POST /api/notify
//   { type: 'campaign', offerId }  owner/manager: sends the campaign now (push to every card holder, email to
//                                  those with consentMarketing) and sets offers[i].notifiedAt when everyone was reached.
//   { type: 'stamp', uid }         any staff: best-effort push to the customer after a stamp.
import { firestore } from '../lib/firestore.js';
import { requireUser, requireStaff } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { cleanOfferId, cleanUid } from '../lib/validate.js';
import { sendToCards, markNotified, pushToUser, stampPush } from '../lib/deliver.js';

export async function notifyRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const db = firestore(io);

  if (body.type === 'campaign') {
    const me = await requireStaff(io, db, user, ['owner', 'manager']);
    const offerId = cleanOfferId(body.offerId); if (!offerId) badRequest('offerId');
    const cafeDoc = await db.get('cafes/' + me.cafeId);
    if (!cafeDoc) fail(404, 'not-found');
    const cafe = cafeDoc.data;
    if (cafe.status !== 'active') fail(409, 'cafe-paused');
    const offer = (Array.isArray(cafe.offers) ? cafe.offers : []).find(o => o && o.id === offerId);
    if (!offer || offer.trigger !== 'campaign') fail(404, 'offer-not-found');
    if (!offer.active) fail(409, 'offer-inactive');
    if (offer.notifiedAt) fail(409, 'already-sent');
    const stats = await sendToCards(io, db, { cafeId: me.cafeId, cafe, jobs: [{ kind: 'campaign', offer }] });
    const notifiedAt = stats.done && io.left() >= 2 ? await markNotified(io, db, me.cafeId, offerId) : '';
    return json(200, Object.assign({ ok: true, notifiedAt }, stats));
  }

  if (body.type === 'stamp') {
    const me = await requireStaff(io, db, user, ['owner', 'manager', 'barista']);
    const uid = cleanUid(body.uid); if (!uid) badRequest('uid');
    const docs = await db.batchGet(['cafes/' + me.cafeId, 'cafes/' + me.cafeId + '/cards/' + uid, 'users/' + uid]);
    const cafe = docs.get('cafes/' + me.cafeId), card = docs.get('cafes/' + me.cafeId + '/cards/' + uid), u = docs.get('users/' + uid);
    if (!cafe || !card) fail(404, 'not-found');
    if (!u || io.env.PUSH_ENABLED !== 'true') return json(200, { ok: true, push: 0 });
    const r = await pushToUser(io, db, u, stampPush(me.cafeId, cafe.data, card.data), { ttl: 3600 });
    return json(200, { ok: true, push: r.sent });
  }

  badRequest('type');
}
