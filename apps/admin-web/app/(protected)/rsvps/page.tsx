import { SessionUnavailable } from "../../../components/session-unavailable";
import { PageHeader } from "../../../components/page-header";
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
import { getRsvpEvents, getRsvps } from "../../../src/rsvps/server-rsvps";
import { started } from "../../../src/started";
import { ListSkeleton } from "../../../components/skeletons";
import { RsvpFilters } from "../../../components/rsvp-filters";
import { RsvpReadError, RsvpResults } from "../../../components/rsvp-list";
import { Button } from "../../../components/ui/button";
import { Alert } from "../../../components/ui/alert";

export const metadata = { title: "RSVP" };

export default async function RsvpsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseRsvpQuery(params);
  const reads = query && {
    events: started(getRsvpEvents()),
    rsvps: started(getRsvps(query)),
  };
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (
    query &&
    typeof params.search === "string" &&
    params.search !== (query.search ?? "")
  )
    redirect(`/rsvps?${rsvpQueryString(query)}`);
  return (
    <>
      <PageHeader
        title="RSVP"
        actions={
          <Button asChild variant="secondary">
            <Link
              href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
              prefetch={false}
            >
              Lihat undangan yang belum dijawab
            </Link>
          </Button>
        }
      />
      {!query ? (
        <Alert variant="error" className="flex flex-col items-start gap-2">
          <h2 className="text-lg font-semibold">
            Pencarian atau filter tidak valid
          </h2>
          <p>Alamat ini memuat parameter yang tidak didukung.</p>
          <Link href="/rsvps" prefetch={false}>
            Atur ulang pencarian dan filter
          </Link>
        </Alert>
      ) : (
        <RsvpPageContent query={query} reads={reads!} />
      )}
    </>
  );
}

async function RsvpPageContent({
  query,
  reads,
}: {
  query: NonNullable<ReturnType<typeof parseRsvpQuery>>;
  reads: {
    events: ReturnType<typeof getRsvpEvents>;
    rsvps: ReturnType<typeof getRsvps>;
  };
}) {
  const events = await reads.events;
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
      <nav aria-label="Daftar RSVP" className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["Semua RSVP", undefined],
            ["Belum menjawab", "PENDING"],
            ["Hadir", "ACCEPTED"],
            ["Tidak hadir", "DECLINED"],
          ] as const
        ).map(([label, status]) => (
          <Button
            key={label}
            asChild
            variant={query.status === status ? "secondary" : "ghost"}
          >
            <Link
              aria-current={query.status === status ? "page" : undefined}
              href={rsvpListHref({ ...query, status }, 1)}
              prefetch={false}
            >
              {label}
            </Link>
          </Button>
        ))}
      </nav>
      <RsvpFilters
        key={"filters-" + rsvpQueryString(query)}
        events={events.data.events}
        query={query}
      />
      <Suspense
        key={"results-" + rsvpQueryString(query)}
        fallback={<ListSkeleton label="Memuat RSVP…" filters={false} />}
      >
        <RsvpResults query={query} read={reads.rsvps} />
      </Suspense>
    </>
  );
}
