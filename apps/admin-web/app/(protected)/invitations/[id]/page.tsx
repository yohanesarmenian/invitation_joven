import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import {
  isOwner,
  managesInvitations,
  sendsInvitations,
} from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { DetailContent } from "../../../../components/invitation-detail-content";
import { SuccessToast } from "../../../../components/success-toast";
import {
  getEvents,
  getInvitationDetail,
} from "../../../../src/invitations/server-invitations";
import { started } from "../../../../src/started";
import { getGeneralDeadline } from "../../../../src/invitations/general-deadline";
import Loading from "./loading";
import { listReturnHref } from "../../../../lib/list-return";

export const metadata = { title: "Detail Undangan" };

export default async function InvitationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const read = started(Promise.all([getInvitationDetail(id), getEvents()]));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!managesInvitations(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const owner = isOwner(session.auth.user.roles);
  return (
    <>
      {search.updated === "1" && (
        <SuccessToast message="Undangan diperbarui." />
      )}
      {search.archived === "1" && (
        <SuccessToast message="Undangan diarsipkan." />
      )}
      {search.inviteeUpdated === "1" && (
        <SuccessToast message="Data tamu diperbarui." />
      )}
      {search.eventsUpdated === "1" && (
        <SuccessToast message="Pilihan acara disimpan." />
      )}
      <Suspense fallback={<Loading />}>
        <DetailContent
          csrfToken={session.auth.csrfToken}
          owner={owner}
          sender={sendsInvitations(session.auth.user.roles)}
          id={id}
          back={listReturnHref(`/invitations/${id}`, search)}
          read={read}
          // The RSVP policy is OWNER-only; other roles see the custom deadline or "follows general".
          generalDeadline={owner ? started(getGeneralDeadline()) : undefined}
        />
      </Suspense>
    </>
  );
}
