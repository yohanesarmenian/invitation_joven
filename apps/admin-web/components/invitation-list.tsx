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
import { InvitationSessionLabels } from "./invitation-session-labels";
import { InvitationResultsHeading } from "./invitation-results-heading";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import { Button, buttonVariants } from "./ui/button";
import { Card } from "./ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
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
import { RowActions } from "./row-actions";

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
const dateFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function DateValue({ value, empty }: { value: string | null; empty: string }) {
  return value ? (
    <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
  ) : (
    <span>{empty}</span>
  );
}
function InvitationOverview({
  overview,
  query,
}: {
  overview: AdminInvitationListResponse["overview"];
  query: InvitationQuery;
}) {
  const metrics = [
    ["Undangan", overview.households],
    ["Tamu diundang", overview.namedGuests],
    ["Sudah dibuka", overview.opened],
    ["Belum dibuka", overview.unopened],
  ] as const;
  // RSVP counts apply their filter, like the filter form's submit.
  const rsvpMetrics = [
    ["Hadir", overview.rsvp.accepted, "ACCEPTED"],
    ["Belum menjawab", overview.rsvp.pending, "PENDING"],
    ["Tidak hadir", overview.rsvp.declined, "DECLINED"],
  ] as const;
  return (
    <Card
      variant="paper"
      className="mb-6 flex flex-col gap-2"
      aria-labelledby="invitation-overview-heading"
    >
      <h2 id="invitation-overview-heading" className="text-lg font-medium">
        Ringkasan undangan aktif
      </h2>
      <p className="text-sm text-muted-foreground">
        Semua undangan aktif, termasuk yang berada di luar filter atau halaman
        ini.
      </p>
      <dl className={metricGrid}>
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-md border p-2.5">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className={metricGrid} aria-label="RSVP">
        {rsvpMetrics.map(([label, value, rsvpStatus]) => (
          <li key={label}>
            <Link
              className="flex flex-col rounded-md border p-2.5 hover:bg-muted"
              href={`${listHref({ ...query, rsvpStatus }, 1)}#invitation-results-heading`}
              prefetch={false}
              aria-current={query.rsvpStatus === rsvpStatus || undefined}
            >
              <span className="text-sm text-muted-foreground underline underline-offset-4">
                {label}
              </span>
              <span className="text-2xl font-semibold">{value}</span>
            </Link>
          </li>
        ))}
      </ul>
      <h3 className="text-base font-medium">Undangan per acara</h3>
      <p className="text-sm text-muted-foreground">
        Satu undangan bisa mencakup beberapa acara.
      </p>
      {overview.events.length > 0 ? (
        <ul className={metricGrid}>
          {overview.events.map((event) => (
            <li
              key={event.id}
              className="flex justify-between gap-2 rounded-md border p-2.5 text-sm"
            >
              <span>
                {event.name}
                {!event.isActive && " · Nonaktif"}
              </span>
              <strong>{event.eligibleHouseholds}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p>Belum ada acara.</p>
      )}
    </Card>
  );
}
const metricGrid =
  "my-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2";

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
  return (
    <Card
      aria-label="Hasil pencarian undangan"
      className="mb-6 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <InvitationResultsHeading />
        <p className="text-sm text-muted-foreground">
          {page.totalItems} undangan
          {filtered ? " sesuai pencarian dan filter" : " seluruhnya"}
        </p>
      </div>
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h3>
                {page.totalItems > 0
                  ? "Tidak ada undangan di halaman ini"
                  : filtered
                    ? "Tidak ada undangan yang cocok"
                    : "Belum ada undangan"}
              </h3>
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
        <>
          <p className="text-sm text-muted-foreground" id="table-help">
            Waktu ditampilkan dalam WIB. Pilih undangan untuk mengelola tamu,
            tautan, dan pengaturannya.
          </p>
          {/* The region scrolls narrow tables so the page itself never scrolls sideways. */}
          <Table
            containerProps={{
              role: "region",
              "aria-label": "Tabel undangan",
              "aria-describedby": "table-help",
              tabIndex: 0,
            }}
            className="wrap-normal"
            role="table"
          >
            <TableCaption className="sr-only">
              Status undangan, RSVP, dan riwayat pembukaan
            </TableCaption>
            <TableHeader role="rowgroup" className="[&_th]:whitespace-normal">
              <TableRow role="row">
                {[
                  "Undangan",
                  "Status",
                  "Acara",
                  "RSVP",
                  "Tamu diundang",
                  "Riwayat pembukaan",
                  "Aksi",
                ].map((label) => (
                  <TableHead
                    key={label}
                    scope="col"
                    role="columnheader"
                    className="text-muted-foreground"
                  >
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {items.map((item) => (
                <TableRow key={item.id} role="row">
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="h-auto min-w-38 py-2 align-top whitespace-normal"
                  >
                    {/* One link keeps the guest-name selector and a single tab stop. */}
                    <Link
                      className="inline-flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1"
                      href={`/invitations/${item.id}`}
                      prefetch={false}
                    >
                      <span data-testid="invitation-name">
                        {item.displayName}
                      </span>
                    </Link>
                    {item.greetingName && (
                      <span className="mb-1 block font-normal text-muted-foreground">
                        {item.greetingName}
                      </span>
                    )}
                    <Badge variant={item.side ? "default" : "muted"}>
                      {sideLabel(item.side)}
                    </Badge>
                  </TableHead>
                  <TableCell role="cell">
                    <InvitationStatusBadge status={item.status} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="min-w-38"
                    data-testid="invitation-eligibility"
                  >
                    <InvitationSessionLabels
                      sessions={item.eligibleEvents}
                      empty="Tidak ada acara"
                    />
                    {(!item.eligibleEvents.length ||
                      item.eligibleEvents.length > MAX_ELIGIBLE_SESSIONS) && (
                      <div className="mt-1 flex flex-col items-start gap-1">
                        {item.eligibleEvents.length > MAX_ELIGIBLE_SESSIONS && (
                          <span>
                            Undangan lama ini mencakup lebih dari dua acara.
                          </span>
                        )}
                        <Link
                          className="inline-flex min-h-11 items-center"
                          href={`/invitations/${item.id}#eligible-events-title`}
                          prefetch={false}
                        >
                          {item.status === "ACTIVE"
                            ? "Periksa acara"
                            : "Lihat acara"}
                        </Link>
                      </div>
                    )}
                  </TableCell>
                  <TableCell role="cell">
                    <RsvpStatusBadge status={item.rsvpStatus} />
                  </TableCell>
                  <TableCell role="cell">{item.inviteeCount}</TableCell>
                  <TableCell role="cell">
                    <span>
                      {item.openCount === 0
                        ? "Belum dibuka"
                        : `${item.openCount} kali dibuka`}
                    </span>
                    {/* forceMount keeps the dates in the server HTML; closed content is hidden. */}
                    <Collapsible className="mt-1">
                      <CollapsibleTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="-ml-3 justify-start [&[data-state=open]>svg]:rotate-180"
                        >
                          Riwayat dan batas waktu
                          <ChevronDownIcon data-icon="inline-end" />
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent
                        forceMount
                        className="flex flex-col gap-1 text-sm data-[state=closed]:hidden"
                      >
                        <p className="text-muted-foreground">
                          Pembukaan dihitung saat tautan dikunjungi.
                        </p>
                        <dl>
                          <dt className="font-medium">Terakhir dibuka</dt>
                          <dd className="mb-1.5">
                            <DateValue
                              value={item.lastOpenedAt}
                              empty="Belum dibuka"
                            />
                          </dd>
                          <dt className="font-medium">Batas waktu RSVP</dt>
                          <dd>
                            <DateValue
                              value={item.rsvpDeadlineAt}
                              empty="Ikuti batas waktu umum"
                            />
                          </dd>
                        </dl>
                      </CollapsibleContent>
                    </Collapsible>
                  </TableCell>
                  <TableCell role="cell">
                    {item.status === "ACTIVE" && data.publicInvitationOrigin ? (
                      <InvitationRowSharing
                        invitationId={item.id}
                        publicInvitationOrigin={data.publicInvitationOrigin}
                        menuLabel={`Aksi untuk ${item.displayName}`}
                      >
                        <RowLinks id={item.id} active />
                      </InvitationRowSharing>
                    ) : (
                      <div className="flex items-start gap-1">
                        <span className="py-2">
                          {item.status !== "ACTIVE"
                            ? "Tidak tersedia untuk undangan yang diarsipkan"
                            : "Undangan tidak dapat dibagikan"}
                        </span>
                        <RowActions label={`Aksi untuk ${item.displayName}`}>
                          <RowLinks
                            id={item.id}
                            active={item.status === "ACTIVE"}
                          />
                        </RowActions>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <Pagination
        aria-label="Navigasi halaman undangan"
        className="flex-wrap items-center justify-between gap-4 pt-1"
      >
        <ListPageSize action="/invitations" query={query} />
        <p className="text-sm text-muted-foreground">
          Halaman {page.number} dari {page.totalPages}
        </p>
        <PaginationContent>
          <PaginationItem>
            {page.number > 1 ? (
              <PaginationLink
                size="default"
                href={listHref(query, page.number - 1)}
              >
                <ChevronLeftIcon data-icon="inline-start" />
                Sebelumnya
              </PaginationLink>
            ) : (
              <span aria-disabled="true" className={disabledPage}>
                <ChevronLeftIcon data-icon="inline-start" />
                Sebelumnya
              </span>
            )}
          </PaginationItem>
          <PaginationItem>
            {page.number < page.totalPages ? (
              <PaginationLink
                size="default"
                href={listHref(query, page.number + 1)}
              >
                Berikutnya
                <ChevronRightIcon data-icon="inline-end" />
              </PaginationLink>
            ) : (
              <span aria-disabled="true" className={disabledPage}>
                Berikutnya
                <ChevronRightIcon data-icon="inline-end" />
              </span>
            )}
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </Card>
  );
}
// Archived invitations cannot be edited, so their menu only links to the detail page.
function RowLinks({ id, active }: { id: string; active: boolean }) {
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
    </>
  );
}
const disabledPage = buttonVariants({
  variant: "ghost",
  className: "pointer-events-none text-muted-foreground",
});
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
      <InvitationOverview overview={result.data.overview} query={query} />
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
