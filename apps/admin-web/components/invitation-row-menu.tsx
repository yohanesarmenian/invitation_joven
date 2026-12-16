"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { archiveInvitation } from "../src/invitations/lifecycle";
import { useHydrated } from "../src/invitations/use-hydrated";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ArchiveInvitationDialog, archiveFailure } from "./invitation-actions";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";

/** A list row's menu: its links, Arsipkan for active rows, sharing, then Hapus for the owner. */
export function InvitationRowMenu({
  invitationId,
  displayName,
  active,
  owner,
  csrfToken,
  publicInvitationOrigin,
  emptiedHref,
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

  return (
    <>
      <InvitationRowSharing
        invitationId={invitationId}
        publicInvitationOrigin={publicInvitationOrigin}
        menuLabel={`Aksi untuk ${displayName}`}
        messages={owner}
        csrfToken={csrf}
        resume={owner}
        after={
          owner && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={!hydrated || pending || signingOut}
                onSelect={() => setDeleting(true)}
              >
                Hapus…
              </DropdownMenuItem>
            </>
          )
        }
      >
        {children}
        {owner && active && (
          <DropdownMenuItem
            disabled={!hydrated || pending || signingOut}
            onSelect={() => setOpen(true)}
          >
            Arsipkan
          </DropdownMenuItem>
        )}
      </InvitationRowSharing>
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
