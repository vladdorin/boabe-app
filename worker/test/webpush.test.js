import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, p256Jwk, vapidAuthorization, sendPush } from '../src/lib/webpush.js';
import { b64url, b64urlToBytes, dec, enc, concat } from '../src/lib/b64.js';
import { decodeJwt } from '../src/lib/jwt.js';
import { createIO } from '../src/lib/io.js';

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

test('aes128gcm matches the RFC 8291 Appendix A test vector', async () => {
  const asPub = b64urlToBytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const asPriv = b64urlToBytes('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw');
  const privateKey = await crypto.subtle.importKey('jwk', p256Jwk(asPub, asPriv), ECDH, false, ['deriveBits']);
  const body = await encryptPayload('When I grow up, I want to be a watermelon',
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { salt: b64urlToBytes('DGv6ra1nlYgDCS1FRnbzlw'), asKeyPair: { publicRaw: asPub, privateKey } });
  assert.equal(b64url(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

// Receiver side (what the browser does), to prove a random-key encryption decrypts.
async function decrypt(body, uaPrivate, uaPublic, authSecret) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const cipher = body.subarray(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPublic, ECDH, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPrivate, 256));
  const h = async (s, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info },
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
  const ikm = await h(authSecret, secret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await h(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await h(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
  assert.equal(plain[plain.length - 1], 2);
  return dec.decode(plain.subarray(0, -1));
}

test('round trip with random keys', async () => {
  const ua = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const msg = JSON.stringify({ title: 'Ștampilă nouă', body: 'Ai 3 din 9 ștampile.' });
  const body = await encryptPayload(msg, { p256dh: b64url(uaPublic), auth: b64url(authSecret) });
  assert.equal(await decrypt(body, ua.privateKey, uaPublic, authSecret), msg);
});

async function vapidEnv() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { kp, env: { VAPID_PUBLIC_KEY: b64url(pub), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d, VAPID_SUBJECT: 'mailto:t@boabe.ro' } };
}

test('VAPID header: ES256 JWT for the push service origin, verifiable with the public key', async () => {
  const { kp, env } = await vapidEnv();
  const h = await vapidAuthorization(env, 'https://fcm.googleapis.com/fcm/send/xyz');
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.ok(m);
  assert.equal(m[2], env.VAPID_PUBLIC_KEY);
  const { header, payload, signingInput, signature } = decodeJwt(m[1]);
  assert.equal(header.alg, 'ES256');
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.sub, 'mailto:t@boabe.ro');
  assert.ok(payload.exp > Date.now() / 1000);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, b64urlToBytes(signature), enc.encode(signingInput));
  assert.equal(ok, true);
});

test('sendPush flags 404/410 as gone and posts aes128gcm', async () => {
  const { env } = await vapidEnv();
  const ua = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const keys = { p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey))), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) };
  let seen;
  const io = createIO(env, { fetchImpl: async (url, init) => { seen = init; return new Response('', { status: url.endsWith('/dead') ? 410 : 201 }); } });
  assert.deepEqual(await sendPush(io, { endpoint: 'https://push.example/ok', keys }, { title: 't' }), { ok: true, gone: false, status: 201 });
  assert.equal(seen.headers['content-encoding'], 'aes128gcm');
  assert.match(seen.headers.authorization, /^vapid t=/);
  assert.deepEqual(await sendPush(io, { endpoint: 'https://push.example/dead', keys }, { title: 't' }), { ok: false, gone: true, status: 410 });
});
