"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { archiveInvitation } from "../src/invitations/lifecycle";
import { useHydrated } from "../src/invitations/use-hydrated";
import { DeleteAdminRecord } from "./delete-admin-record";
import {
  ArchiveInvitationDialog,
  archiveFailure,
  useRestoreInvitation,
} from "./invitation-actions";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { RowActions } from "./row-actions";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";

/** A list row's menu: its links, Arsipkan or Pulihkan, sharing, then Hapus for the owner. */
export function InvitationRowMenu({
  invitationId,
  displayName,
  active,
  owner,
  csrfToken,
  publicInvitationOrigin,
  emptiedHref,
  detail = false,
  children,
}: {
  invitationId: string;
  displayName: string;
  active: boolean;
  /** Archive and message sharing are OWNER-only. */
  owner: boolean;
  csrfToken: string;
  publicInvitationOrigin?: string;
  /** Set when deleting this row empties the page: the previous page with the same filters. */
  emptiedHref?: string;
  /** The detail header: no sharing items (the Bagikan card has them), and a restore clears the URL flags. */
  detail?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [csrf, setCsrf] = useState(csrfToken);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [restore, restoring] = useRestoreInvitation(
    invitationId,
    csrf,
    setCsrf,
    detail ? `/invitations/${invitationId}` : undefined,
  );
  const busy = !hydrated || pending || restoring || signingOut;

  async function confirm() {
    if (pendingRef.current || isSignoutPending()) return;
    pendingRef.current = true;
    setPending(true);
    const result = await archiveInvitation(invitationId, csrf);
    pendingRef.current = false;
    setPending(false);
    setOpen(false);
    if (result.kind === "archived") {
      toast.success("Undangan diarsipkan.");
      router.refresh();
    } else if (result.kind === "session-ended") sessionEnded();
    else if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      toast.warning(result.message);
    } else toast.warning(archiveFailure(result));
  }

  const remove = owner && (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        disabled={busy}
        onSelect={() => setDeleting(true)}
      >
        Hapus…
      </DropdownMenuItem>
    </>
  );
  const items = (
    <>
      {children}
      {owner && active && (
        <DropdownMenuItem disabled={busy} onSelect={() => setOpen(true)}>
          Arsipkan
        </DropdownMenuItem>
      )}
      {owner && !active && (
        <DropdownMenuItem disabled={busy} onSelect={() => void restore()}>
          Pulihkan
        </DropdownMenuItem>
      )}
    </>
  );

  return (
    <>
      {detail ? (
        <RowActions label={`Aksi untuk ${displayName}`}>
          {items}
          {remove}
        </RowActions>
      ) : (
        <InvitationRowSharing
          invitationId={invitationId}
          publicInvitationOrigin={publicInvitationOrigin}
          menuLabel={`Aksi untuk ${displayName}`}
          messages={owner}
          csrfToken={csrf}
          resume={owner}
          after={remove}
        >
          {items}
        </InvitationRowSharing>
      )}
      {open && (
        <ArchiveInvitationDialog
          fade
          onCancel={() => setOpen(false)}
          onConfirm={() => void confirm()}
          pending={pending}
        />
      )}
      {owner && (
        <DeleteAdminRecord
          kind="invitation"
          id={invitationId}
          name={displayName}
          csrfToken={csrf}
          open={deleting}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            toast.success("Undangan dihapus.");
            if (emptiedHref) router.replace(emptiedHref);
            else router.refresh();
          }}
        />
      )}
    </>
  );
}
