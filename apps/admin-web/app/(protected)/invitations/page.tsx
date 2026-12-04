import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import {
  parseInvitationQuery,
  queryString,
  type SearchParams,
} from "../../../src/invitations/query";
import { InvitationResults } from "../../../components/invitation-list";
export const metadata = { title: "Undangan" };

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if ((await getServerSession()).kind !== "authenticated") return null;
  const params = await searchParams;
  const query = parseInvitationQuery(params);
  if (
    query &&
    typeof params.search === "string" &&
    params.search !== (query.search ?? "")
  )
    redirect(`/invitations?${queryString(query)}`);
  return (
    <>
      <header className="dashboard-heading invitation-heading">
        <div>
          <p className="eyebrow">Pengelolaan tamu</p>
          <h1>Undangan</h1>
          <p>
            Cari keluarga, periksa sesi yang dapat dihadiri, dan bagikan undangan.
          </p>
        </div>
        <div className="invitation-actions">
          <Link
            className="invitation-secondary"
            href="/invitations/import"
            prefetch={false}
          >
            Impor daftar tamu
          </Link>
          <Link
            className="invitation-primary"
            href="/invitations/new"
            prefetch={false}
          >
            Buat undangan
          </Link>
        </div>
      </header>
      {!query ? (
        <section className="dashboard-error" role="alert">
          <h2>Pencarian atau filter tidak valid</h2>
          <p>Alamat ini memuat parameter yang tidak didukung.</p>
          <Link href="/invitations" prefetch={false}>
            Atur ulang pencarian dan filter
          </Link>
        </section>
      ) : (
        <>
          {params.created === "1" && (
            <p className="notice" role="status">
              Undangan berhasil dibuat.
            </p>
          )}
          <Suspense
            key={"results-" + queryString(query)}
            fallback={<p role="status">Memuat undangan…</p>}
          >
            <InvitationResults query={query} />
          </Suspense>
        </>
      )}
    </>
  );
}
