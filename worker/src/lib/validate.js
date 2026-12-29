// Input validation for the API (never trust the browser). Each function returns the clean value or
// null when the input is not acceptable.
import { PLANS, STATUSES, LIMITS } from './defaults.js';

const str = v => typeof v === 'string' ? v.trim() : null;

export function cleanText(v, min, max) {
  const s = str(v);
  if (s === null || s.length < min || s.length > max) return null;
  // no control characters
  return /[\u0000-\u001f\u007f]/.test(s) ? null : s;
}

// Multi-line text (reviews, replies): \r\n becomes \n, other control characters are refused,
// more than two blank lines in a row collapse. Length is checked after trimming.
export function cleanMultiline(v, min, max) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length < min || s.length > max) return null;
  return /[\u0000-\u0009\u000b-\u001f\u007f]/.test(s) ? null : s;
}

export const cleanCafeName = v => cleanText(v, 1, LIMITS.nameMax);
export const cleanPersonName = v => cleanText(v, 1, 80);

export function cleanEmail(v) {
  const s = str(v);
  if (!s || s.length > 254) return null;
  const e = s.toLowerCase();
  return /^[^\s@"'<>(),;:\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(e) ? e : null;
}

// Passwords are not trimmed: 8..128 characters.
export function cleanPassword(v) {
  return typeof v === 'string' && v.length >= 8 && v.length <= 128 ? v : null;
}

export function cleanSlug(v) {
  return typeof v === 'string' && /^[a-z0-9-]{3,40}$/.test(v) ? v : null;
}

export const cleanPlan = v => PLANS.includes(v) ? v : null;
export const cleanStatus = v => STATUSES.includes(v) ? v : null;
export const cleanStaffRole = v => v === 'manager' || v === 'barista' ? v : null;

// Firebase uids and Firestore ids used in paths: no slashes, bounded length.
export const cleanUid = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : null;
export const cleanDocId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
// R2 media: ids, file names and the Firestore path of one café's image.
export const MEDIA_ID = /^[A-Za-z0-9_-]{10,40}$/;
export const cleanMediaFile = v => typeof v === 'string' && /^[A-Za-z0-9_-]{10,40}\.(webp|jpg|png)$/.test(v) ? v : null;
// '/m/cafes/{cafeId}/{file}' -> { cafeId, file } or null.
export function parseMediaUrl(v) {
  const m = typeof v === 'string' && /^\/m\/cafes\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{10,40}\.(?:webp|jpg|png))$/.exec(v);
  return m ? { cafeId: m[1], file: m[2] } : null;
}

export const cleanOfferId = v => typeof v === 'string' && /^[a-z0-9]{4,20}$/.test(v) ? v : null;
