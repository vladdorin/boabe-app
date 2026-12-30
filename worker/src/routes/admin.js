// Portafiltru console API (platform admins only):
//   GET   /api/admin/cafes              list of cafés with their card counts
//   POST  /api/admin/cafes              { name, slug, ownerName, ownerEmail, ownerPassword, plan }
//   PATCH /api/admin/cafes/{cafeId}     { status?, plan? }
import { firestore, autoId, FirestoreError } from '../lib/firestore.js';
import { createUser, deleteUser, IdentityError } from '../lib/auth.js';
import { requireUser, requirePlatformAdmin } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { defaultCafe } from '../lib/defaults.js';
import { cleanCafeName, cleanSlug, cleanPersonName, cleanEmail, cleanPassword, cleanPlan, cleanStatus, cleanDocId } from '../lib/validate.js';

const LIST_FIELDS = ['name', 'slug', 'status', 'plan', 'createdAt', 'brand.c1', 'brand.c2', 'brand.ini', 'info.city'];
const iso = d => d instanceof Date ? d.toISOString() : (d || null);

async function admin(io, request) {
  const user = await requireUser(io, request);
  const db = firestore(io);
  await requirePlatformAdmin(io, db, user);
  return { user, db };
}

export async function listCafesRoute(io, request) {
  const { db } = await admin(io, request);
  const docs = [];
  let cursor = null;
  for (;;) {
    const page = await db.query('cafes', { orderBy: [['__name__', 'asc']], limit: 300, startAfter: cursor, select: LIST_FIELDS });
    docs.push(...page);
    if (page.length < 300) break;
    cursor = page[page.length - 1].path;
  }
  // One count query per café; when the subrequest budget runs out the rest get cards: null.
  const cafes = [];
  let partial = false;
  for (const d of docs) {
    let cards = null;
    if (io.left() > 1) cards = await db.count('cafes/' + d.id + '/cards');
    else partial = true;
    const c = d.data;
    cafes.push({
      id: d.id, name: c.name || '', slug: c.slug || '', status: c.status || 'active', plan: c.plan || 'start',
      createdAt: iso(c.createdAt), city: (c.info && c.info.city) || '',
      brand: { c1: (c.brand && c.brand.c1) || '', c2: (c.brand && c.brand.c2) || '', ini: (c.brand && c.brand.ini) || '' },
      cards
    });
  }
  cafes.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return json(200, { ok: true, cafes, partial });
}

export async function createCafeRoute(io, request) {
  const { user, db } = await admin(io, request);
  const body = await readJson(request);
  const name = cleanCafeName(body.name); if (!name) badRequest('name');
  const slug = cleanSlug(body.slug); if (!slug) badRequest('slug');
  const ownerName = cleanPersonName(body.ownerName); if (!ownerName) badRequest('ownerName');
  const ownerEmail = cleanEmail(body.ownerEmail); if (!ownerEmail) badRequest('ownerEmail');
  const ownerPassword = cleanPassword(body.ownerPassword); if (!ownerPassword) badRequest('ownerPassword');
  const plan = body.plan === undefined || body.plan === '' ? 'start' : cleanPlan(body.plan); if (!plan) badRequest('plan');

  const taken = await db.query('cafes', { where: [['slug', '==', slug]], limit: 1, select: ['slug'] });
  if (taken.length) fail(409, 'slug-taken');

  const now = new Date();
  const cafeId = autoId();
  const cafe = Object.assign(defaultCafe(name), { slug, plan, status: 'active', createdAt: now });

  // 1. café  2. owner account  3. staff + staffIndex. A failing step undoes the earlier ones.
  await db.create('cafes', cafeId, cafe);
  let owner;
  try {
    owner = await createUser(io, { email: ownerEmail, password: ownerPassword, displayName: ownerName });
  } catch (e) {
    await db.delete('cafes/' + cafeId).catch(err => console.log('[admin] cleanup cafe ' + cafeId + ': ' + err.message));
    if (e instanceof IdentityError && e.code === 'EMAIL_EXISTS') fail(409, 'email-exists');
    if (e instanceof IdentityError && e.code === 'INVALID_EMAIL') badRequest('ownerEmail');
    if (e instanceof IdentityError && e.code === 'WEAK_PASSWORD') badRequest('ownerPassword');
    throw e;
  }
  try {
    await db.commit([
      { op: 'create', path: 'cafes/' + cafeId + '/staff/' + owner.uid, data: { name: ownerName, email: ownerEmail, role: 'owner', createdAt: now } },
      { op: 'create', path: 'staffIndex/' + owner.uid, data: { cafeId, role: 'owner' } }
    ]);
  } catch (e) {
    await deleteUser(io, owner.uid).catch(err => console.log('[admin] cleanup user ' + owner.uid + ': ' + err.message));
    await db.delete('cafes/' + cafeId).catch(err => console.log('[admin] cleanup cafe ' + cafeId + ': ' + err.message));
    throw e;
  }
  console.log('[admin] cafe ' + cafeId + ' (' + slug + ') created by ' + user.uid);
  return json(200, { ok: true, cafeId, slug, ownerUid: owner.uid, joinPath: '/j/' + slug });
}

export async function patchCafeRoute(io, request, cafeIdRaw) {
  const { user, db } = await admin(io, request);
  const cafeId = cleanDocId(cafeIdRaw); if (!cafeId) badRequest('cafeId');
  const body = await readJson(request);
  const data = {};
  if (body.status !== undefined) { const s = cleanStatus(body.status); if (!s) badRequest('status'); data.status = s; }
  if (body.plan !== undefined) { const p = cleanPlan(body.plan); if (!p) badRequest('plan'); data.plan = p; }
  if (!Object.keys(data).length) badRequest();
  try { await db.update('cafes/' + cafeId, data, { exists: true }); }
  catch (e) { if (e instanceof FirestoreError && e.code === 'NOT_FOUND') fail(404, 'not-found'); throw e; }
  console.log('[admin] cafe ' + cafeId + ' ' + JSON.stringify(data) + ' by ' + user.uid);
  return json(200, Object.assign({ ok: true, cafeId }, data));
}
