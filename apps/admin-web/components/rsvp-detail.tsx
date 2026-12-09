import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/utils";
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
import { InvitationStatusBadge, RsvpStatusBadge } from "./status-badge";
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

const dateFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Actor roles are enums; show the role names the staff page uses.
const roleLabels: Record<string, string> = {
  OWNER: "Pemilik",
  GUEST_MANAGER: "Pengelola tamu",
  CHECKIN_STAFF: "Penerima tamu",
};

function DateValue({ empty, value }: { empty: string; value: string | null }) {
  return value ? (
    <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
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
    ? "Tamu terdaftar"
    : type === "PLUS_ONE"
      ? "Pendamping"
      : type === "UNNAMED_COMPANION"
        ? "Pendamping tanpa nama"
        : "Anak tambahan";
}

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
            />
          ) : (
            <Button type="button" disabled>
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
                label: "Status",
                value: <RsvpStatusBadge status={rsvp.status} />,
              },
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
                label: "Status undangan",
                value: (
                  <InvitationStatusBadge status={rsvp.invitation.status} />
                ),
              },
              {
                label: "Dikirim",
                value: (
                  <DateValue value={rsvp.submittedAt} empty="Belum dikirim" />
                ),
              },
              {
                label: "Dibuat",
                value: <DateValue value={rsvp.createdAt} empty="" />,
              },
              {
                label: "Diperbarui",
                value: <DateValue value={rsvp.updatedAt} empty="" />,
              },
              {
                label: "Catatan makanan",
                value: rsvp.dietaryNotes ?? "Tidak ada catatan makanan",
              },
              {
                label: "Catatan tamu",
                value: rsvp.guestNote ?? "Tidak ada catatan tamu",
              },
              {
                label: "Diubah oleh pemilik",
                value: rsvp.submittedByAdmin ? "Ya" : "Tidak",
              },
              {
                label: "Email pengubah",
                value: rsvp.adminUser?.email ?? "Tidak ada",
              },
              {
                label: "Alasan perubahan",
                value: rsvp.overrideReason ?? "Tidak ada",
              },
            ]}
          />
        </DetailCard>
        <DetailCard
          title="Tamu dalam RSVP ini"
          description="Data tamu saat RSVP disimpan."
        >
          {rsvp.attendees.length ? (
            <Table className="min-w-[560px] table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-muted-foreground">
                    Tamu
                  </TableHead>
                  <TableHead scope="col" className="text-muted-foreground">
                    Jenis
                  </TableHead>
                  <TableHead scope="col" className="text-muted-foreground">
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
                      className="h-auto py-2 align-top whitespace-normal wrap-anywhere"
                    >
                      {attendee.displayName ?? attendeeLabel(attendee.type)}
                    </TableHead>
                    <TableCell>{attendeeLabel(attendee.type)}</TableCell>
                    <TableCell>{attendee.quantity}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p>Belum ada data tamu.</p>
          )}
        </DetailCard>
        <DetailCard
          title="Pilihan acara"
          description="Pilihan kehadiran dan perkiraan jumlah tamu yang tersimpan."
        >
          {rsvp.eventSelections.length ? (
            <Table className="min-w-[560px] table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="text-muted-foreground">
                    Acara
                  </TableHead>
                  <TableHead scope="col" className="text-muted-foreground">
                    Hadir
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="whitespace-normal text-muted-foreground"
                  >
                    Perkiraan jumlah tamu
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rsvp.eventSelections.map((selection) => (
                  <TableRow key={selection.event.id}>
                    <TableHead
                      scope="row"
                      className="h-auto py-2 align-top whitespace-normal wrap-anywhere"
                    >
                      {selection.event.name}
                      {!selection.event.isActive && (
                        <span className="block text-sm font-normal text-muted-foreground">
                          Nonaktif
                        </span>
                      )}
                    </TableHead>
                    <TableCell>
                      {selection.attending ? "Ya" : "Tidak"}
                    </TableCell>
                    <TableCell>{selection.expectedAttendeeCount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p>Belum ada acara yang dipilih.</p>
          )}
        </DetailCard>
        <DetailCard
          title="Riwayat perubahan RSVP"
          aria-label="Riwayat perubahan RSVP"
        >
          {history.length ? (
            <ol className="flex flex-col">
              {history.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-col gap-2 border-t py-4 first:border-t-0 first:pt-0"
                >
                  <h3 className="font-medium">
                    {entry.action === "INITIAL_SUBMISSION"
                      ? "RSVP pertama"
                      : entry.action === "OWNER_OVERRIDE"
                        ? "Diubah oleh pemilik"
                        : entry.action === "EVENT_REMOVED"
                          ? "Acara dihapus oleh pemilik"
                          : entry.action === "ON_SITE_RSVP"
                            ? "RSVP di lokasi"
                            : "Diubah oleh tamu"}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    <DateValue value={entry.createdAt} empty="" /> WIB —{" "}
                    {entry.actorCategory === "GUEST_LINK"
                      ? "Pemegang tautan undangan"
                      : (roleLabels[entry.actorRole ?? ""] ??
                        "Pemilik atau staf")}
                  </p>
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
                  {entry.overrideReason ? (
                    <p>Alasan perubahan: {entry.overrideReason}</p>
                  ) : null}
                  {entry.verificationMethod ? (
                    <p>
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
            <p>
              Belum ada perubahan tercatat. Riwayat hanya mencakup perubahan
              sejak fitur ini tersedia.
            </p>
          )}
        </DetailCard>
      </div>
    </div>
  );
}
