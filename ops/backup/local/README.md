# VPS-local invitation backup

Install this as an independent **Docker Compose Empty** Coolify Service on the existing destination VPS. Coolify supplies the schedule and execution history. A socket-activated host service runs one fixed operation with the host's Docker access. Its connection protocol takes no arguments and returns a short receipt. The trigger container has no network, database login, Docker socket, data volume, backup directory or recovery key.

## One-time OWNER-approved installation

1. Take the files in this directory from the reviewed revision. On the VPS, verify the existing application identity in the unit and the SHA-256 fingerprint of the previously approved PR94 public recipient certificate. Check that the proposed host paths, unit names and group ID 49521 are unused. The installer must have local administrative authority. Run the following in the reviewed directory **only for a new installation**. Set `public_cert` privately to the existing public PEM file.

   ```sh
   set -eu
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
   install -m 0500 backup.sh /opt/invitation-local-backup/backup.sh
   install -m 0444 request.py /opt/invitation-local-backup/client/request.py
   install -d -m 0700 /var/backups/invitation-scheduled
   install -m 0444 "$public_cert" /var/backups/invitation-scheduled/recipient.pem
   install -m 0644 invitation-local-backup.socket invitation-local-backup@.service /etc/systemd/system/
   systemd-analyze verify /etc/systemd/system/invitation-local-backup{.socket,@.service}
   systemctl daemon-reload
   systemctl enable --now invitation-local-backup.socket
   ```

   Use Bash for this block. The socket activation step starts a listener. A connection to the socket starts a backup. If setup was interrupted, inspect existing objects before resuming.

2. Create a **new** Coolify Service using this directory's [compose.yaml](compose.yaml). Keep both mounts as read-only external **host directories**, preserve the numeric user/group and `network_mode: none`, and deploy only this new Service. Inspect its running mounts and compare the SHA-256 of `/opt/backup-client/request.py` with the approved file. The host runs the explicitly installed script. A Git merge does not update it. For an update, disable the task, wait for active work to finish, install the reviewed files, compare hashes and re-enable.
3. In that Service's **Scheduled Tasks**, select container `backup-trigger`. Use `python -IB /opt/backup-client/request.py`, cron `0 2 * * *` in the destination server's verified Asia/Jakarta timezone, timeout 900 seconds. Once authorized, execute once, verify the completed receipt and ciphertext checksum on the VPS, then observe the next scheduled execution in dashboard history. Saving a task alone does not demonstrate execution.
4. Check the UTC date in history daily. The job retains seven successful UTC dates. It verifies an existing same-day copy on repeat requests. Host disk headroom must be at least 512 MiB and ciphertext size is capped at 256 MiB. Local disk loss can destroy these copies. The OWNER selected dashboard-only observation. Skipped jobs need manual observation. Keep the recovery private key off the VPS and use an isolated restore to establish recoverability.

To stop, disable the Coolify task, stop the socket and let an active job finish. Preserve the backup directory. The production Application, its networks, its database volume, release adapter and rollback process are independent of this resource.

## Synthetic rehearsal

Run `bash rehearse.sh` as root on a local disposable QA host with Docker, PostgreSQL 18 image, Bash, Python 3, OpenSSL and `systemd-socket-activate`. It creates a random labeled, network-isolated PostgreSQL container and a temporary socket, certificate and private key. It exercises the actual host worker and receipt client, verifies an isolated restore, then removes the QA container and temporary files.
