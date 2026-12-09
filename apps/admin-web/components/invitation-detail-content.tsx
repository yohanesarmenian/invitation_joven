import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  getEvents,
  getInvitationDetail,
} from "../src/invitations/server-invitations";
import { InvitationReadError } from "./invitation-list";
import { InvitationDetail } from "./invitation-detail";
import { PageHeader } from "./page-header";
import { Alert } from "./ui/alert";

type DetailProps = {
  csrfToken: string;
  id: string;
  read?: Promise<
    [
      Awaited<ReturnType<typeof getInvitationDetail>>,
      Awaited<ReturnType<typeof getEvents>>,
    ]
  >;
};

export async function DetailContent(props: DetailProps) {
  const { title, body } = await detailBody(props);
  return (
    <>
      <PageHeader title={title} />
      {body}
    </>
  );
}

/** The H1 is the invitation name once loaded; read states keep the generic title. */
async function detailBody({
  csrfToken,
  id,
  read = Promise.all([getInvitationDetail(id), getEvents()]),
}: DetailProps): Promise<{ title: string; body: ReactNode }> {
  const title = "Detail undangan";
  const [result, eventResult] = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (eventResult.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return {
      title,
      body: (
        <Alert variant="error" className="flex flex-col items-start gap-2">
          <h2 className="text-lg font-semibold">Undangan tidak ditemukan</h2>
          <p>Undangan ini tidak ditemukan.</p>
          <Link href="/invitations" prefetch={false}>
            Kembali ke undangan
          </Link>
        </Alert>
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
  return {
    title: result.data.invitation.displayName,
    body: (
      <InvitationDetail
        csrfToken={csrfToken}
        events={eventResult.data.events}
        invitation={result.data.invitation}
        publicInvitationOrigin={result.data.publicInvitationOrigin ?? null}
      />
    ),
  };
}
