// Fills the LOCAL emulators (project demo-boabe) with demo data. Never touches a real project.
// Usage, with the emulators running (npm run emulators):  npm run seed
// Idempotent: Auth users are reused by email and every document has a fixed id and is overwritten,
// so running it again resets the demo data (card histories are rebuilt relative to today).
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Refusing to run: FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST must point at the emulators (use npm run seed).');
  process.exit(1);
}

const app = initializeApp({ projectId: 'demo-boabe' });
const auth = getAuth(app);
const db = getFirestore(app);
const PASSWORD = 'parola123';   // emulator only

// ---------- helpers ----------
async function authUser(email, displayName) {
  try {
    const u = await auth.getUserByEmail(email);
    await auth.updateUser(u.uid, { password: PASSWORD, displayName });
    return u.uid;
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    return (await auth.createUser({ email, password: PASSWORD, displayName, emailVerified: true })).uid;
  }
}
const DAY = 86400000;
const now = new Date();
// A moment `days` ago at hh:mm local time.
function ago(days, hh = 9, mm = 0) {
  const d = new Date(now.getTime() - days * DAY);
  d.setHours(hh, mm, 0, 0);
  return d;
}
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// Same shape as Boabe.defaultCafe(name) in public/shared/boabe.js (copied here: that file is a browser script).
function defaultCafe(name) {
  const n = String(name || 'Cafeneaua mea').trim().slice(0, 40);
  const w = n.split(/\s+/).filter(Boolean);
  const ini = ((w[0] || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  return {
    name: n,
    status: 'active',
    plan: 'start',
    brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini, logo: '' },
    program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
    info: { address: '', city: '', hours: '', instagram: '', phone: '' },
    legal: { company: '', cui: '', address: '', email: '' },
    offers: []
  };
}

// Builds a card history from a list of events and returns the counters that match it.
// Events: ['stamp', daysAgo] | ['redeem', daysAgo] | ['offer', daysAgo, offerId] | ['bonus', daysAgo]
function buildCard(events, program, by) {
  let stamps = 0, rewardsRedeemed = 0, lastStampAt = null;
  const history = [];
  events.forEach(([type, days, offerId], i) => {
    const at = ago(days, 8 + (i * 3) % 4, (i * 17) % 60);
    if (type === 'stamp' || type === 'bonus') {
      stamps = Math.min(program.stamps, stamps + 1);
      history.push({ type, n: 1, at: at.toISOString(), by });
      lastStampAt = at;
    } else if (type === 'redeem') {
      stamps = 0; rewardsRedeemed++;
      history.push({ type: 'redeem', at: at.toISOString(), by });
    } else if (type === 'offer') {
      history.push({ type: 'offer', offerId, at: at.toISOString(), by });
    }
  });
  return { stamps, rewardsRedeemed, history: history.slice(-200), lastStampAt: lastStampAt ? Timestamp.fromDate(lastStampAt) : null };
}

// ---------- platform admin ----------
const adminUid = await authUser('admin@boabe.test', 'Echipa Boabe');
await db.doc(`platformAdmins/${adminUid}`).set({ email: 'admin@boabe.test' });

// ---------- cafés ----------
const DEMO = 'cafeDemo01';
const CEASCA = 'cafeCeasca01';

const demo = defaultCafe('Cafeneaua Demo');
Object.assign(demo, {
  slug: 'demo',
  plan: 'pro',
  createdAt: Timestamp.fromDate(ago(90)),
  info: { address: 'Str. Republicii 12', city: 'Brașov', hours: 'L-V 7:30-19:00, S-D 9:00-18:00', instagram: '@cafeneaua.demo', phone: '0722 000 111' },
  legal: { company: 'Demo Coffee SRL', cui: 'RO12345678', address: 'Str. Republicii 12, Brașov', email: 'contact@cafeneaua-demo.ro' },
  offers: [
    { id: 'winback14', name: 'Revino după pauză', active: true, trigger: 'inactive', days: 14, validDays: 14,
      reward: 'percent', value: 20, product: 'orice băutură', title: '', notifiedAt: '' },
    { id: 'welcome01', name: 'Bun venit', active: true, trigger: 'welcome', validDays: 7,
      reward: 'free', value: 0, product: 'un espresso', title: '', notifiedAt: '' },
    { id: 'iarna2026', name: 'Campanie de iarnă', active: true, trigger: 'campaign',
      start: ymd(ago(3)), end: ymd(ago(-10)), notifyOn: '', reward: 'amount', value: 5, product: 'ciocolată caldă',
      title: 'Săptămâna ciocolatei calde', notifiedAt: '' }
  ]
});

const ceasca = defaultCafe('Ceașca Albastră');
Object.assign(ceasca, {
  slug: 'ceasca-albastra',
  createdAt: Timestamp.fromDate(ago(45)),
  brand: { c1: '#1d3c78', c2: '#f4d35e', pattern: 'dungi', font: 'Fraunces', ini: 'CA', logo: '' },
  program: { stamps: 7, reward: 'A 8-a băutură e gratis', expireMonths: 6, welcomeBonus: 1 },
  info: { address: 'Bd. Unirii 5', city: 'București', hours: 'Zilnic 8:00-20:00', instagram: '@ceasca.albastra', phone: '' },
  legal: { company: 'Ceașca Albastră SRL', cui: 'RO87654321', address: 'Bd. Unirii 5, București', email: 'salut@ceasca-albastra.ro' }
});

// ---------- staff ----------
const staffSpecs = [
  { cafeId: DEMO, email: 'owner@demo.test', name: 'Ioana Demo', role: 'owner' },
  { cafeId: DEMO, email: 'manager@demo.test', name: 'Mihai Manager', role: 'manager' },
  { cafeId: DEMO, email: 'barista@demo.test', name: 'Bianca Barista', role: 'barista' },
  { cafeId: CEASCA, email: 'owner@ceasca.test', name: 'Cristina Albastru', role: 'owner' }
];
const staff = {};
for (const s of staffSpecs) {
  const uid = await authUser(s.email, s.name);
  staff[s.email] = uid;
  await db.doc(`cafes/${s.cafeId}/staff/${uid}`).set({ name: s.name, email: s.email, role: s.role, createdAt: Timestamp.fromDate(ago(80)) });
  await db.doc(`staffIndex/${uid}`).set({ cafeId: s.cafeId, role: s.role });
}
const barista = staff['barista@demo.test'];
const ceascaOwner = staff['owner@ceasca.test'];

demo.updatedAt = Timestamp.fromDate(ago(2)); demo.updatedBy = staff['owner@demo.test'];
ceasca.updatedAt = Timestamp.fromDate(ago(10)); ceasca.updatedBy = ceascaOwner;
await db.doc(`cafes/${DEMO}`).set(demo);
await db.doc(`cafes/${CEASCA}`).set(ceasca);

// ---------- customers ----------
const customers = [
  {
    email: 'maria@test.ro', name: 'Maria Popescu', phone: '0722123456', code: 'BOA-104512', joined: 60, consent: true,
    note: 'Cafeneaua Demo: 4 ștampile, o recompensă și o ofertă folosite; card și la Ceașca Albastră',
    cards: {
      [DEMO]: [['stamp', 58], ['stamp', 55], ['stamp', 51], ['stamp', 47], ['stamp', 44], ['stamp', 40], ['stamp', 37], ['stamp', 33], ['stamp', 30],
               ['redeem', 27], ['offer', 10, 'winback14'], ['stamp', 10], ['stamp', 6], ['stamp', 4], ['stamp', 2]],
      [CEASCA]: [['bonus', 20], ['stamp', 20], ['stamp', 9]]
    }
  },
  {
    email: 'andrei@test.ro', name: 'Andrei Ionescu', phone: '0733456789', code: 'BOA-238871', joined: 55, consent: false,
    note: 'inactiv de 20 de zile: primește oferta „Revino după pauză”',
    cards: { [DEMO]: [['stamp', 52], ['stamp', 45], ['stamp', 38], ['stamp', 31], ['stamp', 25], ['stamp', 20]] }
  },
  {
    email: 'elena@test.ro', name: 'Elena Dumitru', phone: '0744987654', code: 'BOA-561230', joined: 59, consent: true,
    note: 'card plin (9/9): recompensa e gata',
    cards: { [DEMO]: [['stamp', 57], ['stamp', 50], ['stamp', 44], ['stamp', 39], ['stamp', 33], ['stamp', 26], ['stamp', 19], ['stamp', 11], ['stamp', 4]] }
  },
  {
    email: 'radu@test.ro', name: 'Radu Stan', phone: '0755222333', code: 'BOA-907415', joined: 3, consent: true,
    note: 'card nou, fără vizite: primește oferta de bun venit',
    cards: { [DEMO]: [] }
  }
];

const logins = [];
for (const c of customers) {
  const uid = await authUser(c.email, c.name);
  const cafeIds = Object.keys(c.cards);
  const createdAt = Timestamp.fromDate(ago(c.joined, 8, 30));
  await db.doc(`users/${uid}`).set({
    uid, email: c.email, code: c.code, name: c.name, phone: c.phone, consentAge: true, privacyVersion: '2026-01',
    cafes: cafeIds, createdAt, pushSubs: [], pushOn: false
  });
  for (const cafeId of cafeIds) {
    const program = cafeId === DEMO ? demo.program : ceasca.program;
    const by = cafeId === DEMO ? barista : ceascaOwner;
    const built = buildCard(c.cards[cafeId], program, by);
    const joinedAt = cafeId === DEMO ? createdAt : Timestamp.fromDate(ago(20, 8, 0));
    const card = {
      uid, code: c.code, name: c.name, phone: c.phone,
      stamps: built.stamps, rewardsRedeemed: built.rewardsRedeemed, history: built.history,
      consentMarketing: c.consent, createdAt: joinedAt
    };
    if (c.consent) card.consentMarketingAt = joinedAt;
    if (built.lastStampAt) card.lastStampAt = built.lastStampAt;
    await db.doc(`cafes/${cafeId}/cards/${uid}`).set(card);
  }
  logins.push([c.email, `${c.code}, ${c.note}`]);
}

// ---------- summary ----------
const pad = s => s.padEnd(22);
console.log('\nSeeded the emulators (project demo-boabe). Password for every account: ' + PASSWORD + '\n');
console.log('Boabe console (/admin/)');
console.log('  ' + pad('admin@boabe.test') + 'platform admin');
console.log('Staff (/staff/)');
for (const s of staffSpecs) console.log('  ' + pad(s.email) + s.role + ' @ ' + (s.cafeId === DEMO ? 'Cafeneaua Demo' : 'Ceașca Albastră'));
console.log('Customers (/)');
for (const [email, note] of logins) console.log('  ' + pad(email) + note);
console.log('\nCafés');
console.log(`  Cafeneaua Demo   id ${DEMO}, join link /j/demo (/?join=${DEMO})`);
console.log(`  Ceașca Albastră  id ${CEASCA}, join link /j/ceasca-albastra (/?join=${CEASCA})`);
process.exit(0);
