import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { ReadError } from "./page-error";
import { rsvp } from "./status-badge";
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
    { ...rsvp.ACCEPTED, value: accepted },
    { ...rsvp.DECLINED, value: declined },
    { ...rsvp.PENDING, value: pending },
  ];
  return (
    <div className="flex flex-col gap-4">
      {/* Progress and its follow-up share one line, so phones see the task first. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-semibold tabular-nums">
          {pending === 0
            ? "Semua undangan sudah dijawab"
            : `${count(accepted + declined)} dari ${count(total)} undangan sudah dijawab`}
        </p>
        {pending > 0 && (
          <Button asChild variant="secondary">
            <Link
              href="/invitations?status=ACTIVE&rsvpStatus=PENDING"
              prefetch={false}
            >
              {`Lihat ${count(pending)} yang belum menjawab`}
            </Link>
          </Button>
        )}
      </div>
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
      {/* Phones list one status per row; three columns split "menjawab" mid-word at 320px. */}
      <dl className="grid gap-2 sm:grid-cols-3">
        {parts.map((part) => (
          // Values sit at the bottom, so a label that wraps never lifts its neighbours.
          <div
            key={part.label}
            className="flex items-baseline justify-between gap-x-4 gap-y-0.5 sm:flex-col sm:items-stretch"
          >
            <dt className="flex items-start gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden="true"
                className="mt-1.5 size-2.5 shrink-0 rounded-full"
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
  const total = pending + accepted + declined;
  const { active, openedActive, archived } = data.invitations;
  const counts = [
    {
      label: "Undangan aktif",
      value: active,
      href: "/invitations?status=ACTIVE",
    },
    {
      label: "Sudah dibuka",
      value: openedActive,
      href: "/invitations?status=ACTIVE&opening=opened",
    },
    {
      label: "Belum dibuka",
      value: active - openedActive,
      href: "/invitations?status=ACTIVE&opening=unopened",
    },
    {
      label: "Diarsipkan",
      value: archived,
      href: "/invitations?status=ARCHIVED",
    },
  ];
  return (
    <div className="flex flex-col gap-6">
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
        <Card aria-labelledby="invitation-counts-heading">
          <SectionHeading
            id="invitation-counts-heading"
            title="Undangan"
            description="Buka daftar sesuai status."
          />
          <dl className="-mx-2 flex flex-col">
            {counts.map(({ label, value, href }) => (
              <div
                key={href}
                data-testid="metric"
                className="relative flex items-center justify-between gap-4 rounded-md px-2 py-2 transition-colors has-[a:hover]:bg-muted/50 has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring"
              >
                <dt className="text-sm text-muted-foreground">
                  <Link
                    href={href}
                    prefetch={false}
                    className="outline-none after:absolute after:inset-0 after:rounded-md"
                  >
                    {label}
                  </Link>
                </dt>
                <dd className="flex items-center gap-1 font-semibold tabular-nums">
                  {count(value)}
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 text-muted-foreground"
                  />
                </dd>
              </div>
            ))}
          </dl>
        </Card>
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
  return <ReadError subject="ringkasan" href="/" forbidden={forbidden} />;
}
