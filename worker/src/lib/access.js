// Who is calling: the signed-in user (Firebase ID token), their café role, or platform admin rights.
import { verifyIdToken, bearer, AuthError } from './auth.js';
import { fail } from './http.js';
import { cleanUid, cleanDocId } from './validate.js';

export async function requireUser(io, request) {
  const token = bearer(request);
  if (!token) fail(401, 'unauthenticated');
  try {
    const user = await verifyIdToken(io, token);
    if (!cleanUid(user.uid)) fail(401, 'unauthenticated');
    return user;
  } catch (e) {
    if (e instanceof AuthError) fail(401, 'unauthenticated');
    throw e;
  }
}

// Staff of a café: staffIndex/{uid} says which café, cafes/{cafeId}/staff/{uid} is the authority for the role.
// Returns { cafeId, role, staff } or fails with 403 when the role is not in `roles`.
export async function requireStaff(io, db, user, roles) {
  const idx = await db.get('staffIndex/' + user.uid);
  const cafeId = idx && cleanDocId(idx.data.cafeId);
  if (!cafeId) fail(403, 'forbidden');
  const staff = await db.get('cafes/' + cafeId + '/staff/' + user.uid);
  if (!staff) fail(403, 'forbidden');
  const role = staff.data.role;
  if (!roles.includes(role)) fail(403, 'forbidden');
  return { cafeId, role, staff: staff.data };
}

export async function requirePlatformAdmin(io, db, user) {
  const doc = await db.get('platformAdmins/' + user.uid);
  if (!doc) fail(403, 'forbidden');
  return doc.data;
}
