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
import { InvitationRowSharing } from "./invitation-row-sharing";
import { PageHeader } from "./page-header";
import { InvitationStatusBadge, RsvpStatusBadge } from "./status-badge";
import { PageError } from "./page-error";
import { Button } from "./ui/button";
import { DropdownMenuItem } from "./ui/dropdown-menu";

type DetailProps = {
  csrfToken: string;
  owner: boolean;
  /** Admin undangan who also sends: their assigned invitation can be sent from the detail. */
  sender?: boolean;
  id: string;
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
          link={{ href: "/invitations", label: "Kembali ke undangan" }}
        >
          Undangan ini tidak ditemukan.
        </PageError>
      ),
    };
  if (result.kind !== "ready")
    return {
      title,
      body: (
        <InvitationReadError
          forbidden={result.kind === "forbidden"}
          href={`/invitations/${id}`}
        />
      ),
    };
  if (eventResult.kind !== "ready")
    return {
      title,
      body: (
        <InvitationReadError
          forbidden={eventResult.kind === "forbidden"}
          href={`/invitations/${id}`}
        />
      ),
    };
  const { invitation, publicInvitationOrigin } = result.data;
  const active = invitation.status === "ACTIVE";
  return {
    title: invitation.displayName,
    description: (
      <span className="flex flex-wrap items-center gap-2">
        <InvitationStatusBadge status={invitation.status} />
        {owner && (
          <RsvpStatusBadge status={invitation.rsvp?.status ?? "PENDING"} />
        )}
      </span>
    ),
    actions: (
      <>
        {active && (
          <Button variant="secondary" asChild>
            <Link
              href={`/invitations/${invitation.id}/edit`}
              prefetch={false}
              aria-label="Ubah undangan"
            >
              Ubah
            </Link>
          </Button>
        )}
        {/* Admin undangan copies the link from the Ringkasan sharing card. */}
        {owner && (
          <InvitationRowSharing
            invitationId={invitation.id}
            publicInvitationOrigin={
              active ? (publicInvitationOrigin ?? undefined) : undefined
            }
            menuLabel={`Aksi untuk ${invitation.displayName}`}
            csrfToken={csrfToken}
          >
            <DropdownMenuItem asChild>
              <Link
                href={`/invitations/${invitation.id}#invitation-advanced`}
                prefetch={false}
              >
                Arsipkan atau hapus
              </Link>
            </DropdownMenuItem>
          </InvitationRowSharing>
        )}
      </>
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
