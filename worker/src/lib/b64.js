// Base64 / base64url helpers and small byte utilities (Workers and Node both have atob/btoa).

export const enc = new TextEncoder();
export const dec = new TextDecoder();

export function bytesToB64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function b64ToBytes(b64) {
  const s = atob(String(b64).replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function b64url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlToBytes(s) {
  const str = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return b64ToBytes(str + '='.repeat((4 - (str.length % 4)) % 4));
}

export const b64urlJson = obj => b64url(enc.encode(JSON.stringify(obj)));
export const jsonFromB64url = s => JSON.parse(dec.decode(b64urlToBytes(s)));

export function concat(...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
