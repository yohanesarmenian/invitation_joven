import { ListFooter } from "./list-footer";
import { InfoTip } from "./info-tip";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminRsvpListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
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
import { Alert } from "./ui/alert";

export function RsvpReadError({
  forbidden,
  href,
}: {
  forbidden?: boolean;
  href: string;
}) {
  return (
    <Alert variant="error" className="flex flex-col items-start gap-2">
      <h2 className="text-base font-semibold">
        {forbidden ? "Akses RSVP tidak tersedia" : "RSVP belum dapat dimuat"}
      </h2>
      <p>
        {forbidden
          ? "Akun Anda tidak memiliki akses ke informasi ini."
          : "Coba lagi. Belum ada perubahan yang disimpan."}
      </p>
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

function DateValue({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))}</time>;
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
                      : "/"
                }
                prefetch={false}
              >
                {page.totalItems > 0
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Kembali ke Dashboard"}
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
                className="hidden w-44 xl:table-cell"
              >
                Dibuat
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
                    href={`/rsvps/${item.id}`}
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
                  <RsvpStatusBadge status={item.status} />
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden text-right tabular-nums md:table-cell"
                >
                  {item.attendeeCount}
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden text-right tabular-nums md:table-cell"
                >
                  {item.attendingEventCount}
                </TableCell>
                <TableCell role="cell" className="hidden lg:table-cell">
                  {item.submittedByAdmin ? "Pemilik" : "Tamu"}
                </TableCell>
                <TableCell
                  role="cell"
                  className="hidden whitespace-nowrap tabular-nums xl:table-cell"
                >
                  <DateValue value={item.createdAt} />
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
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <RsvpReadError
        forbidden={result.kind === "forbidden"}
        href={rsvpListHref(query, query.page)}
      />
    );
  return <RsvpList data={result.data} query={query} />;
}
