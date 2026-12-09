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
import { sideLabel } from "../src/invitations/side";
import { Alert } from "./ui/alert";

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
}: {
  overview: AdminInvitationListResponse["overview"];
}) {
  const metrics = [
    ["Keluarga", overview.households],
    ["Tamu terdaftar", overview.namedGuests],
    ["Sudah dibuka", overview.opened],
    ["Belum dibuka", overview.unopened],
    ["Hadir", overview.rsvp.accepted],
    ["Belum menjawab", overview.rsvp.pending],
    ["Tidak hadir", overview.rsvp.declined],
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
        Semua keluarga aktif, termasuk yang berada di luar filter atau halaman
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
      <h3 className="text-base font-medium">Keluarga yang diundang per sesi</h3>
      <p className="text-sm text-muted-foreground">
        Satu keluarga bisa diundang ke beberapa sesi.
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
                {!event.isActive && " · Tidak aktif"}
              </span>
              <strong>{event.eligibleHouseholds}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p>Belum ada sesi pernikahan dalam daftar acara.</p>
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
                  : "Buat undangan pertama untuk mulai mengelola daftar tamu."}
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
                    ? "Hapus pencarian dan filter"
                    : "Buat undangan"}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" id="table-help">
            Waktu ditampilkan dalam WIB (UTC+07:00). Pilih undangan untuk
            mengelola tamu, tautan, dan pengaturannya.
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
                  "Sesi yang dapat dihadiri",
                  "RSVP",
                  "Tamu terdaftar",
                  "Riwayat pembukaan",
                  "Bagikan",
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
                    className="h-auto min-w-48 py-2 align-top whitespace-normal"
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
                      <span
                        className="text-xs font-normal text-muted-foreground"
                        aria-hidden="true"
                      >
                        Kelola undangan <span>↗</span>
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
                    <Badge
                      variant={item.status === "ARCHIVED" ? "muted" : "default"}
                    >
                      {item.status === "ACTIVE" ? "Aktif" : "Diarsipkan"}
                    </Badge>
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="min-w-40"
                    data-testid="invitation-eligibility"
                  >
                    <InvitationSessionLabels
                      sessions={item.eligibleEvents}
                      empty="Tidak ada sesi yang dapat dihadiri"
                    />
                    {(!item.eligibleEvents.length ||
                      item.eligibleEvents.length > MAX_ELIGIBLE_SESSIONS) && (
                      <div className="mt-1 flex flex-col items-start gap-1">
                        {item.eligibleEvents.length > MAX_ELIGIBLE_SESSIONS && (
                          <span>
                            Undangan lama ini mencakup lebih dari dua sesi.
                          </span>
                        )}
                        <Link
                          className="inline-flex min-h-11 items-center"
                          href={`/invitations/${item.id}#eligible-events-title`}
                          prefetch={false}
                        >
                          {item.status === "ACTIVE"
                            ? "Periksa akses sesi"
                            : "Lihat akses sesi"}
                        </Link>
                      </div>
                    )}
                  </TableCell>
                  <TableCell role="cell">
                    <Badge
                      variant={
                        item.rsvpStatus === "ACCEPTED" ? "default" : "muted"
                      }
                      data-rsvp-status={item.rsvpStatus}
                    >
                      {item.rsvpStatus === "PENDING"
                        ? "Belum menjawab"
                        : item.rsvpStatus === "ACCEPTED"
                          ? "Hadir"
                          : "Tidak hadir"}
                    </Badge>
                  </TableCell>
                  <TableCell role="cell">{item.inviteeCount}</TableCell>
                  <TableCell role="cell" className="min-w-36">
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
                              empty="Bawaan pernikahan"
                            />
                          </dd>
                        </dl>
                      </CollapsibleContent>
                    </Collapsible>
                  </TableCell>
                  <TableCell role="cell" className="min-w-40">
                    {item.status !== "ACTIVE" ? (
                      <span>Tidak tersedia untuk undangan yang diarsipkan</span>
                    ) : data.publicInvitationOrigin ? (
                      <InvitationRowSharing
                        invitationId={item.id}
                        publicInvitationOrigin={data.publicInvitationOrigin}
                      />
                    ) : (
                      <span>Undangan tidak dapat dibagikan</span>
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
const disabledPage = buttonVariants({
  variant: "ghost",
  className: "pointer-events-none text-muted-foreground",
});
export async function InvitationResults({ query }: { query: InvitationQuery }) {
  const result = await getInvitations(query);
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
      />
      <InvitationList data={result.data} query={query} />
    </>
  );
}
