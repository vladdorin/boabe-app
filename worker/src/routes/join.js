// GET /j/{slug}: the counter QR. Finds the café by slug and redirects to the customer app with ?join={cafeId}.
import { firestore } from '../lib/firestore.js';
import { cleanSlug } from '../lib/validate.js';

const notFound = () => new Response(
  '<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Cafenea negăsită · Portafiltru</title><body style="font-family:system-ui,sans-serif;padding:40px 24px;text-align:center;color:#3b1f2b;background:#fbe9e2">' +
  '<h1 style="font-size:22px">Nu am găsit cafeneaua</h1><p>Linkul nu mai este valabil. Cere personalului un cod QR nou.</p>' +
  '<p><a href="/" style="color:#7a2f45">Deschide Portafiltru</a></p></body></html>',
  { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
);

export async function joinRoute(io, request, slugRaw) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
  let slug = '';
  try { slug = decodeURIComponent(slugRaw || '').replace(/\/+$/, '').toLowerCase(); } catch (_) { return notFound(); }
  if (!cleanSlug(slug)) return notFound();
  const db = firestore(io);
  const [cafe] = await db.query('cafes', { where: [['slug', '==', slug]], limit: 1, select: ['slug'] });
  if (!cafe) return notFound();
  const target = new URL('/?join=' + encodeURIComponent(cafe.id), request.url);
  return new Response(null, { status: 302, headers: { location: target.toString(), 'cache-control': 'no-store' } });
}
