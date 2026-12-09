import Link from "next/link";
import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  getEvents,
  getInvitationDetail,
} from "../src/invitations/server-invitations";
import { InvitationReadError } from "./invitation-list";
import { InvitationDetail } from "./invitation-detail";
import { Alert } from "./ui/alert";

export async function DetailContent({
  csrfToken,
  id,
}: {
  csrfToken: string;
  id: string;
}) {
  const [result, eventResult] = await Promise.all([
    getInvitationDetail(id),
    getEvents(),
  ]);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (eventResult.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return (
      <Alert variant="error" className="flex flex-col items-start gap-2">
        <h2 className="text-lg font-semibold">Undangan tidak ditemukan</h2>
        <p>Undangan ini tidak ditemukan.</p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </Alert>
    );
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href={`/invitations/${id}`}
      />
    );
  if (eventResult.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={eventResult.kind === "forbidden"}
        href={`/invitations/${id}`}
      />
    );
  return (
    <InvitationDetail
      csrfToken={csrfToken}
      events={eventResult.data.events}
      invitation={result.data.invitation}
      publicInvitationOrigin={result.data.publicInvitationOrigin ?? null}
    />
  );
}
