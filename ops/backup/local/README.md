# VPS-local invitation backup

Install this as an independent **Docker Compose Empty** Coolify Service on the existing destination VPS. Coolify supplies the schedule and execution history. A socket-activated host service runs one fixed operation with the host's Docker access. Its connection protocol takes no arguments and returns a short receipt. The trigger container has no network, database login, Docker socket, data volume, backup directory or recovery key.

## One-time OWNER-approved installation

1. Take the files in this directory from the reviewed revision. On the VPS, verify the existing application identity in the unit and the SHA-256 fingerprint of the previously approved PR94 public recipient certificate. Check that the proposed host paths, unit names and group ID 49521 are unused. The installer must have local administrative authority. Run the following in the reviewed directory **only for a new installation**. Set `public_cert` privately to the existing public PEM file.

   Pin the existing source during installation. Privately compare the exact database name in the approved resource settings and the existing Docker volume name in the protected deployment record with the live PostgreSQL container. Inspect the **named volume mounted read-write at `/var/lib/postgresql`**, not the logical Compose key. Record the volume's exact `docker volume inspect --format '{{.CreatedAt}}'` value and the PostgreSQL cluster identifier from `SELECT current_database(), system_identifier FROM pg_control_system()` on that database. Resolve any discrepancy before installation. Set the four `approved_*` shell variables below from that reviewed record. The worker never learns replacement pins from the running container.

   ```bash
   set -euo pipefail
   : "${approved_db:?}" "${approved_volume:?}" "${approved_volume_created:?}" "${approved_system_id:?}"
   expected=fd3b08f5c171d6f1a461587d8cb75d1748182ed1fd05cdee2ce923c27d654e13
   test -f "${public_cert:?set public_cert to the reviewed public certificate}"
   ! grep -q 'PRIVATE KEY' "$public_cert" || exit 1
   public_der_hash=$(openssl x509 -in "$public_cert" -outform DER | sha256sum)
   test "${public_der_hash%% *}" = "$expected"
   for path in /opt/invitation-local-backup /var/backups/invitation-scheduled \
     /run/invitation-backup /etc/systemd/system/invitation-local-backup.socket \
     /etc/systemd/system/invitation-local-backup@.service; do
     test ! -e "$path" && test ! -L "$path" || exit 1
   done
   if getent group 49521 >/dev/null || getent group invitation-backup-trigger >/dev/null; then exit 1; fi
   groupadd --system --gid 49521 invitation-backup-trigger
   install -d -m 0755 /opt/invitation-local-backup/client
   (umask 077; printf '%s\n' "$approved_db" "$approved_volume" "$approved_volume_created" "$approved_system_id" > /opt/invitation-local-backup/source.identity)
   chmod 0400 /opt/invitation-local-backup/source.identity
   install -m 0500 backup.sh /opt/invitation-local-backup/backup.sh
   install -m 0444 request.py /opt/invitation-local-backup/client/request.py
   install -d -m 0700 /var/backups/invitation-scheduled
   install -m 0444 "$public_cert" /var/backups/invitation-scheduled/recipient.pem
   /bin/bash /opt/invitation-local-backup/backup.sh i1ny5d0qigqbvbybbabmzo7l \
     /var/backups/invitation-scheduled "$expected" /opt/invitation-local-backup/source.identity --check-source
   install -m 0644 invitation-local-backup.socket invitation-local-backup@.service /etc/systemd/system/
   systemd-analyze verify /etc/systemd/system/invitation-local-backup{.socket,@.service}
   systemctl daemon-reload
   systemctl enable --now invitation-local-backup.socket
   ```

   The source check must pass before enabling the socket. It verifies the certificate, volume, active data directory, database, cluster and application schema without creating an archive. A connection to the installed socket starts a backup. If setup was interrupted, inspect existing objects before resuming.

2. Create a **new** Coolify Service using this directory's [compose.yaml](compose.yaml). Keep both mounts as read-only external **host directories**, preserve the numeric user/group and `network_mode: none`, and deploy only this new Service. Inspect its running mounts and compare the SHA-256 of `/opt/backup-client/request.py` with the approved file. The host runs the explicitly installed script. A Git merge does not update it. For an update, disable the task, wait for active work to finish, install the reviewed files, compare hashes and re-enable.
3. In that Service's **Scheduled Tasks**, select container `backup-trigger` and use `python -IB /opt/backup-client/request.py` with timeout 900 seconds. **On-server timezone and execution are pending.** Verify the destination's effective Coolify scheduler timezone and next run. For 02:00 WIB, use `0 2 * * *` in Asia/Jakarta or `0 19 * * *` in UTC. For example, 02:00 WIB on 5 December produces a 4 December 19:00 UTC receipt. Verify the installed UID/GID and root:49521 socket mode 0660. Once authorized, execute once, check the ciphertext and source receipt, then observe the next scheduled run in dashboard history and restore a copy into isolated PostgreSQL 18. Record these as separate acceptance checks.
4. Every run checks the configured source, including same-day reuse. Before pruning, it checks the whole snapshot set for distinct valid UTC dates, nonempty regular archives, distinct matching ciphertext digests, exact checksum manifests and matching source identifiers. Seven newer verified dates must survive each deletion. A corrupt, empty, duplicate or legacy snapshot without a source receipt blocks pruning. Preserve the files and reconcile privately before retrying. Never manufacture a missing receipt or repin a replacement database to clear a failure. A checksum alone does not establish decryption or restore. Host disk headroom must be at least 512 MiB and ciphertext size is capped at 256 MiB. The OWNER selected dashboard-only observation. Skipped jobs need manual observation, and VPS loss can destroy these copies. Keep the private decryption key off the VPS.

To stop, disable the Coolify task, stop the socket and let an active job finish. Preserve the backup directory. The production Application, its networks, its database volume, release adapter and rollback process are independent of this resource.

## Synthetic rehearsal

Run `bash rehearse.sh` as root on a local disposable Linux QA host with Docker Compose, PostgreSQL 18, Bash, OpenSSL and `systemd-socket-activate`. The rehearsal starts the real trigger Service with its published image and user. Only the two bind sources point at QA directories. The host and Docker daemon must see the same Linux socket inode. If their paths differ, set `QA_SHARED_ROOT` and `QA_DAEMON_SHARED_ROOT` to the respective paths of one shared directory. The worker uses a temporary socket, named QA data volume, synthetic schema and test key. Cleanup removes the test containers, QA volume and temporary files.
