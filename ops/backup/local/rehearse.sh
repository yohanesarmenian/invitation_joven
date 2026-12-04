#!/usr/bin/env bash
# Local Linux QA host with Docker, systemd-socket-activate, Python 3 and OpenSSL.
# Run as root for production-equivalent output ownership. Uses synthetic data only.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
[[ $(id -u) == 0 ]]
# Bind sources must be visible to both the QA host and the local Docker daemon.
qa=$(mktemp -d "${QA_SHARED_ROOT:-/tmp}/inv-backup-qa.XXXXXXXX")
daemon_qa=${QA_DAEMON_SHARED_ROOT:-${qa%/*}}/${qa##*/}
project=invitation-backup-qa-$(cat /proc/sys/kernel/random/uuid)
server=
listener=
volume=$project-data
trigger=(docker compose -p "$project-trigger" -f "$here/compose.yaml" -f "$qa/override.yaml")
cleanup() {
  if [[ -f $qa/override.yaml ]]; then "${trigger[@]}" down >/dev/null; fi
  if [[ -n $listener ]]; then kill "$listener" 2>/dev/null || true; wait "$listener" 2>/dev/null || true; fi
  if [[ -n $server ]]; then docker rm -fv "$server" >/dev/null; fi
  docker volume rm "$volume" >/dev/null
  rm -rf -- "$qa"
}
trap cleanup EXIT
mkdir "$qa/output"
docker volume create "$volume" >/dev/null
server=$(docker run -d --network none -v "$volume:/var/lib/postgresql" \
  --label "com.docker.compose.project=$project" --label com.docker.compose.service=postgres \
  --label coolify.type=application --health-cmd 'pg_isready -h 127.0.0.1 -q' --health-interval 1s \
  -e POSTGRES_DB=synthetic_backup -e POSTGRES_USER=postgres -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18)
for ((i=0; i<60; i++)); do
  [[ $(docker inspect --format '{{.State.Health.Status}}' "$server") != healthy ]] || break
  sleep 1
done
psql=(docker exec "$server" psql -X -v ON_ERROR_STOP=1 -U postgres -Atq)
"${psql[@]}" -d synthetic_backup -c "CREATE TABLE rehearsal(value text); INSERT INTO rehearsal VALUES ('synthetic-only')"
"${psql[@]}" -d synthetic_backup -c "CREATE TABLE invitations(id int); CREATE TABLE rsvps(id int);
  CREATE TABLE _prisma_migrations(migration_name text, finished_at timestamptz, rolled_back_at timestamptz);
  INSERT INTO _prisma_migrations VALUES ('20261130150000_invitation_music', now(), NULL)"
born=$(docker volume inspect --format '{{.CreatedAt}}' "$volume")
cluster=$("${psql[@]}" -d synthetic_backup -c 'SELECT system_identifier FROM pg_control_system()')
pins=$qa/source.identity
set_pins() {
  printf '%s\n' "$@" >"$pins"
  chmod 400 "$pins"
}
correct_pins() { set_pins synthetic_backup "$volume" "$born" "$cluster"; }
correct_pins
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=synthetic \
  -keyout "$qa/synthetic.key" -out "$qa/output/recipient.pem" 2>/dev/null
chmod 444 "$qa/output/recipient.pem"
pin=$(openssl x509 -in "$qa/output/recipient.pem" -outform DER | sha256sum)
run=(bash "$here/backup.sh" "$project" "$qa/output" "${pin%% *}" "$pins")
"${run[@]}" --check-source | grep -qx 'Approved PostgreSQL source verified'
[[ $(find "$qa/output" -mindepth 1 -maxdepth 1 -printf '%f') == recipient.pem ]]

reject() {
  if "$@" >"$qa/result" 2>&1; then echo 'Expected rejection' >&2; exit 1; fi
  grep -qx "Local backup failed at $expected" "$qa/result" || { cat "$qa/result" >&2; exit 1; }
}
expected=preflight
reject bash "$here/backup.sh" "$project" "$qa/output" "$(printf '%064d' 0)" "$pins"
exec 9<"$qa/output"
flock -n 9
reject "${run[@]}"
exec 9<&-
expected=source
reject bash "$here/backup.sh" "$project-missing" "$qa/output" "${pin%% *}" "$pins"
"${psql[@]}" -d postgres -c 'ALTER DATABASE synthetic_backup RENAME TO synthetic_missing'
reject "${run[@]}"
"${psql[@]}" -d postgres -c 'ALTER DATABASE synthetic_missing RENAME TO synthetic_backup'
[[ -z $(find "$qa/output" -name 'snapshot-*' -print -quit) ]]
mkdir -m 0755 "$qa/ipc" "$qa/client"
install -m 0444 "$here/request.py" "$qa/client/request.py"
cat >"$qa/override.yaml" <<EOF
services:
  backup-trigger:
    volumes:
      - "$daemon_qa/ipc:/run/invitation-backup:ro"
      - "$daemon_qa/client:/opt/backup-client:ro"
EOF
systemd-socket-activate --accept --inetd -l "$qa/ipc/request.sock" \
  -E "PATH=$PATH" "${run[@]}" >"$qa/socket-log" 2>&1 &
listener=$!
for ((i=0; i<50; i++)); do [[ ! -S $qa/ipc/request.sock ]] || break; sleep .1; done
chown 0:49521 "$qa/ipc/request.sock"
chmod 0660 "$qa/ipc/request.sock"
"${trigger[@]}" up -d
exec_trigger=("${trigger[@]}" exec -T backup-trigger)
"${exec_trigger[@]}" python -IB -c 'import os; s=os.stat("/run/invitation-backup/request.sock"); assert (os.getuid(),os.getgid(),s.st_uid,s.st_gid,s.st_mode & 0o777)==(65534,49521,0,49521,0o660)'
"${trigger[@]}" exec -T -u 65534:49522 backup-trigger python -IB -c '
import socket
with socket.socket(socket.AF_UNIX) as client:
    try:
        client.connect("/run/invitation-backup/request.sock")
    except PermissionError:
        pass
    else:
        raise SystemExit("unexpected socket access for unrelated GID")
'
client=("${exec_trigger[@]}" python -IB /opt/backup-client/request.py)
"${client[@]}" | grep -E '^Local encrypted backup verified: '
cd "$qa/output"
today=(snapshot-*)
[[ ${#today[@]} == 1 && ! -e .incoming ]]
# Identity must still match before a same-day receipt or any retention operation.
for field in db volume creation cluster; do
  case $field in
    db) set_pins postgres "$volume" "$born" "$cluster" ;;
    volume) set_pins synthetic_backup wrong-volume "$born" "$cluster" ;;
    creation) set_pins synthetic_backup "$volume" 2000-01-01T00:00:00Z "$cluster" ;;
    cluster) set_pins synthetic_backup "$volume" "$born" 1000000000000000001 ;;
  esac
  reject "${client[@]}"
done
correct_pins
chmod 644 "$pins"
expected=preflight
reject "${client[@]}"
chmod 400 "$pins"
expected=source
"${psql[@]}" -d synthetic_backup -c 'ALTER TABLE rsvps RENAME TO hidden_rsvps'
reject "${client[@]}"
"${psql[@]}" -d synthetic_backup -c 'ALTER TABLE hidden_rsvps RENAME TO rsvps'
"${psql[@]}" -d synthetic_backup -c 'UPDATE _prisma_migrations SET rolled_back_at=now()'
reject "${client[@]}"
"${psql[@]}" -d synthetic_backup -c 'UPDATE _prisma_migrations SET rolled_back_at=NULL'

# Start with six newer valid dates including today, and one older known-good.
old=snapshot-20000101T000000Z
seed_archive() (
  cd "$1"
  docker exec "$server" pg_dump -Fc -U postgres -d synthetic_backup |
    openssl cms -encrypt -stream -binary -aes-256-gcm -outform DER \
      -out archive.cms "$qa/output/recipient.pem"
  sha256sum archive.cms > SHA256SUMS
  cp "../${today[0]}/SOURCE_ID" SOURCE_ID
)
for day in {01..06}; do
  slot=snapshot-200001${day}T000000Z
  mkdir "$slot"
  seed_archive "$slot"
done
bad=snapshot-20000107T000000Z
mkdir "$bad"
expected=retention
reject "${client[@]}"
[[ -s $old/archive.cms ]]
seed_archive "$bad"
printf x >>"$bad/archive.cms"
reject "${client[@]}"
[[ -s $old/archive.cms ]]
: >"$bad/archive.cms"
(cd "$bad" && sha256sum archive.cms > SHA256SUMS)
reject "${client[@]}"
seed_archive "$bad"
# A conventional checksum check accepts this alias. The production manifest is exact.
(cd "$bad" && sha256sum ./archive.cms > SHA256SUMS && sha256sum --check --status SHA256SUMS)
reject "${client[@]}"
cp -a "${today[0]}/." "$bad/"
reject "${client[@]}"  # Same ciphertext filed under two UTC dates.
seed_archive "$bad"
printf '%064d\n' 0 >"$bad/SOURCE_ID"
reject "${client[@]}"
cp "${today[0]}/SOURCE_ID" "$bad/SOURCE_ID"
mv "$bad" snapshot-20000106T010000Z
reject "${client[@]}"
(cd "$old" && sha256sum --check --status SHA256SUMS)
mv snapshot-20000106T010000Z "$bad"
"${client[@]}" | grep -E '^Existing local backup verified: '
[[ ! -e $old && $(find . -maxdepth 1 -type d -name 'snapshot-*' | wc -l) == 7 ]]
for sn in snapshot-*; do (cd "$sn" && sha256sum --check --status SHA256SUMS); done
cd "${today[0]}"
[[ $(stat -c %a archive.cms) == 600 && $(stat -c %a .) == 700 ]]
sha256sum --check --status SHA256SUMS
docker exec "$server" createdb -U postgres synthetic_restore
openssl cms -decrypt -binary -inform DER -in archive.cms -inkey "$qa/synthetic.key" |
  docker exec -i "$server" pg_restore --exit-on-error -U postgres -d synthetic_restore
[[ $("${psql[@]}" -d synthetic_restore -c 'SELECT value FROM rehearsal') == synthetic-only ]]
printf x >>archive.cms
if "${client[@]}" >/dev/null 2>&1; then echo 'Corrupt snapshot accepted' >&2; exit 1; fi
echo 'PASS: nonroot trigger -> protected socket -> pinned PG18 dump -> encrypted archive -> isolated restore.'
echo 'PASS: wrong GID, DB/volume/creation/cluster/schema drift, same-day reuse, empty/corrupt/noncanonical/duplicate retention and seven valid newer dates.'
