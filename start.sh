#!/bin/bash
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
( sleep 2; (open http://127.0.0.1:4173 || xdg-open http://127.0.0.1:4173) >/dev/null 2>&1 ) &
node server.js
