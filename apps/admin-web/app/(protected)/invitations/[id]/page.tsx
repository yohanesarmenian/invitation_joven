import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "../../../../src/auth/server-session";
import { DetailContent } from "../../../../components/invitation-detail-content";

export const metadata = { title: "Detail undangan" };

export default async function InvitationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession();
  if (session.kind !== "authenticated") return null;
  const [{ id }, search] = await Promise.all([params, searchParams]);
  return (
    <>
      <header className="dashboard-heading invitation-heading">
        <div>
          <p className="eyebrow">Pengelolaan tamu</p>
          <h1>Detail undangan</h1>
          <p>
            Kelola tamu, pilih sesi, dan bagikan undangan mereka.
          </p>
        </div>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      {search.updated === "1" && (
        <p className="notice" role="status">
          Undangan diperbarui.
        </p>
      )}
      {search.archived === "1" && (
        <p className="notice" role="status">
          Undangan diarsipkan.
        </p>
      )}
      {search.inviteeCreated === "1" && (
        <p className="notice" role="status">
          Tamu ditambahkan.
        </p>
      )}
      {search.inviteeUpdated === "1" && (
        <p className="notice" role="status">
          Data tamu diperbarui.
        </p>
      )}
      {search.inviteeDeleted === "1" && (
        <p className="notice" role="status">
          Tamu dihapus.
        </p>
      )}
      {search.eventsUpdated === "1" && (
        <p className="notice" role="status">
          Akses sesi diperbarui.
        </p>
      )}
      <Suspense fallback={<p role="status">Memuat detail undangan…</p>}>
        <DetailContent csrfToken={session.auth.csrfToken} id={id} />
      </Suspense>
    </>
  );
}
