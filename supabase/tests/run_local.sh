#!/usr/bin/env bash
# Esegue migrazioni + test di sicurezza su un Postgres locale (porta e socket configurabili).
set -euo pipefail
HOST=${PGHOST:-/tmp/pg}; PORT=${PGPORT:-5499}
DIR="$(cd "$(dirname "$0")/.." && pwd)"
psql -h "$HOST" -p "$PORT" -U postgres -q -c 'drop database if exists casa_test' -c 'create database casa_test'
psql -h "$HOST" -p "$PORT" -U postgres -d casa_test -q -v ON_ERROR_STOP=1 -f "$DIR/tests/00_supabase_stub.sql" 2>/dev/null
for f in "$DIR"/migrations/*.sql; do psql -h "$HOST" -p "$PORT" -U postgres -d casa_test -q -v ON_ERROR_STOP=1 -f "$f"; done
for t in "$DIR"/tests/[1-9]*_test.sql; do
  psql -h "$HOST" -p "$PORT" -U postgres -d casa_test -f "$t" 2>&1 | grep -E 'ok:|FALLITO|ERROR|SUPERATI' | sed 's/.*NOTICE:  //'
done
