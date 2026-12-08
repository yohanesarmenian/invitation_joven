import { ListPageSize } from "./list-page-size";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminRsvpListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { getRsvps } from "../src/rsvps/server-rsvps";
import { rsvpListHref, type RsvpQuery } from "../src/rsvps/query";
import { Button } from "./ui/button";

export function RsvpReadError({
  forbidden,
  href,
}: {
  forbidden?: boolean;
  href: string;
}) {
  return (
    <section className="dashboard-error" role="alert">
      <h2>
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
    <section aria-label="Hasil pencarian RSVP" className="invitation-results">
      <div className="results-heading">
        <h2>Tanggapan tersimpan</h2>
        <p>
          {page.totalItems} RSVP
          {filtered ? " sesuai pencarian dan filter" : " seluruhnya"}
        </p>
      </div>
      {!items.length ? (
        <div className="invitation-empty">
          <h3>
            {page.totalItems > 0
              ? "Tidak ada RSVP di halaman ini"
              : filtered
                ? "Tidak ada RSVP yang cocok"
                : "Belum ada tanggapan"}
          </h3>
          <p>
            {page.totalItems > 0
              ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat RSVP."
              : filtered
                ? "Coba pencarian lain atau hapus filter."
                : "Tanggapan tamu akan muncul di sini. Buka Undangan untuk menindaklanjuti keluarga yang belum menjawab."}
          </p>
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
        </div>
      ) : (
        <>
          <p className="hint" id="rsvp-table-help">
            Waktu ditampilkan dalam WIB (UTC+07:00). Pada layar kecil, geser
            tabel ke samping.
          </p>
          <div
            className="invitation-table-scroll"
            role="region"
            aria-label="Tabel RSVP"
            aria-describedby="rsvp-table-help"
            tabIndex={0}
          >
            <table className="invitation-table">
              <caption className="sr-only">
                Tanggapan dan kehadiran tamu per undangan
              </caption>
              <thead>
                <tr>
                  <th scope="col">Undangan</th>
                  <th scope="col">RSVP</th>
                  <th scope="col">Jumlah tamu</th>
                  <th scope="col">Acara yang dihadiri</th>
                  <th scope="col">Dikirim oleh</th>
                  <th scope="col">Dibuat</th>
                  <th scope="col">Diperbarui</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link href={`/rsvps/${item.id}`} prefetch={false}>
                        {item.invitation.displayName}
                      </Link>
                      <span className="greeting-name">
                        {item.invitation.status === "ACTIVE"
                          ? "Undangan aktif"
                          : "Undangan diarsipkan"}
                      </span>
                    </th>
                    <td>
                      <span className="status-label">
                        {statusLabel(item.status)}
                      </span>
                    </td>
                    <td>{item.attendeeCount}</td>
                    <td>{item.attendingEventCount}</td>
                    <td>{item.submittedByAdmin ? "OWNER" : "Tamu"}</td>
                    <td>
                      <DateValue value={item.createdAt} />
                    </td>
                    <td>
                      <DateValue value={item.updatedAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <nav className="invitation-pagination" aria-label="Navigasi halaman RSVP">
        <ListPageSize action="/rsvps" query={query} />
        <p>
          Halaman {page.number} dari {page.totalPages}
        </p>
        <div>
          {page.number > 1 ? (
            <Link prefetch={false} href={rsvpListHref(query, page.number - 1)}>
              Sebelumnya
            </Link>
          ) : (
            <span aria-disabled="true">Sebelumnya</span>
          )}
          {page.number < page.totalPages ? (
            <Link prefetch={false} href={rsvpListHref(query, page.number + 1)}>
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
