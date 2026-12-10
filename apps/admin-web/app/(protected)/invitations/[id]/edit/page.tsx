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
import { Alert } from "../../../../../components/ui/alert";
import { CardsSkeleton } from "../../../../../components/skeletons";
import { started } from "../../../../../src/started";

async function EditContent({
  csrfToken,
  id,
  read,
}: {
  csrfToken: string;
  id: string;
  read: ReturnType<typeof getInvitationDetail>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return (
      <Alert variant="error" className="flex flex-col items-start gap-2">
        <h2 className="text-base font-semibold">Undangan tidak ditemukan</h2>
        <p>Undangan ini tidak ditemukan.</p>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </Alert>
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
      <Alert variant="error" className="flex flex-col items-start gap-2">
        <h2 className="text-base font-semibold">Undangan diarsipkan</h2>
        <p>Undangan yang diarsipkan tidak dapat diubah.</p>
        <Link href={`/invitations/${id}`} prefetch={false}>
          Kembali ke detail
        </Link>
      </Alert>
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
  const { id } = await params;
  const read = started(getInvitationDetail(id));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  return (
    <>
      <PageHeader
        title="Ubah undangan"
        description="Ubah nama undangan, kuota tamu, atau batas waktu RSVP."
      />
      <Suspense
        fallback={
          <CardsSkeleton label="Memuat formulir undangan…" cards={[96]} />
        }
      >
        <EditContent csrfToken={session.auth.csrfToken} id={id} read={read} />
      </Suspense>
    </>
  );
}
