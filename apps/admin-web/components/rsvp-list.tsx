import { formatWib } from "../src/forms/wib-date-time";
import { ListFooter } from "./list-footer";
import { ReadError } from "./page-error";
import { InfoTip } from "./info-tip";
import Link from "next/link";
import { withListReturn } from "../lib/list-return";
import type { AdminRsvpListResponse } from "@wedding-invitation/api-client/src/index";
import { SessionEndedRedirect } from "./session-ended-redirect";
import { getRsvps } from "../src/rsvps/server-rsvps";
import { rsvpListHref, type RsvpQuery } from "../src/rsvps/query";
import { Button } from "./ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import { RsvpStatusBadge } from "./status-badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";

export function RsvpReadError(props: { forbidden?: boolean; href: string }) {
  return <ReadError subject="RSVP" {...props} />;
}

function DateValue({ value }: { value: string }) {
  return <time dateTime={value}>{formatWib(value)}</time>;
}

// An unanswered RSVP carries planned counts, not a reply; showing them would read as confirmed headcount.
const answered = (item: AdminRsvpListResponse["items"][number]) =>
  item.status !== "PENDING";

function NoAnswer() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">–</span>
      <span className="sr-only">Belum menjawab</span>
    </span>
  );
}

export function RsvpList({
  data,
  query,
}: {
  data: AdminRsvpListResponse;
  query: RsvpQuery;
}) {
  const { items, page } = data;
  const filtered = Boolean(query.search || query.status || query.eventId);
  return (
    <section aria-label="Hasil pencarian RSVP" className="flex flex-col gap-3">
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h3>
                {page.totalItems > 0
                  ? "Tidak ada RSVP di halaman ini"
                  : filtered
                    ? "Tidak ada RSVP yang cocok"
                    : "Belum ada RSVP"}
              </h3>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat RSVP."
                : filtered
                  ? "Coba pencarian lain atau hapus filter."
                  : "RSVP tamu akan muncul di sini. Buka Undangan untuk melihat siapa yang belum menjawab."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="secondary">
              <Link
                href={
                  page.totalItems > 0
                    ? rsvpListHref(query, 1)
                    : filtered
                      ? "/rsvps"
                      : "/invitations"
                }
                prefetch={false}
              >
                {page.totalItems > 0
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Buka Undangan"}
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
            "aria-label": "Tabel RSVP",
            tabIndex: 0,
          }}
          role="table"
        >
          <TableCaption className="sr-only">
            RSVP dan kehadiran tamu per undangan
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
                className="w-px md:w-36"
              >
                RSVP
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-24 text-right md:table-cell"
              >
                Akan hadir
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-20 text-right md:table-cell"
              >
                Acara
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-28 lg:table-cell"
              >
                Dikirim oleh
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-44 lg:table-cell"
              >
                <span className="inline-flex items-center gap-1">
                  Diperbarui
                  <InfoTip label="Tentang waktu RSVP" text="Waktu dalam WIB." />
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup">
            {items.map((item) => (
              <TableRow key={item.id} role="row">
                <TableHead
                  scope="row"
                  role="rowheader"
                  className="py-2 font-normal whitespace-normal md:min-w-48"
                >
                  <Link
                    className="block font-medium wrap-anywhere"
                    href={withListReturn(
                      `/rsvps/${item.id}`,
                      rsvpListHref(query, query.page),
                    )}
                    prefetch={false}
                  >
                    {item.invitation.displayName}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {item.invitation.status === "ACTIVE"
                      ? "Undangan aktif"
                      : "Undangan diarsipkan"}
                  </span>
                </TableHead>
                <TableCell role="cell">
                  <RsvpStatusBadge
                    status={item.status}
                    rsvpRequired={item.rsvpRequired}
                  />
                  {/* Phones: the headcount the hidden column would show. */}
                  {answered(item) && (
                    <span className="mt-1 block text-xs text-muted-foreground tabular-nums md:hidden">
                      {item.attendeeCount} orang
                    </span>
                  )}
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden text-right tabular-nums md:table-cell"
                >
                  {answered(item) ? item.attendeeCount : <NoAnswer />}
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden text-right tabular-nums md:table-cell"
                >
                  {answered(item) ? item.attendingEventCount : <NoAnswer />}
                </TableCell>
                <TableCell role="cell" className="hidden lg:table-cell">
                  {item.submittedByAdmin ? "Pemilik" : "Tamu"}
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden whitespace-nowrap tabular-nums lg:table-cell"
                >
                  <DateValue value={item.updatedAt} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {items.length > 0 && (
        <ListFooter
          label="Navigasi halaman RSVP"
          noun="RSVP"
          page={page}
          shown={items.length}
          href={(n) => rsvpListHref(query, n)}
          action="/rsvps"
          query={query}
        />
      )}
    </section>
  );
}

export async function RsvpResults({
  query,
  read = getRsvps(query),
}: {
  query: RsvpQuery;
  read?: ReturnType<typeof getRsvps>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") return <SessionEndedRedirect />;
  if (result.kind !== "ready")
    return (
      <RsvpReadError
        forbidden={result.kind === "forbidden"}
        href={rsvpListHref(query, query.page)}
      />
    );
  return <RsvpList data={result.data} query={query} />;
}
