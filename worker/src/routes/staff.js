// POST /api/staff { name, email, password, role }: an owner adds a manager or barista, a manager adds a barista.
// DELETE /api/staff/{uid}: removes the account and both documents. The owner can never be removed;
// a manager can remove only baristas.
import { firestore } from '../lib/firestore.js';
import { createUser, deleteUser, IdentityError } from '../lib/auth.js';
import { requireUser, requireStaff } from '../lib/access.js';
import { json, readJson, fail, badRequest } from '../lib/http.js';
import { cleanPersonName, cleanEmail, cleanPassword, cleanStaffRole, cleanUid } from '../lib/validate.js';

export async function createStaffRoute(io, request) {
  const user = await requireUser(io, request);
  const db = firestore(io);
  const me = await requireStaff(io, db, user, ['owner', 'manager']);
  const body = await readJson(request);
  const name = cleanPersonName(body.name); if (!name) badRequest('name');
  const email = cleanEmail(body.email); if (!email) badRequest('email');
  const password = cleanPassword(body.password); if (!password) badRequest('password');
  const role = cleanStaffRole(body.role); if (!role) badRequest('role');
  if (me.role === 'manager' && role !== 'barista') fail(403, 'forbidden');

  let created;
  try { created = await createUser(io, { email, password, displayName: name }); }
  catch (e) {
    if (e instanceof IdentityError && e.code === 'EMAIL_EXISTS') fail(409, 'email-exists');
    if (e instanceof IdentityError && (e.code === 'INVALID_EMAIL')) badRequest('email');
    if (e instanceof IdentityError && (e.code === 'WEAK_PASSWORD')) badRequest('password');
    throw e;
  }
  const now = new Date();
  const staff = { name, email, role, createdAt: now };
  try {
    await db.commit([
      { op: 'create', path: 'cafes/' + me.cafeId + '/staff/' + created.uid, data: staff },
      { op: 'create', path: 'staffIndex/' + created.uid, data: { cafeId: me.cafeId, role } }
    ]);
  } catch (e) {
    await deleteUser(io, created.uid).catch(err => console.log('[staff] cleanup failed for ' + created.uid + ': ' + err.message));
    throw e;
  }
  return json(200, { ok: true, uid: created.uid, staff: { uid: created.uid, name, email, role, createdAt: now.toISOString() } });
}

export async function deleteStaffRoute(io, request, uidRaw) {
  const user = await requireUser(io, request);
  const db = firestore(io);
  const me = await requireStaff(io, db, user, ['owner', 'manager']);
  const uid = cleanUid(uidRaw); if (!uid) badRequest('uid');
  if (uid === user.uid) fail(403, 'forbidden');
  const target = await db.get('cafes/' + me.cafeId + '/staff/' + uid);
  if (!target) fail(404, 'not-found');
  const role = target.data.role;
  if (role === 'owner') fail(403, 'forbidden');
  if (me.role === 'manager' && role !== 'barista') fail(403, 'forbidden');

  // Account first, so a retry after a failure still finds the documents.
  await deleteUser(io, uid);
  const writes = [{ op: 'delete', path: 'cafes/' + me.cafeId + '/staff/' + uid }];
  const idx = await db.get('staffIndex/' + uid);
  if (idx && idx.data.cafeId === me.cafeId) writes.push({ op: 'delete', path: 'staffIndex/' + uid });
  await db.commit(writes);
  return json(200, { ok: true, uid });
}
