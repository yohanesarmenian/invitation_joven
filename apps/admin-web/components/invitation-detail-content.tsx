import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  getEvents,
  getInvitationDetail,
} from "../src/invitations/server-invitations";
import type { GeneralDeadline } from "../src/invitations/deadline-help";
import { InvitationReadError } from "./invitation-list";
import { InvitationDetail } from "./invitation-detail";
import { InvitationRowMenu } from "./invitation-row-menu";
import { PageHeader } from "./page-header";
import {
  GuestRsvpOffBadge,
  InvitationStatusBadge,
  RsvpStatusBadge,
} from "./status-badge";
import { withListReturn } from "../lib/list-return";
import { PageError } from "./page-error";
import { Button } from "./ui/button";
import { DropdownMenuItem } from "./ui/dropdown-menu";

type DetailProps = {
  csrfToken: string;
  owner: boolean;
  /** Admin undangan who also sends: their assigned invitation can be sent from the detail. */
  sender?: boolean;
  id: string;
  /** The list this detail was opened from, kept on links that stay on this invitation. */
  back?: string;
  read?: Promise<
    [
      Awaited<ReturnType<typeof getInvitationDetail>>,
      Awaited<ReturnType<typeof getEvents>>,
    ]
  >;
  /** OWNER only: the general deadline an invitation without its own deadline follows. */
  generalDeadline?: Promise<GeneralDeadline>;
};

export async function DetailContent(props: DetailProps) {
  const { title, description, actions, body } = await detailBody(props);
  // The header actions line up with the detail column, not the full page width.
  return (
    <div className="max-w-[980px]">
      <PageHeader title={title} description={description} actions={actions} />
      {body}
    </div>
  );
}

/** The H1 is the invitation name once loaded; read states keep the generic title. */
async function detailBody({
  csrfToken,
  owner,
  sender,
  id,
  back,
  read = Promise.all([getInvitationDetail(id), getEvents()]),
  generalDeadline,
}: DetailProps): Promise<{
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  body: ReactNode;
}> {
  const title = "Detail Undangan";
  const [result, eventResult] = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (eventResult.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return {
      title,
      body: (
        <PageError
          title="Undangan tidak ditemukan"
          link={{
            // Only the invitation list matches this label; other origins keep the plain list.
            href:
              back?.split("?")[0] === "/invitations" ? back : "/invitations",
            label: "Kembali ke daftar undangan",
          }}
        >
          Undangan ini mungkin sudah dihapus atau tautannya salah.
        </PageError>
      ),
    };
  if (result.kind !== "ready")
    return {
      title,
      body: (
        <InvitationReadError
          forbidden={result.kind === "forbidden"}
          href={withListReturn(`/invitations/${id}`, back)}
        />
      ),
    };
  if (eventResult.kind !== "ready")
    return {
      title,
      body: (
        <InvitationReadError
          forbidden={eventResult.kind === "forbidden"}
          href={withListReturn(`/invitations/${id}`, back)}
        />
      ),
    };
  const { invitation } = result.data;
  const active = invitation.status === "ACTIVE";
  return {
    title: invitation.displayName,
    description: (
      <span className="flex flex-wrap items-center gap-2">
        <InvitationStatusBadge status={invitation.status} />
        {owner && (
          <RsvpStatusBadge
            status={invitation.rsvp?.status ?? "PENDING"}
            rsvpRequired={invitation.rsvpRequired}
          />
        )}
        {owner && invitation.rsvp?.guestSelfServiceDisabled && (
          <GuestRsvpOffBadge />
        )}
      </span>
    ),
    // OWNER: one "…" (Ubah, Arsipkan or Pulihkan, Hapus); sharing lives in the Bagikan card.
    actions: owner ? (
      <InvitationRowMenu
        detail
        invitationId={invitation.id}
        displayName={invitation.displayName}
        active={active}
        owner
        csrfToken={csrfToken}
        emptiedHref="/invitations"
      >
        {active && (
          <DropdownMenuItem asChild>
            <Link
              href={withListReturn(`/invitations/${invitation.id}/edit`, back)}
              prefetch={false}
            >
              Ubah
            </Link>
          </DropdownMenuItem>
        )}
      </InvitationRowMenu>
    ) : (
      active && (
        <Button variant="secondary" asChild>
          <Link
            href={withListReturn(`/invitations/${invitation.id}/edit`, back)}
            prefetch={false}
            aria-label="Ubah undangan"
          >
            Ubah
          </Link>
        </Button>
      )
    ),
    body: (
      <InvitationDetail
        csrfToken={csrfToken}
        events={eventResult.data.events}
        invitation={result.data.invitation}
        owner={owner}
        sender={sender}
        publicInvitationOrigin={result.data.publicInvitationOrigin ?? null}
        generalDeadline={await generalDeadline}
      />
    ),
  };
}
