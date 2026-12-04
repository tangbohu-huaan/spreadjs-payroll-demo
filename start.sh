#!/bin/sh
set -eu
cd "$(dirname "$0")"
cd vue3
if [ ! -x node_modules/.bin/vite ]; then npm ci --no-audit --no-fund; fi
npm run build
cd ../backend
if [ -n "${PORT:-}" ]; then
  case "$PORT" in *[!0-9]*) echo "PORT must be numeric" >&2; exit 1;; esac
  exec sh ./mvnw -q "-Dpayroll.build.directory=$PWD/target/instance-$PORT" compile exec:java
fi
exec sh ./mvnw -q compile exec:java
