// Web Push on WebCrypto, no dependencies:
//  - VAPID authentication (RFC 8292): an ES256 JWT for the push service origin, header "vapid t=..., k=...".
//  - Payload encryption "aes128gcm" (RFC 8291 + RFC 8188): ECDH with the browser key, HKDF, AES-128-GCM.
// Keys: VAPID_PUBLIC_KEY is the 65-byte uncompressed P-256 point, VAPID_PRIVATE_KEY the 32-byte scalar,
// both base64url (the format of web-push and of scripts/vapid-keys.mjs).
import { enc, b64url, b64urlToBytes, concat } from './b64.js';
import { signJwt } from './jwt.js';

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

// JWK for a P-256 key from the raw uncompressed public point (and optionally the private scalar).
export function p256Jwk(publicRaw, privateRaw) {
  if (publicRaw.length !== 65 || publicRaw[0] !== 4) throw new Error('bad P-256 public key');
  const jwk = { kty: 'EC', crv: 'P-256', x: b64url(publicRaw.subarray(1, 33)), y: b64url(publicRaw.subarray(33, 65)), ext: true };
  if (privateRaw) {
    if (privateRaw.length !== 32) throw new Error('bad P-256 private key');
    jwk.d = b64url(privateRaw);
  }
  return jwk;
}

let vapidCache = null;   // { pub, key }
async function vapidSigningKey(env) {
  const pub = String(env.VAPID_PUBLIC_KEY || '');
  if (vapidCache && vapidCache.pub === pub) return vapidCache.key;
  if (!pub || !env.VAPID_PRIVATE_KEY) throw new Error('VAPID keys are not set');
  const jwk = p256Jwk(b64urlToBytes(pub), b64urlToBytes(env.VAPID_PRIVATE_KEY));
  const key = await crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['sign']);
  vapidCache = { pub, key };
  return key;
}

// "vapid t=<jwt>, k=<public key>" for the origin of the push endpoint (valid 12 hours).
export async function vapidAuthorization(env, endpoint, { now = Math.floor(Date.now() / 1000) } = {}) {
  const aud = new URL(endpoint).origin;
  const key = await vapidSigningKey(env);
  const jwt = await signJwt({ typ: 'JWT', alg: 'ES256' }, { aud, exp: now + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:contact@portafiltru.ro' }, key);
  return 'vapid t=' + jwt + ', k=' + env.VAPID_PUBLIC_KEY;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// Encrypts one payload for one subscription (single record, as the Push API requires).
// opts.salt (16 bytes) and opts.asKeyPair ({ publicRaw, privateKey }) exist for test vectors only.
export async function encryptPayload(payload, keys, opts = {}) {
  const plaintext = typeof payload === 'string' ? enc.encode(payload) : payload;
  const uaPublic = b64urlToBytes(keys.p256dh);
  const authSecret = b64urlToBytes(keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys');
  const rs = opts.rs || 4096;
  if (plaintext.length + 17 > rs) throw new Error('payload too large');

  let asPublic, asPrivate;
  if (opts.asKeyPair) { asPublic = opts.asKeyPair.publicRaw; asPrivate = opts.asKeyPair.privateKey; }
  else {
    const kp = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    asPrivate = kp.privateKey;
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, ECDH, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));

  // RFC 8291 section 3.4: IKM from the auth secret and both public keys.
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // One record: plaintext, then the 0x02 "last record" delimiter (no extra padding).
  const padded = concat(plaintext, new Uint8Array([2]));
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, padded));

  // RFC 8188 header: salt(16) | rs(4, big endian) | idlen(1) | keyid (the server public key).
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

export function isValidSubscription(sub) {
  if (!sub || typeof sub !== 'object') return false;
  const ep = sub.endpoint, k = sub.keys || {};
  if (typeof ep !== 'string' || ep.length > 1000 || !/^https:\/\/[^\s/]+\/\S*$/.test(ep)) return false;
  if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) return false;
  try { return b64urlToBytes(k.p256dh).length === 65 && b64urlToBytes(k.auth).length >= 16; } catch (_) { return false; }
}

// Sends one notification. Returns { ok, gone, status }: gone = the subscription is dead (404/410)
// and the caller should remove it. Never throws for push service errors.
export async function sendPush(io, sub, data, { ttl = 12 * 3600, urgency = 'normal', topic } = {}) {
  let body, authz;
  try {
    body = await encryptPayload(JSON.stringify(data), sub.keys);
    authz = await vapidAuthorization(io.env, sub.endpoint);
  } catch (e) {
    console.log('[push] cannot prepare: ' + e.message);
    return { ok: false, gone: false, status: 0 };
  }
  const headers = {
    authorization: authz,
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(ttl),
    urgency
  };
  if (topic) headers.topic = String(topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  try {
    const res = await io.fetch(sub.endpoint, { method: 'POST', headers, body });
    if (res.status === 404 || res.status === 410) return { ok: false, gone: true, status: res.status };
    if (!res.ok) console.log('[push] ' + res.status + ' ' + (await res.text()).slice(0, 200));
    return { ok: res.ok, gone: false, status: res.status };
  } catch (e) {
    if (e && e.name === 'BudgetError') throw e;
    console.log('[push] network: ' + e.message);
    return { ok: false, gone: false, status: 0 };
  }
}
