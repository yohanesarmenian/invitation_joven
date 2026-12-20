import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getRsvpDetail } from "../src/rsvps/server-rsvps";
import { getInvitationDetail } from "../src/invitations/server-invitations";
import { RsvpReadError } from "./rsvp-list";
import { RsvpDetail } from "./rsvp-detail";
import { PageError } from "./page-error";
import { PageHeader } from "./page-header";
import { withListReturn } from "../lib/list-return";

export async function RsvpDetailContent({
  csrfToken,
  id,
  back,
  read = getRsvpDetail(id),
}: {
  csrfToken: string;
  id: string;
  /** The validated RSVP list this detail was opened from. */
  back?: string;
  read?: ReturnType<typeof getRsvpDetail>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <>
        <PageHeader title="Detail RSVP" />
        {result.kind === "not-found" ? (
          <PageError
            title="RSVP tidak ditemukan"
            link={{ href: back ?? "/rsvps", label: "Kembali ke RSVP" }}
          >
            RSVP ini mungkin sudah dihapus, atau tautannya salah.
          </PageError>
        ) : (
          <RsvpReadError
            forbidden={result.kind === "forbidden"}
            href={withListReturn(`/rsvps/${id}`, back)}
          />
        )}
      </>
    );
  const invitation = await getInvitationDetail(result.data.rsvp.invitation.id);
  return (
    <RsvpDetail
      csrfToken={csrfToken}
      invitation={
        invitation.kind === "ready" ? invitation.data.invitation : undefined
      }
      history={result.data.history}
      rsvp={result.data.rsvp}
    />
  );
}
