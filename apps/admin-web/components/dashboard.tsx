import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import Link from "next/link";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import { Skeleton } from "./ui/skeleton";
import { StatCard, StatGrid } from "./stat-card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const count = (value: number) => value.toLocaleString("id-ID");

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
        <h2 id={id} className="text-base">
          {title}
        </h2>
      </CardTitle>
      <CardDescription>{description}</CardDescription>
    </CardHeader>
  );
}

function RsvpProgress({
  accepted,
  declined,
  pending,
}: AdminDashboardResponse["rsvp"]) {
  const total = accepted + declined + pending;
  const percent = (value: number) => Math.round((value / total) * 100);
  const parts = [
    { label: "Hadir", value: accepted, color: "var(--chart-1)" },
    { label: "Tidak hadir", value: declined, color: "var(--chart-2)" },
    { label: "Belum menjawab", value: pending, color: "var(--chart-3)" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        <span className="text-3xl font-semibold text-foreground tabular-nums">
          {`${percent(accepted + declined)}%`}
        </span>{" "}
        sudah menjawab
      </p>
      <div
        role="img"
        aria-label={`${count(accepted)} hadir, ${count(declined)} tidak hadir, ${count(pending)} belum menjawab dari ${count(total)} undangan aktif.`}
        className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
      >
        {parts.map((part) => (
          <div
            key={part.label}
            className="h-full"
            style={{
              width: `${(part.value / total) * 100}%`,
              background: part.color,
            }}
          />
        ))}
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">
        {parts.map((part) => (
          <div key={part.label} className="flex flex-col gap-0.5">
            <dt className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: part.color }}
              ></span>
              {part.label}
            </dt>
            <dd className="font-semibold tabular-nums">
              {count(part.value)} ({percent(part.value)}%)
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Dashboard({
  data,
  eligible,
}: {
  data: AdminDashboardResponse;
  /** Active invitations per event id, from the invitation overview; absent when that read failed. */
  eligible?: Record<string, number>;
}) {
  const { pending, accepted, declined } = data.rsvp;
  const answered = accepted + declined;
  const total = pending + answered;
  return (
    <div className="flex flex-col gap-6">
      <StatGrid label="Undangan">
        <StatCard
          label="Undangan aktif"
          value={count(data.invitations.active)}
          href="/invitations?status=ACTIVE"
        />
        <StatCard
          label="Sudah dibuka"
          value={count(data.invitations.openedActive)}
          href="/invitations?status=ACTIVE&opening=opened"
        />
        <StatCard
          label="Belum dibuka"
          value={count(data.invitations.active - data.invitations.openedActive)}
          href="/invitations?status=ACTIVE&opening=unopened"
        />
        <StatCard
          label="Diarsipkan"
          value={count(data.invitations.archived)}
          href="/invitations?status=ARCHIVED"
        />
      </StatGrid>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card aria-labelledby="rsvp-heading">
          <SectionHeading
            id="rsvp-heading"
            title="Progres RSVP"
            description="Dihitung per undangan aktif."
          />
          {total === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Belum ada undangan aktif</EmptyTitle>
                <EmptyDescription>
                  Buat undangan pertama atau impor dari Excel.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button asChild variant="secondary">
                  <Link href="/invitations/import" prefetch={false}>
                    Impor undangan
                  </Link>
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <RsvpProgress {...data.rsvp} />
          )}
        </Card>
        {total > 0 && (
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
                className="text-base leading-snug font-semibold"
              >
                {pending === 0
                  ? "Semua undangan aktif sudah menjawab"
                  : `${count(pending)} undangan belum menjawab`}
              </h2>
              <p className="text-sm text-muted-foreground">
                {count(answered)} dari {count(total)} undangan aktif sudah
                menjawab ({Math.round((answered / total) * 100)}%)
              </p>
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
        )}
      </div>
      <Card aria-labelledby="attendance-heading">
        <SectionHeading
          id="attendance-heading"
          title="Akan hadir per acara"
          description="Jumlah tamu dari undangan aktif yang menjawab Hadir."
        />
        {data.expectedByEvent.length ? (
          <Table>
            <TableCaption className="sr-only">
              Akan hadir per acara
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Acara</TableHead>
                <TableHead scope="col" className="text-right">
                  Undangan
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Akan hadir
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
                    {eligible?.[row.event.id] === undefined
                      ? "—"
                      : count(eligible[row.event.id]!)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(row.expectedAttendeeCount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Belum ada tamu yang akan hadir</EmptyTitle>
              <EmptyDescription>
                Jumlahnya muncul setelah tamu menjawab Hadir dan memilih acara.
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
      <p className="text-muted-foreground">Memuat ringkasan…</p>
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
      <h2 id="dashboard-error-title" className="text-base font-semibold">
        {forbidden ? "Akses tidak tersedia" : "Belum dapat memuat ringkasan"}
      </h2>
      <p role="alert">
        {forbidden
          ? "Akun Anda tidak memiliki akses ke ringkasan ini."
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
