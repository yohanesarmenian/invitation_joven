#!/usr/bin/env bash
# Host only. Arguments come from the root-owned unit. Never read client input.
set -euo pipefail
umask 077
export LC_ALL=C
stage=preflight
trap 'rc=$?; if (( rc != 0 )); then echo "Local backup failed at $stage"; fi' EXIT
[[ $# == 3 && $1 =~ ^[a-z0-9-]+$ && $3 =~ ^[0-9a-f]{64}$ ]]
project=$1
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

# A repeat trigger cannot rotate good daily copies out of retention.
stamp=$(date -u +%Y%m%dT%H%M%SZ)
shopt -s nullglob
prune() {
  stage=retention
  local old i
  local snapshots=(snapshot-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z)
  for ((i=0; i<${#snapshots[@]}-7; i++)); do
    old=${snapshots[i]}
    [[ -d $old && ! -L $old && $old != "$1" ]]
    rm -f -- "$old/archive.cms" "$old/SHA256SUMS"
    rmdir -- "$old"
  done
}
today=(snapshot-"${stamp:0:8}"T[0-9][0-9][0-9][0-9][0-9][0-9]Z)
if (( ${#today[@]} )); then
  [[ ${#today[@]} == 1 && ! -L ${today[0]} ]]
  (cd "${today[0]}" && sha256sum --check --status SHA256SUMS)
  prune "${today[0]}"
  echo "Existing local backup verified: ${today[0]#snapshot-}"
  exit 0
fi

stage=source
container=$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=postgres --filter label=coolify.type=application)
[[ $container =~ ^[0-9a-f]{64}$ ]]
[[ $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]]

# Leave headroom on the VPS disk even if the dump grows unexpectedly.
(( $(df -Pm . | awk 'END {print $4}') >= 512 ))
stage=staging
# A killed job may leave ciphertext here. Only this job uses this directory.
mkdir -p -m 700 .incoming
[[ ! -L .incoming ]]
rm -f -- .incoming/archive.cms .incoming/SHA256SUMS
snapshot=snapshot-$stamp
[[ ! -e $snapshot ]]
stage=dump-and-encrypt
# Check both exit statuses. Never materialize the plaintext dump or print raw errors.
# Bash's default file-size unit is 1024 bytes. Limit this one ciphertext to 256 MiB.
(
  ulimit -f 262144
  docker exec --user postgres "$container" bash -ceu '
    [[ $POSTGRES_USER == postgres && $POSTGRES_DB =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]
    [[ $(pg_dump --version) == "pg_dump (PostgreSQL) 18."* ]]
    export PGOPTIONS="-c default_transaction_read_only=on"
    exec pg_dump --host=/var/run/postgresql --username=postgres --dbname="$POSTGRES_DB" \
      --no-password --format=custom --lock-wait-timeout=5s
  ' |
    openssl cms -encrypt -stream -binary -aes-256-gcm -outform DER \
      -out .incoming/archive.cms recipient.pem
) 2>/dev/null
stage=verify
(
  cd .incoming
  test -s archive.cms
  sha256sum archive.cms > SHA256SUMS
  sha256sum --check --status SHA256SUMS
)
stage=publish
sync -f .incoming
mv -T -- .incoming "$snapshot"
sync -f .

prune "$snapshot"
echo "Local encrypted backup verified: $stamp ($(stat -c %s "$snapshot/archive.cms") bytes)"
