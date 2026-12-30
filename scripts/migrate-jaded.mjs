// One-off migration: Jaded pilot customers -> one Portafiltru café.
//
//   node scripts/migrate-jaded.mjs --from pilot-sa.json --to boabe-sa.json --cafe <cafeId>          (dry run)
//   node scripts/migrate-jaded.mjs --from pilot-sa.json --to boabe-sa.json --cafe <cafeId> --apply  (writes)
//
// IMPORTANT: AUTH USERS FIRST.
// Firebase Auth accounts live in their own project and this script does not copy them. Portafiltru documents
// are keyed by the customer's uid, so before --apply, import the pilot's Auth users into the Portafiltru
// project. auth:export / auth:import keep the uids and the password hashes (customers keep their
// passwords). The hash parameters are in the PILOT's Firebase console: Authentication > Users >
// (three dots menu) > Password hash parameters. The exact commands are printed when the script runs.
// The dry run warns about every customer whose uid is not yet an Auth user in the Portafiltru project.
//
// What it does (pilot format: jaded-card firestore.rules validNewCard(), client/app.js registerUser()):
//   pilot users/{uid} { uid, code JAD-xxxxxx, name, phone, email, stamps, rewardsRedeemed, history,
//                       consentMarketing, consentMarketingAt, privacyVersion, createdAt, ... }
//   -> Portafiltru users/{uid}                { uid, email, code PF-xxxxxx (new), name, phone, consentAge,
//                                         privacyVersion 'jaded:<old>', cafes [cafeId], createdAt,
//                                         pushSubs [], pushOn false }
//   -> Portafiltru cafes/{cafeId}/cards/{uid} { uid, code, name, phone, stamps (capped to program.stamps),
//                                         rewardsRedeemed, history (stamp/redeem/offer; redeem-auto ->
//                                         redeem; others dropped; last 200), consentMarketing(+At),
//                                         createdAt, lastStampAt }
//   - Legacy pilot cards without uid (document id = code, from before accounts) are skipped and listed.
//   - A Portafiltru user doc that already exists keeps its code and gets cafeId added to cafes.
//   - A card that already exists at the café is never overwritten (safe to run again).
//   - Push subscriptions are dropped: Portafiltru uses a new VAPID key pair, customers re-enable push.
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';

// ---------- arguments ----------
function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : undefined;
}
const FROM = arg('from'), TO = arg('to'), CAFE = arg('cafe');
const APPLY = process.argv.includes('--apply');
if (!FROM || !TO || !CAFE) {
  console.error('Usage: node scripts/migrate-jaded.mjs --from <pilot service account.json> --to <boabe service account.json> --cafe <cafeId> [--apply]');
  process.exit(1);
}
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set: unset them, this script talks to two real projects.');
  process.exit(1);
}
const fromSa = JSON.parse(readFileSync(FROM, 'utf8'));
const toSa = JSON.parse(readFileSync(TO, 'utf8'));
if (fromSa.project_id === toSa.project_id) {
  console.error('--from and --to are the same project (' + fromSa.project_id + ').');
  process.exit(1);
}

const pilot = getFirestore(initializeApp({ credential: cert(fromSa) }, 'pilot'));
const boabeApp = initializeApp({ credential: cert(toSa) }, 'boabe');
const boabe = getFirestore(boabeApp);
const boabeAuth = getAuth(boabeApp);

// ---------- Auth note ----------
console.log(`
Before --apply: copy the Auth users from the pilot to Portafiltru (keeps uids and passwords).
  npx firebase auth:export pilot-auth.json --format=json --project ${fromSa.project_id}
  npx firebase auth:import pilot-auth.json --project ${toSa.project_id} \\
      --hash-algo=SCRYPT --hash-key=<base64_signer_key> --salt-separator=<base64_salt_separator> \\
      --rounds=<rounds> --mem-cost=<mem_cost>
  (values from the pilot console: Authentication > Users > ⋮ > Password hash parameters)
  Delete pilot-auth.json afterwards: it contains password hashes and personal data.
`);

// ---------- helpers ----------
const HISTORY_MAX = 200;
const toTimestamp = v => {
  if (!v) return null;
  if (v instanceof Timestamp) return v;
  if (typeof v.toDate === 'function') return Timestamp.fromDate(v.toDate());
  const d = new Date(v);
  return isNaN(d) ? null : Timestamp.fromDate(d);
};
const toIso = v => {
  const t = toTimestamp(v);
  return t ? t.toDate().toISOString() : null;
};
function normalizePhone(p) {
  let s = String(p || '').replace(/[\s().-]/g, '');
  if (s.startsWith('+40')) s = '0' + s.slice(3);
  else if (s.startsWith('0040')) s = '0' + s.slice(4);
  else if (/^7[0-9]{8}$/.test(s)) s = '0' + s;
  return s;
}
// Keeps visits only: stamp, redeem (redeem-auto -> redeem), offer. Known fields only.
function mapHistory(history) {
  const out = [];
  for (const e of Array.isArray(history) ? history : []) {
    if (!e || typeof e !== 'object') continue;
    const type = e.type === 'redeem-auto' ? 'redeem' : e.type;
    if (!['stamp', 'redeem', 'offer'].includes(type)) continue;
    const at = toIso(e.at);
    if (!at) continue;
    const entry = { type, at, by: typeof e.by === 'string' ? e.by : null };
    if (type === 'stamp') entry.n = Number.isInteger(e.n) && e.n > 0 ? e.n : 1;
    if (type === 'offer') entry.offerId = String(e.offerId || '');
    out.push(entry);
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out.slice(-HISTORY_MAX);
}

// ---------- target café ----------
const cafeSnap = await boabe.doc(`cafes/${CAFE}`).get();
if (!cafeSnap.exists) { console.error(`Café ${CAFE} does not exist in ${toSa.project_id}. Create it from the Portafiltru console first.`); process.exit(1); }
const cafe = cafeSnap.data();
const maxStamps = cafe.program && Number.isInteger(cafe.program.stamps) ? cafe.program.stamps : 9;
console.log(`Target café: ${cafe.name} (${CAFE}), ${maxStamps} stamps per reward, status ${cafe.status}`);

// Codes already used in Portafiltru, so the new PF- codes are unique.
const usedCodes = new Set((await boabe.collection('users').select('code').get()).docs.map(d => d.get('code')));
function newCode() {
  for (;;) {
    const c = 'PF-' + String(randomInt(100000, 1000000));
    if (!usedCodes.has(c)) { usedCodes.add(c); return c; }
  }
}

// ---------- read the pilot ----------
const pilotUsers = (await pilot.collection('users').get()).docs;
console.log(`Pilot ${fromSa.project_id}: ${pilotUsers.length} documents in users\n`);

const legacy = [], skippedExisting = [], warnings = [], plan = [];
let capped = 0;
for (const snap of pilotUsers) {
  const d = snap.data();
  if (!d.uid || d.uid !== snap.id) {
    legacy.push(`${snap.id}  ${d.name || '?'}  ${d.email || '-'}  ${d.stamps || 0} stamps`);
    continue;
  }
  const uid = snap.id;
  const phone = normalizePhone(d.phone);
  if (!/^07[0-9]{8}$/.test(phone)) warnings.push(`${uid}: phone "${d.phone}" is not 07xxxxxxxx (kept as is; the customer must fix it before editing the profile)`);
  const email = String(d.email || '').trim().toLowerCase();
  if (!email) warnings.push(`${uid}: no email`);
  const name = String(d.name || '').trim().slice(0, 80) || 'Client';
  const stamps = Math.max(0, Math.min(maxStamps, Number.isInteger(d.stamps) ? d.stamps : 0));
  if ((d.stamps || 0) > maxStamps) capped++;
  const history = mapHistory(d.history);
  const lastStamp = [...history].reverse().find(e => e.type === 'stamp');
  const createdAt = toTimestamp(d.createdAt) || Timestamp.now();
  plan.push({
    uid, email, name, phone, createdAt,
    privacyVersion: 'jaded:' + String(d.privacyVersion || 'unknown'),
    consentAge: d.consentAge === true,
    card: {
      uid, name, phone, stamps,
      rewardsRedeemed: Number.isInteger(d.rewardsRedeemed) && d.rewardsRedeemed > 0 ? d.rewardsRedeemed : 0,
      history,
      consentMarketing: d.consentMarketing === true,
      ...(toTimestamp(d.consentMarketingAt) ? { consentMarketingAt: toTimestamp(d.consentMarketingAt) } : {}),
      createdAt,
      ...(toTimestamp(d.lastStampAt) || lastStamp ? { lastStampAt: toTimestamp(d.lastStampAt) || toTimestamp(lastStamp.at) } : {})
    }
  });
}

// ---------- check the Portafiltru side ----------
const missingAuth = [];
for (let i = 0; i < plan.length; i += 100) {
  const res = await boabeAuth.getUsers(plan.slice(i, i + 100).map(p => ({ uid: p.uid })));
  for (const n of res.notFound) missingAuth.push(n.uid);
}
const writes = [];
for (const p of plan) {
  const [userSnap, cardSnap] = await Promise.all([boabe.doc(`users/${p.uid}`).get(), boabe.doc(`cafes/${CAFE}/cards/${p.uid}`).get()]);
  if (cardSnap.exists) { skippedExisting.push(p.uid); continue; }
  let code;
  if (userSnap.exists) {
    code = userSnap.get('code');
    writes.push({ path: `users/${p.uid}`, data: { cafes: FieldValue.arrayUnion(CAFE) }, merge: true });
  } else {
    code = newCode();
    writes.push({ path: `users/${p.uid}`, data: {
      uid: p.uid, email: p.email, code, name: p.name, phone: p.phone, consentAge: p.consentAge,
      privacyVersion: p.privacyVersion, cafes: [CAFE], createdAt: p.createdAt, pushSubs: [], pushOn: false
    } });
  }
  writes.push({ path: `cafes/${CAFE}/cards/${p.uid}`, data: { ...p.card, code } });
}

// ---------- report ----------
const toMigrate = plan.length - skippedExisting.length;
console.log(`Customers with an account:      ${plan.length}`);
console.log(`  to migrate now:               ${toMigrate}`);
console.log(`  already have a card here:     ${skippedExisting.length} (left untouched)`);
console.log(`  stamps capped to ${maxStamps}:          ${capped}`);
console.log(`Legacy cards without uid:       ${legacy.length} (skipped)`);
for (const l of legacy) console.log('    ' + l);
if (warnings.length) { console.log(`Warnings: ${warnings.length}`); for (const w of warnings) console.log('    ' + w); }
if (missingAuth.length) {
  console.log(`\nNot yet Auth users in ${toSa.project_id}: ${missingAuth.length} (run the auth:import above first)`);
  for (const u of missingAuth.slice(0, 20)) console.log('    ' + u);
  if (missingAuth.length > 20) console.log(`    ... and ${missingAuth.length - 20} more`);
}

if (!APPLY) {
  console.log(`\nDry run: nothing written. ${writes.length} writes planned. Add --apply to write.`);
  process.exit(0);
}
if (missingAuth.length) {
  console.error('\nRefusing to --apply while some customers have no Auth account in the Portafiltru project.');
  process.exit(1);
}

// ---------- write ----------
for (let i = 0; i < writes.length; i += 400) {
  const batch = boabe.batch();
  for (const w of writes.slice(i, i + 400)) batch.set(boabe.doc(w.path), w.data, w.merge ? { merge: true } : {});
  await batch.commit();
  console.log(`  wrote ${Math.min(i + 400, writes.length)} / ${writes.length}`);
}
console.log(`\nDone: ${toMigrate} customers migrated to ${cafe.name}.`);
process.exit(0);
