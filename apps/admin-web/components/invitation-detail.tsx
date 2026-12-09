import Link from "next/link";
import type { ReactNode } from "react";
import type {
  AdminEventsResponse,
  AdminInvitationDetailResponse,
} from "@wedding-invitation/api-client/src/index";
import { InviteeEventManagement } from "./invitee-event-management";
import { InvitationActions } from "./invitation-actions";
import { PersonalInviteMessage } from "./personal-invite-message";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { InvitationSessionLabels } from "./invitation-session-labels";
import { InvitationDetailFragment } from "./invitation-detail-fragment";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";

type Invitation = AdminInvitationDetailResponse["invitation"];
type EventOption = AdminEventsResponse["events"][number];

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

function BoolValue({ value }: { value: boolean }) {
  return <span>{value ? "Ya" : "Tidak"}</span>;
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

export function InvitationDetail({
  csrfToken,
  events,
  invitation,
  publicInvitationOrigin,
}: {
  csrfToken: string;
  events: EventOption[];
  invitation: Invitation;
  publicInvitationOrigin?: string | null;
}) {
  const rsvpStatus = {
    ACCEPTED: "Hadir",
    DECLINED: "Tidak hadir",
    PENDING: "Belum menjawab",
  }[invitation.rsvp?.status ?? "PENDING"];
  return (
    <div
      data-invitation-detail
      className="grid max-w-[980px] gap-6 [&_[tabindex='-1']]:scroll-mt-22"
    >
      <InvitationDetailFragment invitationId={invitation.id} />
      <nav
        className="flex flex-wrap gap-x-4 gap-y-1 border-b *:inline-flex *:min-h-11 *:items-center *:font-semibold *:wrap-anywhere"
        aria-label="Bagian detail undangan"
      >
        <a href="#invitation-overview">Ringkasan</a>
        <a href="#sharing">Bagikan</a>
        <a href="#guest-management">Tamu dan sesi</a>
        <a href="#invitation-activity">Aktivitas dan RSVP</a>
        <a href="#invitation-advanced">Pengaturan lanjutan</a>
      </nav>
      <Card
        className="flex flex-col gap-4"
        aria-labelledby="invitation-overview"
      >
        <CardHeader>
          <CardTitle
            asChild
            className="text-2xl leading-tight font-normal wrap-anywhere"
          >
            <h2 id="invitation-overview" tabIndex={-1}>
              {invitation.displayName}
            </h2>
          </CardTitle>
          {invitation.greetingName &&
            invitation.greetingName !== invitation.displayName && (
              <CardDescription>
                Sapaan untuk tamu: {invitation.greetingName}
              </CardDescription>
            )}
          {invitation.status === "ACTIVE" && (
            <Button asChild className="mt-3 self-start">
              <Link
                href={`/invitations/${invitation.id}/edit`}
                prefetch={false}
              >
                Ubah undangan
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <DefinitionList
            rows={[
              {
                label: "Status",
                value: (
                  <Badge>
                    {invitation.status === "ACTIVE" ? "Aktif" : "Diarsipkan"}
                  </Badge>
                ),
              },
              {
                label: "Status RSVP",
                value: rsvpStatus,
              },
              {
                label: "Sesi yang dapat dihadiri",
                value: (
                  <InvitationSessionLabels
                    sessions={invitation.eligibility.map(({ event }) => event)}
                    empty="Tidak ada sesi yang dapat dihadiri"
                  />
                ),
              },
            ]}
          />
        </CardContent>
      </Card>
      <Card
        id="sharing"
        tabIndex={-1}
        className="flex flex-col gap-4"
        aria-labelledby="invitation-sharing-heading"
      >
        <CardHeader>
          <CardTitle asChild className="text-xl leading-tight">
            <h2 id="invitation-sharing-heading" tabIndex={-1}>
              Bagikan undangan
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {invitation.status === "ARCHIVED" ? (
            <p>Undangan yang diarsipkan tidak dapat dibagikan.</p>
          ) : publicInvitationOrigin ? (
            <PersonalInviteMessage
              key={invitation.updatedAt}
              invitationId={invitation.id}
              publicInvitationOrigin={publicInvitationOrigin}
              copyLink={
                <InvitationRowSharing
                  invitationId={invitation.id}
                  publicInvitationOrigin={publicInvitationOrigin}
                  copyOnly
                />
              }
            />
          ) : (
            <p>Tautan undangan belum tersedia.</p>
          )}
        </CardContent>
      </Card>
      <section
        className="grid min-w-0 gap-3"
        aria-labelledby="guest-management"
      >
        <h2
          id="guest-management"
          tabIndex={-1}
          className="text-lg font-semibold"
        >
          Tamu dan sesi yang dapat dihadiri
        </h2>
        <InviteeEventManagement
          key={`${invitation.id}:${invitation.eligibility
            .map(({ event }) => event.id)
            .sort()
            .join(",")}`}
          csrfToken={csrfToken}
          events={events}
          invitation={invitation}
        />
      </section>
      <Card
        className="flex flex-col gap-4"
        aria-labelledby="invitation-activity"
      >
        <CardHeader>
          <CardTitle asChild className="text-lg">
            <h2 id="invitation-activity" tabIndex={-1}>
              RSVP, pesan, dan aktivitas
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <DefinitionList
            rows={[
              {
                label: "RSVP",
                value: invitation.rsvp ? rsvpStatus : "Belum ada RSVP",
              },
              {
                label: "Kehadiran sesuai RSVP tersimpan",
                value: (
                  <InvitationSessionLabels
                    sessions={invitation.rsvp?.attendingEvents ?? []}
                    empty="Belum ada sesi yang dikonfirmasi"
                  />
                ),
              },
              {
                label: "RSVP dikirim",
                value: (
                  <DateValue
                    value={invitation.rsvp?.submittedAt ?? null}
                    empty="Belum dikirim"
                  />
                ),
              },
              {
                label: "RSVP diperbarui",
                value: (
                  <DateValue
                    value={invitation.rsvp?.lastUpdatedAt ?? null}
                    empty="Belum diperbarui"
                  />
                ),
              },
              {
                label: "Pesan tamu",
                value: (
                  <>
                    {invitation.messages.total} seluruhnya,{" "}
                    {invitation.messages.hidden} disembunyikan
                    <Link
                      className="mt-1 block w-fit"
                      href={`/messages?invitationId=${invitation.id}`}
                      prefetch={false}
                    >
                      Lihat pesan
                    </Link>
                  </>
                ),
              },
              { label: "Jumlah pembukaan", value: invitation.openCount },
              {
                label: "Pertama dibuka",
                value: (
                  <DateValue
                    value={invitation.firstOpenedAt}
                    empty="Belum dibuka"
                  />
                ),
              },
              {
                label: "Terakhir dibuka",
                value: (
                  <DateValue
                    value={invitation.lastOpenedAt}
                    empty="Belum dibuka"
                  />
                ),
              },
            ]}
          />
        </CardContent>
      </Card>
      <div
        id="invitation-advanced"
        tabIndex={-1}
        className="grid min-w-0 gap-3"
      >
        <Card className="flex flex-col gap-4">
          <CardHeader>
            <CardTitle asChild className="text-lg">
              <h2>Riwayat undangan</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DefinitionList
              rows={[
                {
                  label: "Dibuat",
                  value: <DateValue value={invitation.createdAt} empty="" />,
                },
                {
                  label: "Diperbarui",
                  value: <DateValue value={invitation.updatedAt} empty="" />,
                },
                {
                  label: "Diarsipkan",
                  value: (
                    <DateValue
                      value={invitation.archivedAt}
                      empty="Belum diarsipkan"
                    />
                  ),
                },
                {
                  label: "Catatan internal",
                  value: invitation.notes ?? "Tidak ada",
                },
              ]}
            />
          </CardContent>
        </Card>
        <Card className="flex flex-col gap-4">
          <CardHeader>
            <CardTitle asChild className="text-lg">
              <h2>Pengaturan undangan</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DefinitionList
              rows={[
                {
                  label: "Izinkan pendamping",
                  value: <BoolValue value={invitation.allowPlusOne} />,
                },
                {
                  label: "Jumlah maksimal anak tambahan",
                  value: invitation.maxAdditionalChildren,
                },
                {
                  label: "Batas waktu RSVP",
                  value: (
                    <DateValue
                      value={invitation.rsvpDeadlineAt}
                      empty="Bawaan pernikahan (lihat Laporan)"
                    />
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>
        <InvitationActions
          archivedAt={invitation.archivedAt}
          csrfToken={csrfToken}
          invitationId={invitation.id}
          invitationName={invitation.displayName}
          publicTokenVersion={invitation.publicTokenVersion}
          status={invitation.status}
        />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </div>
    </div>
  );
}
