#!/usr/bin/env bash
# Disposable localhost-only test database. Never accepts a connection string.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
pg_bin=${PG_BIN:-$(pg_config --bindir)}
python -c 'import psycopg'
if python -c 'import socket; s=socket.socket(); s.settimeout(1); raise SystemExit(s.connect_ex(("127.0.0.1",55439)))'; then
  echo 'Test port 55439 already occupied; refusing to run.' >&2; exit 1
fi
temp=$(mktemp -d)
trap '"$pg_bin/pg_ctl" -D "$temp/db" stop -m fast >/dev/null 2>&1 || true; rm -rf "$temp"' EXIT
"$pg_bin/initdb" -D "$temp/db" -U postgres -A trust --no-locale -E UTF8 >/dev/null
"$pg_bin/pg_ctl" -D "$temp/db" -l "$temp/pg.log" -o "-h 127.0.0.1 -p 55439 -c unix_socket_directories=''" start
node --test tests/*.cjs
for script in tests/integration/*-rpc-adapter.cjs; do node "$script" "$root"; done
python tests/integration/review-34e-pg-tests.py
node tests/integration/review-extra-34e-pg.cjs "$root"
node tests/integration/review-extra-34e-new.cjs "$root"
bash tests/integration/run-independent.sh
