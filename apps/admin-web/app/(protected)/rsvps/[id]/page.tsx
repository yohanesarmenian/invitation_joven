import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { RsvpDetailContent } from "../../../../components/rsvp-detail-content";

export const metadata = { title: "Detail RSVP" };

export default async function RsvpDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const { id } = await params;
  return (
    <>
      <PageHeader
        eyebrow="Pengelolaan tamu"
        title="Detail RSVP"
        description="Tinjau tamu, sesi, dan catatan dalam tanggapan keluarga ini."
        actions={
          <Link href="/rsvps" prefetch={false}>
            Kembali ke RSVP
          </Link>
        }
      />
      <Suspense fallback={<p role="status">Memuat detail RSVP…</p>}>
        <RsvpDetailContent csrfToken={session.auth.csrfToken} id={id} />
      </Suspense>
    </>
  );
}
