import { SessionUnavailable } from "../../../components/session-unavailable";
import { PageHeader } from "../../../components/page-header";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import { accountHome } from "../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import {
  parseRsvpQuery,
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

const tabStatuses = ["PENDING", "ACCEPTED", "DECLINED"] as const;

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
    // One-row reads give each status tab its total under the current filters.
    counts: started(
      Promise.all(
        tabStatuses.map((status) =>
          getRsvps({ ...query, status, page: 1, pageSize: 1 }),
        ),
      ),
    ),
  };
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.role !== "OWNER")
    redirect(accountHome(session.auth.user.role));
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
          <h2 className="text-base font-semibold">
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
    counts: Promise<Awaited<ReturnType<typeof getRsvps>>[]>;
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
      <RsvpFilters
        events={events.data.events}
        query={query}
        counts={Object.fromEntries(
          tabStatuses.map((status, index) => [
            status,
            // Streams in: the tab counts never hold back the list.
            <Suspense key={status} fallback={null}>
              <TabCount read={reads.counts} index={index} />
            </Suspense>,
          ]),
        )}
      />
      {/* Unkeyed: a filter change keeps the old list, dimmed, until the new one lands. */}
      <Suspense
        fallback={<ListSkeleton label="Memuat RSVP…" filters={false} />}
      >
        <RsvpResults query={query} read={reads.rsvps} />
      </Suspense>
    </>
  );
}

async function TabCount({
  read,
  index,
}: {
  read: Promise<Awaited<ReturnType<typeof getRsvps>>[]>;
  index: number;
}) {
  const total = (await read)[index]!;
  return total.kind === "ready" ? total.data.page.totalItems : null;
}
