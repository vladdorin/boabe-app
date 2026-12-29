// The allowed values exist in several copies: public/shared/boabe.js and page.js (browser), firestore.rules,
// worker/src/lib/defaults.js and the seed. This test keeps them identical (ARCHITECTURE.md, "Versiunea 2").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as D from '../src/lib/defaults.js';

const root = new URL('../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

// Run the browser scripts in a sandbox with just enough of window.
const ctx = { location: { hostname: 'test' }, crypto: globalThis.crypto, console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(read('public/shared/boabe.js'), ctx);
vm.runInContext(read('public/shared/page.js'), ctx);
const B = ctx.Boabe, P = ctx.BoabePage;

const rules = read('firestore.rules');
const rulesList = re => { const m = re.exec(rules); assert.ok(m, 'list not found in rules: ' + re); return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]); };
const plain = v => JSON.parse(JSON.stringify(v));

test('fonts: Boabe.FONTS = worker FONTS = rules allowedFonts(), each with a label and a @font-face', () => {
  const css = read('public/shared/fonts.css');
  assert.deepEqual(Object.keys(B.FONTS), D.FONTS);
  assert.deepEqual(rulesList(/function allowedFonts\(\) \{ return \[([^\]]+)\]/), D.FONTS);
  assert.equal(D.FONTS.length, 10);
  for (const f of D.FONTS) {
    assert.ok(B.FONT_LABELS[f], 'label for ' + f);
    assert.ok(css.includes("font-family: '" + f + "'"), '@font-face for ' + f);
  }
});

test('card enums: browser = worker = rules', () => {
  assert.deepEqual(Object.keys(B.PATTERNS), D.PATTERNS);
  assert.deepEqual(rulesList(/b\.pattern in \[([^\]]+)\]/), D.PATTERNS);
  assert.deepEqual(plain(B.LAYOUTS), D.LAYOUTS);
  assert.deepEqual(rulesList(/b\.layout in \[([^\]]+)\]/), D.LAYOUTS);
  assert.deepEqual(plain(B.STAMP_ICONS), D.STAMP_ICONS);
  assert.deepEqual(rulesList(/b\.stampIcon in \[([^\]]+)\]/), D.STAMP_ICONS);
  assert.deepEqual(plain(B.STAMP_SHAPES), D.STAMP_SHAPES);
  assert.deepEqual(rulesList(/b\.stampShape in \[([^\]]+)\]/), D.STAMP_SHAPES);
  assert.deepEqual(Object.keys(B.RADII), D.RADII);
  assert.deepEqual(rulesList(/b\.radius in \[([^\]]+)\]/), D.RADII);
  for (const [list, labels] of [[D.PATTERNS, B.PATTERN_LABELS], [D.LAYOUTS, B.LAYOUT_LABELS], [D.STAMP_ICONS, B.STAMP_ICON_LABELS], [D.STAMP_SHAPES, B.STAMP_SHAPE_LABELS], [D.RADII, B.RADIUS_LABELS]]) {
    for (const v of list) assert.ok(labels[v], 'label for ' + v);
  }
});

test('every stamp icon except logo has card art', () => {
  for (const k of D.STAMP_ICONS) if (k !== 'logo') assert.ok(P.STAMP_SVG[k], 'svg for ' + k);
});

test('page templates: BoabePage.TEMPLATES = worker PAGE_TEMPLATES = rules = editor list', () => {
  assert.deepEqual(Object.keys(P.TEMPLATES), D.PAGE_TEMPLATES);
  assert.deepEqual(rulesList(/d\.template in \[([^\]]+)\]/), D.PAGE_TEMPLATES);
  const editor = /const TEMPLATE_IDS = \[([^\]]+)\]/.exec(read('public/staff/staff-page.js'));
  assert.deepEqual([...editor[1].matchAll(/'([^']+)'/g)].map(x => x[1]), D.PAGE_TEMPLATES);
});

test('every template builds a valid page with values from the lists', () => {
  const cafe = { name: 'Test', brand: { c1: '#0e4a43', c2: '#ffb347' }, info: { address: 'Str. 1', city: 'Cluj', hours: '8-20', instagram: '@test', phone: '0722000111' } };
  const covers = new Set();
  for (const name of D.PAGE_TEMPLATES) {
    const page = P.applyTemplate(name, cafe);
    assert.equal(page.template, name);
    assert.deepEqual(plain(P.validatePage(page, 'x')), [], name);
    assert.ok(D.FONTS.includes(page.theme.headFont) && D.FONTS.includes(page.theme.bodyFont), name + ' fonts');
    assert.ok(P.BUTTON_STYLES.includes(page.theme.buttons), name + ' buttons');
    assert.ok(P.COVER_STYLES.includes(page.cover.style), name + ' cover');
    covers.add(page.cover.style);
  }
  assert.equal(covers.size, P.COVER_STYLES.length, 'every cover style is used by some template');
});

test('old pages and brands keep working (missing or legacy values fall back)', () => {
  const p = P.normalizePage({ template: 'poveste', theme: { radius: 'mic' }, cover: { style: 'culoare' }, sections: [{ id: 'meniu01', type: 'menu', title: 'Meniu' }] }, {});
  assert.equal(p.theme.buttons, 'plin');
  assert.equal(p.theme.radius, 'mic');
  assert.equal(P.variantOf(p.sections[0]), 'lista');
  assert.equal(P.variantOf({ type: 'menu', variant: 'nu-exista' }), 'lista');
  const bad = P.normalizePage({ theme: { radius: 'urias', buttons: 'x' }, cover: { style: 'x' } }, {});
  assert.equal(bad.theme.radius, 'mare');
  assert.equal(bad.theme.buttons, 'plin');
  assert.equal(bad.cover.style, 'poza');
  // A v1 brand (no v2 fields) still renders a card.
  const html = P.cardHtml({ name: 'Veche', brand: { c1: '#112233', c2: '#aabbcc', pattern: 'boabe', font: 'Manrope', ini: 'V', logo: '' }, program: { stamps: 9, reward: 'x' } }, null, { size: 'big', stamps: 2 });
  assert.match(html, /bpc-clasic/);
  assert.deepEqual(D.BRAND_V2_DEFAULTS.layout, B.defaultCafe('x').brand.layout);
});

test('section variants: every option renders, and the editor validation accepts it', () => {
  for (const [type, def] of Object.entries(P.SECTION_TYPES)) {
    const f = def.fields.find(x => x.key === 'variant');
    if (!f) continue;
    assert.equal(def.defaults.variant, f.options[0].value, type + ': default is the first option');
    for (const o of f.options) {
      assert.ok(o.label && o.pic, type + '.' + o.value + ' has a label and a picture');
      const s = Object.assign({ id: 'abcd1234', type, on: true }, plain(def.defaults), { variant: o.value });
      assert.deepEqual(plain(P.validatePage({ template: 'clasic', theme: {}, cover: {}, sections: [s] })), []);
    }
  }
});

test('seed uses only allowed values', () => {
  const seed = read('scripts/seed-emulator.mjs');
  for (const m of seed.matchAll(/template: '([^']+)'/g)) assert.ok(D.PAGE_TEMPLATES.includes(m[1]), m[1]);
  for (const m of seed.matchAll(/layout: '([^']+)'/g)) assert.ok(D.LAYOUTS.includes(m[1]), m[1]);
  for (const m of seed.matchAll(/stampShape: '([^']+)'/g)) assert.ok(D.STAMP_SHAPES.includes(m[1]), m[1]);
  for (const m of seed.matchAll(/pattern: '([^']+)'/g)) assert.ok(D.PATTERNS.includes(m[1]), m[1]);
});
