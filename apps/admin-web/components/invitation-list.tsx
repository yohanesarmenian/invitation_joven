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
import { Button } from "./ui/button";

export function InvitationReadError({
  forbidden,
  href,
}: {
  forbidden?: boolean;
  href: string;
}) {
  return (
    <section className="dashboard-error" role="alert">
      <h2>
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
  return (
    <section
      className="invitation-overview"
      aria-labelledby="invitation-overview-heading"
    >
      <h2 id="invitation-overview-heading">Ringkasan undangan aktif</h2>
      <p className="hint">
        Semua keluarga aktif, termasuk yang berada di luar filter atau halaman
        ini.
      </p>
      <dl className="invitation-overview-metrics">
        <div>
          <dt>Keluarga</dt>
          <dd>{overview.households}</dd>
        </div>
        <div>
          <dt>Tamu terdaftar</dt>
          <dd>{overview.namedGuests}</dd>
        </div>
        <div>
          <dt>Sudah dibuka</dt>
          <dd>{overview.opened}</dd>
        </div>
        <div>
          <dt>Belum dibuka</dt>
          <dd>{overview.unopened}</dd>
        </div>
        <div>
          <dt>Hadir</dt>
          <dd>{overview.rsvp.accepted}</dd>
        </div>
        <div>
          <dt>Belum menjawab</dt>
          <dd>{overview.rsvp.pending}</dd>
        </div>
        <div>
          <dt>Tidak hadir</dt>
          <dd>{overview.rsvp.declined}</dd>
        </div>
      </dl>
      <h3>Keluarga yang diundang per sesi</h3>
      <p className="hint">Satu keluarga bisa diundang ke beberapa sesi.</p>
      {overview.events.length > 0 ? (
        <ul className="invitation-overview-sessions">
          {overview.events.map((event) => (
            <li key={event.id}>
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
    </section>
  );
}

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
    query.opening,
  );
  return (
    <section
      aria-label="Hasil pencarian undangan"
      className="invitation-results"
    >
      <div className="results-heading">
        <InvitationResultsHeading />
        <p>
          {page.totalItems} undangan
          {filtered ? " sesuai pencarian dan filter" : " seluruhnya"}
        </p>
      </div>
      {!items.length ? (
        <div className="invitation-empty">
          <h3>
            {page.totalItems > 0
              ? "Tidak ada undangan di halaman ini"
              : filtered
                ? "Tidak ada undangan yang cocok"
                : "Belum ada undangan"}
          </h3>
          <p>
            {page.totalItems > 0
              ? "Halaman ini di luar hasil pencarian. Kembali ke halaman pertama untuk melihat undangan."
              : filtered
                ? "Coba pencarian lain atau hapus filter."
                : "Buat undangan pertama untuk mulai mengelola daftar tamu."}
          </p>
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
        </div>
      ) : (
        <>
          <p className="hint" id="table-help">
            Waktu ditampilkan dalam WIB (UTC+07:00). Pilih undangan untuk
            mengelola tamu, tautan, dan pengaturannya.
          </p>
          <div
            className="invitation-table-scroll"
            role="region"
            aria-label="Tabel undangan"
            aria-describedby="table-help"
            tabIndex={0}
          >
            <table
              className="invitation-table invitation-table--responsive"
              role="table"
            >
              <caption className="sr-only">
                Status undangan, RSVP, dan riwayat pembukaan
              </caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Undangan
                  </th>
                  <th scope="col" role="columnheader">
                    Status
                  </th>
                  <th scope="col" role="columnheader">
                    Sesi yang dapat dihadiri
                  </th>
                  <th scope="col" role="columnheader">
                    RSVP
                  </th>
                  <th scope="col" role="columnheader">
                    Tamu terdaftar
                  </th>
                  <th scope="col" role="columnheader">
                    Riwayat pembukaan
                  </th>
                  <th scope="col" role="columnheader">
                    Bagikan
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {items.map((item) => (
                  <tr key={item.id} className="invitation-row" role="row">
                    <th
                      scope="row"
                      role="rowheader"
                      className="invitation-identity"
                    >
                      <Link
                        className="invitation-identity-link"
                        href={`/invitations/${item.id}`}
                        prefetch={false}
                      >
                        <span className="invitation-name">
                          {item.displayName}
                        </span>
                        {/* One link keeps the existing guest-name selector and tab stop. */}
                        <span className="invitation-manage" aria-hidden="true">
                          Kelola undangan <span>↗</span>
                        </span>
                      </Link>
                      {item.greetingName && (
                        <span className="greeting-name">
                          {item.greetingName}
                        </span>
                      )}
                    </th>
                    <td
                      role="cell"
                      className="invitation-status-cell"
                      data-label="Status"
                    >
                      <span className="status-label" data-status={item.status}>
                        {item.status === "ACTIVE" ? "Aktif" : "Diarsipkan"}
                      </span>
                    </td>
                    <td
                      role="cell"
                      className="invitation-eligibility-cell"
                      data-label="Sesi yang dapat dihadiri"
                    >
                      <InvitationSessionLabels
                        sessions={item.eligibleEvents}
                        empty="Tidak ada sesi yang dapat dihadiri"
                      />
                      {(!item.eligibleEvents.length ||
                        item.eligibleEvents.length > MAX_ELIGIBLE_SESSIONS) && (
                        <div className="invitation-eligibility-warning">
                          {item.eligibleEvents.length >
                            MAX_ELIGIBLE_SESSIONS && (
                            <span>
                              Undangan lama ini mencakup lebih dari dua sesi.
                            </span>
                          )}
                          <Link
                            href={`/invitations/${item.id}#eligible-events-title`}
                            prefetch={false}
                          >
                            {item.status === "ACTIVE"
                              ? "Periksa akses sesi"
                              : "Lihat akses sesi"}
                          </Link>
                        </div>
                      )}
                    </td>
                    <td
                      role="cell"
                      className="invitation-rsvp-cell"
                      data-label="RSVP"
                    >
                      <span
                        className="invitation-rsvp"
                        data-rsvp-status={item.rsvpStatus}
                      >
                        {item.rsvpStatus === "PENDING"
                          ? "Belum menjawab"
                          : item.rsvpStatus === "ACCEPTED"
                            ? "Hadir"
                            : "Tidak hadir"}
                      </span>
                    </td>
                    <td
                      role="cell"
                      className="invitation-invitees-cell"
                      data-label="Tamu terdaftar"
                    >
                      {item.inviteeCount}
                    </td>
                    <td
                      role="cell"
                      className="invitation-activity-cell"
                      data-label="Riwayat pembukaan"
                    >
                      <span>
                        {item.openCount === 0
                          ? "Belum dibuka"
                          : `${item.openCount} kali dibuka`}
                      </span>
                      <details className="invitation-row-history">
                        <summary>Riwayat dan batas waktu</summary>
                        <p className="hint">
                          Pembukaan dihitung saat tautan dikunjungi.
                        </p>
                        <dl>
                          <dt>Terakhir dibuka</dt>
                          <dd>
                            <DateValue
                              value={item.lastOpenedAt}
                              empty="Belum dibuka"
                            />
                          </dd>
                          <dt>Batas waktu RSVP</dt>
                          <dd>
                            <DateValue
                              value={item.rsvpDeadlineAt}
                              empty="Bawaan pernikahan"
                            />
                          </dd>
                        </dl>
                      </details>
                    </td>
                    <td
                      role="cell"
                      data-label="Bagikan"
                      className="invitation-sharing-cell"
                    >
                      {item.status !== "ACTIVE" ? (
                        <span>
                          Tidak tersedia untuk undangan yang diarsipkan
                        </span>
                      ) : data.publicInvitationOrigin ? (
                        <InvitationRowSharing
                          invitationId={item.id}
                          publicInvitationOrigin={data.publicInvitationOrigin}
                        />
                      ) : (
                        <span>Undangan tidak dapat dibagikan</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <nav
        className="invitation-pagination"
        aria-label="Navigasi halaman undangan"
      >
        <ListPageSize action="/invitations" query={query} />
        <p>
          Halaman {page.number} dari {page.totalPages}
        </p>
        <div>
          {page.number > 1 ? (
            <Link prefetch={false} href={listHref(query, page.number - 1)}>
              Sebelumnya
            </Link>
          ) : (
            <span aria-disabled="true">Sebelumnya</span>
          )}
          {page.number < page.totalPages ? (
            <Link prefetch={false} href={listHref(query, page.number + 1)}>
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
