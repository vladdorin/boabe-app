// Google OAuth2 access token for the service account in FIREBASE_SERVICE_ACCOUNT (JSON with client_email
// and a PKCS#8 private_key). The token is an RS256 JWT exchanged at oauth2.googleapis.com and cached in
// memory (per isolate) until a minute before it expires. In emulator mode the emulators accept "owner".
import { importRsaPrivateKey, signJwt } from './jwt.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPES = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/identitytoolkit',
  'https://www.googleapis.com/auth/cloud-platform'
].join(' ');

let cache = null;   // { key, token, exp }

export const isEmulator = env => String(env && env.EMULATOR) === '1';

export function serviceAccount(env) {
  let sa;
  try { sa = typeof env.FIREBASE_SERVICE_ACCOUNT === 'string' ? JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) : env.FIREBASE_SERVICE_ACCOUNT; }
  catch (_) { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON'); }
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT is missing client_email or private_key');
  return sa;
}

export async function accessToken(io) {
  if (isEmulator(io.env)) return 'owner';
  const sa = serviceAccount(io.env);
  const now = Math.floor(Date.now() / 1000);
  if (cache && cache.key === sa.client_email && cache.exp - 60 > now) return cache.token;
  const key = await importRsaPrivateKey(sa.private_key);
  const assertion = await signJwt(
    { alg: 'RS256', typ: 'JWT', kid: sa.private_key_id || undefined },
    { iss: sa.client_email, sub: sa.client_email, scope: SCOPES, aud: TOKEN_URL, iat: now, exp: now + 3600 },
    key
  );
  const res = await io.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + assertion
  });
  if (!res.ok) throw new Error('Google token ' + res.status + ': ' + (await res.text()).slice(0, 300));
  const data = await res.json();
  cache = { key: sa.client_email, token: data.access_token, exp: now + (data.expires_in || 3600) };
  return cache.token;
}

export function resetTokenCache() { cache = null; }
