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
    brand: {
      c1: '#0e4a43', c2: '#ffb347', pattern: 'boabe', font: 'Manrope', ini, logo: '',
      c1b: '', text: '', layout: 'clasic', stampIcon: 'cana', stampShape: 'cerc', radius: 'mare', bgImage: '', bgDim: 40, showName: true
    },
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
const adminUid = await authUser('admin@portafiltru.test', 'Echipa Portafiltru');
await db.doc(`platformAdmins/${adminUid}`).set({ email: 'admin@portafiltru.test' });

// ---------- cafés ----------
const DEMO = 'cafeDemo01';
const CEASCA = 'cafeCeasca01';

const demo = defaultCafe('Cafeneaua Demo');
Object.assign(demo.brand, { c1: '#3a1f1a', c2: '#e8b04b', font: 'Playfair Display', stampIcon: 'boaba', layout: 'premium', pattern: 'terrazzo', stampShape: 'hexagon', radius: 'extra' });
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
  brand: {
    c1: '#1d3c78', c2: '#f4d35e', pattern: 'zigzag', font: 'DM Serif Display', ini: 'CA', logo: '',
    c1b: '#2f6fb3', text: '', layout: 'bilet', stampIcon: 'ceainic', stampShape: 'picatura', radius: 'mediu', bgImage: '', bgDim: 40, showName: true
  },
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
    email: 'maria@test.ro', name: 'Maria Popescu', phone: '0722123456', code: 'PF-104512', joined: 60, consent: true,
    note: 'Cafeneaua Demo: 4 ștampile, o recompensă și o ofertă folosite; card și la Ceașca Albastră',
    cards: {
      [DEMO]: [['stamp', 58], ['stamp', 55], ['stamp', 51], ['stamp', 47], ['stamp', 44], ['stamp', 40], ['stamp', 37], ['stamp', 33], ['stamp', 30],
               ['redeem', 27], ['offer', 10, 'winback14'], ['stamp', 10], ['stamp', 6], ['stamp', 4], ['stamp', 2]],
      [CEASCA]: [['bonus', 20], ['stamp', 20], ['stamp', 9]]
    }
  },
  {
    email: 'andrei@test.ro', name: 'Andrei Ionescu', phone: '0733456789', code: 'PF-238871', joined: 55, consent: false,
    note: 'inactiv de 20 de zile: primește oferta „Revino după pauză”',
    cards: { [DEMO]: [['stamp', 52], ['stamp', 45], ['stamp', 38], ['stamp', 31], ['stamp', 25], ['stamp', 20]] }
  },
  {
    email: 'elena@test.ro', name: 'Elena Dumitru', phone: '0744987654', code: 'PF-561230', joined: 59, consent: true,
    note: 'card plin (9/9): recompensa e gata',
    cards: { [DEMO]: [['stamp', 57], ['stamp', 50], ['stamp', 44], ['stamp', 39], ['stamp', 33], ['stamp', 26], ['stamp', 19], ['stamp', 11], ['stamp', 4]] }
  },
  {
    email: 'radu@test.ro', name: 'Radu Stan', phone: '0755222333', code: 'PF-907415', joined: 3, consent: true,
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

// ---------- v2: café pages (site/page) ----------
// Images stay '' (no R2 in the seed). Same shapes as BoabePage (public/shared/page.js).
const mapsUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
const pageDemo = {
  template: 'poveste',
  theme: { mode: 'light', bg: '#f4ebe6', surface: '#fffaf6', text: '#2a1a17', accent: '#a8322d', headFont: 'Fraunces', bodyFont: 'Manrope', radius: 'mare', buttons: 'pastila' },
  cover: { image: '', title: '', subtitle: 'Cafea de specialitate, prăjită de noi, pe Republicii din 2019', style: 'split' },
  sections: [
    { id: 'poveste1', type: 'story', on: true, kicker: 'Povestea noastră', title: 'De la un espressor vechi la cafeneaua de pe Republicii',
      chapters: [
        { k: '2019', title: 'Primul espressor', body: 'Am început cu un espressor cumpărat la mâna a doua și o tejghea de 2 metri. Prima zi am făcut 23 de cafele și am ținut minte fiecare client.' },
        { k: '2021', title: 'Prăjim singuri', body: 'Am adus un prăjitor mic în spatele cafenelei. De atunci fiecare lot de boabe e gustat de noi înainte să ajungă în ceașca ta.' },
        { k: '2024', title: 'Atelierele de joi', body: 'Joia seara învățăm împreună latte art, metode de filtrare și cum alegi cafeaua potrivită pentru acasă.' }
      ] },
    { id: 'citat01', type: 'quote', on: true, variant: 'card', text: 'O cafea bună nu se grăbește. Nici oamenii care o beau.', author: 'Ioana, fondatoare' },
    { id: 'meniu01', type: 'menu', on: true, variant: 'tabla', title: 'Meniu' },
    { id: 'rezerv01', type: 'booking', on: true, title: 'Închiriază cafeneaua',
      body: 'Organizăm ateliere, lansări de carte, petreceri private și evenimente corporate pentru până la 40 de persoane. Spune-ne ce ai în minte și îți răspundem în 24 de ore.',
      types: ['Atelier', 'Eveniment privat', 'Corporate', 'Zi de naștere', 'Lansare de carte'],
      open: '09:00', close: '22:00', maxHours: 6, maxGuests: 40,
      note: 'Pentru grupuri de peste 20 de persoane cerem un avans de 30%.' },
    { id: 'recenzii', type: 'reviews', on: true, variant: 'carusel', title: 'Ce spun clienții' },
    { id: 'locatie1', type: 'location', on: true, title: 'Unde ne găsești', address: 'Str. Republicii 12', city: 'Brașov',
      mapsUrl: mapsUrl('Str. Republicii 12, Brașov'), note: 'La 3 minute de Piața Sfatului. Intrarea e prin curtea interioară.' },
    { id: 'social01', type: 'social', on: true, variant: 'butoane', title: 'Urmărește-ne', links: [
      { kind: 'instagram', url: 'https://instagram.com/cafeneaua.demo', label: '@cafeneaua.demo' },
      { kind: 'facebook', url: 'https://facebook.com/cafeneaua.demo', label: 'Facebook' },
      { kind: 'tiktok', url: 'https://www.tiktok.com/@cafeneaua.demo', label: 'TikTok' },
      { kind: 'phone', url: 'tel:0722000111', label: '0722 000 111' },
      { kind: 'website', url: 'https://cafeneaua-demo.ro', label: 'cafeneaua-demo.ro' }
    ] }
  ],
  updatedAt: Timestamp.fromDate(ago(2)), updatedBy: staff['owner@demo.test']
};
const pageCeasca = {
  template: 'elegant',
  theme: { mode: 'light', bg: '#f4f6fb', surface: '#ffffff', text: '#14213d', accent: '#1d3c78', headFont: 'DM Serif Display', bodyFont: 'Lora', radius: 'fara', buttons: 'contur' },
  cover: { image: '', title: '', subtitle: 'Cafenea de cartier în Unirii. Cafea bună, oameni buni.', style: 'centrat' },
  sections: [
    { id: 'anunt01', type: 'announcement', on: true, text: 'De sărbători, între 24 și 26 decembrie, deschidem la 10:00.', tone: 'accent' },
    { id: 'program1', type: 'hours', on: true, variant: 'blocuri', title: 'Program', rows: [
      { days: 'Luni – Vineri', hours: '8:00 – 20:00' },
      { days: 'Sâmbătă', hours: '9:00 – 20:00' },
      { days: 'Duminică', hours: '9:00 – 18:00' }
    ], note: 'De sărbători programul se poate schimba.' },
    { id: 'locatie1', type: 'location', on: true, title: 'Unde ne găsești', address: 'Bd. Unirii 5', city: 'București',
      mapsUrl: mapsUrl('Bd. Unirii 5, București'), note: 'Lângă stația de metrou Unirii, ieșirea spre Fântâni.' },
    { id: 'meniu01', type: 'menu', on: true, variant: 'compact', title: 'Meniu' },
    { id: 'recenzii', type: 'reviews', on: true, title: 'Ce spun clienții' },
    { id: 'social01', type: 'social', on: true, variant: 'iconite', title: 'Ne găsești și aici', links: [
      { kind: 'instagram', url: 'https://instagram.com/ceasca.albastra', label: '@ceasca.albastra' },
      { kind: 'whatsapp', url: 'https://wa.me/40722333444', label: 'WhatsApp' },
      { kind: 'email', url: 'mailto:salut@ceasca-albastra.ro', label: 'salut@ceasca-albastra.ro' }
    ] },
    { id: 'faq0001', type: 'faq', on: true, title: 'Întrebări frecvente', items: [
      { q: 'Aveți lapte vegetal?', a: 'Da: ovăz, migdale și soia, fără cost suplimentar.' },
      { q: 'Pot lucra de pe laptop?', a: 'Sigur. Avem prize la masa lungă de lângă geam. În weekend, între 11 și 15, te rugăm să lași locul celor care vin la brunch.' },
      { q: 'Primiți animale de companie?', a: 'Da, câinii cuminți sunt bineveniți. Avem apă și biscuiți pentru ei.' }
    ] },
    { id: 'wifi0001', type: 'wifi', on: true, title: 'Wi-Fi pentru clienți', network: 'CeascaAlbastra_Oaspeti', password: 'cafeaalbastra' }
  ],
  updatedAt: Timestamp.fromDate(ago(10)), updatedBy: ceascaOwner
};
await db.doc(`cafes/${DEMO}/site/page`).set(pageDemo);
await db.doc(`cafes/${CEASCA}/site/page`).set(pageCeasca);

// ---------- v2: menus (site/menu) ----------
// ids follow the section id format ([a-z0-9]{4,20}).
const item = (id, name, price, desc = '', tags = [], available = true) => ({ id: id.padEnd(4, '0'), name, desc, price, image: '', tags, available });
const menuDemo = {
  currency: 'lei',
  categories: [
    { id: 'espresso', name: 'Espresso și clasice', items: [
      item('esp', 'Espresso', '9', 'Blendul casei: Brazilia și Etiopia, note de ciocolată și caise.'),
      item('dop', 'Doppio', '12'),
      item('ame', 'Americano', '11'),
      item('cor', 'Cortado', '13', 'Espresso dublu cu puțin lapte catifelat.'),
      item('flw', 'Flat white', '15', '', ['popular']),
      item('cap', 'Cappuccino', '14 / 17', 'Mic sau mare.'),
      item('lat', 'Latte', '15 / 18', 'Cu lapte de vacă sau vegetal (ovăz, migdale).')
    ] },
    { id: 'filtru', name: 'Filtru și specialități', items: [
      item('v60', 'V60 din cafeaua săptămânii', '18', 'Întreabă baristul ce origine avem azi.'),
      item('cbr', 'Cold brew', '16', 'Infuzat 18 ore la rece.', ['fara-lactoza', 'vegan']),
      item('lav', 'Latte cu lavandă', '19', 'Sirop de lavandă făcut în casă.', ['nou']),
      item('cha', 'Chai latte', '17', 'Amestec de condimente preparat de noi.', ['picant']),
      item('chm', 'Ciocolată caldă', '16', 'Ciocolată belgiană 54%.', [], true)
    ] },
    { id: 'reci', name: 'Ceai și răcoritoare', items: [
      item('cea', 'Ceai la ceainic', '12', 'Verde, negru sau infuzie de fructe.', ['vegan']),
      item('lim', 'Limonadă cu mentă', '15', '', ['vegan']),
      item('ton', 'Espresso tonic', '17', 'Apă tonică, gheață și un shot de espresso.', ['nou', 'fara-lactoza']),
      item('suc', 'Suc de portocale fresh', '16', '', [], false)
    ] },
    { id: 'patiserie', name: 'Patiserie', items: [
      item('cro', 'Croissant cu unt', '10'),
      item('pac', 'Pain au chocolat', '12', '', ['popular']),
      item('chc', 'Cheesecake cu fructe de pădure', '19'),
      item('ban', 'Banana bread', '14', 'Fără ouă și fără lapte.', ['vegan', 'fara-lactoza']),
      item('brw', 'Brownie fără gluten', '13', '', ['fara-gluten'])
    ] }
  ],
  updatedAt: Timestamp.fromDate(ago(2)), updatedBy: staff['owner@demo.test']
};
const menuCeasca = {
  currency: 'lei',
  categories: [
    { id: 'cafea', name: 'Cafea', items: [
      item('esp', 'Espresso', '10'),
      item('mac', 'Macchiato', '11'),
      item('cap', 'Cappuccino', '15', '', ['popular']),
      item('lat', 'Latte', '16'),
      item('ira', 'Irish coffee (fără alcool)', '18', 'Sirop de whisky, frișcă bătută în casă.')
    ] },
    { id: 'reci', name: 'Băuturi reci', items: [
      item('frp', 'Frappé', '17'),
      item('icl', 'Iced latte', '17', '', ['nou']),
      item('lim', 'Limonadă cu ghimbir', '15', '', ['vegan', 'picant'])
    ] },
    { id: 'gustari', name: 'Gustări', items: [
      item('sdw', 'Sandviș cu mozzarella și pesto', '22'),
      item('ccr', 'Croissant cu migdale', '13'),
      item('bis', 'Biscuiți cu ovăz', '8', '', ['vegan'])
    ] }
  ],
  updatedAt: Timestamp.fromDate(ago(10)), updatedBy: ceascaOwner
};
await db.doc(`cafes/${DEMO}/site/menu`).set(menuDemo);
await db.doc(`cafes/${CEASCA}/site/menu`).set(menuCeasca);

// ---------- v2: reviews and rating ----------
// Only customers with at least one stamp at the café may review (the Worker checks lastStampAt).
const uidOf = {};
for (const c of customers) uidOf[c.email] = await auth.getUserByEmail(c.email).then(u => u.uid);
const shortName = n => { const w = n.trim().split(/\s+/); return w.length > 1 ? w[0] + ' ' + w[w.length - 1][0].toUpperCase() + '.' : w[0]; };
const reviewSpecs = [
  { cafeId: DEMO, email: 'maria@test.ro', stars: 5, days: 9, text: 'Cel mai bun flat white din Brașov. Baristele îți țin minte comanda după a doua vizită.',
    reply: { text: 'Mulțumim, Maria! Te așteptăm și la atelierul de joi.', days: 8, by: staff['owner@demo.test'] } },
  { cafeId: DEMO, email: 'andrei@test.ro', stars: 4, days: 21, text: 'Cafea foarte bună și loc liniștit pentru lucru. Sâmbăta e cam aglomerat.', reply: null },
  { cafeId: DEMO, email: 'elena@test.ro', stars: 5, days: 5, text: 'Latte-ul cu lavandă e superb, iar banana bread-ul vegan merită încercat.',
    reply: { text: 'Ne bucurăm că ți-a plăcut! Lavanda rămâne în meniu toată iarna.', days: 4, by: staff['manager@demo.test'] } },
  { cafeId: CEASCA, email: 'maria@test.ro', stars: 4, days: 8, text: 'Atmosferă caldă și wifi bun. Aș vrea mai multe opțiuni de gustări.',
    reply: { text: 'Mulțumim! Din ianuarie avem și sandvișuri calde.', days: 7, by: ceascaOwner } }
];
const ratings = {};
for (const r of reviewSpecs) {
  const c = customers.find(x => x.email === r.email);
  const uid = uidOf[r.email];
  await db.doc(`cafes/${r.cafeId}/reviews/${uid}`).set({
    uid, name: shortName(c.name), stars: r.stars, text: r.text,
    createdAt: Timestamp.fromDate(ago(r.days, 18, 10)), updatedAt: Timestamp.fromDate(ago(r.days, 18, 10)),
    reply: r.reply ? { text: r.reply.text, at: Timestamp.fromDate(ago(r.reply.days, 10, 0)), by: r.reply.by } : null,
    hidden: false
  });
  (ratings[r.cafeId] = ratings[r.cafeId] || []).push(r.stars);
}
for (const [cafeId, stars] of Object.entries(ratings)) {
  const avg = Math.round(stars.reduce((t, n) => t + n, 0) / stars.length * 10) / 10;
  await db.doc(`cafes/${cafeId}`).update({ rating: { avg, count: stars.length } });
}

// ---------- v2: bookings ----------
const bookingBase = (email, over) => {
  const c = customers.find(x => x.email === email);
  return Object.assign({
    uid: uidOf[email], name: c.name, phone: c.phone, email: c.email,
    details: '', status: 'pending', reply: '', decidedBy: '',
    createdAt: Timestamp.fromDate(ago(3, 12, 0)), updatedAt: Timestamp.fromDate(ago(3, 12, 0))
  }, over);
};
const bookings = {
  bkMariaPending: bookingBase('maria@test.ro', { type: 'Atelier', date: ymd(ago(-10)), start: '18:00', hours: 3, guests: 12,
    details: 'Atelier de latte art pentru colegii de la birou. Avem nevoie de un proiector?', createdAt: Timestamp.fromDate(ago(1, 20, 15)), updatedAt: Timestamp.fromDate(ago(1, 20, 15)) }),
  bkMariaConfirmed: bookingBase('maria@test.ro', { type: 'Zi de naștere', date: ymd(ago(-20)), start: '16:00', hours: 4, guests: 18,
    details: 'Aniversare surpriză, aducem noi tortul.', status: 'confirmed', reply: 'Vă așteptăm! Vă pregătim masa mare de lângă fereastră.',
    decidedBy: staff['owner@demo.test'], createdAt: Timestamp.fromDate(ago(6, 9, 30)), updatedAt: Timestamp.fromDate(ago(5, 11, 0)) }),
  bkMariaDeclined: bookingBase('maria@test.ro', { type: 'Corporate', date: ymd(ago(-5)), start: '10:00', hours: 6, guests: 35,
    details: 'Workshop intern, cu cafea și patiserie pentru toată ziua.', status: 'declined',
    reply: 'Din păcate în acea zi avem deja un eveniment. Vă putem primi vineri, în aceeași săptămână.',
    decidedBy: staff['manager@demo.test'], createdAt: Timestamp.fromDate(ago(8, 14, 0)), updatedAt: Timestamp.fromDate(ago(7, 9, 45)) }),
  bkAndreiPending: bookingBase('andrei@test.ro', { type: 'Lansare de carte', date: ymd(ago(-14)), start: '19:00', hours: 2, guests: 30,
    details: 'Lansarea unui volum de poezie, cu o scurtă lectură.' })
};
for (const [id, b] of Object.entries(bookings)) await db.doc(`cafes/${DEMO}/bookings/${id}`).set(b);

// ---------- summary ----------
const pad = s => s.padEnd(22);
console.log('\nSeeded the emulators (project demo-boabe). Password for every account: ' + PASSWORD + '\n');
console.log('Portafiltru console (/admin/)');
console.log('  ' + pad('admin@portafiltru.test') + 'platform admin');
console.log('Staff (/staff/)');
for (const s of staffSpecs) console.log('  ' + pad(s.email) + s.role + ' @ ' + (s.cafeId === DEMO ? 'Cafeneaua Demo' : 'Ceașca Albastră'));
console.log('Customers (/)');
for (const [email, note] of logins) console.log('  ' + pad(email) + note);
console.log('\nCafés');
console.log(`  Cafeneaua Demo   id ${DEMO}, join link /j/demo (/?join=${DEMO})`);
console.log(`  Ceașca Albastră  id ${CEASCA}, join link /j/ceasca-albastra (/?join=${CEASCA})`);
console.log('\nv2: site/page + site/menu for both cafés (poveste / elegant), ' + reviewSpecs.length + ' reviews with rating,');
console.log('    ' + Object.keys(bookings).length + ' bookings at Cafeneaua Demo (maria: pending, confirmed, declined; andrei: pending)');
process.exit(0);
