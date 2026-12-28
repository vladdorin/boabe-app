#!/usr/bin/env bash
# Builds the demo (.demo-dist): the real apps from public/, with Firebase replaced by
# demo/firebase-demo.js (data kept in the browser, fake /api/* answers, test accounts banner).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf .demo-dist
cp -R public .demo-dist
V=.demo-dist/shared/vendor
cp demo/firebase-demo.js "$V/firebase-app-compat.js"
echo '/* demo build: auth is provided by firebase-app-compat.js (demo/firebase-demo.js) */' > "$V/firebase-auth-compat.js"
echo '/* demo build: firestore is provided by firebase-app-compat.js (demo/firebase-demo.js) */' > "$V/firebase-firestore-compat.js"
echo "Demo built in .demo-dist"
