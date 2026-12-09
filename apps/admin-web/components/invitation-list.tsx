import { ListPageSize } from "./list-page-size";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminInvitationListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getInvitations } from "../src/invitations/server-invitations";
import { listHref, type InvitationQuery } from "../src/invitations/query";
import { MAX_ELIGIBLE_SESSIONS } from "../src/invitations/session-selection";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { InvitationFilters } from "./invitation-filters";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./ui/button";
import { InfoTip } from "./info-tip";
import { StatCard, StatGrid } from "./stat-card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
} from "./ui/pagination";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import { Badge } from "./ui/badge";
import { InvitationStatusBadge, RsvpStatusBadge } from "./status-badge";
import { sideLabel } from "../src/invitations/side";
import { Alert } from "./ui/alert";
import { DropdownMenuItem } from "./ui/dropdown-menu";

export function InvitationReadError({
  forbidden,
  href,
}: {
  forbidden?: boolean;
  href: string;
}) {
  return (
    <Alert variant="error" className="flex flex-col items-start gap-2">
      <h2 className="text-lg font-semibold">
        {forbidden
          ? "Akses undangan tidak tersedia"
          : "Undangan belum dapat dimuat"}
      </h2>
      <p>
        {forbidden
          ? "Akun Anda tidak memiliki akses ke informasi ini."
          : "Coba lagi. Belum ada perubahan yang disimpan."}
      </p>
      {/* A full document request rechecks the session and avoids stale router data. */}
      <Button asChild variant="secondary">
        <a href={href}>Coba lagi</a>
      </Button>
    </Alert>
  );
}
// "2 Okt, 00.30" in WIB; the full date is the title.
const shortDate = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
});
const shortTime = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const fullDate = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "long",
  timeStyle: "short",
});
function OpenedValue({ count, at }: { count: number; at: string | null }) {
  if (count === 0)
    return <span className="text-muted-foreground">Belum dibuka</span>;
  return (
    <>
      {count} kali
      {at && (
        <time
          dateTime={at}
          title={`${fullDate.format(new Date(at))} WIB`}
          className="block text-xs text-muted-foreground"
        >
          {shortDate.format(new Date(at))}, {shortTime.format(new Date(at))}
        </time>
      )}
    </>
  );
}
function InvitationOverview({
  overview,
}: {
  overview: AdminInvitationListResponse["overview"];
}) {
  const { rsvp } = overview;
  return (
    <div className="mb-6">
      <StatGrid label="Ringkasan undangan aktif">
        <StatCard
          label="Undangan"
          value={overview.households}
          hint="Aktif, di semua halaman"
        />
        <StatCard label="Tamu diundang" value={overview.namedGuests} />
        <StatCard
          label="Sudah dibuka"
          value={overview.opened}
          hint={`${overview.unopened} belum dibuka`}
        />
        <StatCard
          label="Belum menjawab"
          value={rsvp.pending}
          hint={`${rsvp.accepted} hadir · ${rsvp.declined} tidak hadir`}
        />
      </StatGrid>
    </div>
  );
}

export function InvitationList({
  data,
  query,
}: {
  data: AdminInvitationListResponse;
  query: InvitationQuery;
}) {
  const { items, page } = data;
  const filtered = Boolean(
    query.search ||
    query.status ||
    query.rsvpStatus ||
    query.eligibility ||
    query.side ||
    query.opening,
  );
  const first = (page.number - 1) * page.pageSize + 1;
  return (
    <section
      aria-label="Hasil pencarian undangan"
      className="mb-6 flex flex-col gap-3"
    >
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h2>
                {page.totalItems > 0
                  ? "Tidak ada undangan di halaman ini"
                  : filtered
                    ? "Tidak ada undangan yang cocok"
                    : "Belum ada undangan"}
              </h2>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat undangan."
                : filtered
                  ? "Coba pencarian lain atau hapus filter."
                  : "Buat undangan pertama atau impor dari Excel."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="secondary">
              <Link
                href={
                  page.totalItems > 0
                    ? listHref(query, 1)
                    : filtered
                      ? "/invitations"
                      : "/invitations/new"
                }
                prefetch={false}
              >
                {page.totalItems > 0
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Buat undangan"}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        // The region scrolls a too-narrow table so the page itself never scrolls sideways.
        <Table
          containerClassName="rounded-lg border"
          containerProps={{
            role: "region",
            "aria-label": "Tabel undangan",
            tabIndex: 0,
          }}
          role="table"
        >
          <TableCaption className="sr-only">
            Status undangan, acara, RSVP, dan riwayat pembukaan
          </TableCaption>
          <TableHeader role="rowgroup">
            <TableRow role="row" className="hover:bg-transparent">
              <TableHead
                scope="col"
                role="columnheader"
                className="md:min-w-48"
              >
                Undangan
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-28 xl:table-cell"
              >
                Status
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden xl:table-cell"
              >
                Acara
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="w-px md:w-36"
              >
                RSVP
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-16 text-right md:table-cell"
              >
                Tamu
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-32 md:table-cell"
              >
                <span className="inline-flex items-center gap-1">
                  Dibuka
                  <InfoTip
                    label="Tentang kolom Dibuka"
                    text="Pembukaan dihitung saat tautan dikunjungi. Waktu dalam WIB."
                  />
                </span>
              </TableHead>
              <TableHead scope="col" role="columnheader" className="w-10">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup">
            {items.map((item) => {
              const extraEvents =
                item.eligibleEvents.length - MAX_ELIGIBLE_SESSIONS;
              const needsEvents =
                !item.eligibleEvents.length || extraEvents > 0;
              return (
                <TableRow key={item.id} role="row">
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="py-2 font-normal whitespace-normal md:min-w-48"
                  >
                    {/* One link keeps the guest-name selector and a single tab stop. */}
                    <Link
                      className="block font-medium wrap-anywhere md:max-w-48 md:truncate xl:max-w-56 2xl:max-w-80"
                      href={`/invitations/${item.id}`}
                      prefetch={false}
                      title={item.displayName}
                      data-testid="invitation-name"
                    >
                      {item.displayName}
                    </Link>
                    <span className="block text-xs text-muted-foreground md:max-w-48 md:truncate xl:max-w-56 2xl:max-w-80">
                      {item.greetingName && `${item.greetingName} · `}
                      {sideLabel(item.side)}
                    </span>
                  </TableHead>
                  <TableCell role="cell" className="hidden xl:table-cell">
                    <InvitationStatusBadge status={item.status} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden space-x-1 whitespace-nowrap xl:table-cell"
                    data-testid="invitation-eligibility"
                  >
                    {item.eligibleEvents.length ? (
                      <>
                        {item.eligibleEvents
                          .slice(0, MAX_ELIGIBLE_SESSIONS)
                          .map((event) => (
                            // inline-block so the label itself truncates without an inner span.
                            <Badge
                              key={event.id}
                              variant="outline"
                              className="inline-block max-w-36 truncate align-middle"
                              title={event.name}
                            >
                              {event.name}
                              {!event.isActive && " · Nonaktif"}
                            </Badge>
                          ))}
                        {extraEvents > 0 && (
                          <Badge variant="warning">
                            +{extraEvents}
                            <span className="sr-only">
                              {" "}
                              acara lagi. Undangan lama ini mencakup lebih dari
                              dua acara.
                            </span>
                          </Badge>
                        )}
                      </>
                    ) : (
                      <Badge variant="warning">Tidak ada acara</Badge>
                    )}
                  </TableCell>
                  <TableCell role="cell">
                    <RsvpStatusBadge status={item.rsvpStatus} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden text-right tabular-nums md:table-cell"
                  >
                    {item.inviteeCount}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden py-2 whitespace-nowrap md:table-cell"
                  >
                    <OpenedValue
                      count={item.openCount}
                      at={item.lastOpenedAt}
                    />
                  </TableCell>
                  <TableCell role="cell" className="py-2 pr-2 text-right">
                    <InvitationRowSharing
                      invitationId={item.id}
                      publicInvitationOrigin={
                        item.status === "ACTIVE"
                          ? (data.publicInvitationOrigin ?? undefined)
                          : undefined
                      }
                      menuLabel={`Aksi untuk ${item.displayName}`}
                    >
                      <RowLinks
                        id={item.id}
                        active={item.status === "ACTIVE"}
                        checkEvents={needsEvents}
                      />
                    </InvitationRowSharing>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pagination
        aria-label="Navigasi halaman undangan"
        className="mx-0 flex-wrap items-center justify-between gap-3"
      >
        <p className="text-sm text-muted-foreground tabular-nums">
          {items.length
            ? `${first}–${first + items.length - 1} dari ${page.totalItems} undangan`
            : `${page.totalItems} undangan`}
        </p>
        <div className="flex items-center gap-2">
          <ListPageSize action="/invitations" query={query} />
          <PaginationContent>
            <PaginationItem>
              <PageLink
                label="Sebelumnya"
                href={page.number > 1 ? listHref(query, page.number - 1) : null}
              >
                <ChevronLeftIcon aria-hidden="true" />
              </PageLink>
            </PaginationItem>
            <PaginationItem>
              <PageLink
                label="Berikutnya"
                href={
                  page.number < page.totalPages
                    ? listHref(query, page.number + 1)
                    : null
                }
              >
                <ChevronRightIcon aria-hidden="true" />
              </PageLink>
            </PaginationItem>
          </PaginationContent>
        </div>
      </Pagination>
    </section>
  );
}
function PageLink({
  label,
  href,
  children,
}: {
  label: string;
  href: string | null;
  children: ReactNode;
}) {
  return href ? (
    <PaginationLink size="icon" href={href} aria-label={label}>
      {children}
    </PaginationLink>
  ) : (
    <Button variant="ghost" size="icon" disabled aria-label={label}>
      {children}
    </Button>
  );
}
// Archived invitations cannot be edited, so their menu links to the detail page only.
function RowLinks({
  id,
  active,
  checkEvents,
}: {
  id: string;
  active: boolean;
  checkEvents: boolean;
}) {
  return (
    <>
      <DropdownMenuItem asChild>
        <Link href={`/invitations/${id}`} prefetch={false}>
          Lihat
        </Link>
      </DropdownMenuItem>
      {active && (
        <DropdownMenuItem asChild>
          <Link href={`/invitations/${id}/edit`} prefetch={false}>
            Ubah
          </Link>
        </DropdownMenuItem>
      )}
      {checkEvents && (
        <DropdownMenuItem asChild>
          <Link
            href={`/invitations/${id}#eligible-events-title`}
            prefetch={false}
          >
            {active ? "Periksa acara" : "Lihat acara"}
          </Link>
        </DropdownMenuItem>
      )}
    </>
  );
}
export async function InvitationResults({
  query,
  read = getInvitations(query),
}: {
  query: InvitationQuery;
  read?: ReturnType<typeof getInvitations>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href={listHref(query, query.page)}
      />
    );
  return (
    <>
      <InvitationOverview overview={result.data.overview} />
      <InvitationFilters
        query={query}
        events={result.data.overview.events.map(({ id, name, isActive }) => ({
          id,
          name,
          isActive,
        }))}
        rsvp={result.data.overview.rsvp}
      />
      <InvitationList data={result.data} query={query} />
    </>
  );
}
