#!/usr/bin/env bash
# Renders the store icons and splash screens (vector bean from public/index.html) with headless Chrome,
# into native/<app>/assets/, the input of `npx @capacitor/assets generate`. See NATIVE.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# render <out.png> <size> <bg|none> <bean> <crease> <scale>
render() {
  local out="$1" size="$2" bg="$3" bean="$4" crease="$5" scale="$6"
  local rect=""; [ "$bg" != none ] && rect="<rect width='32' height='32' fill='$bg'/>"
  cat > "$TMP/i.html" <<HTML
<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>
<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>$rect<g transform='translate(16 16) scale($scale) translate(-16 -16)'>
<ellipse cx='16' cy='16' rx='10' ry='14' transform='rotate(-28 16 16)' fill='$bean'/>
<path d='M10 6c6 6 6 14 12 20' stroke='$crease' stroke-width='2.4' fill='none' stroke-linecap='round'/></g></svg></body></html>
HTML
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --user-data-dir="$TMP/profile" --window-size="$size,$size" --screenshot="$out" "file://$TMP/i.html" >/dev/null 2>&1
  echo "  $out"
}

ESP='#2a1a13'; ORANGE='#ff5a36'
# Boabe: orange bean on espresso (same as public/icons). Boabe Casă: inverted, espresso bean on orange.
A="$HERE/../boabe/assets"; mkdir -p "$A"
render "$A/icon-only.png"       1024 "$ESP"    "$ORANGE" "$ESP" 0.78
render "$A/icon-foreground.png" 1024 none      "$ORANGE" "$ESP" 0.50
render "$A/icon-background.png" 1024 "$ESP"    "$ESP"    "$ESP" 0.01
render "$A/splash.png"          2732 '#f3f0ed' "$ORANGE" "$ESP" 0.16
render "$A/splash-dark.png"     2732 '#151311' "$ORANGE" "$ESP" 0.16
C="$HERE/../casa/assets"; mkdir -p "$C"
render "$C/icon-only.png"       1024 "$ORANGE" "$ESP"    "$ORANGE" 0.78
render "$C/icon-foreground.png" 1024 none      "$ESP"    "$ORANGE" 0.50
render "$C/icon-background.png" 1024 "$ORANGE" "$ORANGE" "$ORANGE" 0.01
render "$C/splash.png"          2732 "$ESP"    "$ORANGE" "$ESP" 0.16
render "$C/splash-dark.png"     2732 "$ESP"    "$ORANGE" "$ESP" 0.16
