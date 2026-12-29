// Account data cleanup, called by the customer app right before it deletes the account:
//   POST /api/account/cleanup   the signed-in user
// Deletes the person's bookings and reviews at every café (not only the ones still in the wallet) and the
// review reports they filed, then recomputes the rating of each café that lost a review. Cards, users/{uid}
// and the Auth account are still deleted by the app itself (the rules allow it).
import { firestore } from '../lib/firestore.js';
import { requireUser } from '../lib/access.js';
import { json } from '../lib/http.js';
import { recomputeRating } from './reviews.js';

const BATCH = 400;

export async function accountCleanupRoute(io, request) {
  const user = await requireUser(io, request);
  const db = firestore(io);
  const [bookings, reviews, reports] = await Promise.all([
    db.queryGroup('bookings', { where: [['uid', '==', user.uid]] }),
    db.queryGroup('reviews', { where: [['uid', '==', user.uid]] }),
    db.queryGroup('reports', { where: [['reporter', '==', user.uid]] })
  ]);
  const paths = [...bookings, ...reviews, ...reports].map(d => d.path);
  for (let i = 0; i < paths.length; i += BATCH) {
    await db.commit(paths.slice(i, i + BATCH).map(path => ({ op: 'delete', path })));
  }
  const cafes = [...new Set(reviews.map(d => d.path.split('/')[1]))];
  for (const cafeId of cafes) await recomputeRating(db, cafeId);
  console.log('[account] cleanup ' + user.uid + ': ' + bookings.length + ' bookings, ' + reviews.length + ' reviews, ' + reports.length + ' reports');
  return json(200, { ok: true, bookings: bookings.length, reviews: reviews.length, reports: reports.length });
}
