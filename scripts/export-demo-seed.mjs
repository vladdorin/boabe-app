// Builds demo/seed.json for the backend-free demo (demo/firebase-demo.js) from the REAL seed:
//   1. starts the Auth and Firestore emulators on non-default ports (temp firebase config),
//   2. runs scripts/seed-emulator.mjs against them,
//   3. exports every document (subcollections included) and the Auth accounts,
//   4. adds the demo-only photos (demo/media/{cafeId}/*.webp) to the exported pages and menus.
// Usage: node scripts/export-demo-seed.mjs   (needs Java for the emulators; see README)
// Timestamps are stored as { __ts: millis }; the shim turns them back into Timestamp objects.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORTS = { firestore: 8380, firestoreWs: 9380, auth: 9399, hub: 4480, logging: 4580 };
const OUT = join(ROOT, 'demo', 'seed.json');

if (process.argv.includes('--inner')) await inner();
else await outer();

// ---------- outer: temp config + emulators:exec ----------
async function outer() {
  const dir = mkdtempSync(join(tmpdir(), 'boabe-demo-seed-'));
  const cfg = {
    firestore: { rules: join(ROOT, 'firestore.rules') },
    emulators: {
      auth: { host: '127.0.0.1', port: PORTS.auth },
      firestore: { host: '127.0.0.1', port: PORTS.firestore, websocketPort: PORTS.firestoreWs },
      hub: { host: '127.0.0.1', port: PORTS.hub },
      logging: { host: '127.0.0.1', port: PORTS.logging },
      ui: { enabled: false },
      singleProjectMode: true
    }
  };
  writeFileSync(join(dir, 'firebase.json'), JSON.stringify(cfg, null, 2));
  const firebase = join(ROOT, 'node_modules', '.bin', 'firebase');
  const cmd = JSON.stringify(process.execPath) + ' ' + JSON.stringify(fileURLToPath(import.meta.url)) + ' --inner';
  const code = await new Promise(res => {
    const p = spawn(firebase, ['emulators:exec', '--only', 'auth,firestore', '--project', 'demo-boabe', '--config', join(dir, 'firebase.json'), cmd],
      { cwd: dir, stdio: 'inherit', env: process.env });
    p.on('exit', c => res(c));
  });
  rmSync(dir, { recursive: true, force: true });
  if (code !== 0) { console.error('export failed (exit ' + code + ')'); process.exit(code || 1); }
  console.log('Wrote ' + OUT);
}

// ---------- inner: runs inside emulators:exec (FIRESTORE_EMULATOR_HOST etc. are set) ----------
async function inner() {
  const env = Object.assign({}, process.env, {
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:' + PORTS.firestore,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:' + PORTS.auth
  });
  if (!/^(127\.0\.0\.1|localhost):/.test(env.FIRESTORE_EMULATOR_HOST)) throw new Error('not an emulator host');
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'seed-emulator.mjs')], { env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('seed-emulator.mjs failed');

  Object.assign(process.env, env);
  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: 'demo-boabe' });
  const db = getFirestore(app);
  const auth = getAuth(app);

  // Demo-only extra staff, so every café has an owner, a manager and a barista in the banner.
  const seedPassword = (/const PASSWORD = '([^']+)'/.exec(readFileSync(join(ROOT, 'scripts', 'seed-emulator.mjs'), 'utf8')) || [])[1] || 'parola123';
  const extraStaff = [
    { cafeId: 'cafeCeasca01', email: 'manager@ceasca.test', name: 'Andreea Marin', role: 'manager' },
    { cafeId: 'cafeCeasca01', email: 'barista@ceasca.test', name: 'Tudor Barbu', role: 'barista' }
  ];
  for (const s of extraStaff) {
    if (!(await db.doc('cafes/' + s.cafeId).get()).exists) continue;
    let uid;
    try { uid = (await auth.getUserByEmail(s.email)).uid; }
    catch (_) { uid = (await auth.createUser({ email: s.email, password: seedPassword, displayName: s.name, emailVerified: true })).uid; }
    await db.doc(`cafes/${s.cafeId}/staff/${uid}`).set({ name: s.name, email: s.email, role: s.role, createdAt: Timestamp.fromMillis(Date.now() - 30 * 86400000) });
    await db.doc(`staffIndex/${uid}`).set({ cafeId: s.cafeId, role: s.role });
  }

  const plain = v => {
    if (v instanceof Timestamp) return { __ts: v.toMillis() };
    if (v instanceof Date) return { __ts: v.getTime() };
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = plain(v[k]); return o; }
    return v;
  };
  const docs = {};
  async function walk(col) {
    for (const ref of await col.listDocuments()) {
      const snap = await ref.get();
      if (snap.exists) docs[ref.path] = plain(snap.data());
      for (const sub of await ref.listCollections()) await walk(sub);
    }
  }
  for (const col of await db.listCollections()) await walk(col);

  const password = seedPassword;
  const accounts = [];
  let page;
  do {
    page = await auth.listUsers(1000, page && page.pageToken);
    for (const u of page.users) accounts.push({ uid: u.uid, email: u.email, name: u.displayName || '', password, createdAt: Date.parse(u.metadata.creationTime) || Date.now() });
  } while (page.pageToken);
  accounts.sort((a, b) => a.email.localeCompare(b.email));

  addPhotos(docs);
  const seed = { id: 'seed-' + Date.now().toString(36), exportedAt: Date.now(), password, accounts, docs };
  writeFileSync(OUT, JSON.stringify(seed, null, 1) + '\n');
  console.log('demo seed: ' + Object.keys(docs).length + ' documents, ' + accounts.length + ' accounts');
  process.exit(0);
}

// ---------- demo-only photos ----------
// Files live in demo/media/{cafeId}/{name}.webp and are served at /m/cafes/{cafeId}/{name}.webp
// (the same shape as R2 paths, so the apps and the editor accept them as they are).
function addPhotos(docs) {
  const have = cafeId => {
    const d = join(ROOT, 'demo', 'media', cafeId);
    return existsSync(d) ? new Set(readdirSync(d).filter(f => f.endsWith('.webp')).map(f => f.replace(/\.webp$/, ''))) : new Set();
  };
  const pic = (cafeId, files) => name => files.has(name) ? '/m/cafes/' + cafeId + '/' + name + '.webp' : '';

  // Cafeneaua Demo: photo cover, a gallery, menu as photo cards.
  {
    const id = 'cafeDemo01', p = pic(id, have(id));
    const page = docs['cafes/' + id + '/site/page'], menu = docs['cafes/' + id + '/site/menu'];
    if (page) {
      page.cover.image = p('demo-cover-bar');
      page.cover.style = 'poza';
      const gallery = { id: 'galerie1', type: 'gallery', on: true, variant: 'mozaic', title: 'La noi în cafenea',
        images: ['demo-gal-latte', 'demo-gal-beans', 'demo-gal-pour', 'demo-gal-pastry', 'demo-gal-table'].map(p).filter(Boolean) };
      const at = page.sections.findIndex(s => s.type === 'quote');
      if (gallery.images.length) page.sections.splice(at >= 0 ? at + 1 : 1, 0, gallery);
      const m = page.sections.find(s => s.type === 'menu');
      if (m) m.variant = 'carduri';
      // Photos on a story chapter and on the space for rent, so the demo shows where cafés can add their own.
      const story = page.sections.find(s => s.type === 'story');
      if (story && story.chapters[1]) story.chapters[1].image = p('demo-gal-beans');
      const booking = page.sections.find(s => s.type === 'booking');
      if (booking) booking.images = ['demo-gal-table', 'demo-cover-bar', 'demo-gal-pastry'].map(p).filter(Boolean);
    }
    if (menu) {
      const photos = { esp0: 'demo-menu-espresso', flw0: 'demo-menu-flatwhite', cap0: 'demo-menu-cappuccino', lat0: 'demo-menu-latte',
        v600: 'demo-menu-v60', cbr0: 'demo-menu-coldbrew', lav0: 'demo-menu-lavender', chm0: 'demo-menu-chocolate',
        cro0: 'demo-menu-croissant', pac0: 'demo-menu-painchoc', chc0: 'demo-menu-cheesecake', ban0: 'demo-menu-bananabread',
        lim0: 'demo-menu-lemonade', ton0: 'demo-menu-tonic', cea0: 'demo-menu-tea',
        dop0: 'demo-menu-doppio', ame0: 'demo-menu-americano', cor0: 'demo-menu-cortado', cha0: 'demo-menu-chai', suc0: 'demo-menu-orange', brw0: 'demo-menu-brownie' };
      for (const c of menu.categories) for (const it of c.items) if (photos[it.id]) it.image = p(photos[it.id]);
    }
  }
  // Ceașca Albastră: photo cover and a small gallery.
  {
    const id = 'cafeCeasca01', p = pic(id, have(id));
    const page = docs['cafes/' + id + '/site/page'];
    if (page) {
      const cover = p('ceasca-cover');
      if (cover) { page.cover.image = cover; page.cover.style = 'split'; }
      const gallery = { id: 'galerie1', type: 'gallery', on: true, variant: 'grila', title: 'Colțul nostru din Unirii',
        images: ['ceasca-gal-cups', 'ceasca-gal-sun', 'ceasca-gal-brunch'].map(p).filter(Boolean) };
      const at = page.sections.findIndex(s => s.type === 'menu');
      if (gallery.images.length) page.sections.splice(at >= 0 ? at + 1 : 2, 0, gallery);
    }
  }
}
