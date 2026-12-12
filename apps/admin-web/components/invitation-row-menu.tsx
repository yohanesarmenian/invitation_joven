"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { archiveInvitation } from "../src/invitations/lifecycle";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ArchiveInvitationDialog, archiveFailure } from "./invitation-actions";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { DropdownMenuItem } from "./ui/dropdown-menu";

/** A list row's menu: its links, Arsipkan for active rows, then sharing. */
export function InvitationRowMenu({
  invitationId,
  displayName,
  active,
  owner,
  csrfToken,
  publicInvitationOrigin,
  children,
}: {
  invitationId: string;
  displayName: string;
  active: boolean;
  /** Archive and message sharing are OWNER-only. */
  owner: boolean;
  csrfToken: string;
  publicInvitationOrigin?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [csrf, setCsrf] = useState(csrfToken);
  const [open, setOpen] = useState(false);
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
    } else if (result.kind === "session-ended")
      window.location.replace(SESSION_ENDED_PATH);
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
          onCancel={() => setOpen(false)}
          onConfirm={() => void confirm()}
          pending={pending}
        />
      )}
    </>
  );
}
