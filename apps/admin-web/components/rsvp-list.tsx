import { ListPageSize } from "./list-page-size";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminRsvpListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getRsvps } from "../src/rsvps/server-rsvps";
import { rsvpListHref, type RsvpQuery } from "../src/rsvps/query";
import { Button } from "./ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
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
      <h2 className="text-lg font-semibold">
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

const disabledPageLink =
  "inline-flex min-h-9 items-center gap-1.5 px-4 text-sm font-medium text-muted-foreground";

function statusLabel(status: "PENDING" | "ACCEPTED" | "DECLINED") {
  return status === "PENDING"
    ? "Belum menjawab"
    : status === "ACCEPTED"
      ? "Hadir"
      : "Tidak hadir";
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
    <section aria-label="Hasil pencarian RSVP" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Tanggapan tersimpan</h2>
        <p className="text-sm text-muted-foreground">
          {page.totalItems} RSVP
          {filtered ? " sesuai pencarian dan filter" : " seluruhnya"}
        </p>
      </div>
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h3>
                {page.totalItems > 0
                  ? "Tidak ada RSVP di halaman ini"
                  : filtered
                    ? "Tidak ada RSVP yang cocok"
                    : "Belum ada tanggapan"}
              </h3>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat RSVP."
                : filtered
                  ? "Coba pencarian lain atau hapus filter."
                  : "Tanggapan tamu akan muncul di sini. Buka Undangan untuk menindaklanjuti keluarga yang belum menjawab."}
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
        <>
          <p className="text-sm text-muted-foreground" id="rsvp-table-help">
            Waktu ditampilkan dalam WIB (UTC+07:00). Pada layar kecil, geser
            tabel ke samping.
          </p>
          <Table
            containerProps={{
              role: "region",
              "aria-label": "Tabel RSVP",
              "aria-describedby": "rsvp-table-help",
              tabIndex: 0,
            }}
          >
            <TableCaption className="sr-only">
              Tanggapan dan kehadiran tamu per undangan
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Undangan</TableHead>
                <TableHead scope="col">RSVP</TableHead>
                <TableHead scope="col">Jumlah tamu</TableHead>
                <TableHead scope="col">Acara yang dihadiri</TableHead>
                <TableHead scope="col">Dikirim oleh</TableHead>
                <TableHead scope="col">Dibuat</TableHead>
                <TableHead scope="col">Diperbarui</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableHead
                    scope="row"
                    className="h-auto min-w-48 py-2 align-top whitespace-normal"
                  >
                    <Link href={`/rsvps/${item.id}`} prefetch={false}>
                      {item.invitation.displayName}
                    </Link>
                    <span className="block font-normal text-muted-foreground">
                      {item.invitation.status === "ACTIVE"
                        ? "Undangan aktif"
                        : "Undangan diarsipkan"}
                    </span>
                  </TableHead>
                  <TableCell>
                    <Badge
                      variant={item.status === "ACCEPTED" ? "default" : "muted"}
                    >
                      {statusLabel(item.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>{item.attendeeCount}</TableCell>
                  <TableCell>{item.attendingEventCount}</TableCell>
                  <TableCell>
                    {item.submittedByAdmin ? "OWNER" : "Tamu"}
                  </TableCell>
                  <TableCell>
                    <DateValue value={item.createdAt} />
                  </TableCell>
                  <TableCell>
                    <DateValue value={item.updatedAt} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <Pagination
        aria-label="Navigasi halaman RSVP"
        className="flex-wrap items-center justify-between gap-4"
      >
        <ListPageSize action="/rsvps" query={query} />
        <p className="text-sm text-muted-foreground">
          Halaman {page.number} dari {page.totalPages}
        </p>
        <PaginationContent>
          <PaginationItem>
            {page.number > 1 ? (
              <PaginationLink
                size="default"
                href={rsvpListHref(query, page.number - 1)}
              >
                <ChevronLeftIcon data-icon="inline-start" />
                Sebelumnya
              </PaginationLink>
            ) : (
              <span aria-disabled="true" className={disabledPageLink}>
                <ChevronLeftIcon data-icon="inline-start" />
                Sebelumnya
              </span>
            )}
          </PaginationItem>
          <PaginationItem>
            {page.number < page.totalPages ? (
              <PaginationLink
                size="default"
                href={rsvpListHref(query, page.number + 1)}
              >
                Berikutnya
                <ChevronRightIcon data-icon="inline-end" />
              </PaginationLink>
            ) : (
              <span aria-disabled="true" className={disabledPageLink}>
                Berikutnya
                <ChevronRightIcon data-icon="inline-end" />
              </span>
            )}
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </section>
  );
}

export async function RsvpResults({ query }: { query: RsvpQuery }) {
  const result = await getRsvps(query);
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
