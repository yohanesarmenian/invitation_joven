import { redirect } from "next/navigation";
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
      <header className="dashboard-heading invitation-heading">
        <div>
          <p className="eyebrow">Pengelolaan tamu</p>
          <h1>Detail RSVP</h1>
          <p>
            Tinjau tamu, sesi, dan catatan dalam tanggapan keluarga ini.
          </p>
        </div>
        <Link href="/rsvps" prefetch={false}>
          Kembali ke RSVP
        </Link>
      </header>
      <Suspense fallback={<p role="status">Memuat detail RSVP…</p>}>
        <RsvpDetailContent csrfToken={session.auth.csrfToken} id={id} />
      </Suspense>
    </>
  );
}
