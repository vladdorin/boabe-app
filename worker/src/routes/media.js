// Café images in R2 (binding MEDIA, bucket boabe-media). Object keys: cafes/{cafeId}/{id}.{ext}.
//   POST   /api/media?kind=...   owner/manager: raw image body (webp, jpeg, png), max 1.5 MB, max 300 files per café.
//                                Answers { ok, url: '/m/cafes/{cafeId}/{id}.{ext}' }.
//   DELETE /api/media { url }    owner/manager: deletes one image of their own café.
//   GET    /m/cafes/{cafeId}/{file}  anyone: serves the image, cached forever (ids are never reused).
import { firestore } from '../lib/firestore.js';
import { requireUser, requireStaff } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { MEDIA_KINDS, MEDIA_MAX_BYTES, MEDIA_MAX_FILES } from '../lib/defaults.js';
import { cleanDocId, cleanMediaFile, parseMediaUrl } from '../lib/validate.js';

const TYPES = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const BY_EXT = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };
const IMMUTABLE = 'public, max-age=31536000, immutable';

function bucket(env) {
  if (!env.MEDIA) fail(503, 'media-unavailable');
  return env.MEDIA;
}

// The real type from the first bytes (never trust the Content-Type header alone).
export function sniffImage(b) {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

// 22 random characters from [A-Za-z0-9_-] (132 bits).
export function mediaId() {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  for (const b of crypto.getRandomValues(new Uint8Array(22))) out += abc[b & 63];
  return out;
}

// Counts the café's objects, stopping as soon as the limit is reached.
async function countFiles(media, prefix, stopAt) {
  let n = 0, cursor;
  for (;;) {
    const page = await media.list({ prefix, cursor, limit: 1000 });
    n += page.objects.length;
    if (n >= stopAt || !page.truncated) return n;
    cursor = page.cursor;
  }
}

export async function uploadMediaRoute(io, request, url) {
  const media = bucket(io.env);
  const user = await requireUser(io, request);
  const db = firestore(io);
  const me = await requireStaff(io, db, user, ['owner', 'manager']);
  const kind = url.searchParams.get('kind') || '';
  if (!MEDIA_KINDS.includes(kind)) badRequest('kind');

  const declared = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES[declared]) fail(400, 'bad-type');
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > MEDIA_MAX_BYTES) fail(413, 'too-large');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MEDIA_MAX_BYTES) fail(413, 'too-large');
  if (!bytes.length) badRequest('body');
  const type = sniffImage(bytes);
  if (!type || type !== declared) fail(400, 'bad-type');

  const prefix = 'cafes/' + me.cafeId + '/';
  if (await countFiles(media, prefix, MEDIA_MAX_FILES) >= MEDIA_MAX_FILES) fail(409, 'media-limit');

  const file = mediaId() + '.' + TYPES[type];
  await media.put(prefix + file, bytes, {
    httpMetadata: { contentType: type, cacheControl: IMMUTABLE },
    customMetadata: { kind, by: user.uid, at: new Date().toISOString() }
  });
  return json(200, { ok: true, url: '/m/' + prefix + file });
}

export async function deleteMediaRoute(io, request) {
  const media = bucket(io.env);
  const user = await requireUser(io, request);
  const db = firestore(io);
  const me = await requireStaff(io, db, user, ['owner', 'manager']);
  const body = await readJson(request);
  const parsed = parseMediaUrl(body.url);
  if (!parsed) badRequest('url');
  if (parsed.cafeId !== me.cafeId) fail(403, 'forbidden');
  await media.delete('cafes/' + parsed.cafeId + '/' + parsed.file);
  return json(200, { ok: true });
}

const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function serveMediaRoute(io, request, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  const m = /^\/m\/cafes\/([^/]+)\/([^/]+)$/.exec(path);
  const cafeId = m && cleanDocId(m[1]), file = m && cleanMediaFile(m[2]);
  if (!cafeId || !file || !io.env.MEDIA) return notFound();
  const obj = request.method === 'HEAD' ? await io.env.MEDIA.head('cafes/' + cafeId + '/' + file) : await io.env.MEDIA.get('cafes/' + cafeId + '/' + file);
  if (!obj) return notFound();
  const headers = new Headers({
    'content-type': BY_EXT[file.split('.').pop()],
    'cache-control': IMMUTABLE,
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
  });
  if (obj.httpEtag) headers.set('etag', obj.httpEtag);
  if (obj.size !== undefined) headers.set('content-length', String(obj.size));
  const inm = request.headers.get('if-none-match');
  if (inm && obj.httpEtag && inm === obj.httpEtag) { headers.delete('content-length'); return new Response(null, { status: 304, headers }); }
  return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
}
