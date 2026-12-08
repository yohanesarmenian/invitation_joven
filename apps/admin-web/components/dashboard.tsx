import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import Link from "next/link";
import { Button } from "./ui/button";
import { Table } from "./ui/table";

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>{value.toLocaleString("id-ID")}</dd>
    </div>
  );
}
export function Dashboard({ data }: { data: AdminDashboardResponse }) {
  const { pending, accepted, declined } = data.rsvp;
  const answered = accepted + declined;
  const total = pending + answered;
  return (
    <div className="dashboard-sections">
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
          <h2 id="dashboard-tasks-heading">
            {total === 0
              ? "Belum ada undangan aktif"
              : pending === 0
                ? "Semua undangan aktif sudah menjawab"
                : `${pending.toLocaleString("id-ID")} undangan belum menjawab`}
          </h2>
          {total > 0 && (
            <p>
              {answered.toLocaleString("id-ID")} dari{" "}
              {total.toLocaleString("id-ID")} undangan aktif sudah menjawab (
              {Math.round((answered / total) * 100)}%)
            </p>
          )}
          {pending > 0 && (
            <ul className="dashboard-task-links">
              <li>
                <Link
                  href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
                  prefetch={false}
                >
                  Tinjau yang belum menjawab
                </Link>
              </li>
            </ul>
          )}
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
        <dl className="metric-grid metric-grid--four">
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
          <Table className="attendance-table">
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
          </Table>
        ) : (
          <div className="dashboard-empty">
            <p>Belum ada tamu yang mengonfirmasi hadir.</p>
            <p>
              Perkiraan kehadiran muncul setelah tamu mengonfirmasi hadir dan
              memilih acara.
            </p>
          </div>
        )}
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
      <Button asChild variant="secondary">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/">Coba lagi</a>
      </Button>
    </section>
  );
}
