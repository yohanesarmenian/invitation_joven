import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import {
  getEvents,
  getImportDeadlineHint,
} from "../../../../src/invitations/server-invitations";
import { GuestImport } from "../../../../components/guest-import";
import { InvitationReadError } from "../../../../components/invitation-list";
export const metadata = { title: "Impor undangan" };

export default async function ImportPage() {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const [events, deadlineHint] = await Promise.all([
    getEvents(),
    getImportDeadlineHint(),
  ]);
  if (events.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (events.kind === "forbidden")
    return <InvitationReadError forbidden href="/invitations/import" />;
  return (
    <>
      <header className="dashboard-heading">
        <p className="eyebrow">Pengelolaan tamu</p>
        <h1>Impor daftar tamu</h1>
        <p>
          Siapkan daftar, periksa anggota keluarga dan sesi, lalu buat
          undangannya.
        </p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      <GuestImport
        csrfToken={session.auth.csrfToken}
        deadlineHint={deadlineHint}
        sessionNames={
          events.kind === "ready"
            ? events.data.events
                .filter((e) => e.isActive)
                .map((e) => ({ name: e.name, slug: e.slug }))
            : []
        }
        eventSlugs={
          events.kind === "ready"
            ? events.data.events.filter((e) => e.isActive).map((e) => e.slug)
            : null
        }
      />
    </>
  );
}
