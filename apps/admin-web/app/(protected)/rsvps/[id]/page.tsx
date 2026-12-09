import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { RsvpDetailContent } from "../../../../components/rsvp-detail-content";
import { CardsSkeleton } from "../../../../components/skeletons";
import { getRsvpDetail } from "../../../../src/rsvps/server-rsvps";
import { started } from "../../../../src/started";

export const metadata = { title: "Detail RSVP" };

export default async function RsvpDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const read = started(getRsvpDetail(id));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  return (
    <>
      <PageHeader
        title="Detail RSVP"
        description="Tinjau tamu, acara, dan catatan dalam RSVP undangan ini."
      />
      <Suspense fallback={<CardsSkeleton label="Memuat detail RSVP…" />}>
        <RsvpDetailContent
          csrfToken={session.auth.csrfToken}
          id={id}
          read={read}
        />
      </Suspense>
    </>
  );
}
