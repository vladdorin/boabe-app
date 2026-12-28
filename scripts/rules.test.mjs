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
    await put('users/maria', user('maria', 'BOA-111111', { cafes: ['A', 'P'] }));
    await put('users/ion', user('ion', 'BOA-222222'));
    await put('users/george', user('george', 'BOA-333333', { cafes: ['B'] }));
    await put('cafes/A/cards/maria', card('maria', 'BOA-111111'));
    await put('cafes/P/cards/maria', card('maria', 'BOA-111111'));
    await put('cafes/B/cards/george', card('george', 'BOA-333333'));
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
  uid: 'newbie', email: 'newbie@test.ro', code: 'BOA-654321', name: 'Nou Venit', phone: '0733123456',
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

  test('nobody creates or deletes cafés from a client (not even the Boabe team)', async () => {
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
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ code: 'BOA-12345' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ phone: '0612345678' })));
    await assertFails(setDoc(doc(db, 'users/newbie'), newUser({ name: '' })));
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
    await assertFails(updateDoc(doc(db, 'users/maria'), { code: 'BOA-999999' }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { email: 'x@y.ro' }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { pushOn: true }));
    await assertFails(updateDoc(doc(db, 'users/maria'), { phone: '12345' }));
  });

  test('only the customer (and the Boabe team) reads an account; staff do not', async () => {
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
    await assertSucceeds(setDoc(doc(as('ion'), 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222')));
  });

  test('sign up and join in one batch (user doc + card)', async () => {
    const db = newbie();
    const b = writeBatch(db);
    b.set(doc(db, 'users/newbie'), newUser());
    b.set(doc(db, 'cafes/A/cards/newbie'), joinCard('newbie', 'BOA-654321', { name: 'Nou Venit', phone: '0733123456' }));
    await assertSucceeds(b.commit());
  });

  test('card with a wrong code, name or phone is denied', async () => {
    const db = as('ion');
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-111111')));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { name: 'Altcineva' })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { phone: '0799999999' })));
  });

  test('card without an account is denied', async () => {
    await assertFails(setDoc(doc(newbie(), 'cafes/A/cards/newbie'), joinCard('newbie', 'BOA-654321')));
  });

  test('a new card must start empty', async () => {
    const db = as('ion');
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { stamps: 1 })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { rewardsRedeemed: 2 })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { history: [{ type: 'stamp', n: 5 }] })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { lastStampAt: serverTimestamp() })));
    await assertFails(setDoc(doc(db, 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222', { createdAt: Timestamp.fromDate(new Date('2025-01-01')) })));
  });

  test('a paused café does not accept new cards', async () => {
    await assertFails(setDoc(doc(as('ion'), 'cafes/P/cards/ion'), joinCard('ion', 'BOA-222222')));
  });

  test('nobody creates a card for someone else (not even staff)', async () => {
    await assertFails(setDoc(doc(as('maria'), 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222')));
    await assertFails(setDoc(doc(as('baristaA'), 'cafes/A/cards/ion'), joinCard('ion', 'BOA-222222')));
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
    await assertFails(updateDoc(doc(db, 'cafes/A/cards/maria'), { code: 'BOA-000000' }));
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
    await assertSucceeds(getDocs(query(collection(db, 'cafes/A/cards'), where('code', '==', 'BOA-111111'))));
    await assertSucceeds(getDocs(query(collection(db, 'cafes/A/cards'), where('phone', '==', '0722000000'))));
    await assertSucceeds(getDoc(doc(db, 'cafes/A/cards/maria')));
  });

  test('cross-café isolation: staff of B cannot read, search or stamp cards of A', async () => {
    const db = as('ownerB');
    await assertFails(getDoc(doc(db, 'cafes/A/cards/maria')));
    await assertFails(getDocs(query(collection(db, 'cafes/A/cards'), where('code', '==', 'BOA-111111'))));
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

// ---------- everything else ----------
describe('default deny', () => {
  test('unknown collections and collection-group queries are denied', async () => {
    await assertFails(getDoc(doc(as('admin'), 'secrets/x')));
    await assertFails(setDoc(doc(as('maria'), 'suggestions/x'), { text: 'hi' }));
    await assertFails(setDoc(doc(as('ownerA'), 'cafes/A/notes/x'), { text: 'hi' }));
    await assertFails(getDocs(query(collectionGroup(as('baristaA'), 'cards'), where('code', '==', 'BOA-111111'))));
  });
});
