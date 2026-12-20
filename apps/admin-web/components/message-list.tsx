import { formatWib } from "../src/forms/wib-date-time";
import Link from "next/link";
import { withListReturn } from "../lib/list-return";
import type { AdminGuestMessageListResponse } from "@wedding-invitation/api-client/src/index";
import { SessionEndedRedirect } from "./session-ended-redirect";
import { getGuestMessages } from "../src/messages/server-messages";
import { messageListHref, type MessageQuery } from "../src/messages/query";
import { BulkActions, SelectAllRows, SelectRow } from "./bulk-actions";
import { ListFooter } from "./list-footer";
import { PageError, ReadError } from "./page-error";
import { InfoTip } from "./info-tip";
import { MessageStatusBadge } from "./status-badge";
import { MessageModerationActions } from "./message-moderation-actions";
import { ClampedText } from "./clamped-text";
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

export function MessageReadError({
  notFound,
  ...props
}: {
  forbidden?: boolean;
  href: string;
  notFound?: boolean;
}) {
  return notFound ? (
    <PageError
      title="Undangan tidak ditemukan"
      link={{ href: "/messages", label: "Lihat semua ucapan" }}
    >
      Undangan yang diminta tidak ditemukan.
    </PageError>
  ) : (
    <ReadError subject="ucapan" {...props} />
  );
}

function DateValue({ value }: { value: string }) {
  return <time dateTime={value}>{formatWib(value)}</time>;
}

type Item = AdminGuestMessageListResponse["items"][number];

function signature(item: Item) {
  return item.nameMode === "ANONYMOUS"
    ? "Tanpa nama"
    : (item.authorName ?? "Tanpa nama");
}

// Names the message itself: one household can leave several.
function deleteName(item: Item) {
  const chars = Array.from(item.message.trim().replace(/\s+/g, " "));
  const excerpt =
    chars.length > 60
      ? `${chars.slice(0, 60).join("").trimEnd()}…`
      : chars.join("");
  return `“${excerpt}” dari ${item.invitation.displayName}`;
}

const LEGACY = "Ucapan lama, tidak masuk galeri";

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
          <Link
            href={withListReturn(
              `/invitations/${query.invitationId}`,
              refreshHref,
            )}
            prefetch={false}
          >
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
        <BulkActions
          key={refreshHref}
          kind="message"
          deleteIds={items.map((item) => item.id)}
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
                    Moderasi
                    <InfoTip
                      label="Tentang kolom Moderasi"
                      text="Tampil hanya berarti tidak disembunyikan. Galeri memuat ucapan dari undangan aktif, kecuali ucapan lama yang tamunya belum memilih cara menampilkan nama."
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
                      href={withListReturn(
                        `/invitations/${item.invitation.id}`,
                        refreshHref,
                      )}
                      prefetch={false}
                    >
                      {item.invitation.displayName}
                    </Link>
                    {/* Below md the Moderasi column is hidden: every row states its moderation here. */}
                    <span className="mt-1 flex flex-col items-start gap-1 text-xs text-muted-foreground md:hidden">
                      <MessageStatusBadge hidden={item.isHidden} />
                      {item.nameMode === null && <span>{LEGACY}</span>}
                    </span>
                  </TableHead>
                  <TableCell
                    role="cell"
                    className="py-2 align-top whitespace-normal"
                  >
                    <ClampedText
                      text={item.message}
                      testId="guest-message-text"
                      clamp="line-clamp-3 md:line-clamp-2"
                      className="max-w-md"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {signature(item)}
                    </p>
                    {/* The Dibuat column starts at lg. */}
                    <p className="text-xs text-muted-foreground tabular-nums lg:hidden">
                      <DateValue value={item.createdAt} />
                    </p>
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden py-2 align-top md:table-cell"
                  >
                    <MessageStatusBadge hidden={item.isHidden} />
                    {item.nameMode === null && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {LEGACY}
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden py-2 align-top whitespace-nowrap tabular-nums lg:table-cell"
                  >
                    <DateValue value={item.createdAt} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="py-2 align-top [&_button]:-my-2"
                  >
                    <MessageModerationActions
                      csrfToken={csrfToken}
                      isHidden={item.isHidden}
                      legacy={item.nameMode === null}
                      messageId={item.id}
                      refreshHref={refreshHref}
                      name={deleteName(item)}
                      sender={`${signature(item)} · ${item.invitation.displayName}`}
                      message={item.message}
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
        </BulkActions>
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
  if (result.kind === "unauthenticated") return <SessionEndedRedirect />;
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
