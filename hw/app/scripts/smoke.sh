#!/usr/bin/env bash
# Run against this project's mock stack only. Retains results and restores the stopped replica.
set -euo pipefail
cd "$(dirname "$0")/.."
compose=(docker compose -p supporttriage34)
"${compose[@]}" exec -T web node -e '
  if (process.env.AI_MODE !== "mock" || process.env.AI_BASE_URL !== "http://nginx:8080") {
    throw Error("smoke requires the local mock stack")
  }'
"${compose[@]}" exec -T mock-ai-1 python -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8002/health",timeout=3)'
if compgen -G "web/node_modules/playwright-core/.local-browsers/chromium_headless_shell-*" >/dev/null; then
  export PLAYWRIGHT_BROWSERS_PATH=0
fi
node web/tests/smoke.mjs normal
restore_replica() {
  # Portable across Compose versions (older ones lack `start --wait`).
  "${compose[@]}" start mock-ai-1
  for _ in $(seq 1 60); do
    "${compose[@]}" exec -T mock-ai-1 python -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8002/health",timeout=3)' \
      >/dev/null 2>&1 && break
    sleep 1
  done
  # Clear the passive failure timeout and refresh Docker DNS for the next run.
  "${compose[@]}" restart nginx
}
trap restore_replica EXIT
"${compose[@]}" stop mock-ai-1
sleep 10
[[ -z "$("${compose[@]}" ps --status running -q mock-ai-1)" ]]
node web/tests/smoke.mjs failover
