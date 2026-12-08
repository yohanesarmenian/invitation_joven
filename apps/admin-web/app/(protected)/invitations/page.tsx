import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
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
import { Button } from "../../../components/ui/button";
export const metadata = { title: "Undangan" };

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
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
          <h1>Undangan</h1>
        </div>
        <div className="invitation-actions">
          <Button asChild variant="secondary">
            <Link href="/invitations/import" prefetch={false}>
              Impor daftar tamu
            </Link>
          </Button>
          <Button asChild>
            <Link href="/invitations/new" prefetch={false}>
              Buat undangan
            </Link>
          </Button>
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
          {params.deleted === "1" && (
            <p className="notice" role="status">
              Undangan sudah dihapus.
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
