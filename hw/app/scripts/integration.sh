#!/usr/bin/env bash
# Linux Docker bridge. Create an independent database because these tests truncate tables.
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose -p supporttriage34)
db() { "${compose[@]}" exec -T db "$@"; }
service_ip() {
  docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$("${compose[@]}" ps -q "$1")"
}
test_db="dispatcher_test_$$"
db createdb -U hw "$test_db"
trap 'db dropdb -U hw "$test_db"' EXIT
db psql -Xq -v ON_ERROR_STOP=1 -U hw -d "$test_db" <web/db/schema.sql
export DATABASE_URL="postgres://hw:hw@$(service_ip db):5432/$test_db"
export AI_BASE_URL="http://$(service_ip nginx):8080"
export AI_API_KEY="$(grep '^AI_API_KEY=' .env | cut -d= -f2-)"
export AI_MODE=mock BUG_MODE=0 B06_INTEGRATION=1
npm --prefix web test
