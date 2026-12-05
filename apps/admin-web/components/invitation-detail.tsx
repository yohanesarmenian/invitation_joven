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
    <dl className="detail-list">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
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
    <div className="invitation-detail">
      <InvitationDetailFragment invitationId={invitation.id} />
      <nav
        className="invitation-section-nav"
        aria-label="Bagian detail undangan"
      >
        <a href="#invitation-overview">Ringkasan</a>
        <a href="#sharing">Bagikan</a>
        <a href="#guest-management">Tamu dan sesi</a>
        <a href="#invitation-activity">Aktivitas dan RSVP</a>
        <a href="#invitation-advanced">Pengaturan lanjutan</a>
      </nav>
      <section
        className="detail-section invitation-overview-card"
        aria-labelledby="invitation-overview"
      >
        <div className="section-heading">
          <h2 id="invitation-overview" tabIndex={-1}>
            {invitation.displayName}
          </h2>
          {invitation.greetingName &&
            invitation.greetingName !== invitation.displayName && (
              <p>Sapaan untuk tamu: {invitation.greetingName}</p>
            )}
        </div>
        <DefinitionList
          rows={[
            {
              label: "Status",
              value: (
                <span className="status-label">
                  {invitation.status === "ACTIVE" ? "Aktif" : "Diarsipkan"}
                </span>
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
      </section>
      <section
        id="sharing"
        tabIndex={-1}
        className="detail-section invitation-sharing"
        aria-labelledby="invitation-sharing-heading"
      >
        <h2 id="invitation-sharing-heading" tabIndex={-1}>
          Bagikan undangan
        </h2>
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
      </section>
      <section
        className="invitation-guest-group"
        aria-labelledby="guest-management"
      >
        <h2 id="guest-management" tabIndex={-1}>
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
      <section className="detail-section" aria-labelledby="invitation-activity">
        <div className="section-heading">
          <h2 id="invitation-activity" tabIndex={-1}>
            RSVP, pesan, dan aktivitas
          </h2>
        </div>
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
                    className="detail-inline-link"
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
      </section>
      <div
        id="invitation-advanced"
        tabIndex={-1}
        className="invitation-guest-group"
      >
        <section className="detail-section">
          <h2>Riwayat undangan</h2>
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
        </section>
        <section className="detail-section">
          <div className="section-heading">
            <h2>Pengaturan undangan</h2>
          </div>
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
              {
                label: "Versi token publik",
                value: invitation.publicTokenVersion,
              },
            ]}
          />
        </section>
        <InvitationActions
          archivedAt={invitation.archivedAt}
          csrfToken={csrfToken}
          invitationId={invitation.id}
          invitationName={invitation.displayName}
          hasGuestHistory={Boolean(
            invitation.rsvp ||
            invitation.messages.total ||
            invitation.openCount ||
            invitation.firstOpenedAt ||
            invitation.lastOpenedAt
          )}
          publicTokenVersion={invitation.publicTokenVersion}
          status={invitation.status}
        />
      </div>
      <div className="detail-actions">
        {invitation.status === "ACTIVE" && (
          <Link
            className="invitation-primary"
            href={`/invitations/${invitation.id}/edit`}
            prefetch={false}
          >
            Ubah undangan
          </Link>
        )}
        <Link href="/invitations" prefetch={false}>
          Kembali ke undangan
        </Link>
      </div>
    </div>
  );
}
