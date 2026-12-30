#!/usr/bin/env bash
# Builds the web part of a native app and syncs it into the iOS and Android projects.
#   bash scripts/build-native.sh boabe   # customer app  (public/ without staff/ and admin/)
#   bash scripts/build-native.sh casa    # Portafiltru Casă    (public/staff/ + public/shared/)
# Env: APP_URL (API and public links, default https://portafiltru.vladvdorin.workers.dev), SKIP_SYNC=1 (only www/).
# See NATIVE.md.
set -euo pipefail

APP="${1:-}"
case "$APP" in boabe|casa) ;; *) echo "Folosire: bash scripts/build-native.sh <boabe|casa>" >&2; exit 1 ;; esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUB="$ROOT/public"
DIR="$ROOT/native/$APP"
WWW="$DIR/www"
APP_URL="${APP_URL:-https://portafiltru.vladvdorin.workers.dev}"
APP_URL="${APP_URL%/}"
export PATH="$HOME/.local/node/bin:$PATH"

[ -d "$DIR/node_modules/@capacitor/core" ] || (cd "$DIR" && npm ci --no-audit --no-fund)

echo "› $APP: copiez fișierele web în native/$APP/www"
rm -rf "$WWW"
mkdir -p "$WWW"
# No service worker (WKWebView with capacitor:// has none, and on Android it would serve stale files after updates)
# and no web manifest: the store app is the installed app.
if [ "$APP" = boabe ]; then
  rsync -a --exclude '.DS_Store' --exclude 'staff/' --exclude 'admin/' --exclude 'sw.js' "$PUB/" "$WWW/"
  PAGES=("$WWW/index.html")
else
  mkdir -p "$WWW/staff"
  rsync -a --exclude '.DS_Store' "$PUB/staff/" "$WWW/staff/"
  rsync -a --exclude '.DS_Store' "$PUB/shared/" "$WWW/shared/"
  rsync -a --exclude '.DS_Store' "$PUB/icons/" "$WWW/icons/"
  cat > "$WWW/index.html" <<'HTML'
<!DOCTYPE html>
<html lang="ro"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/staff/index.html">
<script>location.replace('/staff/index.html' + location.search + location.hash);</script>
<title>Portafiltru Casă</title></head><body style="background:#3b1f2b"></body></html>
HTML
  PAGES=("$WWW/staff/index.html")
fi

# Public config plus the native overrides. Loaded before boabe.js.
{
  cat "$PUB/shared/config.js"
  cat <<JS

// ---- added by scripts/build-native.sh: native app ($APP) ----
window.BOABE_CONFIG.native = true;
window.BOABE_CONFIG.nativeApp = '$APP';
window.BOABE_CONFIG.apiBase = '$APP_URL';
// The page runs on capacitor://localhost or https://localhost, so Firebase's auth pages stay on firebaseapp.com.
window.BOABE_CONFIG.authOnSameHost = false;
JS
} > "$WWW/shared/config.js"

# Capacitor core (registerPlugin) for the no-build pages, then the bridge.
mkdir -p "$WWW/shared/vendor"
cp "$DIR/node_modules/@capacitor/core/dist/capacitor.js" "$WWW/shared/vendor/capacitor.js"
[ -f "$WWW/shared/native.js" ] || cp "$PUB/shared/native.js" "$WWW/shared/native.js"

# Script tags: capacitor.js + native.js right after config.js (only in www, the public HTML is not touched).
for page in "${PAGES[@]}"; do
  node - "$page" <<'NODE'
const fs = require('fs');
const file = process.argv[2];
let html = fs.readFileSync(file, 'utf8');
const core = '<script src="/shared/vendor/capacitor.js"></script>';
const bridge = '<script src="/shared/native.js"></script>';
if (!html.includes('/shared/vendor/capacitor.js')) {
  const m = html.match(/<script[^>]+src="\/shared\/native\.js"[^>]*><\/script>/);
  if (m) html = html.replace(m[0], core + '\n  ' + m[0]);
  else {
    const cfg = html.match(/<script[^>]+src="\/shared\/config\.js"[^>]*><\/script>/);
    if (!cfg) { console.error('Nu găsesc <script src="/shared/config.js"> în ' + file); process.exit(1); }
    html = html.replace(cfg[0], cfg[0] + '\n  ' + core + '\n  ' + bridge);
  }
}
html = html.replace(/\s*<link rel="manifest"[^>]*>/, '');
// Staff header below the notch / status bar (same rule is harmless if staff.css adds it too).
if (file.endsWith('/staff/index.html') && !html.includes('id="native-safe-area"')) {
  html = html.replace('</head>', '  <style id="native-safe-area">.top{padding-top:calc(10px + env(safe-area-inset-top));min-height:calc(60px + env(safe-area-inset-top))}.tabs{top:calc(60px + env(safe-area-inset-top))}</style>\n</head>');
}
fs.writeFileSync(file, html);
NODE
done

# Native project settings (Info.plist, entitlements, AppDelegate, AndroidManifest). Idempotent.
APP_URL="$APP_URL" node "$ROOT/native/setup-platforms.cjs" "$APP"

# iOS Google sign-in needs the REVERSED_CLIENT_ID URL scheme from GoogleService-Info.plist.
PLIST="$DIR/ios/App/App/Info.plist"
GSI="$DIR/ios/App/App/GoogleService-Info.plist"
if [ "$APP" = boabe ] && [ -f "$PLIST" ]; then
  PB=/usr/libexec/PlistBuddy
  if [ -f "$GSI" ]; then
    REV="$($PB -c 'Print :REVERSED_CLIENT_ID' "$GSI" 2>/dev/null || true)"
    if [ -n "$REV" ]; then
      $PB -c 'Delete :CFBundleURLTypes' "$PLIST" >/dev/null 2>&1 || true
      $PB -c 'Add :CFBundleURLTypes array' \
          -c 'Add :CFBundleURLTypes:0 dict' \
          -c 'Add :CFBundleURLTypes:0:CFBundleURLName string google' \
          -c 'Add :CFBundleURLTypes:0:CFBundleURLSchemes array' \
          -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string $REV" "$PLIST"
      echo "› iOS: schema URL Google setată ($REV)"
    fi
  else
    echo "! iOS: lipsește native/$APP/ios/App/App/GoogleService-Info.plist (login Google/Apple și push nu merg până îl adaugi; vezi NATIVE.md)"
  fi
fi
if [ -d "$DIR/android" ] && [ ! -f "$DIR/android/app/google-services.json" ]; then
  echo "! Android: lipsește native/$APP/android/app/google-services.json; pluginurile Firebase sunt scoase din build până îl adaugi (vezi NATIVE.md)"
fi

if [ "${SKIP_SYNC:-}" != 1 ]; then
  echo "› npx cap sync"
  (cd "$DIR" && npx cap sync)
fi
echo "✓ $APP gata. Deschide: (cd native/$APP && npx cap open ios)"
