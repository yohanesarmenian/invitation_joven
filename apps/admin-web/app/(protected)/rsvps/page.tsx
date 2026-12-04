import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import {
  parseRsvpQuery,
  rsvpListHref,
  rsvpQueryString,
  type SearchParams,
} from "../../../src/rsvps/query";
import { getRsvpEvents } from "../../../src/rsvps/server-rsvps";
import { RsvpFilters } from "../../../components/rsvp-filters";
import { RsvpReadError, RsvpResults } from "../../../components/rsvp-list";

export const metadata = { title: "RSVP" };

export default async function RsvpsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  if ((await getServerSession()).kind !== "authenticated") return null;
  const params = await searchParams;
  const query = parseRsvpQuery(params);
  if (
    query &&
    typeof params.search === "string" &&
    params.search !== (query.search ?? "")
  )
    redirect(`/rsvps?${rsvpQueryString(query)}`);
  return (
    <>
      <header className="dashboard-heading invitation-heading">
        <div>
          <p className="eyebrow">Pengelolaan tamu</p>
          <h1>RSVP</h1>
          <p>Lihat siapa yang sudah menjawab dan sesi yang akan mereka hadiri.</p>
        </div>
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </header>
      <p>
        Filter status menampilkan tanggapan yang telah disimpan.{" "}
        <Link
          href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
          prefetch={false}
        >
          Cari undangan yang belum dijawab
        </Link>
      </p>
      {!query ? (
        <section className="dashboard-error" role="alert">
          <h2>Pencarian atau filter tidak valid</h2>
          <p>Alamat ini memuat parameter yang tidak didukung.</p>
          <Link href="/rsvps" prefetch={false}>
            Atur ulang pencarian dan filter
          </Link>
        </section>
      ) : (
        <RsvpPageContent query={query} />
      )}
    </>
  );
}

async function RsvpPageContent({
  query,
}: {
  query: NonNullable<ReturnType<typeof parseRsvpQuery>>;
}) {
  const events = await getRsvpEvents();
  if (events.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (events.kind !== "ready")
    return (
      <RsvpReadError
        forbidden={events.kind === "forbidden"}
        href={`/rsvps?${rsvpQueryString(query)}`}
      />
    );
  return (
    <>
      <nav aria-label="Daftar RSVP" className="invitation-actions rsvp-queues">
        {(
          [
            ["Semua tanggapan", undefined],
            ["Belum menjawab", "PENDING"],
            ["Hadir", "ACCEPTED"],
            ["Tidak hadir", "DECLINED"],
          ] as const
        ).map(([label, status]) => (
          <Link
            key={label}
            aria-current={query.status === status ? "page" : undefined}
            href={rsvpListHref({ ...query, status }, 1)}
            prefetch={false}
          >
            {label}
          </Link>
        ))}
      </nav>
      <RsvpFilters
        key={"filters-" + rsvpQueryString(query)}
        events={events.data.events}
        query={query}
      />
      <Suspense
        key={"results-" + rsvpQueryString(query)}
        fallback={<p role="status">Memuat RSVP…</p>}
      >
        <RsvpResults query={query} />
      </Suspense>
    </>
  );
}
