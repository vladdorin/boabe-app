// Firebase Auth for the Worker:
//  - verifyIdToken: checks a Firebase ID token (RS256, Google's public JWKs, iss/aud/exp/iat/sub).
//    In emulator mode (EMULATOR=1) the Auth emulator's unsigned tokens (alg "none") are accepted,
//    but aud, exp and sub are still checked. Signed tokens are never skipped outside emulator mode.
//  - Admin user management through the Identity Toolkit REST API (create, delete, lookup).
import { decodeJwt, importRsaPublicJwk, verifyRs256 } from './jwt.js';
import { accessToken, isEmulator } from './google.js';

const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SKEW = 300;   // seconds of clock skew tolerated on iat / auth_time

let jwkCache = null;   // { exp: ms, keys: Map kid -> CryptoKey }

export class AuthError extends Error {
  constructor(reason) { super('invalid token: ' + reason); this.reason = reason; }
}

async function googleKeys(io) {
  if (jwkCache && jwkCache.exp > Date.now()) return jwkCache.keys;
  const res = await io.fetch(JWK_URL);
  if (!res.ok) throw new Error('JWK fetch ' + res.status);
  const data = await res.json();
  const keys = new Map();
  for (const k of data.keys || []) if (k.kid && k.n && k.e) keys.set(k.kid, await importRsaPublicJwk(k));
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  jwkCache = { keys, exp: Date.now() + (m ? parseInt(m[1], 10) : 3600) * 1000 };
  return keys;
}

// For tests: inject keys (Map kid -> CryptoKey) so verification needs no network.
export function setJwkCacheForTests(keys, ttlMs = 3600000) { jwkCache = keys ? { keys, exp: Date.now() + ttlMs } : null; }

// Returns { uid, email, emailVerified, claims } or throws AuthError.
export async function verifyIdToken(io, token, { now = Math.floor(Date.now() / 1000) } = {}) {
  const env = io.env;
  const project = env.FIREBASE_PROJECT_ID;
  let parsed;
  try { parsed = decodeJwt(token); } catch (_) { throw new AuthError('malformed'); }
  const { header, payload: p } = parsed;

  if (header.alg === 'none' || !header.alg) {
    if (!isEmulator(env)) throw new AuthError('unsigned');
  } else {
    if (header.alg !== 'RS256') throw new AuthError('alg');
    const keys = await googleKeys(io);
    const key = header.kid && keys.get(header.kid);
    if (!key) throw new AuthError('kid');
    let ok = false;
    try { ok = await verifyRs256(token, key); } catch (_) { ok = false; }
    if (!ok) throw new AuthError('signature');
  }

  if (p.aud !== project) throw new AuthError('aud');
  if (p.iss !== 'https://securetoken.google.com/' + project) throw new AuthError('iss');
  if (typeof p.exp !== 'number' || p.exp <= now) throw new AuthError('exp');
  if (typeof p.iat !== 'number' || p.iat > now + SKEW) throw new AuthError('iat');
  if (p.auth_time !== undefined && (typeof p.auth_time !== 'number' || p.auth_time > now + SKEW)) throw new AuthError('auth_time');
  if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) throw new AuthError('sub');
  return { uid: p.sub, email: typeof p.email === 'string' ? p.email : null, emailVerified: !!p.email_verified, claims: p };
}

export function bearer(request) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  return m ? m[1] : null;
}

// ---------- Identity Toolkit (admin) ----------
export class IdentityError extends Error {
  constructor(status, code) { super('Identity Toolkit ' + status + ' ' + code); this.status = status; this.code = code; }
}

function idtBase(env) {
  return isEmulator(env)
    ? 'http://' + (env.AUTH_EMULATOR_HOST || '127.0.0.1:9099') + '/identitytoolkit.googleapis.com/v1'
    : 'https://identitytoolkit.googleapis.com/v1';
}

async function idt(io, path, body) {
  const env = io.env;
  const token = await accessToken(io);
  const res = await io.fetch(idtBase(env) + '/projects/' + encodeURIComponent(env.FIREBASE_PROJECT_ID) + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (_) { data = {}; }
  if (!res.ok) {
    // Messages look like "EMAIL_EXISTS" or "WEAK_PASSWORD : Password should be at least 6 characters".
    const msg = String((data.error && data.error.message) || res.status);
    throw new IdentityError(res.status, msg.split(/\s*:\s*/)[0].trim());
  }
  return data;
}

// Creates an email/password user. Throws IdentityError with code EMAIL_EXISTS when taken.
export async function createUser(io, { email, password, displayName }) {
  const data = await idt(io, '/accounts', { email, password, displayName, emailVerified: false, disabled: false });
  if (!data.localId) throw new IdentityError(500, 'NO_LOCAL_ID');
  return { uid: data.localId, email: data.email || email };
}

// Deletes a user. A user that does not exist anymore counts as deleted.
export async function deleteUser(io, uid) {
  try { await idt(io, '/accounts:delete', { localId: uid }); return true; }
  catch (e) { if (e instanceof IdentityError && e.code === 'USER_NOT_FOUND') return false; throw e; }
}

export async function lookupUser(io, { uid, email }) {
  const body = uid ? { localId: [uid] } : { email: [email] };
  const data = await idt(io, '/accounts:lookup', body);
  return (data.users && data.users[0]) || null;
}
