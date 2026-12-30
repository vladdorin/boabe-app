#!/usr/bin/env bash
# Renders the store icons and splash screens from the Portafiltru mark (public/shared/brand/) with headless Chrome,
# into native/<app>/assets/, the input of `npx @capacitor/assets generate`. See NATIVE.md.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BRAND="$HERE/../../public/shared/brand"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# render <out.png> <size> <bg|none> <mark.svg> <mark height, % of the canvas>
render() {
  local out="$1" size="$2" bg="$3" mark="$4" pct="$5"
  local fill="transparent"; [ "$bg" != none ] && fill="$bg"
  cat > "$TMP/i.html" <<HTML
<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent}
div{width:${size}px;height:${size}px;background:$fill;display:grid;place-items:center}
img{height:${pct}%;display:block}</style></head><body><div><img src="file://$BRAND/$mark"></div></body></html>
HTML
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --user-data-dir="$TMP/profile" --window-size="$size,$size" --screenshot="$out" "file://$TMP/i.html" >/dev/null 2>&1
  echo "  $out"
}

PLUM='#3b1f2b'; PINK='#f4b6a6'; CREAM='#fbe9e2'; DARK='#2e1621'
# Portafiltru: cream mark on plum (same as public/icons). Portafiltru Casă: plum mark on pale pink.
A="$HERE/../boabe/assets"; mkdir -p "$A"
render "$A/icon-only.png"       1024 "$PLUM"  mark-cream.svg 50
render "$A/icon-foreground.png" 1024 none     mark-cream.svg 40
render "$A/icon-background.png" 1024 "$PLUM"  mark-cream.svg 0
render "$A/splash.png"          2732 "$CREAM" mark.svg       14
render "$A/splash-dark.png"     2732 "$DARK"  mark-cream.svg 14
C="$HERE/../casa/assets"; mkdir -p "$C"
render "$C/icon-only.png"       1024 "$PINK"  mark.svg       50
render "$C/icon-foreground.png" 1024 none     mark.svg       40
render "$C/icon-background.png" 1024 "$PINK"  mark.svg       0
render "$C/splash.png"          2732 "$PLUM"  mark-cream.svg 14
render "$C/splash-dark.png"     2732 "$PLUM"  mark-cream.svg 14
