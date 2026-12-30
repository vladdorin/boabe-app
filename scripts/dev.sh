#!/usr/bin/env bash
# Local development: Firebase emulators + the Worker (static apps and API) on http://localhost:8787
#   Customer app: http://localhost:8787/        Staff app: http://localhost:8787/staff/
#   Portafiltru console: http://localhost:8787/admin/  Emulator UI: http://127.0.0.1:4000
# Test data is kept in ./emulator-data between runs. First time: npm run seed (in another terminal).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d "$HOME/.local/node/bin" ] && export PATH="$HOME/.local/node/bin:$PATH"
[ -d "$HOME/.local/jdk-25/Contents/Home" ] && export JAVA_HOME="$HOME/.local/jdk-25/Contents/Home" && export PATH="$JAVA_HOME/bin:$PATH"
[ -f .dev.vars ] || cp .dev.vars.example .dev.vars
IMPORT=(); [ -f emulator-data/firebase-export-metadata.json ] && IMPORT=(--import ./emulator-data)
npx firebase emulators:start --only auth,firestore --project demo-boabe "${IMPORT[@]}" --export-on-exit ./emulator-data &
EMU=$!
trap 'kill $EMU 2>/dev/null' EXIT
npx wrangler dev --port 8787 --test-scheduled
