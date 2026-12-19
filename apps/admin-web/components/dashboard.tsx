import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageError, ReadError } from "./page-error";
import { RsvpStatusBadge, rsvp } from "./status-badge";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import { LoadingState } from "./skeletons";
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
  notRequired,
}: AdminDashboardResponse["rsvp"]) {
  const total = accepted + declined + pending + notRequired;
  const percent = (value: number) => Math.round((value / total) * 100);
  const parts = [
    { ...rsvp.ACCEPTED, value: accepted },
    { ...rsvp.DECLINED, value: declined },
    { ...rsvp.PENDING, value: pending },
    // Only shown when an event skips RSVP, so most weddings keep three columns.
    ...(notRequired ? [{ ...rsvp.NOT_REQUIRED, value: notRequired }] : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      {/* Progress and its follow-up share one line, so phones see the task first. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-semibold tabular-nums">
          {pending === 0
            ? "Semua undangan sudah dijawab"
            : `${count(accepted + declined)} dari ${count(total - notRequired)} undangan sudah dijawab`}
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
        aria-label={`${count(accepted)} hadir, ${count(declined)} tidak hadir, ${count(pending)} belum menjawab${notRequired ? `, ${count(notRequired)} tanpa RSVP` : ""} dari ${count(total)} undangan aktif.`}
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
      <dl
        className={`grid gap-2 ${parts.length > 3 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}
      >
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

export function Dashboard({ data }: { data: AdminDashboardResponse }) {
  const { pending, accepted, declined, notRequired } = data.rsvp;
  const total = pending + accepted + declined + notRequired;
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
            <Empty className="border" data-hide-page-actions>
              <EmptyHeader>
                <EmptyTitle>Belum ada undangan aktif</EmptyTitle>
                <EmptyDescription>
                  Buat undangan pertama atau impor dari Excel.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center">
                <Button asChild>
                  <Link href="/invitations/new" prefetch={false}>
                    Buat undangan
                  </Link>
                </Button>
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
                {/* A zero count would only open an empty list, so it stays plain text. */}
                <dt className="text-sm text-muted-foreground">
                  {value ? (
                    <Link
                      href={href}
                      prefetch={false}
                      className="outline-none after:absolute after:inset-0 after:rounded-md"
                    >
                      {label}
                    </Link>
                  ) : (
                    label
                  )}
                </dt>
                <dd className="flex items-center gap-1 font-semibold tabular-nums">
                  {count(value)}
                  {value > 0 && (
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                    />
                  )}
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
          description="Dari undangan aktif: yang sudah pasti hadir dan perkiraan dari yang belum menjawab."
        />
        {data.expectedByEvent.length ? (
          <>
            <Table
              // The card wraps anywhere; numbers and units must break between words.
              className="wrap-normal max-sm:[&_td,&_th]:text-[0.8125rem]"
              containerProps={{
                role: "region",
                "aria-label": "Tabel akan hadir per acara",
                tabIndex: 0,
              }}
            >
              <TableCaption className="sr-only">
                Akan hadir per acara
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Acara</TableHead>
                  <TableHead
                    scope="col"
                    className="text-right whitespace-normal"
                  >
                    Sudah pasti hadir
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="text-right whitespace-normal"
                  >
                    Belum menjawab
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="text-right whitespace-normal"
                  >
                    Perkiraan total
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.expectedByEvent.map((row) => (
                  <TableRow key={row.event.id}>
                    <TableHead scope="row" className="whitespace-normal">
                      {row.event.name}
                    </TableHead>
                    {/* Units, because households beside people read as a mismatch; \u00a0 keeps each number on its unit's line. */}
                    {!row.rsvpRequired ? (
                      <TableCell colSpan={3} className="text-right">
                        <RsvpStatusBadge
                          status="PENDING"
                          rsvpRequired={false}
                        />
                      </TableCell>
                    ) : (
                      <>
                        <TableCell className="text-right tabular-nums">
                          {`${count(row.expectedAttendeeCount)}\u00a0orang · ${count(row.acceptedInvitations)}\u00a0undangan`}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.pendingInvitations
                            ? `${count(row.pendingInvitations)}\u00a0undangan · ±\u00a0${count(row.pendingEstimate)}\u00a0orang`
                            : "0\u00a0undangan"}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {`${row.pendingEstimate ? "±\u00a0" : ""}${count(row.estimatedTotal)}\u00a0orang`}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-3 text-sm text-muted-foreground">
              Perkiraan menganggap pasangan dan anak ikut. Angka berubah saat
              tamu menjawab.
            </p>
          </>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>Belum ada acara aktif</EmptyTitle>
              <EmptyDescription>
                Jumlah tamu per acara muncul setelah acara diaktifkan.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </Card>
    </div>
  );
}

/** The loaded layout's outline: RSVP and count cards side by side, the attendance table below. */
export function DashboardLoading() {
  return (
    <LoadingState label="Memuat ringkasan…">
      <div className="flex flex-col gap-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
        <Skeleton className="h-56 rounded-xl" />
      </div>
    </LoadingState>
  );
}

export function DashboardError({ forbidden = false }: { forbidden?: boolean }) {
  // This page is the account's home, so a home link would loop back here.
  return forbidden ? (
    <div data-hide-page-actions>
      <PageError title="Akses tidak tersedia">
        Minta pemilik undangan memeriksa akses akun Anda.
      </PageError>
    </div>
  ) : (
    <ReadError subject="ringkasan" href="/" />
  );
}
