import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { isOwner } from "../../../../src/auth/roles";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { accountHome } from "../../../../src/auth/navigation";
import { RsvpDetailContent } from "../../../../components/rsvp-detail-content";
import Loading from "./loading";
import { getRsvpDetail } from "../../../../src/rsvps/server-rsvps";
import { started } from "../../../../src/started";
import { listReturnHref } from "../../../../lib/list-return";

export const metadata = { title: "Detail RSVP" };

export default async function RsvpDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const read = started(getRsvpDetail(id));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    // The detail renders its own header so "Ubah RSVP" can sit in it.
    <Suspense fallback={<Loading />}>
      <RsvpDetailContent
        csrfToken={session.auth.csrfToken}
        id={id}
        back={listReturnHref(`/rsvps/${id}`, search)}
        read={read}
      />
    </Suspense>
  );
}
