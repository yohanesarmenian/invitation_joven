#!/usr/bin/env bash
# Host only. Arguments come from the root-owned unit. Never read client input.
set -euo pipefail
umask 077
export LC_ALL=C
stage=preflight
trap 'rc=$?; if (( rc != 0 )); then echo "Local backup failed at $stage"; fi' EXIT
[[ $# == 4 || ( $# == 5 && $5 == --check-source ) ]]
[[ $1 =~ ^[a-z0-9-]+$ && $3 =~ ^[0-9a-f]{64}$ ]]
project=$1
[[ -f $4 && ! -L $4 && $(stat -c '%u:%a' "$4") == 0:400 ]]
mapfile -t identity < "$4"
[[ ${#identity[@]} == 4 ]]
database=${identity[0]}
volume=${identity[1]}
created=${identity[2]}
cluster=${identity[3]}
[[ $database =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ && $volume =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]
[[ $created =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[^[:space:]]+$ && $cluster =~ ^[0-9]{1,20}$ ]]
source_hash=$(printf '%s\n' "$project" "${identity[@]}" | sha256sum)
source_id=${source_hash%% *}
[[ -d $2 && ! -L $2 ]]
cd "$2"
[[ $(stat -c '%u:%a' .) == 0:700 ]]
exec 9<.
flock -n 9
[[ -f recipient.pem && ! -L recipient.pem ]]
[[ $(stat -c '%u:%a' recipient.pem) == 0:444 ]]
if grep -q 'PRIVATE KEY' recipient.pem; then exit 1; fi
fingerprint=$(openssl x509 -in recipient.pem -outform DER 2>/dev/null | sha256sum)
[[ ${fingerprint%% *} == "$3" ]]
openssl x509 -in recipient.pem -checkend 0 -noout >/dev/null 2>&1

stage=source
container=$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=postgres --filter label=coolify.type=application)
[[ $container =~ ^[0-9a-f]{64}$ ]]
[[ $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]]
mount=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{println .Type .Name .RW}}{{end}}{{end}}' "$container")
[[ $mount == "volume $volume true" ]]
[[ $(docker volume inspect --format '{{.CreatedAt}}' "$volume") == "$created" ]]
# Query the pinned database through the local socket. Check that the server's active
# data directory resolves on the pinned mount, including when nested mounts exist.
docker exec -i --user postgres "$container" bash -ceu '
  [[ $POSTGRES_USER == postgres && $POSTGRES_DB == "$1" ]]
  export PGOPTIONS="-c default_transaction_read_only=on -c search_path=pg_catalog"
  row=$(psql -XAtqw -v ON_ERROR_STOP=1 -h /var/run/postgresql -U postgres -d "$1")
  IFS="|" read -r db sys dir <<< "$row"
  [[ $db == "$1" && $sys == "$2" ]]
  [[ $(findmnt -no TARGET -T "$(realpath -e "$dir")") == /var/lib/postgresql ]]
' _ "$database" "$cluster" 2>/dev/null <<'SQL'
SELECT current_database(), system_identifier, current_setting('data_directory')
FROM pg_control_system()
WHERE current_setting('server_version_num')::int / 10000 = 18
  AND to_regclass('public.invitations') IS NOT NULL
  AND to_regclass('public.rsvps') IS NOT NULL
  AND EXISTS (SELECT FROM public._prisma_migrations
              WHERE migration_name = '20261130150000_invitation_music'
                AND finished_at IS NOT NULL AND rolled_back_at IS NULL);
SQL
if [[ ${5:-} == --check-source ]]; then
  echo 'Approved PostgreSQL source verified'
  exit 0
fi

valid_snapshot() (
  [[ -d $1 && ! -L $1 ]] || return 1
  cd "$1" || return 1
  shopt -s dotglob nullglob
  local entries=(*)
  [[ ${#entries[@]} == 3 && -f archive.cms && ! -L archive.cms && -s archive.cms &&
     -f SHA256SUMS && ! -L SHA256SUMS && -f SOURCE_ID && ! -L SOURCE_ID ]] || return 1
  printf '%s\n' "$source_id" | cmp -s - SOURCE_ID || return 1
  # Compare exact bytes, including filename, spacing and final newline.
  sha256sum archive.cms | cmp -s - SHA256SUMS
)

# A repeat trigger cannot rotate good daily copies out of retention.
stamp=$(date -u +%Y%m%dT%H%M%SZ)
shopt -s nullglob
prune() {
  stage=retention
  local old i stamp_check day previous_day=''
  local digest
  local -A seen_digests=()
  local snapshots=(snapshot-*)
  # LC_ALL=C orders the fixed-width UTC names chronologically. Validate every
  # candidate before the first unlink. An anomaly retains all evidence.
  for old in "${snapshots[@]}"; do
    [[ $old =~ ^snapshot-([0-9]{8})T([0-9]{2})([0-9]{2})([0-9]{2})Z$ ]]
    day=${BASH_REMATCH[1]}
    stamp_check=$(date -u -d "$day ${BASH_REMATCH[2]}:${BASH_REMATCH[3]}:${BASH_REMATCH[4]} UTC" +%Y%m%dT%H%M%SZ)
    [[ $old == "snapshot-$stamp_check" && $day != "$previous_day" && ! $old > "snapshot-$stamp" ]]
    valid_snapshot "$old"
    read -r digest _ < "$old/SHA256SUMS"
    [[ ! ${seen_digests[$digest]+present} ]]
    seen_digests[$digest]=1
    previous_day=$day
  done
  for ((i=0; i<${#snapshots[@]}-7; i++)); do
    old=${snapshots[i]}
    [[ -d $old && ! -L $old && $old != "$1" ]]
    rm -f -- "$old/archive.cms" "$old/SHA256SUMS" "$old/SOURCE_ID"
    rmdir -- "$old"
  done
}
today=(snapshot-"${stamp:0:8}"T[0-9][0-9][0-9][0-9][0-9][0-9]Z)
if (( ${#today[@]} )); then
  stage=retention
  [[ ${#today[@]} == 1 ]]
  prune "${today[0]}"
  echo "Existing local backup verified: ${today[0]#snapshot-}"
  exit 0
fi

stage=capacity
# Leave headroom on the VPS disk even if the dump grows unexpectedly.
(( $(df -Pm . | awk 'END {print $4}') >= 512 ))
stage=staging
# A killed job may leave ciphertext here. Only this job uses this directory.
mkdir -p -m 700 .incoming
[[ ! -L .incoming ]]
rm -f -- .incoming/archive.cms .incoming/SHA256SUMS .incoming/SOURCE_ID
snapshot=snapshot-$stamp
[[ ! -e $snapshot ]]
stage=dump-and-encrypt
# Check both exit statuses. Never materialize the plaintext dump or print raw errors.
# Bash's default file-size unit is 1024 bytes. Limit this one ciphertext to 256 MiB.
(
  ulimit -f 262144
  docker exec --user postgres "$container" bash -ceu '
    [[ $POSTGRES_USER == postgres && $POSTGRES_DB == "$1" ]]
    [[ $(pg_dump --version) == "pg_dump (PostgreSQL) 18."* ]]
    export PGOPTIONS="-c default_transaction_read_only=on"
    exec pg_dump --host=/var/run/postgresql --username=postgres --dbname="$1" \
      --no-password --format=custom --lock-wait-timeout=5s
  ' _ "$database" |
    openssl cms -encrypt -stream -binary -aes-256-gcm -outform DER \
      -out .incoming/archive.cms recipient.pem
) 2>/dev/null
stage=verify
(
  cd .incoming
  sha256sum archive.cms > SHA256SUMS
  printf '%s\n' "$source_id" > SOURCE_ID
)
valid_snapshot .incoming
stage=publish
sync -f .incoming
mv -T -- .incoming "$snapshot"
sync -f .

prune "$snapshot"
echo "Local encrypted backup verified: $stamp ($(stat -c %s "$snapshot/archive.cms") bytes)"
