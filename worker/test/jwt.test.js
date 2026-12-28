import test from 'node:test';
import assert from 'node:assert/strict';
import { signJwt, verifyRs256, decodeJwt, importRsaPrivateKey } from '../src/lib/jwt.js';
import { verifyIdToken, setJwkCacheForTests, AuthError } from '../src/lib/auth.js';
import { accessToken, resetTokenCache } from '../src/lib/google.js';
import { createIO } from '../src/lib/io.js';
import { emulatorToken } from './_mock.js';

const RS = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const kp = await crypto.subtle.generateKey(RS, true, ['sign', 'verify']);
const now = Math.floor(Date.now() / 1000);
const PROJECT = 'boabe-app';
const claims = (o = {}) => Object.assign({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, sub: 'uid123', iat: now - 60, auth_time: now - 60, exp: now + 3600, email: 'a@b.ro' }, o);
const prodIO = (env = {}) => createIO(Object.assign({ FIREBASE_PROJECT_ID: PROJECT, EMULATOR: '0' }, env), { fetchImpl: () => { throw new Error('no network in tests'); } });

setJwkCacheForTests(new Map([['k1', kp.publicKey]]));

test('RS256 sign / verify round trip', async () => {
  const t = await signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, { hello: 'lume' }, kp.privateKey);
  assert.equal(await verifyRs256(t, kp.publicKey), true);
  const [h, p, s] = t.split('.');
  const tampered = h + '.' + Buffer.from(JSON.stringify({ hello: 'altceva' })).toString('base64url') + '.' + s;
  assert.equal(await verifyRs256(tampered, kp.publicKey), false);
  assert.deepEqual(decodeJwt(t).payload, { hello: 'lume' });
  assert.ok(p);
});

test('verifyIdToken accepts a valid signed Firebase token', async () => {
  const t = await signJwt({ alg: 'RS256', kid: 'k1' }, claims(), kp.privateKey);
  const u = await verifyIdToken(prodIO(), t);
  assert.equal(u.uid, 'uid123');
  assert.equal(u.email, 'a@b.ro');
});

test('verifyIdToken rejects wrong aud, iss, expired, future iat, empty sub, unknown kid, bad signature', async () => {
  const io = prodIO();
  const cases = {
    aud: claims({ aud: 'other' }), iss: claims({ iss: 'https://evil' }), exp: claims({ exp: now - 1 }),
    iat: claims({ iat: now + 3600 }), sub: claims({ sub: '' })
  };
  for (const [reason, c] of Object.entries(cases)) {
    const t = await signJwt({ alg: 'RS256', kid: 'k1' }, c, kp.privateKey);
    await assert.rejects(verifyIdToken(io, t), e => e instanceof AuthError && e.reason === reason, reason);
  }
  const t2 = await signJwt({ alg: 'RS256', kid: 'nope' }, claims(), kp.privateKey);
  await assert.rejects(verifyIdToken(io, t2), e => e.reason === 'kid');
  const other = await crypto.subtle.generateKey(RS, true, ['sign', 'verify']);
  const t3 = await signJwt({ alg: 'RS256', kid: 'k1' }, claims(), other.privateKey);
  await assert.rejects(verifyIdToken(io, t3), e => e.reason === 'signature');
  await assert.rejects(verifyIdToken(io, 'garbage'), e => e.reason === 'malformed');
});

test('emulator (alg none) tokens are accepted only when EMULATOR=1, and aud/exp are still checked', async () => {
  const tok = emulatorToken('emu1', { project: PROJECT });
  await assert.rejects(verifyIdToken(prodIO(), tok), e => e.reason === 'unsigned');
  await assert.rejects(verifyIdToken(prodIO({ EMULATOR: 'true' }), tok), e => e.reason === 'unsigned');
  const u = await verifyIdToken(prodIO({ EMULATOR: '1' }), tok);
  assert.equal(u.uid, 'emu1');
  await assert.rejects(verifyIdToken(prodIO({ EMULATOR: '1' }), emulatorToken('emu1', { project: PROJECT, aud: 'other' })), e => e.reason === 'aud');
  await assert.rejects(verifyIdToken(prodIO({ EMULATOR: '1' }), emulatorToken('emu1', { project: PROJECT, exp: now - 5 })), e => e.reason === 'exp');
});

test('service account access token: signs an RS256 assertion and caches the token', async () => {
  resetTokenCache();
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64');
  const pem = '-----BEGIN PRIVATE KEY-----\n' + pkcs8.match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----\n';
  await importRsaPrivateKey(pem);   // parses
  let calls = 0;
  const env = { FIREBASE_PROJECT_ID: PROJECT, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'sa@boabe.iam.gserviceaccount.com', private_key: pem }) };
  const io = createIO(env, {
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      const assertion = new URLSearchParams(init.body).get('assertion');
      assert.equal(await verifyRs256(assertion, kp.publicKey), true);
      const p = decodeJwt(assertion).payload;
      assert.equal(p.iss, 'sa@boabe.iam.gserviceaccount.com');
      assert.match(p.scope, /datastore/);
      assert.match(p.scope, /identitytoolkit/);
      return new Response(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }));
    }
  });
  assert.equal(await accessToken(io), 'ya29.test');
  assert.equal(await accessToken(io), 'ya29.test');
  assert.equal(calls, 1);
  assert.equal(await accessToken(createIO({ EMULATOR: '1' })), 'owner');
  resetTokenCache();
});
