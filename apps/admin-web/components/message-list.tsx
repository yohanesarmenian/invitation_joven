import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminGuestMessageListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getGuestMessages } from "../src/messages/server-messages";
import { messageListHref, type MessageQuery } from "../src/messages/query";
import { BulkDelete, SelectAllRows, SelectRow } from "./bulk-delete";
import { ListFooter } from "./list-footer";
import { InfoTip } from "./info-tip";
import { MessageStatusBadge } from "./status-badge";
import { MessageModerationActions } from "./message-moderation-actions";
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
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
      <h2 className="text-base font-semibold">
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
  const { page } = data;
  const { items } = data;
  const scopedInvitation = query.invitationId
    ? data.items.find((item) => item.invitation.id === query.invitationId)
        ?.invitation
    : undefined;
  const filtered =
    query.hidden !== "all" ||
    Boolean(query.invitationId) ||
    Boolean(query.search);
  // Past the last page: the API returned nothing although the list has rows.
  const beyond = !data.items.length && page.totalItems > 0;
  const refreshHref = messageListHref(query, query.page);
  return (
    <section
      aria-label="Hasil pencarian ucapan tamu"
      className="flex flex-col gap-3"
    >
      {query.invitationId && (
        <p className="text-sm text-muted-foreground">
          Khusus undangan{" "}
          <Link href={`/invitations/${query.invitationId}`} prefetch={false}>
            {scopedInvitation?.displayName ?? "ini"}
          </Link>
          .
        </p>
      )}
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h3>
                {beyond
                  ? "Tidak ada ucapan di halaman ini"
                  : filtered
                    ? "Tidak ada ucapan yang cocok"
                    : "Belum ada ucapan"}
              </h3>
            </EmptyTitle>
            <EmptyDescription>
              {beyond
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
                  beyond
                    ? messageListHref(query, 1)
                    : filtered
                      ? "/messages"
                      : "/"
                }
                prefetch={false}
              >
                {beyond
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Kembali ke Dashboard"}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <BulkDelete
          key={refreshHref}
          kind="message"
          eligibleIds={items.map((item) => item.id)}
          rowCount={items.length}
          page={page.number}
          previousHref={messageListHref(query, page.number - 1)}
          csrfToken={csrfToken}
        >
          {/* The region scrolls a too-narrow table so the page itself never scrolls sideways. */}
          <Table
            containerClassName="rounded-lg border"
            containerProps={{
              role: "region",
              "aria-label": "Tabel ucapan tamu",
              tabIndex: 0,
            }}
            role="table"
          >
            <TableCaption className="sr-only">
              Ucapan tamu, undangan terkait, dan pilihan moderasi
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="w-px pr-0 sm:pr-0"
                >
                  <SelectAllRows />
                </TableHead>
                <TableHead scope="col" role="columnheader" className="md:w-56">
                  Undangan
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Ucapan
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-36 md:table-cell"
                >
                  <span className="inline-flex items-center gap-1">
                    Status
                    <InfoTip
                      label="Tentang kolom Status"
                      text="Hanya ucapan dari undangan aktif dengan pilihan nama yang dapat muncul di galeri. Ucapan tersembunyi dan ucapan lama yang privat tetap di luar galeri."
                    />
                  </span>
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-36 lg:table-cell"
                >
                  <span className="inline-flex items-center gap-1">
                    Dibuat
                    <InfoTip
                      label="Tentang kolom Dibuat"
                      text="Waktu dalam WIB."
                    />
                  </span>
                </TableHead>
                <TableHead scope="col" role="columnheader" className="w-10">
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {items.map((item) => (
                <TableRow key={item.id} role="row">
                  <TableCell
                    role="cell"
                    className="py-2 pr-0 align-top sm:pr-0"
                  >
                    <SelectRow
                      id={item.id}
                      name={`ucapan dari ${item.invitation.displayName}`}
                    />
                  </TableCell>
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="py-2 align-top font-normal whitespace-normal md:w-56"
                  >
                    <Link
                      className="block font-medium wrap-anywhere"
                      href={`/invitations/${item.invitation.id}`}
                      prefetch={false}
                    >
                      {item.invitation.displayName}
                    </Link>
                    {/* Below md the Status column is hidden: only the exception shows here. */}
                    {item.isHidden && (
                      <span className="mt-1 block md:hidden">
                        <MessageStatusBadge hidden />
                      </span>
                    )}
                  </TableHead>
                  <TableCell
                    role="cell"
                    className="py-2 align-top whitespace-normal"
                  >
                    <p
                      data-testid="guest-message-text"
                      className="line-clamp-2 max-w-md whitespace-pre-wrap wrap-anywhere"
                      title={item.message}
                    >
                      {item.message}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {signature(item)}
                    </p>
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden py-2 align-top md:table-cell"
                  >
                    <MessageStatusBadge hidden={item.isHidden} />
                    {item.nameMode === null && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        Ucapan lama · privat
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden py-2 align-top whitespace-nowrap tabular-nums lg:table-cell"
                  >
                    <DateValue value={item.createdAt} />
                  </TableCell>
                  <TableCell role="cell" className="py-2 align-top">
                    <MessageModerationActions
                      csrfToken={csrfToken}
                      isHidden={item.isHidden}
                      legacy={item.nameMode === null}
                      messageId={item.id}
                      refreshHref={refreshHref}
                      name={`Ucapan dari ${item.invitation.displayName}`}
                      menuLabel={`Aksi untuk ucapan dari ${item.invitation.displayName}`}
                      deletedHref={`${messageListHref(
                        query,
                        // The last row of a later page would leave that page empty.
                        data.items.length === 1 && page.number > 1
                          ? page.number - 1
                          : page.number,
                      )}&deleted=1`}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </BulkDelete>
      )}
      {data.items.length > 0 && (
        <ListFooter
          label="Navigasi halaman ucapan"
          noun="ucapan"
          page={page}
          shown={data.items.length}
          href={(n) => messageListHref(query, n)}
          action="/messages"
          query={query}
        />
      )}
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
