import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";
import { formatWib } from "../src/forms/wib-date-time";
import type {
  AdminInvitationDetailResponse,
  AdminRsvpDetailResponse,
} from "@wedding-invitation/api-client/src/index";
import { RsvpOverrideForm } from "./rsvp-override-form";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import {
  GuestRsvpOffBadge,
  InvitationStatusBadge,
  RsvpStatusBadge,
} from "./status-badge";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { PageHeader } from "./page-header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";

type Rsvp = AdminRsvpDetailResponse["rsvp"];
type Invitation = AdminInvitationDetailResponse["invitation"];

// Actor roles are enums; show the role names the staff page uses.
const roleLabels: Record<string, string> = {
  OWNER: "Pemilik",
  GUEST_MANAGER: "Pengelola tamu",
  CHECKIN_STAFF: "Penerima tamu",
};

function DateValue({ empty, value }: { empty: string; value: string | null }) {
  return value ? (
    <time dateTime={value}>{formatWib(value)}</time>
  ) : (
    <span>{empty}</span>
  );
}

function DefinitionList({
  rows,
}: {
  rows: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {rows.map((row) => (
        <div key={row.label} className="flex min-w-0 flex-col gap-1">
          <dt className="text-sm text-muted-foreground">{row.label}</dt>
          <dd className="wrap-anywhere">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DetailCard({
  title,
  description,
  children,
  className,
  ...props
}: ComponentProps<typeof Card> & { title: string; description?: string }) {
  return (
    <Card className={cn("flex flex-col gap-4", className)} {...props}>
      <CardHeader>
        <CardTitle asChild className="text-base">
          <h2>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function attendeeLabel(type: Rsvp["attendees"][number]["type"]) {
  return type === "NAMED_INVITEE"
    ? "Tamu diundang"
    : type === "PLUS_ONE"
      ? "Pendamping"
      : type === "UNNAMED_COMPANION"
        ? "Pendamping tanpa nama"
        : "Anak tambahan";
}

const historyLabels: Record<string, string> = {
  INITIAL_SUBMISSION: "RSVP pertama",
  OWNER_OVERRIDE: "Diubah oleh pemilik",
  EXCEL_IMPORT: "Diisi lewat impor Excel",
  EVENT_REMOVED: "Acara dihapus oleh pemilik",
  ON_SITE_RSVP: "RSVP di lokasi",
};

export function RsvpDetail({
  csrfToken,
  invitation,
  rsvp,
  history = [],
}: {
  csrfToken?: string;
  invitation?: Invitation;
  rsvp: Rsvp;
  history?: AdminRsvpDetailResponse["history"];
}) {
  const archived = (invitation?.status ?? rsvp.invitation.status) !== "ACTIVE";
  return (
    <div className="max-w-[980px]">
      <PageHeader
        title="Detail RSVP"
        description="Tinjau tamu, acara, dan catatan dalam RSVP undangan ini."
        actions={
          invitation && csrfToken ? (
            <RsvpOverrideForm
              csrfToken={csrfToken}
              invitation={invitation}
              rsvp={rsvp}
              expectedVersion={rsvp.version}
            />
          ) : (
            <Button type="button" variant="secondary" disabled>
              Ubah RSVP
            </Button>
          )
        }
      />
      <div className="grid gap-6">
        {!(invitation && csrfToken) ? (
          <Alert className="my-0">
            Muat ulang detail RSVP sebelum mengubahnya sebagai pemilik.
          </Alert>
        ) : (
          archived && (
            <Alert className="my-0">
              RSVP untuk undangan yang diarsipkan tidak dapat diubah.
            </Alert>
          )
        )}
        <DetailCard title="Ringkasan RSVP">
          <DefinitionList
            rows={[
              {
                label: "Nama undangan",
                value: (
                  <Link
                    href={`/invitations/${rsvp.invitation.id}`}
                    prefetch={false}
                    className="underline underline-offset-4"
                  >
                    {rsvp.invitation.displayName}
                  </Link>
                ),
              },
              {
                label: "Status",
                value: (
                  <span className="flex flex-wrap items-center gap-2">
                    <RsvpStatusBadge status={rsvp.status} />
                    {rsvp.guestSelfServiceDisabled && <GuestRsvpOffBadge />}
                  </span>
                ),
              },
              {
                label: "Status undangan",
                value: (
                  <InvitationStatusBadge status={rsvp.invitation.status} />
                ),
              },
              {
                label: "Catatan makanan",
                value: rsvp.dietaryNotes ?? "Tidak ada catatan makanan",
              },
              {
                label: "Catatan tamu",
                value: rsvp.guestNote ?? "Tidak ada catatan tamu",
              },
            ]}
          />
        </DetailCard>
        <DetailCard
          title="Pilihan acara"
          description="Kehadiran dan jumlah tamu yang akan hadir di setiap acara."
        >
          {rsvp.eventSelections.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-muted-foreground">
                    Acara
                  </TableHead>
                  <TableHead scope="col" className="text-muted-foreground">
                    Kehadiran
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Akan hadir
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rsvp.eventSelections.map((selection) => (
                  <TableRow key={selection.event.id}>
                    <TableHead
                      scope="row"
                      className="whitespace-normal wrap-anywhere"
                    >
                      {selection.event.name}
                      {!selection.event.isActive && (
                        <span className="block text-sm font-normal text-muted-foreground">
                          Nonaktif
                        </span>
                      )}
                    </TableHead>
                    <TableCell>
                      {selection.attending ? "Hadir" : "Tidak hadir"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {selection.expectedAttendeeCount}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">
              Belum ada acara yang dipilih.
            </p>
          )}
        </DetailCard>
        <DetailCard
          title="Tamu dalam RSVP ini"
          description="Data tamu saat RSVP disimpan."
        >
          {rsvp.attendees.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-muted-foreground">
                    Tamu
                  </TableHead>
                  <TableHead scope="col" className="text-muted-foreground">
                    Jenis
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Jumlah
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rsvp.attendees.map((attendee, index) => (
                  <TableRow
                    key={`${attendee.type}-${attendee.inviteeId ?? "dynamic"}-${index}`}
                  >
                    <TableHead
                      scope="row"
                      className="whitespace-normal wrap-anywhere"
                    >
                      {attendee.displayName ??
                        (attendee.type === "ADDITIONAL_CHILD"
                          ? "Anak (tanpa nama)"
                          : attendeeLabel(attendee.type))}
                    </TableHead>
                    {/* Only the name may break anywhere; the type label stays whole. */}
                    <TableCell className="wrap-normal">
                      {attendeeLabel(attendee.type)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {attendee.quantity}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">
              Belum ada data tamu.
            </p>
          )}
        </DetailCard>
        <DetailCard
          title="Riwayat perubahan RSVP"
          description="Waktu dalam WIB."
          aria-label="Riwayat perubahan RSVP"
        >
          {/* Who gave the current answer; the entries below say what changed. */}
          <div className="mb-6 flex flex-col gap-1 border-b pb-6 text-sm">
            <p>
              {!rsvp.submittedAt ? (
                "Belum dijawab"
              ) : rsvp.submittedByAdmin ? (
                <>
                  Diubah oleh {rsvp.adminUser?.email ?? "pemilik"} ·{" "}
                  <DateValue value={rsvp.updatedAt} empty="" />
                </>
              ) : (
                <>
                  Dijawab tamu lewat tautan undangan ·{" "}
                  <DateValue value={rsvp.updatedAt} empty="" />
                </>
              )}
            </p>
            {rsvp.submittedByAdmin && rsvp.overrideReason ? (
              <p className="wrap-anywhere">Alasan: {rsvp.overrideReason}</p>
            ) : null}
          </div>
          {history.length ? (
            <ol className="flex flex-col">
              {history.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-col gap-2 border-t py-4 first:border-t-0 first:pt-0"
                >
                  <h3 className="font-medium">
                    {entry.action === "OWNER_OVERRIDE" && entry.revision === 1
                      ? "Diisi oleh pemilik"
                      : (historyLabels[entry.action] ?? "Diubah oleh tamu")}
                  </h3>
                  <p className="text-sm text-muted-foreground wrap-anywhere">
                    <DateValue value={entry.createdAt} empty="" /> ·{" "}
                    {entry.actorEmail ??
                      (entry.actorCategory === "GUEST_LINK"
                        ? "Pemegang tautan undangan"
                        : (roleLabels[entry.actorRole ?? ""] ??
                          "Pemilik atau staf"))}
                  </p>
                  {entry.summary.map((line) => (
                    <p key={line} className="wrap-anywhere">
                      {line}
                    </p>
                  ))}
                  {entry.changes.length ? (
                    <DefinitionList
                      rows={entry.changes.map((change) => ({
                        label: change.label,
                        value: (
                          <>
                            {change.before} → {change.after}
                          </>
                        ),
                      }))}
                    />
                  ) : null}
                  {entry.overrideReason ? (
                    <p className="text-sm">
                      Alasan perubahan: {entry.overrideReason}
                    </p>
                  ) : null}
                  {entry.verificationMethod ? (
                    <p className="text-sm">
                      Verifikasi:{" "}
                      {entry.verificationMethod
                        .replaceAll("_", " ")
                        .toLowerCase()}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              {/* The summary above may already show an older owner change. */}
              {rsvp.submittedByAdmin
                ? "Riwayat hanya mencakup perubahan sejak fitur ini tersedia."
                : "Belum ada perubahan tercatat."}
            </p>
          )}
        </DetailCard>
      </div>
    </div>
  );
}
