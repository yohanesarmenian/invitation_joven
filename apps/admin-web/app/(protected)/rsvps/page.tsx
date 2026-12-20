import { SessionUnavailable } from "../../../components/session-unavailable";
import { PageHeader } from "../../../components/page-header";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import { isOwner } from "../../../src/auth/roles";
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
import { PageError } from "../../../components/page-error";

export const metadata = { title: "RSVP" };

const tabStatuses = ["PENDING", "ACCEPTED", "DECLINED"] as const;
// Phones: both header links share one compact row instead of two full-width rows.
const compactAction =
  "max-sm:min-h-11 max-sm:px-3 max-sm:py-1 max-sm:text-[0.8rem]";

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
    // Awaited before the tabs render: it decides whether the "Tanpa RSVP" tab shows at all.
    notRequired: started(
      getRsvps({ ...query, status: "NOT_REQUIRED", page: 1, pageSize: 1 }),
    ),
    adminConfirmed: started(
      getRsvps({ ...query, status: "ADMIN_CONFIRMED", page: 1, pageSize: 1 }),
    ),
  };
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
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
        className="max-sm:mb-4 max-sm:gap-2"
        // Phones skip the visible description so the first RSVP stays near the top.
        description={
          <span className="max-sm:sr-only">
            Semua jawaban tamu, termasuk undangan yang diarsipkan.
          </span>
        }
        actions={
          <>
            {/* gap-1: the flex gap before " RSVP" reads as one space, not two. */}
            <Button
              asChild
              variant="secondary"
              className={`gap-1 ${compactAction}`}
            >
              <Link href="/settings/rsvp" prefetch={false}>
                Atur batas<span className="max-sm:sr-only"> RSVP</span>
              </Link>
            </Button>
            {/* The tabs below filter every RSVP; this follows up active invitations only. */}
            <Button asChild variant="secondary" className={compactAction}>
              <Link
                href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
                prefetch={false}
              >
                Tindak lanjuti undangan aktif
              </Link>
            </Button>
          </>
        }
      />
      {!query ? (
        <PageError
          title="Pencarian atau filter tidak valid"
          link={{ href: "/rsvps", label: "Atur ulang pencarian dan filter" }}
        >
          Alamat ini memuat parameter yang tidak didukung.
        </PageError>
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
    notRequired: ReturnType<typeof getRsvps>;
    adminConfirmed: ReturnType<typeof getRsvps>;
  };
}) {
  const [events, notRequired, adminConfirmed] = await Promise.all([
    reads.events,
    reads.notRequired,
    reads.adminConfirmed,
  ]);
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
        counts={{
          ...Object.fromEntries(
            tabStatuses.map((status, index) => [
              status,
              // Streams in: the tab counts never hold back the list.
              <Suspense key={status} fallback={null}>
                <TabCount read={reads.counts} index={index} />
              </Suspense>,
            ]),
          ),
          NOT_REQUIRED:
            notRequired.kind === "ready"
              ? notRequired.data.page.totalItems
              : undefined,
          ADMIN_CONFIRMED:
            adminConfirmed.kind === "ready"
              ? adminConfirmed.data.page.totalItems
              : undefined,
        }}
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
