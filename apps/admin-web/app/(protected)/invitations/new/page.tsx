import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { getEvents } from "../../../../src/invitations/server-invitations";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { InvitationReadError } from "../../../../components/invitation-list";
import { CreateInvitationForm } from "../../../../components/create-invitation-form";
async function CreateContent({ csrfToken }: { csrfToken: string }) {
  const result = await getEvents();
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href="/invitations/new"
      />
    );
  return (
    <CreateInvitationForm events={result.data.events} csrfToken={csrfToken} />
  );
}
export const metadata = { title: "Buat undangan" };

export default async function NewInvitationPage() {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  return (
    <>
      <header className="dashboard-heading">
        <p className="eyebrow">Undangan pribadi</p>
        <h1>Buat undangan</h1>
        <p>
          Tambahkan tamu, periksa detailnya, lalu bagikan tautan undangan.
        </p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      <Suspense fallback={<p role="status">Memuat acara pernikahan…</p>}>
        <CreateContent csrfToken={session.auth.csrfToken} />
      </Suspense>
    </>
  );
}
