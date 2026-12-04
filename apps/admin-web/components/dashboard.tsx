import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import Link from "next/link";

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>{value.toLocaleString("id-ID")}</dd>
    </div>
  );
}
export function Dashboard({ data }: { data: AdminDashboardResponse }) {
  return (
    <div className="dashboard-sections">
      <section
        className="dashboard-wedding-context"
        aria-labelledby="wedding-context-heading"
      >
        <div>
          <h2 id="wedding-context-heading">Pengelolaan pernikahan</h2>
          <p>Kelola undangan pribadi dan tanggapan tamu.</p>
        </div>
        <Link className="dashboard-text-link" href="/events" prefetch={false}>
          Lihat detail pernikahan
        </Link>
      </section>
      <div className="dashboard-columns">
        <section
          className="dashboard-section dashboard-rsvp-section"
          aria-labelledby="rsvp-heading"
        >
          <div className="section-heading">
            <h2 id="rsvp-heading">Tanggapan RSVP</h2>
            <p>Setiap angka mewakili satu undangan atau keluarga aktif.</p>
          </div>
          <dl className="metric-grid rsvp-metrics">
            <Metric label="Belum menjawab" value={data.rsvp.pending} />
            <Metric label="Hadir" value={data.rsvp.accepted} />
            <Metric label="Tidak hadir" value={data.rsvp.declined} />
          </dl>
        </section>
        <aside
          className="dashboard-tasks"
          aria-labelledby="dashboard-tasks-heading"
        >
          <p className="eyebrow">Langkah berikutnya</p>
          <h2 id="dashboard-tasks-heading">Kelola tanggapan tamu</h2>
          <p>
            Tinjau undangan yang belum dijawab dan siapkan setiap sesi acara.
          </p>
          <ul className="dashboard-task-links">
            <li>
              <Link
                href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
                prefetch={false}
              >
                Lihat undangan yang belum dijawab
              </Link>
            </li>
            <li>
              <Link href="/invitations" prefetch={false}>
                Kelola undangan
              </Link>
            </li>
            <li>
              <Link href="#attendance-heading" prefetch={false}>
                Lihat perkiraan kehadiran
              </Link>
            </li>
            <li>
              <Link href="/rsvps" prefetch={false}>
                Ringkasan RSVP
              </Link>
            </li>
            <li>
              <Link href="/messages" prefetch={false}>
                Pesan tamu
              </Link>
            </li>
          </ul>
        </aside>
      </div>
      <section
        className="dashboard-section"
        aria-labelledby="invitations-heading"
      >
        <div className="section-heading">
          <h2 id="invitations-heading">Undangan</h2>
          <p>Status undangan dan kunjungan pertama ke tautan undangan.</p>
        </div>
        <dl className="metric-grid">
          <Metric label="Undangan aktif" value={data.invitations.active} />
          <Metric
            label="Undangan diarsipkan"
            value={data.invitations.archived}
          />
          <Metric
            label="Undangan aktif sudah dibuka"
            value={data.invitations.openedActive}
          />
          <Metric
            label="Undangan aktif belum dibuka"
            value={data.invitations.active - data.invitations.openedActive}
          />
        </dl>
      </section>
      <section
        className="dashboard-section attendance-section"
        aria-labelledby="attendance-heading"
      >
        <div className="section-heading">
          <h2 id="attendance-heading">Perkiraan kehadiran per acara</h2>
          <p>Jumlah tamu yang mengonfirmasi hadir melalui undangan aktif.</p>
        </div>
        {data.expectedByEvent.length ? (
          <table className="attendance-table">
            <caption className="sr-only">Perkiraan kehadiran per acara</caption>
            <thead>
              <tr>
                <th scope="col">Acara</th>
                <th scope="col">Perkiraan jumlah tamu</th>
              </tr>
            </thead>
            <tbody>
              {data.expectedByEvent.map((row) => (
                <tr key={row.event.id}>
                  <th scope="row">{row.event.name}</th>
                  <td>{row.expectedAttendeeCount.toLocaleString("id-ID")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="dashboard-empty">
            <p>Belum ada tamu yang mengonfirmasi hadir.</p>
            <p>
              Perkiraan kehadiran muncul setelah tamu mengonfirmasi hadir dan memilih acara.
            </p>
          </div>
        )}
      </section>
      <section
        className="dashboard-section dashboard-operations"
        aria-labelledby="dashboard-operations-heading"
      >
        <div className="section-heading">
          <h2 id="dashboard-operations-heading">Perencanaan dan akses</h2>
          <p>Laporan RSVP, materi acara, dan akses tim.</p>
        </div>
        <ul className="dashboard-task-links">
          <li>
            <Link href="/reports" prefetch={false}>
              Lihat laporan RSVP dan katering
            </Link>
          </li>
          <li>
            <Link href="/event-content" prefetch={false}>
              Materi acara
            </Link>
          </li>
          <li>
            <Link href="/settings/staff" prefetch={false}>
              Akses tim
            </Link>
          </li>
        </ul>
      </section>
    </div>
  );
}

export function DashboardLoading() {
  return (
    <div className="dashboard-loading" role="status">
      <p>Memuat Dashboard…</p>
      <div className="loading-grid" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <div key={index} />
        ))}
      </div>
    </div>
  );
}

export function DashboardError({ forbidden = false }: { forbidden?: boolean }) {
  return (
    <section
      className="dashboard-error"
      aria-labelledby="dashboard-error-title"
    >
      <h2 id="dashboard-error-title">
        {forbidden
          ? "Akses Dashboard tidak tersedia"
          : "Dashboard belum dapat dimuat"}
      </h2>
      <p role="alert">
        {forbidden
          ? "Anda tidak memiliki akses ke Dashboard ini."
          : "Jumlah terbaru belum dapat dimuat. Coba lagi."}
      </p>
      {/* A full reload must re-run both auth and the failed read, bypassing the router cache. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="dashboard-retry" href="/">
        Coba lagi
      </a>
    </section>
  );
}
