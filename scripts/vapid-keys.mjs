#!/usr/bin/env node
// Generates a new VAPID key pair (P-256) with WebCrypto and prints it as base64url, the format used by
// the Worker (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) and by the browser (BOABE_CONFIG.vapidPublicKey).
//   node scripts/vapid-keys.mjs            prints lines for .dev.vars
//   then for production: wrangler secret put VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
const b64url = bytes => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
const privateKey = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;

console.log('VAPID_PUBLIC_KEY=' + publicKey);
console.log('VAPID_PRIVATE_KEY=' + privateKey);
console.error('\nPut both in .dev.vars (local) or run `npx wrangler secret put VAPID_PUBLIC_KEY` and `... VAPID_PRIVATE_KEY` (production).');
console.error('The public key also goes in public/shared/config.js (vapidPublicKey). Keep the private key secret.');
