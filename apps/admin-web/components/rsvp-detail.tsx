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
import { Badge } from "./ui/badge";
import { Alert } from "./ui/alert";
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
        <CardTitle asChild className="text-lg">
          <h2>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function statusLabel(status: Rsvp["status"]) {
  return status === "PENDING"
    ? "Belum menjawab"
    : status === "ACCEPTED"
      ? "Hadir"
      : "Tidak hadir";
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
  return (
    <div className="grid max-w-[980px] gap-6">
      <DetailCard
        title="Ringkasan RSVP"
        description="Tanggapan terakhir yang disimpan untuk keluarga ini."
      >
        <DefinitionList
          rows={[
            {
              label: "Status",
              value: <Badge>{statusLabel(rsvp.status)}</Badge>,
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
          ]}
        />
      </DetailCard>
      <DetailCard
        title="Undangan terkait"
        description="Identitas undangan terkait."
      >
        <DefinitionList
          rows={[
            { label: "Nama tampilan", value: rsvp.invitation.displayName },
            {
              label: "Status undangan",
              value:
                rsvp.invitation.status === "ACTIVE" ? "Aktif" : "Diarsipkan",
            },
            {
              label: "Undangan",
              value: (
                <Link
                  href={`/invitations/${rsvp.invitation.id}`}
                  prefetch={false}
                >
                  Buka detail undangan
                </Link>
              ),
            },
          ]}
        />
      </DetailCard>
      <DetailCard
        title="Tamu dalam tanggapan ini"
        description="Data tamu saat tanggapan disimpan."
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
                        Tidak aktif
                      </span>
                    )}
                  </TableHead>
                  <TableCell>{selection.attending ? "Ya" : "Tidak"}</TableCell>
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
        title="Catatan"
        description="Catatan RSVP keluarga. Pesan tamu tersedia di menu Pesan."
      >
        <DefinitionList
          rows={[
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
        title="Pembaruan pemilik"
        description="Periksa apakah pemilik mengirim tanggapan terbaru."
      >
        <DefinitionList
          rows={[
            {
              label: "Dikirim oleh admin",
              value: rsvp.submittedByAdmin ? "Ya" : "Tidak",
            },
            {
              label: "Akun admin",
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
                    ? "Pengiriman RSVP pertama"
                    : entry.action === "OWNER_OVERRIDE"
                      ? "Perubahan oleh pemilik"
                      : entry.action === "EVENT_REMOVED"
                        ? "Sesi dihapus oleh pemilik"
                        : entry.action === "ON_SITE_RSVP"
                          ? "RSVP di lokasi"
                          : "Tamu memperbarui RSVP"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  <DateValue value={entry.createdAt} empty="" /> WIB —{" "}
                  {entry.actorCategory === "GUEST_LINK"
                    ? "Pemegang tautan undangan"
                    : `Admin terautentikasi (${entry.actorRole ?? "Admin"})`}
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
            Belum ada perubahan tercatat. Riwayat hanya mencakup perubahan sejak
            fitur ini tersedia.
          </p>
        )}
      </DetailCard>
      {invitation && csrfToken ? (
        <RsvpOverrideForm
          csrfToken={csrfToken}
          invitation={invitation}
          rsvp={rsvp}
        />
      ) : (
        <DetailCard
          title="Ubah RSVP sebagai pemilik"
          description="Data undangan terkait belum tersedia."
          className="border-t-4 border-t-destructive"
        >
          <Alert className="my-0">
            Muat ulang detail RSVP sebelum mengubahnya sebagai pemilik.
          </Alert>
        </DetailCard>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/rsvps" prefetch={false}>
          Kembali ke RSVP
        </Link>
      </div>
    </div>
  );
}
