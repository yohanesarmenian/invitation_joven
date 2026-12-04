#!/usr/bin/env bash
# Local Linux QA host with Docker, systemd-socket-activate, Python 3 and OpenSSL.
# Run as root for production-equivalent output ownership. Uses synthetic data only.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
[[ $(id -u) == 0 ]]
qa=$(mktemp -d)
project=invitation-backup-qa-$(cat /proc/sys/kernel/random/uuid)
server=
listener=
cleanup() {
  if [[ -n $listener ]]; then kill "$listener" 2>/dev/null || true; wait "$listener" 2>/dev/null || true; fi
  if [[ -n $server ]]; then docker rm -fv "$server" >/dev/null; fi
  rm -rf -- "$qa"
}
trap cleanup EXIT
mkdir "$qa/output"
server=$(docker run -d --network none --tmpfs /var/lib/postgresql \
  --label "com.docker.compose.project=$project" --label com.docker.compose.service=postgres \
  --label coolify.type=application --health-cmd 'pg_isready -h 127.0.0.1 -q' --health-interval 1s \
  -e POSTGRES_DB=synthetic_backup -e POSTGRES_USER=postgres -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18)
for ((i=0; i<60; i++)); do
  [[ $(docker inspect --format '{{.State.Health.Status}}' "$server") != healthy ]] || break
  sleep 1
done
psql=(docker exec "$server" psql -X -v ON_ERROR_STOP=1 -U postgres -Atq)
"${psql[@]}" -d synthetic_backup -c "CREATE TABLE rehearsal(value text); INSERT INTO rehearsal VALUES ('synthetic-only')"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=synthetic \
  -keyout "$qa/synthetic.key" -out "$qa/output/recipient.pem" 2>/dev/null
chmod 444 "$qa/output/recipient.pem"
pin=$(openssl x509 -in "$qa/output/recipient.pem" -outform DER | sha256sum)
run=(bash "$here/backup.sh" "$project" "$qa/output" "${pin%% *}")

reject() {
  if "$@" >"$qa/result" 2>&1; then echo 'Expected rejection' >&2; exit 1; fi
  grep -qx "Local backup failed at $expected" "$qa/result" || { cat "$qa/result" >&2; exit 1; }
}
expected=preflight
reject bash "$here/backup.sh" "$project" "$qa/output" "$(printf '%064d' 0)"
exec 9<"$qa/output"
flock -n 9
reject "${run[@]}"
exec 9<&-
expected=source
reject bash "$here/backup.sh" "$project-missing" "$qa/output" "${pin%% *}"
expected=dump-and-encrypt
"${psql[@]}" -d postgres -c 'ALTER DATABASE synthetic_backup RENAME TO synthetic_missing'
reject "${run[@]}"
"${psql[@]}" -d postgres -c 'ALTER DATABASE synthetic_missing RENAME TO synthetic_backup'
[[ -z $(find "$qa/output" -name 'snapshot-*' -print -quit) ]]
for day in {01..07}; do mkdir "$qa/output/snapshot-200001${day}T000000Z"; done

systemd-socket-activate --accept --inetd -l "$qa/request.sock" \
  -E "PATH=$PATH" "${run[@]}" >"$qa/socket-log" 2>&1 &
listener=$!
for ((i=0; i<50; i++)); do [[ ! -S $qa/request.sock ]] || break; sleep .1; done
client=(python3 -IB -c 'import runpy,sys; sys.exit(runpy.run_path(sys.argv[1])["main"](sys.argv[2]))' "$here/request.py" "$qa/request.sock")
"${client[@]}" | grep -E '^Local encrypted backup verified: '
# Simulate interruption after publication but before pruning completed.
mkdir "$qa/output/snapshot-19990101T000000Z"
"${client[@]}" | grep -E '^Existing local backup verified: '
cd "$qa/output"
[[ ! -e snapshot-19990101T000000Z && ! -e snapshot-20000101T000000Z && ! -e .incoming ]]
[[ $(find . -maxdepth 1 -type d -name 'snapshot-*' | wc -l) == 7 ]]
cd "$(find . -name archive.cms -printf '%h')"
[[ $(stat -c %a archive.cms) == 600 && $(stat -c %a .) == 700 ]]
sha256sum --check --status SHA256SUMS
docker exec "$server" createdb -U postgres synthetic_restore
openssl cms -decrypt -binary -inform DER -in archive.cms -inkey "$qa/synthetic.key" |
  docker exec -i "$server" pg_restore --exit-on-error -U postgres -d synthetic_restore
[[ $("${psql[@]}" -d synthetic_restore -c 'SELECT value FROM rehearsal') == synthetic-only ]]
printf x >>archive.cms
if "${client[@]}" >/dev/null 2>&1; then echo 'Corrupt snapshot accepted' >&2; exit 1; fi
echo 'PASS: socket activation, fixed target, failure propagation, single daily publication, retention, checksum and PG18 restore.'
