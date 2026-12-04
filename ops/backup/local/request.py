"""Coolify scheduled command: python -IB /opt/backup-client/request.py"""

import re
import socket
import sys


def main(socket_path="/run/invitation-backup/request.sock"):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(870)
        client.connect(socket_path)
        # Connection alone starts the fixed host operation. Read one bounded receipt.
        with client.makefile("rb") as reply:
            line = reply.readline(160)
    if re.fullmatch(
        rb"(Local encrypted backup verified: \d{8}T\d{6}Z \(\d+ bytes\)"
        rb"|Existing local backup verified: \d{8}T\d{6}Z)\n",
        line,
    ):
        print(line.decode("ascii").rstrip())
        return 0
    if re.fullmatch(rb"Local backup failed at [a-z-]{1,24}\n", line):
        print(line.decode("ascii").rstrip(), file=sys.stderr)
    else:
        print("No valid completion receipt from the backup host", file=sys.stderr)
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except OSError:
        sys.exit("Backup host unavailable or timed out")
