#!/bin/sh
# Tests the settings-writing part of install.sh (SI_ONLY_WRITE_ENV=1) in a temp
# directory. No Docker, no network. Run: sh tests/install/test_install_env.sh
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fails=0
ok() { printf 'ok   %s\n' "$1"; }
bad() { printf 'FAIL %s\n' "$1"; fails=$((fails + 1)); }
check() { # check "name" command...
  _name=$1
  shift
  if "$@"; then ok "$_name"; else bad "$_name"; fi
}
value() { sed -n "s/^$2=//p" "$1" | tail -n 1; }
mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }

D="$TMP/si"
mkdir -p "$D/backend" "$D/frontend"
cp "$ROOT/.env.example" "$D/.env.example"
cp "$ROOT/backend/.env.example" "$D/backend/.env.example"
cp "$ROOT/frontend/.env.example" "$D/frontend/.env.example"

run() {
  SI_ONLY_WRITE_ENV=1 SI_DIR="$D" SI_URL="http://203.0.113.7" SI_PORT=8080 "$@" sh "$ROOT/install.sh" </dev/null >/dev/null
}

run env
R="$D/.env"
B="$D/backend/.env.production"
F="$D/frontend/.env.production"

check "files exist" test -f "$R" -a -f "$B" -a -f "$F"
# Comments in the example files may mention the old defaults; values must not.
check "no dev-secret-key value in generated files" sh -c "! grep -v '^#' '$R' '$B' '$F' | grep -q 'dev-secret-key'"
check "no simple_password value in generated files" sh -c "! grep -v '^#' '$R' '$B' '$F' | grep -q 'simple_password'"
check "SECRET_KEY is 48 chars" test "$(printf %s "$(value "$B" SECRET_KEY)" | wc -c | tr -d ' ')" = 48
check "SECRET_KEY same in .env and backend" test "$(value "$R" SECRET_KEY)" = "$(value "$B" SECRET_KEY)"
check "DB password is 32 chars" test "$(printf %s "$(value "$R" POSTGRES_PASSWORD)" | wc -c | tr -d ' ')" = 32
check "DATABASE_URL carries the DB password" sh -c "grep -q \"$(value "$R" POSTGRES_PASSWORD)@db:5432\" '$B'"
check "DEBUG=false" test "$(value "$B" DEBUG)" = false
check "DEPLOYMENT_MODE=single_tenant" test "$(value "$B" DEPLOYMENT_MODE)" = single_tenant
check "PostHog keys empty" test -z "$(value "$B" POSTHOG_PROJECT_API_KEY)$(value "$F" VITE_POSTHOG_PROJECT_TOKEN)"
check "public URLs set" test "$(value "$B" PUBLIC_APP_BASE_URL)" = "http://203.0.113.7:8080"
check "API URL in frontend build file" test "$(value "$F" VITE_API_BASE_URL)" = "http://203.0.113.7:8000/api"
check "CORS allows the web address" test "$(value "$B" CORS_ORIGINS)" = "http://203.0.113.7:8080"
check "Postgres bound to 127.0.0.1" sh -c "value() { sed -n \"s/^\$2=//p\" \"\$1\"; }; value '$R' DB_HOST_PORT | grep -q '^127\\.0\\.0\\.1:'"
check ".env chmod 600" test "$(mode "$R")" = 600
check "backend .env.production chmod 600" test "$(mode "$B")" = 600
check "frontend .env.production chmod 600" test "$(mode "$F")" = 600

# Re-run keeps everything, even when asked for other answers.
cp "$R" "$TMP/r1"; cp "$B" "$TMP/b1"; cp "$F" "$TMP/f1"
run env SI_URL=http://198.51.100.9 SI_PORT=9090
check "re-run keeps .env" cmp -s "$R" "$TMP/r1"
check "re-run keeps backend env" cmp -s "$B" "$TMP/b1"
check "re-run keeps frontend env" cmp -s "$F" "$TMP/f1"

# Two installs get different secrets.
D2="$TMP/si2"
mkdir -p "$D2/backend" "$D2/frontend"
cp "$D/.env.example" "$D2/.env.example"
cp "$D/backend/.env.example" "$D2/backend/.env.example"
cp "$D/frontend/.env.example" "$D2/frontend/.env.example"
SI_ONLY_WRITE_ENV=1 SI_DIR="$D2" SI_URL="http://203.0.113.7" SI_PORT=80 sh "$ROOT/install.sh" </dev/null >/dev/null
check "secrets differ between installs" test "$(value "$B" SECRET_KEY)" != "$(value "$D2/backend/.env.production" SECRET_KEY)"
check "port 80 adds no port to the URL" test "$(value "$D2/backend/.env.production" PUBLIC_APP_BASE_URL)" = "http://203.0.113.7"

# Bad port is refused.
D3="$TMP/si3"
mkdir -p "$D3/backend" "$D3/frontend"
cp "$D/.env.example" "$D3/.env.example"
cp "$D/backend/.env.example" "$D3/backend/.env.example"
cp "$D/frontend/.env.example" "$D3/frontend/.env.example"
check "non-numeric port is refused" sh -c "! SI_ONLY_WRITE_ENV=1 SI_DIR='$D3' SI_URL=http://x SI_PORT=abc sh '$ROOT/install.sh' </dev/null >/dev/null 2>&1"

# An https address needs SI_API_URL: nothing serves TLS on the API port.
D4="$TMP/si4"
mkdir -p "$D4/backend" "$D4/frontend"
cp "$D/.env.example" "$D4/.env.example"
cp "$D/backend/.env.example" "$D4/backend/.env.example"
cp "$D/frontend/.env.example" "$D4/frontend/.env.example"
check "https without SI_API_URL is refused" sh -c "! SI_ONLY_WRITE_ENV=1 SI_DIR='$D4' SI_URL=https://bill.example.com SI_PORT=80 sh '$ROOT/install.sh' </dev/null >/dev/null 2>&1"
check "the refusal names SI_API_URL" sh -c "SI_ONLY_WRITE_ENV=1 SI_DIR='$D4' SI_URL=https://bill.example.com SI_PORT=80 sh '$ROOT/install.sh' </dev/null 2>&1 | grep -q 'SI_API_URL'"
check "nothing written after the refusal" test ! -f "$D4/backend/.env.production"
SI_ONLY_WRITE_ENV=1 SI_DIR="$D4" SI_URL=https://bill.example.com SI_API_URL=https://bill.example.com SI_PORT=80 sh "$ROOT/install.sh" </dev/null >/dev/null
check "https with SI_API_URL: API on the same site" test "$(value "$D4/frontend/.env.production" VITE_API_BASE_URL)" = "https://bill.example.com/api"
check "https with SI_API_URL: public API URL" test "$(value "$D4/backend/.env.production" PUBLIC_API_BASE_URL)" = "https://bill.example.com"

if [ "$fails" -ne 0 ]; then
  printf '%s check(s) failed\n' "$fails"
  exit 1
fi
printf 'all checks passed\n'
