#!/usr/bin/env bash
# Disposable localhost-only test database. Never accepts a connection string.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
pg_bin=${PG_BIN:-$(pg_config --bindir)}
python -c 'import psycopg'
if python -c 'import socket; s=socket.socket(); s.settimeout(1); raise SystemExit(s.connect_ex(("127.0.0.1",55440)))'; then
  echo 'Test port 55440 already occupied; refusing to run.' >&2; exit 1
fi
temp=$(mktemp -d)
trap '"$pg_bin/pg_ctl" -D "$temp/db" stop -m fast >/dev/null 2>&1 || true; rm -rf "$temp"' EXIT
"$pg_bin/initdb" -D "$temp/db" -U postgres -A trust --no-locale -E UTF8 >/dev/null
"$pg_bin/pg_ctl" -D "$temp/db" -l "$temp/pg.log" -o "-h 127.0.0.1 -p 55440 -c unix_socket_directories=''" start
python tests/integration/review-4e7-independent-sql.py
node tests/integration/review-extra-4e7-independent.cjs "$root"
