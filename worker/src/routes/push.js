// POST /api/push { subscription }: saves the browser's push subscription in users/{uid}.pushSubs (max 5, newest kept).
// DELETE /api/push { subscription }: removes it (only subscription.endpoint is needed).
// POST /api/push { fcmToken } / DELETE /api/push { fcmToken }: the same for the native apps, in users/{uid}.fcmTokens.
// pushOn is true while the user has at least one subscription or token.
import { firestore } from '../lib/firestore.js';
import { requireUser } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { isValidSubscription } from '../lib/webpush.js';
import { isValidFcmToken } from '../lib/fcm.js';

const MAX_SUBS = 5;
const MAX_TOKENS = 5;

export async function pushRoute(io, request) {
  const user = await requireUser(io, request);
  const body = await readJson(request);
  const adding = request.method === 'POST';
  const isFcm = body.fcmToken !== undefined;

  let endpoint = '', sub = null, token = '';
  if (isFcm) {
    token = body.fcmToken;
    if (!isValidFcmToken(token)) badRequest('fcmToken');
  } else {
    sub = body.subscription;
    if (adding && !isValidSubscription(sub)) badRequest('subscription');
    endpoint = sub && typeof sub.endpoint === 'string' ? sub.endpoint : '';
    if (!adding && (!endpoint || endpoint.length > 1000)) badRequest('subscription');
  }

  const db = firestore(io);
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await db.get('users/' + user.uid);
    if (!doc) fail(404, 'no-user');
    let subs = (Array.isArray(doc.data.pushSubs) ? doc.data.pushSubs : []).filter(s => s && s.endpoint);
    let tokens = (Array.isArray(doc.data.fcmTokens) ? doc.data.fcmTokens : []).filter(t => typeof t === 'string' && t);
    const data = {};
    if (isFcm) {
      tokens = tokens.filter(t => t !== token);
      if (adding) tokens.push(token);
      tokens = tokens.slice(-MAX_TOKENS);
      data.fcmTokens = tokens;
    } else {
      subs = subs.filter(s => s.endpoint !== endpoint);
      if (adding) subs.push({ endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: new Date().toISOString() });
      subs = subs.slice(-MAX_SUBS);
      data.pushSubs = subs;
    }
    data.pushOn = subs.length + tokens.length > 0;
    try {
      await db.update(doc.path, data, { updateTime: doc.updateTime });
      return json(200, { ok: true, pushOn: data.pushOn, count: isFcm ? tokens.length : subs.length });
    } catch (e) {
      if (e.code !== 'FAILED_PRECONDITION') throw e;   // concurrent write: read again
    }
  }
  fail(409, 'conflict');
}
