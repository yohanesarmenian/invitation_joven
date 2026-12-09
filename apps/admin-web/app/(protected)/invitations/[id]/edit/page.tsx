import { SessionUnavailable } from "../../../../../components/session-unavailable";
import { PageHeader } from "../../../../../components/page-header";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../../../src/auth/auth-state";
import { getInvitationDetail } from "../../../../../src/invitations/server-invitations";
import { InvitationReadError } from "../../../../../components/invitation-list";
import { EditInvitationForm } from "../../../../../components/edit-invitation-form";

async function EditContent({
  csrfToken,
  id,
}: {
  csrfToken: string;
  id: string;
}) {
  const result = await getInvitationDetail(id);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return (
      <section className="dashboard-error" role="alert">
        <h2>Undangan tidak ditemukan</h2>
        <p>Undangan ini tidak ditemukan.</p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </section>
    );
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href={`/invitations/${id}/edit`}
      />
    );
  if (result.data.invitation.status === "ARCHIVED")
    return (
      <section className="dashboard-error" role="alert">
        <h2>Undangan diarsipkan</h2>
        <p>Undangan yang diarsipkan tidak dapat diubah.</p>
        <Link href={`/invitations/${id}`} prefetch={false}>
          Kembali ke detail
        </Link>
      </section>
    );
  return (
    <EditInvitationForm
      key={result.data.invitation.id}
      csrfToken={csrfToken}
      invitation={result.data.invitation}
    />
  );
}

export const metadata = { title: "Ubah undangan" };

export default async function EditInvitationPage({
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
        title="Ubah undangan"
        description="Ubah nama keluarga, kuota tamu, atau batas waktu RSVP."
        actions={
          <Link href={`/invitations/${id}`} prefetch={false}>
            Kembali ke detail
          </Link>
        }
      />
      <Suspense fallback={<p role="status">Memuat formulir undangan…</p>}>
        <EditContent csrfToken={session.auth.csrfToken} id={id} />
      </Suspense>
    </>
  );
}
