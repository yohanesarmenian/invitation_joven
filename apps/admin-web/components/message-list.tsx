import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminGuestMessageListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getGuestMessages } from "../src/messages/server-messages";
import { messageListHref, type MessageQuery } from "../src/messages/query";
import { DeleteAdminRecord } from "./delete-admin-record";
import { MessageModerationActions } from "./message-moderation-actions";
import { Button } from "./ui/button";
import { Table } from "./ui/table";
import { Badge } from "./ui/badge";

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
    <section className="dashboard-error" role="alert">
      <h2>
        {notFound
          ? "Pesan undangan tidak ditemukan"
          : forbidden
            ? "Akses pesan tidak tersedia"
            : "Pesan belum dapat dimuat"}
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
    </section>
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
      aria-label="Hasil pencarian pesan tamu"
      className="invitation-results"
    >
      <div className="results-heading">
        <h2>{scopedInvitation?.displayName ?? "Pesan tamu"}</h2>
        <p>
          {page.totalItems} pesan dalam {filterDescription(query)}
        </p>
        {query.invitationId && (
          <p className="hint">
            Khusus undangan{" "}
            <Link href={`/invitations/${query.invitationId}`} prefetch={false}>
              {scopedInvitation?.displayName ?? query.invitationId}
            </Link>
            .
          </p>
        )}
      </div>
      {!items.length ? (
        <div className="invitation-empty">
          <h3>
            {page.totalItems > 0
              ? "Tidak ada pesan di halaman ini"
              : filtered
                ? "Tidak ada pesan yang cocok"
                : "Belum ada pesan tamu"}
          </h3>
          <p>
            {page.totalItems > 0
              ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat pesan."
              : filtered
                ? "Hapus atau ubah filter pesan."
                : "Pesan muncul di sini setelah tamu mengirimnya melalui undangan."}
          </p>
          <Link
            href={
              page.totalItems > 0 || filtered ? messageListHref(query, 1) : "/"
            }
            prefetch={false}
          >
            {page.totalItems > 0 || filtered
              ? "Halaman pertama"
              : "Kembali ke Dashboard"}
          </Link>
        </div>
      ) : (
        <>
          <p className="hint" id="message-table-help">
            Hanya pesan dari undangan aktif dengan pilihan nama yang dapat
            muncul di galeri. Pesan tersembunyi dan pesan lama yang privat tetap
            di luar galeri. Waktu dalam WIB.
          </p>
          <Table
            containerClassName="mt-4"
            containerProps={{
              role: "region",
              "aria-label": "Tabel pesan tamu",
              "aria-describedby": "message-table-help",
              tabIndex: 0,
            }}
            className="invitation-table message-table"
          >
            <caption className="sr-only">
              Pesan tamu, undangan terkait, dan pilihan moderasi
            </caption>
            <thead>
              <tr>
                <th scope="col">Penerima undangan</th>
                <th scope="col">Nama pada ucapan</th>
                <th scope="col">Pesan</th>
                <th scope="col">Visibilitas</th>
                <th scope="col">Dibuat</th>
                <th scope="col">Moderasi</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <th scope="row">
                    <Link
                      href={`/invitations/${item.invitation.id}`}
                      prefetch={false}
                    >
                      {item.invitation.displayName}
                    </Link>
                    <span className="greeting-name">{item.invitation.id}</span>
                  </th>
                  <td>{signature(item)}</td>
                  <td>
                    <p className="guest-message-text">{item.message}</p>
                  </td>
                  <td>
                    <Badge>
                      {item.isHidden ? "Disembunyikan" : "Tidak disembunyikan"}
                    </Badge>
                    {item.nameMode === null && (
                      <span className="greeting-name">Pesan lama · privat</span>
                    )}
                  </td>
                  <td>
                    <DateValue value={item.createdAt} />
                  </td>
                  <td>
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
                      name={`Pesan dari ${item.invitation.displayName}`}
                      csrfToken={csrfToken}
                      deletedHref={`${messageListHref(
                        query,
                        // The last row of a later page would leave that page empty.
                        items.length === 1 && page.number > 1
                          ? page.number - 1
                          : page.number,
                      )}&deleted=1`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
      <nav
        className="invitation-pagination"
        aria-label="Navigasi halaman pesan"
      >
        <p>
          Halaman {page.number} dari {page.totalPages}
        </p>
        <div>
          {page.number > 1 ? (
            <Link
              prefetch={false}
              href={messageListHref(query, page.number - 1)}
            >
              Sebelumnya
            </Link>
          ) : (
            <span aria-disabled="true">Sebelumnya</span>
          )}
          {page.number < page.totalPages ? (
            <Link
              prefetch={false}
              href={messageListHref(query, page.number + 1)}
            >
              Berikutnya
            </Link>
          ) : (
            <span aria-disabled="true">Berikutnya</span>
          )}
        </div>
      </nav>
    </section>
  );
}

export async function MessageResults({
  csrfToken,
  query,
}: {
  csrfToken: string;
  query: MessageQuery;
}) {
  const result = await getGuestMessages(query);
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
