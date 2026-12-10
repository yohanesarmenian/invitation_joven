import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getRsvpDetail } from "../src/rsvps/server-rsvps";
import { getInvitationDetail } from "../src/invitations/server-invitations";
import { RsvpReadError } from "./rsvp-list";
import { RsvpDetail } from "./rsvp-detail";
import { Alert } from "./ui/alert";
import { PageHeader } from "./page-header";

export async function RsvpDetailContent({
  csrfToken,
  id,
  read = getRsvpDetail(id),
}: {
  csrfToken: string;
  id: string;
  read?: ReturnType<typeof getRsvpDetail>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <>
        <PageHeader title="Detail RSVP" />
        {result.kind === "not-found" ? (
          <Alert variant="error" className="flex flex-col items-start gap-2">
            <h2 className="text-base font-semibold">RSVP tidak ditemukan</h2>
            <p>RSVP ini tidak ditemukan.</p>
            <Link href="/rsvps" prefetch={false}>
              Kembali ke RSVP
            </Link>
          </Alert>
        ) : (
          <RsvpReadError
            forbidden={result.kind === "forbidden"}
            href={`/rsvps/${id}`}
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
