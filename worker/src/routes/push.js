// POST /api/push { subscription }: saves the phone's push subscription in users/{uid}.pushSubs (max 5, newest kept).
// DELETE /api/push { subscription }: removes it (only subscription.endpoint is needed).
import { firestore } from '../lib/firestore.js';
import { requireUser } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { isValidSubscription } from '../lib/webpush.js';

const MAX_SUBS = 5;

export async function pushRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const sub = body.subscription;
  const adding = request.method === 'POST';
  if (adding && !isValidSubscription(sub)) badRequest('subscription');
  const endpoint = sub && typeof sub.endpoint === 'string' ? sub.endpoint : '';
  if (!adding && (!endpoint || endpoint.length > 1000)) badRequest('subscription');

  const db = firestore(io);
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await db.get('users/' + user.uid);
    if (!doc) fail(404, 'no-user');
    const subs = (Array.isArray(doc.data.pushSubs) ? doc.data.pushSubs : []).filter(s => s && s.endpoint && s.endpoint !== endpoint);
    if (adding) subs.push({ endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: new Date().toISOString() });
    const kept = subs.slice(-MAX_SUBS);
    try {
      await db.update(doc.path, { pushSubs: kept, pushOn: kept.length > 0 }, { updateTime: doc.updateTime });
      return json(200, { ok: true, pushOn: kept.length > 0, count: kept.length });
    } catch (e) {
      if (e.code !== 'FAILED_PRECONDITION') throw e;   // concurrent write: read again
    }
  }
  fail(409, 'conflict');
}
