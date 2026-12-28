// Minimal JWS helpers on WebCrypto: RS256 (Google service account, Firebase ID tokens) and ES256 (VAPID).
import { enc, b64url, b64urlJson, b64urlToBytes, jsonFromB64url, b64ToBytes } from './b64.js';

const RS = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const ES = { name: 'ECDSA', namedCurve: 'P-256' };

export function pemToDer(pem) {
  const body = String(pem).replace(/-----BEGIN [^-]+-----/, '').replace(/-----END [^-]+-----/, '').replace(/\\n/g, '').replace(/\s+/g, '');
  return b64ToBytes(body);
}

export function importRsaPrivateKey(pem) {
  return crypto.subtle.importKey('pkcs8', pemToDer(pem), RS, false, ['sign']);
}

export function importRsaPublicJwk(jwk) {
  return crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, RS, false, ['verify']);
}

export async function signJwt(header, payload, key) {
  const alg = header.alg;
  const input = b64urlJson(header) + '.' + b64urlJson(payload);
  const algo = alg === 'RS256' ? RS : alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : null;
  if (!algo) throw new Error('unsupported alg ' + alg);
  // WebCrypto ECDSA signatures are raw r||s (IEEE P1363), which is exactly what JWS ES256 wants.
  const sig = await crypto.subtle.sign(algo, key, enc.encode(input));
  return input + '.' + b64url(new Uint8Array(sig));
}

// Splits a compact JWT without verifying it. Throws on malformed input.
export function decodeJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) throw new Error('malformed');
  const header = jsonFromB64url(parts[0]);
  const payload = jsonFromB64url(parts[1]);
  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') throw new Error('malformed');
  return { header, payload, signingInput: parts[0] + '.' + parts[1], signature: parts[2] };
}

export async function verifyRs256(token, publicKey) {
  const { signingInput, signature } = decodeJwt(token);
  return crypto.subtle.verify(RS, publicKey, b64urlToBytes(signature), enc.encode(signingInput));
}

export { RS as RS_ALGO, ES as ES_ALGO };
