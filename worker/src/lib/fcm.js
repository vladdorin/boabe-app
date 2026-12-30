// Firebase Cloud Messaging HTTP v1 for the native apps (tokens in users/{uid}.fcmTokens).
// Auth: the service account OAuth token from google.js (its cloud-platform scope covers FCM).
// Only used when FCM_ENABLED === 'true'. Never throws for FCM errors (except the subrequest budget).
import { accessToken } from './google.js';

export const fcmEnabled = env => String(env && env.FCM_ENABLED) === 'true';

// FCM registration tokens: long, URL-safe, with ':' (e.g. "dXk...:APA91b...").
export function isValidFcmToken(t) {
  return typeof t === 'string' && t.length >= 20 && t.length <= 4096 && /^[A-Za-z0-9_:.-]+$/.test(t);
}

// The FCM v1 message for a Portafiltru notification { title, body, url, cafeId, tag }.
export function fcmMessage(token, data, { ttl = 12 * 3600 } = {}) {
  const strData = {};
  for (const [k, v] of Object.entries(data || {})) if (v !== undefined && v !== null) strData[k] = String(v);
  const tag = data && data.tag ? String(data.tag).slice(0, 64) : undefined;
  return {
    token,
    notification: { title: String(data.title || ''), body: String(data.body || '') },
    data: strData,
    android: { ttl: Math.max(0, Math.floor(ttl)) + 's', priority: 'HIGH', notification: Object.assign({ channel_id: 'boabe' }, tag ? { tag } : {}) },
    apns: {
      headers: Object.assign({ 'apns-expiration': String(Math.floor(Date.now() / 1000) + ttl) }, tag ? { 'apns-collapse-id': tag } : {}),
      payload: { aps: { sound: 'default' } }
    }
  };
}

// Sends one notification to one token. Returns { ok, gone, status }: gone = the token is dead and should be removed.
export async function sendFcm(io, token, data, opts = {}) {
  const env = io.env;
  let auth;
  try { auth = await accessToken(io); }
  catch (e) {
    if (e && e.name === 'BudgetError') throw e;
    console.log('[fcm] no token: ' + e.message);
    return { ok: false, gone: false, status: 0 };
  }
  const url = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(env.FIREBASE_PROJECT_ID) + '/messages:send';
  try {
    const res = await io.fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + auth, 'content-type': 'application/json' },
      body: JSON.stringify({ message: fcmMessage(token, data, opts) })
    });
    if (res.ok) return { ok: true, gone: false, status: res.status };
    const text = await res.text();
    let code = '';
    try {
      const err = JSON.parse(text).error || {};
      const d = (err.details || []).find(x => x && x.errorCode);
      code = (d && d.errorCode) || err.status || '';
    } catch (_) { /* not json */ }
    // UNREGISTERED (404): app uninstalled or token rotated. INVALID_ARGUMENT on a token we stored: not a token.
    const gone = res.status === 404 || code === 'UNREGISTERED' || (res.status === 400 && /registration token/i.test(text));
    if (!gone) console.log('[fcm] ' + res.status + ' ' + text.slice(0, 200));
    return { ok: false, gone, status: res.status };
  } catch (e) {
    if (e && e.name === 'BudgetError') throw e;
    console.log('[fcm] network: ' + e.message);
    return { ok: false, gone: false, status: 0 };
  }
}
