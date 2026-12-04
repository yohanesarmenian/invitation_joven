import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { getEvents } from "../../../../src/invitations/server-invitations";
import { GuestImport } from "../../../../components/guest-import";
import { InvitationReadError } from "../../../../components/invitation-list";
export const metadata = { title: "Impor undangan" };

export default async function ImportPage() {
  const session = await getServerSession();
  if (session.kind !== "authenticated") return null;
  const events = await getEvents();
  if (events.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (events.kind === "forbidden")
    return <InvitationReadError forbidden href="/invitations/import" />;
  return (
    <>
      <header className="dashboard-heading">
        <p className="eyebrow">Pengelolaan tamu</p>
        <h1>Impor CSV/XLSX</h1>
        <p>Periksa data keluarga sebelum membuat undangan.</p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      <GuestImport
        csrfToken={session.auth.csrfToken}
        eventSlugs={
          events.kind === "ready"
            ? events.data.events.filter((e) => e.isActive).map((e) => e.slug)
            : null
        }
      />
    </>
  );
}
