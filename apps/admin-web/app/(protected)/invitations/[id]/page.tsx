import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { DetailContent } from "../../../../components/invitation-detail-content";
import { Alert } from "../../../../components/ui/alert";

export const metadata = { title: "Detail undangan" };

export default async function InvitationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const [{ id }, search] = await Promise.all([params, searchParams]);
  return (
    <>
      <PageHeader
        title="Detail undangan"
        actions={
          <Link href="/invitations" prefetch={false}>
            Kembali ke undangan
          </Link>
        }
      />
      {search.updated === "1" && (
        <Alert role="status">Undangan diperbarui.</Alert>
      )}
      {search.archived === "1" && (
        <Alert role="status">Undangan diarsipkan.</Alert>
      )}
      {search.inviteeCreated === "1" && (
        <Alert role="status">Tamu ditambahkan.</Alert>
      )}
      {search.inviteeUpdated === "1" && (
        <Alert role="status">Data tamu diperbarui.</Alert>
      )}
      {search.inviteeDeleted === "1" && (
        <Alert role="status">Tamu dihapus.</Alert>
      )}
      {search.eventsUpdated === "1" && (
        <Alert role="status">Akses sesi diperbarui.</Alert>
      )}
      <Suspense fallback={<p role="status">Memuat detail undangan…</p>}>
        <DetailContent csrfToken={session.auth.csrfToken} id={id} />
      </Suspense>
    </>
  );
}
