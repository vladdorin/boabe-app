// Tests for firestore.rules against the Firestore emulator.
// Run: npm run test:rules  (firebase emulators:exec starts the emulator and sets FIRESTORE_EMULATOR_HOST)
// Each test starts from the same small data set (see seed()): three cafés, staff, customers, cards.
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs,
  serverTimestamp, writeBatch, Timestamp, arrayUnion, collectionGroup, setLogLevel
} from 'firebase/firestore';

setLogLevel('silent');   // denied writes are expected; keep the output readable

const RULES = readFileSync(fileURLToPath(new URL('../firestore.rules', import.meta.url)), 'utf8');
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');

let env;

// ---------- fixtures ----------
const cafe = (name, over = {}) => ({
  name, slug: name.toLowerCase(), status: 'active', plan: 'start', createdAt: Timestamp.now(),
  brand: { c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini: 'CA', logo: '' },
  program: { stamps: 9, reward: 'A 10-a cafea e din partea casei', expireMonths: 0, welcomeBonus: 0 },
  info: { address: '', city: '', hours: '', instagram: '', phone: '' },
  legal: { company: '', cui: '', address: '', email: '' },
  offers: [],
  ...over
});
const user = (uid, code, over = {}) => ({
  uid, email: `${uid}@test.ro`, code, name: `Client ${uid}`, phone: '0722000000', consentAge: true,
  privacyVersion: '2026-01', cafes: [], createdAt: Timestamp.now(), ...over
});
const card = (uid, code, over = {}) => ({
  uid, code, name: `Client ${uid}`, phone: '0722000000', stamps: 3, rewardsRedeemed: 0,
  history: [{ type: 'stamp', n: 3, at: '2026-12-01T09:00:00.000Z', by: 'baristaA' }],
  consentMarketing: false, createdAt: Timestamp.now(), ...over
});

const page = (uid, over = {}) => ({
  template: 'clasic',
  theme: { mode: 'light', bg: '#faf7f2', surface: '#ffffff', text: '#1b1714', accent: '#0e4a43', headFont: 'Fraunces', bodyFont: 'Manrope', radius: 'mare' },
  cover: { image: '', title: '', subtitle: 'Cafea de specialitate', style: 'poza' },
  sections: [{ id: 'anun1', type: 'announcement', on: true, text: 'Deschis de sărbători', tone: 'info' }],
  updatedAt: serverTimestamp(), updatedBy: uid, ...over
});
const menu = (uid, over = {}) => ({
  currency: 'lei',
  categories: [{ id: 'cafea', name: 'Cafea', items: [{ id: 'esp', name: 'Espresso', desc: '', price: '9', image: '', tags: [], available: true }] }],
  updatedAt: serverTimestamp(), updatedBy: uid, ...over
});
const booking = (uid, over = {}) => ({
  uid, name: `Client ${uid}`, phone: '0722000000', email: `${uid}@test.ro`, type: 'Atelier', date: '2027-03-14', start: '18:00',
  hours: 2, guests: 20, details: 'Atelier de latte art', status: 'pending', reply: '', decidedBy: '',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});
const R2 = (cafeId, id = 'abcDEF123_-xyz', ext = 'webp') => `/m/cafes/${cafeId}/${id}.${ext}`;

async function seed() {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const put = (p, d) => setDoc(doc(db, p), d);
    await put('cafes/A', cafe('Alfa'));
    await put('cafes/B', cafe('Beta', { brand: { c1: '#1f3a93', c2: '#f5d76e', pattern: 'dungi', font: 'Fraunces', ini: 'B', logo: '' } }));
    await put('cafes/P', cafe('Pauza', { status: 'paused' }));
    await put('cafes/A/staff/ownerA', { name: 'Owner A', email: 'o@a.ro', role: 'owner', createdAt: Timestamp.now() });
    await put('cafes/A/staff/managerA', { name: 'Manager A', email: 'm@a.ro', role: 'manager', createdAt: Timestamp.now() });
    await put('cafes/A/staff/baristaA', { name: 'Barista A', email: 'b@a.ro', role: 'barista', createdAt: Timestamp.now() });
    await put('cafes/B/staff/ownerB', { name: 'Owner B', email: 'o@b.ro', role: 'owner', createdAt: Timestamp.now() });
    await put('cafes/P/staff/baristaP', { name: 'Barista P', email: 'b@p.ro', role: 'barista', createdAt: Timestamp.now() });
    await put('staffIndex/baristaA', { cafeId: 'A', role: 'barista' });
    await put('staffIndex/ownerB', { cafeId: 'B', role: 'owner' });
    await put('platformAdmins/admin', { email: 'admin@boabe.test' });
    await put('users/maria', user('maria', 'PF-111111', { cafes: ['A', 'P'] }));
    await put('users/ion', user('ion', 'PF-222222'));
    await put('users/george', user('george', 'PF-333333', { cafes: ['B'] }));
    await put('cafes/A/cards/maria', card('maria', 'PF-111111'));
    await put('cafes/P/cards/maria', card('maria', 'PF-111111'));
    await put('cafes/B/cards/george', card('george', 'PF-333333'));
    await put('cafes/A/site/page', page('ownerA'));
    await put('cafes/A/site/menu', menu('ownerA'));
    await put('cafes/A/reviews/maria', { uid: 'maria', name: 'Client M.', stars: 5, text: 'Super', createdAt: Timestamp.now(), updatedAt: Timestamp.now(), reply: null, hidden: false });
    await put('cafes/A/bookings/bk1', booking('maria', { createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
    await put('cafes/A/bookings/bk2', booking('ion', { createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
    await put('cafes/A/bookings/bkx', booking('maria', { status: 'cancelled', createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
  });
}

// ---------- contexts ----------
const as = uid => env.authenticatedContext(uid, { email: `${uid}@test.ro` }).firestore();
const anon = () => env.unauthenticatedContext().firestore();
// A brand-new Auth account with no documents yet.
const newbie = () => env.authenticatedContext('newbie', { email: 'newbie@test.ro' }).firestore();

const cafeEdit = (uid, over = {}) => ({ updatedAt: serverTimestamp(), updatedBy: uid, ...over });
const validBrand = (over = {}) => ({ c1: '#112233', c2: '#AABBCC', pattern: 'simplu', font: 'Space Grotesk', ini: 'XYZ', logo: '', ...over });
const validProgram = (over = {}) => ({ stamps: 10, reward: 'O cafea gratis', expireMonths: 6, welcomeBonus: 1, ...over });
const newUser = (over = {}) => ({
  uid: 'newbie', email: 'newbie@test.ro', code: 'PF-654321', name: 'Nou Venit', phone: '0733123456',
  consentAge: true, privacyVersion: '2026-01', cafes: ['A'], createdAt: serverTimestamp(), ...over
});
const joinCard = (uid, code, over = {}) => ({
  uid, code, name: `Client ${uid}`, phone: '0722000000', stamps: 0, rewardsRedeemed: 0, history: [],
  consentMarketing: true, consentMarketingAt: serverTimestamp(), createdAt: serverTimestamp(), ...over
});
const stamp = (over = {}) => ({
  stamps: 4, history: arrayUnion({ type: 'stamp', n: 1, at: new Date().toISOString(), by: 'baristaA' }),
  lastStampAt: serverTimestamp(), ...over
});

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-boabe', firestore: { rules: RULES, host, port: Number(port) } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await seed(); });

// ---------- cafes/{cafeId} ----------
describe('cafes', () => {
  test('anyone (signed out) can read a café and query by slug', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'cafes/A')));
    await assertSucceeds(getDocs(query(collection(anon(), 'cafes'), where('slug', '==', 'alfa'))));
  });

  test('owner saves brand, program, info and legal', async () => {
    await assertSucceeds(updateDoc(doc(as('ownerA'), 'cafes/A'), cafeEdit('ownerA', {
      brand: validBrand(), program: validProgram(),
      info: { address: 'Str. Lungă 1', city: 'Brașov', hours: '8-20', instagram: '@alfa', phone: '0722' },
      legal: { company: 'Alfa SRL', cui: 'RO123', address: 'Brașov', email: 'contact@alfa.ro' }
    })));
  });

  test('manager saves offers (list up to 20)', async () => {
    const offers = Array.from({ length: 20 }, (_, i) => ({ id: `off${i}x`, name: 'Ofertă', active: true, trigger: 'welcome', validDays: 7, reward: 'free', value: 0, product: 'espresso', title: '', notifiedAt: '' }));
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A'), cafeEdit('managerA', { offers })));
  });

  test('owner/manager upload a PNG or WebP logo up to the size limit', async () => {
    const logo = 'data:image/png;base64,' + 'A'.repeat(1000) + '==';
    await assertSucceeds(updateDoc(doc(as('ownerA'), 'cafes/A'), cafeEdit('ownerA', { brand: validBrand({ logo }) })));
    const big = 'data:image/webp;base64,' + 'Q'.repeat(59950);   // just under the limit
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A'), cafeEdit('managerA', { brand: validBrand({ logo: big }) })));
  });

  test('barista cannot edit the café', async () => {
    await assertFails(updateDoc(doc(as('baristaA'), 'cafes/A'), cafeEdit('baristaA', { brand: validBrand() })));
  });

  test('owner of café B cannot edit café A; a customer cannot either', async () => {
    await assertFails(updateDoc(doc(as('ownerB'), 'cafes/A'), cafeEdit('ownerB', { brand: validBrand() })));
    await assertFails(updateDoc(doc(as('maria'), 'cafes/A'), cafeEdit('maria', { brand: validBrand() })));
  });

  test('owner cannot change status, plan, name or slug', async () => {
    const db = as('ownerA');
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { status: 'paused' })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { plan: 'retea' })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { name: 'Alt nume' })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { slug: 'alt-slug' })));
  });

  test('invalid brand values are denied', async () => {
    const db = as('ownerA');
    const bad = brand => updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { brand }));
    await assertFails(bad(validBrand({ c1: 'red' })));
    await assertFails(bad(validBrand({ c2: '#12345' })));
    await assertFails(bad(validBrand({ font: 'Comic Sans' })));
    await assertFails(bad(validBrand({ pattern: 'flori' })));
    await assertFails(bad(validBrand({ ini: '' })));
    await assertFails(bad(validBrand({ ini: 'ABCD' })));
    await assertFails(bad({ ...validBrand(), extra: 1 }));
    const { logo, ...noLogo } = validBrand();
    await assertFails(bad(noLogo));
  });

  test('logo must be a JPEG/PNG/WebP data URL under 60 000 characters', async () => {
    const db = as('ownerA');
    const bad = logo => updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { brand: validBrand({ logo }) }));
    await assertFails(bad('https://evil.example/logo.png'));
    await assertFails(bad('data:image/svg+xml;base64,PHN2Zz4='));
    await assertFails(bad('data:image/png;base64,' + 'A'.repeat(60000)));
  });

  test('program limits: stamps 5..12, reward 1..60, expireMonths 0|6|12, welcomeBonus 0|1', async () => {
    const db = as('ownerA');
    const bad = program => updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { program }));
    await assertFails(bad(validProgram({ stamps: 13 })));
    await assertFails(bad(validProgram({ stamps: 4 })));
    await assertFails(bad(validProgram({ stamps: 9.5 })));
    await assertFails(bad(validProgram({ reward: '' })));
    await assertFails(bad(validProgram({ reward: 'x'.repeat(61) })));
    await assertFails(bad(validProgram({ expireMonths: 3 })));
    await assertFails(bad(validProgram({ welcomeBonus: 2 })));
  });

  test('more than 20 offers is denied; offers must be a list', async () => {
    const db = as('ownerA');
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { offers: Array.from({ length: 21 }, (_, i) => ({ id: `o${i}abc` })) })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { offers: { a: 1 } })));
  });

  test('info and legal: known keys only, strings up to 120', async () => {
    const db = as('ownerA');
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { info: { address: 'x'.repeat(121) } })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { info: { website: 'x' } })));
    await assertFails(updateDoc(doc(db, 'cafes/A'), cafeEdit('ownerA', { legal: { company: 5 } })));
  });

  test('updatedBy must be the writer and updatedAt the server time', async () => {
    const db = as('ownerA');
    await assertFails(updateDoc(doc(db, 'cafes/A'), { brand: validBrand(), updatedAt: serverTimestamp(), updatedBy: 'managerA' }));
    await assertFails(updateDoc(doc(db, 'cafes/A'), { brand: validBrand(), updatedAt: Timestamp.fromDate(new Date('2026-01-01')), updatedBy: 'ownerA' }));
    await assertFails(updateDoc(doc(db, 'cafes/A'), { brand: validBrand() }));
  });

  test('nobody creates or deletes cafés from a client (not even the Portafiltru team)', async () => {
    await assertFails(setDoc(doc(as('ownerA'), 'cafes/NEW'), cafe('Nou')));
    await assertFails(setDoc(doc(as('admin'), 'cafes/NEW'), cafe('Nou')));
    await assertFails(deleteDoc(doc(as('ownerA'), 'cafes/A')));
  });
});

// ---------- cafes/{cafeId}/staff ----------
describe('staff', () => {
  test('staff of a café read their co-workers', async () => {
    await assertSucceeds(getDocs(collection(as('baristaA'), 'cafes/A/staff')));
    await assertSucceeds(getDoc(doc(as('baristaA'), 'cafes/A/staff/ownerA')));
  });

  test('staff of another café and customers cannot read the staff list', async () => {
    await assertFails(getDocs(collection(as('ownerB'), 'cafes/A/staff')));
    await assertFails(getDoc(doc(as('ownerB'), 'cafes/A/staff/baristaA')));
    await assertFails(getDocs(collection(as('maria'), 'cafes/A/staff')));
  });

  test('owner and manager cannot write staff docs (Worker only)', async () => {
    await assertFails(setDoc(doc(as('ownerA'), 'cafes/A/staff/maria'), { name: 'M', email: 'm@x.ro', role: 'barista', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('managerA'), 'cafes/A/staff/maria'), { name: 'M', email: 'm@x.ro', role: 'barista', createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('managerA'), 'cafes/A/staff/managerA'), { role: 'owner' }));
    await assertFails(deleteDoc(doc(as('ownerA'), 'cafes/A/staff/baristaA')));
  });

  test('a customer cannot make themselves staff', async () => {
    await assertFails(setDoc(doc(as('maria'), 'cafes/A/staff/maria'), { name: 'M', email: 'maria@test.ro', role: 'owner', createdAt: serverTimestamp() }));
  });
});

// ---------- staffIndex, platformAdmins ----------
describe('staffIndex and platformAdmins', () => {
  test('a staff member reads their own staffIndex doc only', async () => {
    await assertSucceeds(getDoc(doc(as('baristaA'), 'staffIndex/baristaA')));
    await assertFails(getDoc(doc(as('baristaA'), 'staffIndex/ownerB')));
    await assertFails(getDocs(collection(as('baristaA'), 'staffIndex')));
  });

  test('nobody writes staffIndex from a client', async () => {
    await assertFails(setDoc(doc(as('maria'), 'staffIndex/maria'), { cafeId: 'A', role: 'owner' }));
    await assertFails(updateDoc(doc(as('baristaA'), 'staffIndex/baristaA'), { role: 'owner' }));
  });

  test('platform admin reads own doc; others cannot; nobody writes', async () => {
    await assertSucceeds(getDoc(doc(as('admin'), 'platformAdmins/admin')));
    await assertFails(getDoc(doc(as('maria'), 'platformAdmins/admin')));
    await assertFails(setDoc(doc(as('maria'), 'platformAdmins/maria'), { email: 'maria@test.ro' }));
    await assertFails(setDoc(doc(as('admin'), 'platformAdmins/maria'), { email: 'maria@test.ro' }));
  });

  test('platform admin reads everything: users, cards, staff, staffIndex', async () => {
    const db = as('admin');
    await assertSucceeds(getDocs(collection(db, 'users')));
    await assertSucceeds(getDoc(doc(db, 'users/maria')));
    await assertSucceeds(getDocs(collection(db, 'cafes/B/cards')));
    await assertSucceeds(getDocs(collection(db, 'cafes/A/staff')));
    await assertSucceeds(getDocs(collection(db, 'staffIndex')));
    await assertSucceeds(getDocs(collection(db, 'platformAdmins')));
  });

  test('platform admin cannot change cards or users from a client', async () => {
    await assertFails(updateDoc(doc(as('admin'), 'cafes/A/cards/maria'), { stamps: 5 }));
    await assertFails(updateDoc(doc(as('admin'), 'users/maria'), { name: 'X' }));
  });
});

// ---------- users/{uid} ----------
describe('users', () => {
  test('a new customer creates their account', async () => {
    await assertSucceeds(setDoc(doc(newbie(), 'users/newbie'), newUser()));
  });

  test('account with a bad code, phone or name is denied', async () => {
    const db = newbie();
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ code: 'JAD-654321' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ code: 'PF-12345' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ phone: '0612345678' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ name: '' })));
  });

  test('accounts made before the rename keep their BOA- code', async () => {
    await assertSucceeds(setDoc(doc(newbie(), 'users/newbie'), newUser({ code: 'BOA-654321' })));
  });

  test('account email must be the token email; consentAge must be true', async () => {
    const db = newbie();
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ email: 'altcineva@test.ro' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ consentAge: false })));
  });

  test('account cannot set pushSubs/pushOn, a fake createdAt or extra fields', async () => {
    const db = newbie();
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ pushOn: true })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ pushSubs: [] })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ createdAt: Timestamp.fromDate(new Date('2025-01-01')) })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ stamps: 10 })));
  });

  test('cafes must be a list of at most 50 strings', async () => {
    const db = newbie();
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ cafes: [1, 2] })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ cafes: ['A', { x: 1 }] })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ cafes: 'A' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ cafes: Array.from({ length: 51 }, (_, i) => `c${i}`) })));
    await assertSucceeds(setDoc(doc(db, 'users/newbie'), newUser({ cafes: Array.from({ length: 50 }, (_, i) => `c${i}`) })));
  });

  test('nobody creates an account for another uid', async () => {
    await assertFails(setDoc(doc(newbie(), 'users/someoneelse'), newUser({ uid: 'someoneelse' })));
  });

  test('customer updates name, phone and wallet order', async () => {
    await assertSucceeds(updateDoc(doc(as('maria'), 'users/maria'), { name: 'Maria P.', phone: '0744999888', cafes: ['P', 'A'] }));
  });

  test('customer cannot change code, email, pushOn or consentAge', async () => {
    const db = as('maria');
    await assertFails(updateDoc(doc(db, 'users/maria'), { code: 'PF-999999' }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { email: 'x@y.ro' }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { pushOn: true }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { phone: '12345' }));
  });

  test('only the customer (and the Portafiltru team) reads an account; staff do not', async () => {
    await assertSucceeds(getDoc(doc(as('maria'), 'users/maria')));
    await assertFails(getDoc(doc(as('ion'), 'users/maria')));
    await assertFails(getDoc(doc(as('ownerA'), 'users/maria')));
    await assertFails(getDoc(doc(anon(), 'users/maria')));
    await assertFails(getDocs(collection(as('ownerA'), 'users')));
  });

  test('customer deletes their own account, not someone else’s', async () => {
    await assertFails(deleteDoc(doc(as('ion'), 'users/maria')));
    await assertSucceeds(deleteDoc(doc(as('maria'), 'users/maria')));
  });
});

// ---------- cafes/{cafeId}/cards/{uid} ----------
describe('cards', () => {
  test('customer joins an active café with their own code', async () => {
    await assertSucceeds(setDoc(doc(as('ion'), 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222')));
  });

  test('sign up and join in one batch (user doc + card)', async () => {
    const db = newbie();
    const b = writeBatch(db);
    b.set(doc(db, 'users/newbie'), newUser());
    b.set(doc(db, 'cafes/A/cards/newbie'), joinCard('newbie', 'PF-654321', { name: 'Nou Venit', phone: '0733123456' }));
    await assertSucceeds(b.commit());
  });

  test('card with a wrong code, name or phone is denied', async () => {
    const db = as('ion');
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-111111')));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { name: 'Altcineva' })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { phone: '0799999999' })));
  });

  test('card without an account is denied', async () => {
    await assertFails(setDoc(doc(newbie(), 'cafes/A/cards/newbie'), joinCard('newbie', 'PF-654321')));
  });

  test('a new card must start empty', async () => {
    const db = as('ion');
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { stamps: 1 })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { rewardsRedeemed: 2 })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { history: [{ type: 'stamp', n: 5 }] })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { lastStampAt: serverTimestamp() })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222', { createdAt: Timestamp.fromDate(new Date('2025-01-01')) })));
  });

  test('a paused café does not accept new cards', async () => {
    await assertFails(setDoc(doc(as('ion'), 'cafes/P/cards/ion'), joinCard('ion', 'PF-222222')));
  });

  test('nobody creates a card for someone else (not even staff)', async () => {
    await assertFails(setDoc(doc(as('maria'), 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222')));
    await assertFails(setDoc(doc(as('baristaA'), 'cafes/A/cards/ion'), joinCard('ion', 'PF-222222')));
  });

  test('customer reads own card; not other customers’ cards; anon reads nothing', async () => {
    await assertSucceeds(getDoc(doc(as('maria'), 'cafes/A/cards/maria')));
    await assertFails(getDoc(doc(as('ion'), 'cafes/A/cards/maria')));
    await assertFails(getDoc(doc(anon(), 'cafes/A/cards/maria')));
  });

  test('customers cannot list or search cards', async () => {
    await assertFails(getDocs(collection(as('maria'), 'cafes/A/cards')));
    await assertFails(getDocs(query(collection(as('maria'), 'cafes/A/cards'), where('uid', '==', 'maria'))));
  });

  test('customer cannot change their stamps or rewards', async () => {
    const db = as('maria');
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { stamps: 9 }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { rewardsRedeemed: 5 }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { history: [] }));
  });

  test('customer renames the card and changes marketing consent (server time)', async () => {
    await assertSucceeds(updateDoc(doc(as('maria'), 'cafes/A/cards/maria'), { name: 'Maria P.', consentMarketing: true, consentMarketingAt: serverTimestamp() }));
  });

  test('marketing consent with a fake date is denied', async () => {
    await assertFails(updateDoc(doc(as('maria'), 'cafes/A/cards/maria'), { consentMarketing: true, consentMarketingAt: Timestamp.fromDate(new Date('2020-01-01')) }));
  });

  test('barista adds a stamp (stamps, history, lastStampAt)', async () => {
    await assertSucceeds(updateDoc(doc(as('baristaA'), 'cafes/A/cards/maria'), stamp()));
  });

  test('stamps can reach program.stamps but not go above it, nor below 0', async () => {
    const db = as('baristaA');
    await assertSucceeds(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ stamps: 9 })));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ stamps: 10 })));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ stamps: -1 })));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ stamps: 4.5 })));
  });

  test('manager redeems a reward (stamps 0, rewardsRedeemed +1)', async () => {
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A/cards/maria'), {
      stamps: 0, rewardsRedeemed: 1, history: arrayUnion({ type: 'redeem', at: new Date().toISOString(), by: 'managerA' })
    }));
  });

  test('staff cannot change the customer’s name, code, phone or consent', async () => {
    const db = as('ownerA');
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { name: 'X' }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { code: 'PF-000000' }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { consentMarketing: true }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ phone: '0700000000' })));
  });

  test('lastStampAt must be the server time; history at most 200 entries', async () => {
    const db = as('baristaA');
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ lastStampAt: Timestamp.fromDate(new Date('2026-01-01')) })));
    const history = Array.from({ length: 201 }, () => ({ type: 'stamp', n: 1, at: '2026-12-01T09:00:00.000Z', by: 'baristaA' }));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ history })));
    await assertSucceeds(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp({ history: history.slice(1) })));
  });

  test('a paused café cannot give stamps', async () => {
    await assertFails(updateDoc(doc(as('baristaP'), 'cafes/P/cards/maria'), stamp()));
  });

  test('staff search cards of their café by code and by phone', async () => {
    const db = as('baristaA');
    await assertSucceeds(getDocs(query(collection(db, 'cafes/A/cards'), where('code', '==', 'PF-111111'))));
    await assertSucceeds(getDocs(query(collection(db, 'cafes/A/cards'), where('phone', '==', '0722000000'))));
    await assertSucceeds(getDoc(doc(db, 'cafes/A/cards/maria')));
  });

  test('cross-café isolation: staff of B cannot read, search or stamp cards of A', async () => {
    const db = as('ownerB');
    await assertFails(getDoc(doc(db, 'cafes/A/cards/maria')));
    await assertFails(getDocs(query(collection(db, 'cafes/A/cards'), where('code', '==', 'PF-111111'))));
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), stamp()));
    // and the reverse
    await assertFails(getDoc(doc(as('baristaA'), 'cafes/B/cards/george')));
  });

  test('customer leaves a café (deletes own card); staff cannot delete cards', async () => {
    await assertFails(deleteDoc(doc(as('ownerA'), 'cafes/A/cards/maria')));
    await assertFails(deleteDoc(doc(as('ion'), 'cafes/A/cards/maria')));
    await assertSucceeds(deleteDoc(doc(as('maria'), 'cafes/A/cards/maria')));
  });
});

// ---------- v2: brand ----------
describe('brand v2', () => {
  const save = (uid, brand) => updateDoc(doc(as(uid), 'cafes/A'), cafeEdit(uid, { brand }));
  const v2 = (over = {}) => validBrand({
    c1b: '#223344', text: '', layout: 'poza', stampIcon: 'croissant', stampShape: 'rotunjit', radius: 'mediu',
    bgImage: R2('A'), bgDim: 40, showName: false, pattern: 'valuri', font: 'Playfair Display', ...over
  });

  test('owner saves every v2 field; each is optional', async () => {
    await assertSucceeds(save('ownerA', v2()));
    await assertSucceeds(save('managerA', validBrand({ pattern: 'grila', font: 'Bebas Neue', text: '#ffffff' })));
    await assertSucceeds(save('ownerA', validBrand({ pattern: 'puncte', font: 'Caveat', bgDim: 0, bgImage: '' })));
    await assertSucceeds(save('ownerA', v2({ bgDim: 90, layout: 'centrat', stampIcon: 'logo', stampShape: 'patrat', radius: 'mic', c1b: '' })));
  });

  test('every value of the extended lists is accepted (fonts, patterns, layouts, stamp icons and shapes, corners)', async () => {
    const fonts = ['Manrope', 'Fraunces', 'Space Grotesk', 'Playfair Display', 'Caveat', 'Bebas Neue', 'DM Serif Display', 'Lora', 'Pacifico', 'Quicksand'];
    const patterns = ['simplu', 'dungi', 'boabe', 'puncte', 'valuri', 'grila', 'frunze', 'zigzag', 'carouri', 'terrazzo'];
    const layouts = ['clasic', 'centrat', 'minimal', 'poza', 'bilet', 'polaroid', 'premium', 'impartit'];
    const icons = ['cana', 'boaba', 'inima', 'stea', 'frunza', 'croissant', 'ceainic', 'briosa', 'coroana', 'logo'];
    const shapes = ['cerc', 'rotunjit', 'patrat', 'picatura', 'hexagon', 'floare'];
    const radii = ['fara', 'mic', 'mediu', 'mare', 'extra'];
    for (let i = 0; i < 10; i++) {
      await assertSucceeds(save('ownerA', v2({ font: fonts[i], pattern: patterns[i], layout: layouts[i % layouts.length],
        stampIcon: icons[i], stampShape: shapes[i % shapes.length], radius: radii[i % radii.length] })));
    }
  });

  test('new values are case and spelling exact', async () => {
    for (const over of [
      { font: 'lora' }, { font: 'DM Serif' }, { pattern: 'Terrazzo' }, { pattern: 'carouri ' }, { layout: 'împărțit' },
      { layout: 'ticket' }, { stampIcon: 'brioșă' }, { stampIcon: 'coroană' }, { stampShape: 'picătură' }, { radius: 'fără' }, { radius: 'xl' }
    ]) await assertFails(save('ownerA', v2(over)));
  });

  test('logo: an R2 path of this café, or the old data URL', async () => {
    await assertSucceeds(save('ownerA', v2({ logo: R2('A', 'logo_0123456789', 'png') })));
    await assertSucceeds(save('ownerA', v2({ logo: R2('A', 'x'.repeat(40), 'jpg') })));
    await assertSucceeds(save('ownerA', v2({ logo: 'data:image/png;base64,AAAA' })));
  });

  test('R2 paths of another café or malformed ones are denied', async () => {
    await assertFails(save('ownerA', v2({ logo: R2('B') })));
    await assertFails(save('ownerA', v2({ bgImage: R2('B') })));
    await assertFails(save('ownerA', v2({ bgImage: R2('A', 'short') })));
    await assertFails(save('ownerA', v2({ bgImage: R2('A', 'x'.repeat(41)) })));
    await assertFails(save('ownerA', v2({ bgImage: R2('A', 'abcDEF123xyz', 'gif') })));
    await assertFails(save('ownerA', v2({ bgImage: '/m/cafes/A/../B/abcDEF123xyz.webp' })));
    await assertFails(save('ownerA', v2({ bgImage: 'https://evil.example/m/cafes/A/abcDEF123xyz.webp' })));
    await assertFails(save('ownerA', v2({ bgImage: R2('A') + '?x=1' })));
  });

  test('invalid v2 values are denied', async () => {
    for (const over of [
      { c1b: 'blue' }, { text: '#fff' }, { layout: 'grid' }, { stampIcon: 'pisica' }, { stampShape: 'triunghi' },
      { radius: 'urias' }, { bgDim: 91 }, { bgDim: -1 }, { bgDim: 40.5 }, { bgDim: '40' }, { showName: 'da' },
      { pattern: 'flori' }, { font: 'Comic Sans' }, { other: 1 }
    ]) await assertFails(save('ownerA', v2(over)));
  });

  test('clients cannot write rating (Worker only)', async () => {
    await assertFails(updateDoc(doc(as('ownerA'), 'cafes/A'), cafeEdit('ownerA', { rating: { avg: 5, count: 100 } })));
    await assertFails(updateDoc(doc(as('maria'), 'cafes/A'), { rating: { avg: 5, count: 100 } }));
    await assertFails(updateDoc(doc(as('admin'), 'cafes/A'), { rating: { avg: 5, count: 100 } }));
  });
});

// ---------- v2: site/page, site/menu ----------
describe('site page and menu', () => {
  test('anyone reads the page and the menu', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'cafes/A/site/page')));
    await assertSucceeds(getDoc(doc(anon(), 'cafes/A/site/menu')));
    await assertSucceeds(getDocs(collection(anon(), 'cafes/A/site')));
  });

  test('owner and manager save the page and the menu', async () => {
    await assertSucceeds(setDoc(doc(as('ownerA'), 'cafes/A/site/page'), page('ownerA', { template: 'poveste' })));
    await assertSucceeds(setDoc(doc(as('managerA'), 'cafes/A/site/menu'), menu('managerA')));
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A/site/page'), { sections: [], updatedAt: serverTimestamp(), updatedBy: 'managerA' }));
    const sections = Array.from({ length: 30 }, (_, i) => ({ id: `sec${i}x`, type: 'text', on: true, title: '', body: '' }));
    await assertSucceeds(setDoc(doc(as('ownerA'), 'cafes/A/site/page'), page('ownerA', { sections })));
    const categories = Array.from({ length: 30 }, (_, i) => ({ id: `cat${i}`, name: 'C', items: [] }));
    await assertSucceeds(setDoc(doc(as('ownerA'), 'cafes/A/site/menu'), menu('ownerA', { categories })));
  });

  test('barista, other cafés, customers and anon cannot write', async () => {
    await assertFails(setDoc(doc(as('baristaA'), 'cafes/A/site/page'), page('baristaA')));
    await assertFails(setDoc(doc(as('ownerB'), 'cafes/A/site/page'), page('ownerB')));
    await assertFails(setDoc(doc(as('maria'), 'cafes/A/site/menu'), menu('maria')));
    await assertFails(setDoc(doc(anon(), 'cafes/A/site/menu'), menu('x')));
    await assertFails(deleteDoc(doc(as('baristaA'), 'cafes/A/site/page')));
  });

  test('only page and menu documents exist under site', async () => {
    await assertFails(setDoc(doc(as('ownerA'), 'cafes/A/site/other'), page('ownerA')));
  });

  test('every page template is accepted', async () => {
    for (const template of ['clasic', 'minimal', 'indraznet', 'poveste', 'elegant', 'retro', 'natura', 'urban', 'pastel', 'noapte']) {
      await assertSucceeds(setDoc(doc(as('ownerA'), 'cafes/A/site/page'), page('ownerA', { template })));
    }
    // Theme and section fields stay loose by design (new keys such as theme.buttons and section variants pass).
    await assertSucceeds(setDoc(doc(as('ownerA'), 'cafes/A/site/page'), page('ownerA', {
      template: 'urban', theme: { mode: 'light', buttons: 'umbra', radius: 'fara' }, cover: { style: 'split', image: '' },
      sections: [{ id: 'meniu01', type: 'menu', on: true, title: 'Meniu', variant: 'tabla' }]
    })));
    for (const template of ['Elegant', 'natură', 'noaptea', '']) await assertFails(setDoc(doc(as('ownerA'), 'cafes/A/site/page'), page('ownerA', { template })));
  });

  test('page shape: known keys, sections list up to 30, maps, template, server time, writer', async () => {
    const db = as('ownerA');
    const bad = over => setDoc(doc(db, 'cafes/A/site/page'), page('ownerA', over));
    await assertFails(bad({ sections: Array.from({ length: 31 }, (_, i) => ({ id: `s${i}abc`, type: 'text' })) }));
    await assertFails(bad({ sections: { a: 1 } }));
    await assertFails(bad({ theme: 'dark' }));
    await assertFails(bad({ cover: [] }));
    await assertFails(bad({ template: 'altul' }));
    await assertFails(bad({ script: '<script>' }));
    await assertFails(bad({ updatedBy: 'managerA' }));
    await assertFails(bad({ updatedAt: Timestamp.fromDate(new Date('2026-01-01')) }));
    const { sections, ...noSections } = page('ownerA');
    await assertFails(setDoc(doc(db, 'cafes/A/site/page'), noSections));
  });

  test('menu shape: known keys, categories up to 30, currency up to 8', async () => {
    const db = as('ownerA');
    const bad = over => setDoc(doc(db, 'cafes/A/site/menu'), menu('ownerA', over));
    await assertFails(bad({ categories: Array.from({ length: 31 }, (_, i) => ({ id: `c${i}` })) }));
    await assertFails(bad({ categories: 'cafea' }));
    await assertFails(bad({ currency: 'x'.repeat(9) }));
    await assertFails(bad({ extra: true }));
    await assertFails(bad({ updatedAt: Timestamp.fromDate(new Date('2026-01-01')) }));
  });
});

// ---------- v2: reviews ----------
describe('reviews', () => {
  test('anyone reads reviews', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'cafes/A/reviews/maria')));
    await assertSucceeds(getDocs(collection(anon(), 'cafes/A/reviews')));
  });

  test('nobody writes reviews from a client (Worker only)', async () => {
    const r = { uid: 'maria', name: 'Maria P.', stars: 5, text: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), reply: null, hidden: false };
    await assertFails(setDoc(doc(as('ion'), 'cafes/A/reviews/ion'), { ...r, uid: 'ion' }));
    await assertFails(updateDoc(doc(as('maria'), 'cafes/A/reviews/maria'), { stars: 1 }));
    await assertFails(updateDoc(doc(as('ownerA'), 'cafes/A/reviews/maria'), { reply: { text: 'Mersi', at: serverTimestamp(), by: 'ownerA' } }));
    await assertFails(updateDoc(doc(as('admin'), 'cafes/A/reviews/maria'), { hidden: true }));
    await assertFails(deleteDoc(doc(as('maria'), 'cafes/A/reviews/maria')));
  });
});

// ---------- v2: bookings ----------
describe('bookings', () => {
  test('customer creates a booking for themselves at an active café', async () => {
    await assertSucceeds(setDoc(doc(as('ion'), 'cafes/A/bookings/new1'), booking('ion')));
    await assertSucceeds(setDoc(doc(as('maria'), 'cafes/A/bookings/new2'), booking('maria', { hours: 12, guests: 500, details: '', type: 'x'.repeat(40) })));
  });

  test('a paused café, someone else’s uid or signed out are denied', async () => {
    await assertFails(setDoc(doc(as('maria'), 'cafes/P/bookings/new1'), booking('maria')));
    await assertFails(setDoc(doc(as('maria'), 'cafes/A/bookings/new1'), booking('ion')));
    await assertFails(setDoc(doc(anon(), 'cafes/A/bookings/new1'), booking('maria')));
  });

  test('a new booking is pending, without reply or decision, with server times', async () => {
    const db = as('ion');
    const bad = over => setDoc(doc(db, 'cafes/A/bookings/new1'), booking('ion', over));
    await assertFails(bad({ status: 'confirmed' }));
    await assertFails(bad({ reply: 'Da' }));
    await assertFails(bad({ decidedBy: 'ownerA' }));
    await assertFails(bad({ createdAt: Timestamp.fromDate(new Date('2026-01-01')) }));
    await assertFails(bad({ updatedAt: Timestamp.fromDate(new Date('2026-01-01')) }));
  });

  test('field types and limits', async () => {
    const db = as('ion');
    const bad = over => setDoc(doc(db, 'cafes/A/bookings/new1'), booking('ion', over));
    for (const over of [
      { hours: 0 }, { hours: 13 }, { hours: 2.5 }, { guests: 0 }, { guests: 501 }, { guests: '20' },
      { date: '14.03.2027' }, { date: '2027-13-01' }, { start: '25:00' }, { start: '9:00' },
      { type: '' }, { type: 'x'.repeat(41) }, { details: 'x'.repeat(1001) }, { name: '' }, { extra: 1 }
    ]) await assertFails(bad(over));
    const { phone, ...noPhone } = booking('ion');
    await assertFails(setDoc(doc(db, 'cafes/A/bookings/new1'), noPhone));
  });

  test('customer reads and queries only their own bookings', async () => {
    const db = as('maria');
    await assertSucceeds(getDoc(doc(db, 'cafes/A/bookings/bk1')));
    await assertSucceeds(getDocs(query(collection(db, 'cafes/A/bookings'), where('uid', '==', 'maria'))));
    await assertFails(getDoc(doc(db, 'cafes/A/bookings/bk2')));
    await assertFails(getDocs(collection(db, 'cafes/A/bookings')));
    await assertFails(getDoc(doc(anon(), 'cafes/A/bookings/bk1')));
  });

  test('customer cancels a pending or confirmed booking, nothing else', async () => {
    const db = as('maria');
    await assertFails(updateDoc(doc(db, 'cafes/A/bookings/bk1'), { status: 'confirmed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'cafes/A/bookings/bk1'), { status: 'cancelled', guests: 40, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'cafes/A/bookings/bk1'), { status: 'cancelled' }));
    await assertFails(updateDoc(doc(as('ion'), 'cafes/A/bookings/bk1'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, 'cafes/A/bookings/bk1'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'cafes/A/bookings/bkx'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(db, 'cafes/A/bookings/bk2')));
  });

  test('a confirmed booking can still be cancelled by the customer', async () => {
    await assertSucceeds(updateDoc(doc(as('ownerA'), 'cafes/A/bookings/bk1'), { status: 'confirmed', reply: 'Vă așteptăm!', decidedBy: 'ownerA', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('maria'), 'cafes/A/bookings/bk1'), { status: 'cancelled', updatedAt: serverTimestamp() }));
  });

  test('owner and manager read all bookings and decide', async () => {
    await assertSucceeds(getDocs(collection(as('ownerA'), 'cafes/A/bookings')));
    await assertSucceeds(updateDoc(doc(as('ownerA'), 'cafes/A/bookings/bk1'), { status: 'confirmed', reply: 'Vă așteptăm!', decidedBy: 'ownerA', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A/bookings/bk1'), { status: 'declined', reply: '', decidedBy: 'managerA', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('managerA'), 'cafes/A/bookings/bk2'), { status: 'declined', reply: 'x'.repeat(500), decidedBy: 'managerA', updatedAt: serverTimestamp() }));
  });

  test('decision rules: only status/reply/decidedBy/updatedAt, decidedBy = writer, no cancelled bookings', async () => {
    const db = as('ownerA');
    const decide = (id, over = {}) => updateDoc(doc(db, 'cafes/A/bookings/' + id), { status: 'confirmed', reply: '', decidedBy: 'ownerA', updatedAt: serverTimestamp(), ...over });
    await assertFails(decide('bk1', { status: 'cancelled' }));
    await assertFails(decide('bk1', { status: 'pending' }));
    await assertFails(decide('bk1', { decidedBy: 'managerA' }));
    await assertFails(decide('bk1', { reply: 'x'.repeat(501) }));
    await assertFails(decide('bk1', { guests: 2 }));
    await assertFails(decide('bk1', { updatedAt: Timestamp.fromDate(new Date('2026-01-01')) }));
    await assertFails(decide('bkx'));
  });

  test('barista reads bookings but cannot decide; other cafés see nothing', async () => {
    await assertSucceeds(getDocs(collection(as('baristaA'), 'cafes/A/bookings')));
    await assertFails(updateDoc(doc(as('baristaA'), 'cafes/A/bookings/bk1'), { status: 'confirmed', reply: '', decidedBy: 'baristaA', updatedAt: serverTimestamp() }));
    await assertFails(getDocs(collection(as('ownerB'), 'cafes/A/bookings')));
    await assertFails(getDoc(doc(as('ownerB'), 'cafes/A/bookings/bk1')));
    await assertFails(updateDoc(doc(as('ownerB'), 'cafes/A/bookings/bk1'), { status: 'confirmed', reply: '', decidedBy: 'ownerB', updatedAt: serverTimestamp() }));
  });

  test('the Portafiltru team reads bookings', async () => {
    await assertSucceeds(getDocs(collection(as('admin'), 'cafes/A/bookings')));
  });
});

// ---------- everything else ----------
describe('default deny', () => {
  test('unknown collections and collection-group queries are denied', async () => {
    await assertFails(getDoc(doc(as('admin'), 'secrets/x')));
    await assertFails(setDoc(doc(as('maria'), 'suggestions/x'), { text: 'hi' }));
    await assertFails(setDoc(doc(as('ownerA'), 'cafes/A/notes/x'), { text: 'hi' }));
    await assertFails(getDocs(query(collectionGroup(as('baristaA'), 'cards'), where('code', '==', 'PF-111111'))));
    await assertFails(getDocs(query(collectionGroup(as('maria'), 'bookings'), where('uid', '==', 'maria'))));
  });
});
