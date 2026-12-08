import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import Link from "next/link";
import { Suspense } from "react";
import { getServerSession } from "../../../src/auth/server-session";
import {
  messageQueryString,
  parseMessageQuery,
  type SearchParams,
} from "../../../src/messages/query";
import { MessageFilters } from "../../../components/message-filters";
import { MessageResults } from "../../../components/message-list";

export const metadata = { title: "Pesan" };

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const params = await searchParams;
  const query = parseMessageQuery(params);
  return (
    <>
      <header className="dashboard-heading invitation-heading">
        <div>
          <p className="eyebrow">Pengelolaan tamu</p>
          <h1>Pesan</h1>
          <p>Tinjau pesan dari tamu dan atur visibilitasnya.</p>
        </div>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      {params.deleted === "1" && (
        <p className="notice" role="status">
          Pesan sudah dihapus.
        </p>
      )}
      {!query ? (
        <section className="dashboard-error" role="alert">
          <h2>Filter pesan tidak valid</h2>
          <p>Alamat ini memuat parameter yang tidak didukung.</p>
          <Link href="/messages" prefetch={false}>
            Atur ulang filter pesan
          </Link>
        </section>
      ) : (
        <>
          <MessageFilters query={query} />
          <Suspense
            key={"results-" + messageQueryString(query)}
            fallback={<p role="status">Memuat pesan…</p>}
          >
            <MessageResults csrfToken={session.auth.csrfToken} query={query} />
          </Suspense>
        </>
      )}
    </>
  );
}
