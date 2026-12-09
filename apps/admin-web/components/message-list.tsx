import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminGuestMessageListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getGuestMessages } from "../src/messages/server-messages";
import { messageListHref, type MessageQuery } from "../src/messages/query";
import { DeleteAdminRecord } from "./delete-admin-record";
import { MessageModerationActions } from "./message-moderation-actions";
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

export function MessageReadError({
  forbidden,
  href,
  notFound,
}: {
  forbidden?: boolean;
  href: string;
  notFound?: boolean;
}) {
  return (
    <Alert variant="error" className="flex flex-col items-start gap-2">
      <h2 className="text-lg font-semibold">
        {notFound
          ? "Undangan tidak ditemukan"
          : forbidden
            ? "Akses ucapan tidak tersedia"
            : "Ucapan belum dapat dimuat"}
      </h2>
      <p>
        {notFound
          ? "Undangan yang diminta tidak ditemukan."
          : forbidden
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

function filterDescription(query: MessageQuery) {
  const visibility =
    query.hidden === "all"
      ? "semua status moderasi"
      : query.hidden === "visible"
        ? "status tidak disembunyikan"
        : "status disembunyikan";
  return query.invitationId
    ? `${visibility} untuk undangan ini`
    : `${visibility} untuk semua undangan`;
}

function signature(item: AdminGuestMessageListResponse["items"][number]) {
  if (item.nameMode === "ANONYMOUS") return "Tanpa nama";
  return item.authorName ?? "Nama tidak diisi";
}

export function MessageList({
  csrfToken,
  data,
  query,
}: {
  csrfToken: string;
  data: AdminGuestMessageListResponse;
  query: MessageQuery;
}) {
  const { items, page } = data;
  const scopedInvitation = query.invitationId
    ? items.find((item) => item.invitation.id === query.invitationId)
        ?.invitation
    : undefined;
  const filtered = query.hidden !== "all" || Boolean(query.invitationId);
  const refreshHref = messageListHref(query, query.page);
  return (
    <section
      aria-label="Hasil pencarian ucapan tamu"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">
          {scopedInvitation?.displayName ?? "Ucapan tamu"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {page.totalItems} ucapan dalam {filterDescription(query)}
        </p>
        {query.invitationId && (
          <p className="text-sm text-muted-foreground">
            Khusus undangan{" "}
            <Link href={`/invitations/${query.invitationId}`} prefetch={false}>
              {scopedInvitation?.displayName ?? query.invitationId}
            </Link>
            .
          </p>
        )}
      </div>
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h3>
                {page.totalItems > 0
                  ? "Tidak ada ucapan di halaman ini"
                  : filtered
                    ? "Tidak ada ucapan yang cocok"
                    : "Belum ada ucapan"}
              </h3>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat ucapan."
                : filtered
                  ? "Coba filter lain atau hapus filter."
                  : "Ucapan muncul di sini setelah tamu mengirimnya melalui undangan."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="secondary">
              <Link
                href={
                  page.totalItems > 0
                    ? messageListHref(query, 1)
                    : filtered
                      ? "/messages"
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
          <p className="text-sm text-muted-foreground" id="message-table-help">
            Hanya ucapan dari undangan aktif dengan pilihan nama yang dapat
            muncul di galeri. Ucapan tersembunyi dan ucapan lama yang privat
            tetap di luar galeri. Waktu dalam WIB.
          </p>
          <Table
            containerProps={{
              role: "region",
              "aria-label": "Tabel ucapan tamu",
              "aria-describedby": "message-table-help",
              tabIndex: 0,
            }}
          >
            <TableCaption className="sr-only">
              Ucapan tamu, undangan terkait, dan pilihan moderasi
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Penerima undangan</TableHead>
                <TableHead scope="col">Nama pada ucapan</TableHead>
                <TableHead scope="col">Ucapan</TableHead>
                <TableHead scope="col">Visibilitas</TableHead>
                <TableHead scope="col">Dibuat</TableHead>
                <TableHead scope="col">Moderasi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableHead
                    scope="row"
                    className="h-auto min-w-48 py-2 align-top whitespace-normal"
                  >
                    <Link
                      href={`/invitations/${item.invitation.id}`}
                      prefetch={false}
                    >
                      {item.invitation.displayName}
                    </Link>
                    <span className="block font-normal wrap-anywhere text-muted-foreground">
                      {item.invitation.id}
                    </span>
                  </TableHead>
                  <TableCell className="min-w-32">{signature(item)}</TableCell>
                  <TableCell className="min-w-64">
                    <p
                      data-testid="guest-message-text"
                      className="whitespace-pre-wrap wrap-anywhere"
                    >
                      {item.message}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <Badge>
                        {item.isHidden
                          ? "Disembunyikan"
                          : "Tidak disembunyikan"}
                      </Badge>
                      {item.nameMode === null && (
                        <span className="text-muted-foreground">
                          Ucapan lama · privat
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <DateValue value={item.createdAt} />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-2">
                      <MessageModerationActions
                        csrfToken={csrfToken}
                        isHidden={item.isHidden}
                        legacy={item.nameMode === null}
                        messageId={item.id}
                        refreshHref={refreshHref}
                      />
                      <DeleteAdminRecord
                        kind="message"
                        id={item.id}
                        name={`Ucapan dari ${item.invitation.displayName}`}
                        menuLabel={`Aksi untuk ucapan dari ${item.invitation.displayName}`}
                        csrfToken={csrfToken}
                        deletedHref={`${messageListHref(
                          query,
                          // The last row of a later page would leave that page empty.
                          items.length === 1 && page.number > 1
                            ? page.number - 1
                            : page.number,
                        )}&deleted=1`}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
      <Pagination
        aria-label="Navigasi halaman ucapan"
        className="flex-wrap items-center justify-between gap-4"
      >
        <p className="text-sm text-muted-foreground">
          Halaman {page.number} dari {page.totalPages}
        </p>
        <PaginationContent>
          <PaginationItem>
            {page.number > 1 ? (
              <PaginationLink
                size="default"
                href={messageListHref(query, page.number - 1)}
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
                href={messageListHref(query, page.number + 1)}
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

export async function MessageResults({
  csrfToken,
  query,
  read = getGuestMessages(query),
}: {
  csrfToken: string;
  query: MessageQuery;
  read?: ReturnType<typeof getGuestMessages>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <MessageReadError
        forbidden={result.kind === "forbidden"}
        notFound={result.kind === "not-found"}
        href={messageListHref(query, query.page)}
      />
    );
  return <MessageList csrfToken={csrfToken} data={result.data} query={query} />;
}
