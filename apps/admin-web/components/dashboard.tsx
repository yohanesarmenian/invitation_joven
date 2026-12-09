import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import Link from "next/link";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Skeleton } from "./ui/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Card asChild>
      <div
        data-testid="metric"
        className="flex flex-col gap-1 [&_dd]:text-3xl [&_dd]:font-semibold [&_dd]:tabular-nums [&_dt]:text-sm [&_dt]:text-muted-foreground"
      >
        <dt>{label}</dt>
        <dd>{value.toLocaleString("id-ID")}</dd>
      </div>
    </Card>
  );
}

function SectionHeading({
  id,
  title,
  description,
}: {
  id: string;
  title: string;
  description: string;
}) {
  return (
    <CardHeader className="mb-4">
      <CardTitle asChild>
        <h2 id={id} className="text-lg">
          {title}
        </h2>
      </CardTitle>
      <CardDescription>{description}</CardDescription>
    </CardHeader>
  );
}

export function Dashboard({ data }: { data: AdminDashboardResponse }) {
  const { pending, accepted, declined } = data.rsvp;
  const answered = accepted + declined;
  const total = pending + answered;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card aria-labelledby="rsvp-heading">
          <SectionHeading
            id="rsvp-heading"
            title="Tanggapan RSVP"
            description="Setiap angka mewakili satu undangan atau keluarga aktif."
          />
          <dl className="grid gap-4 sm:grid-cols-3">
            <Metric label="Belum menjawab" value={data.rsvp.pending} />
            <Metric label="Hadir" value={data.rsvp.accepted} />
            <Metric label="Tidak hadir" value={data.rsvp.declined} />
          </dl>
        </Card>
        <Card asChild>
          <aside
            aria-labelledby="dashboard-tasks-heading"
            className="flex flex-col gap-2"
          >
            <p className="text-sm font-medium text-muted-foreground">
              Langkah berikutnya
            </p>
            <h2
              id="dashboard-tasks-heading"
              className="text-lg leading-snug font-semibold"
            >
              {total === 0
                ? "Belum ada undangan aktif"
                : pending === 0
                  ? "Semua undangan aktif sudah menjawab"
                  : `${pending.toLocaleString("id-ID")} undangan belum menjawab`}
            </h2>
            {total > 0 && (
              <p className="text-sm text-muted-foreground">
                {answered.toLocaleString("id-ID")} dari{" "}
                {total.toLocaleString("id-ID")} undangan aktif sudah menjawab (
                {Math.round((answered / total) * 100)}%)
              </p>
            )}
            {pending > 0 && (
              <ul className="mt-2">
                <li>
                  <Button asChild variant="secondary">
                    <Link
                      href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
                      prefetch={false}
                    >
                      Tinjau yang belum menjawab
                    </Link>
                  </Button>
                </li>
              </ul>
            )}
          </aside>
        </Card>
      </div>
      <Card aria-labelledby="invitations-heading">
        <SectionHeading
          id="invitations-heading"
          title="Undangan"
          description="Status undangan dan kunjungan pertama ke tautan undangan."
        />
        <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
      </Card>
      <Card aria-labelledby="attendance-heading">
        <SectionHeading
          id="attendance-heading"
          title="Perkiraan kehadiran per acara"
          description="Jumlah tamu yang mengonfirmasi hadir melalui undangan aktif."
        />
        {data.expectedByEvent.length ? (
          <Table>
            <TableCaption className="sr-only">
              Perkiraan kehadiran per acara
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Acara</TableHead>
                <TableHead scope="col" className="text-right">
                  Perkiraan jumlah tamu
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.expectedByEvent.map((row) => (
                <TableRow key={row.event.id}>
                  <TableHead scope="row" className="whitespace-normal">
                    {row.event.name}
                  </TableHead>
                  <TableCell className="text-right tabular-nums">
                    {row.expectedAttendeeCount.toLocaleString("id-ID")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Belum ada tamu yang mengonfirmasi hadir.</EmptyTitle>
              <EmptyDescription>
                Perkiraan kehadiran muncul setelah tamu mengonfirmasi hadir dan
                memilih acara.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

export function DashboardLoading() {
  return (
    <div className="flex flex-col gap-4" role="status">
      <p className="text-muted-foreground">Memuat Dashboard…</p>
      <div className="grid gap-4 sm:grid-cols-3" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-24 rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function DashboardError({ forbidden = false }: { forbidden?: boolean }) {
  return (
    <Alert
      variant="error"
      role={undefined}
      className="flex flex-col items-start gap-2"
    >
      <h2 id="dashboard-error-title" className="text-lg font-semibold">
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
    </Alert>
  );
}
