#!/usr/bin/env bash
# Builds the demo (.demo-dist): the real apps from public/, with Firebase replaced by
# demo/firebase-demo.js (data kept in the browser, fake /api/* answers, test accounts banner)
# and the real seed from demo/seed.json (refresh it with: node scripts/export-demo-seed.mjs).
# Also: the showcase (demo/vitrina -> /vitrina/), demo photos (demo/media -> /m/cafes/),
# and the presentation (presentation/ -> /prezentare/) when it exists.
# Deploy: npx wrangler deploy --config demo/wrangler.toml
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf .demo-dist
cp -R public .demo-dist
V=.demo-dist/shared/vendor
echo '/* demo build: auth is provided by firebase-app-compat.js (demo/firebase-demo.js) */' > "$V/firebase-auth-compat.js"
echo '/* demo build: firestore is provided by firebase-app-compat.js (demo/firebase-demo.js) */' > "$V/firebase-firestore-compat.js"
# Seeded café photos, served like R2 pictures: /m/cafes/{cafeId}/{name}.webp
if [ -d demo/media ]; then
  for d in demo/media/*/; do
    [ -d "$d" ] || continue
    id=$(basename "$d")
    mkdir -p ".demo-dist/m/cafes/$id"
    cp "$d"*.webp ".demo-dist/m/cafes/$id/" 2>/dev/null || true
  done
fi

# Showcase: console + phone side by side
if [ -d demo/vitrina ]; then cp -R demo/vitrina .demo-dist/vitrina; fi

# Presentation (written separately; copied as is)
if [ -d presentation ]; then cp -R presentation .demo-dist/prezentare; fi
if [ -d identitate ]; then cp -R identitate .demo-dist/identitate; fi

# Shim + seed, boabe.js media hook, sw.js cache name, showcase accounts
node demo/build-patch.mjs

find .demo-dist -name .DS_Store -delete
echo "Demo built in .demo-dist"
