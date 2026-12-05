import Link from "next/link";
import type { ReactNode } from "react";
import type {
  AdminInvitationDetailResponse,
  AdminRsvpDetailResponse,
} from "@wedding-invitation/api-client/src/index";
import { RsvpOverrideForm } from "./rsvp-override-form";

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
    <div className="invitation-detail">
      <section className="detail-section">
        <div className="section-heading">
          <h2>Ringkasan RSVP</h2>
          <p>Tanggapan terakhir yang disimpan untuk keluarga ini.</p>
        </div>
        <DefinitionList
          rows={[
            {
              label: "Status",
              value: (
                <span className="status-label">{statusLabel(rsvp.status)}</span>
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
          ]}
        />
      </section>
      <section className="detail-section">
        <div className="section-heading">
          <h2>Undangan terkait</h2>
          <p>Identitas undangan terkait.</p>
        </div>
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
      </section>
      <section className="detail-section">
        <div className="section-heading">
          <h2>Tamu dalam tanggapan ini</h2>
          <p>Data tamu saat tanggapan disimpan.</p>
        </div>
        {rsvp.attendees.length ? (
          <div className="detail-table-scroll">
            <table className="detail-table">
              <thead>
                <tr>
                  <th scope="col">Tamu</th>
                  <th scope="col">Jenis</th>
                  <th scope="col">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {rsvp.attendees.map((attendee, index) => (
                  <tr
                    key={`${attendee.type}-${attendee.inviteeId ?? "dynamic"}-${index}`}
                  >
                    <th scope="row">
                      {attendee.displayName ?? attendeeLabel(attendee.type)}
                    </th>
                    <td>{attendeeLabel(attendee.type)}</td>
                    <td>{attendee.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Belum ada data tamu.</p>
        )}
      </section>
      <section className="detail-section">
        <div className="section-heading">
          <h2>Pilihan acara</h2>
          <p>Pilihan kehadiran dan perkiraan jumlah tamu yang tersimpan.</p>
        </div>
        {rsvp.eventSelections.length ? (
          <div className="detail-table-scroll">
            <table className="detail-table">
              <thead>
                <tr>
                  <th scope="col">Acara</th>
                  <th scope="col">Hadir</th>
                  <th scope="col">Perkiraan jumlah tamu</th>
                </tr>
              </thead>
              <tbody>
                {rsvp.eventSelections.map((selection) => (
                  <tr key={selection.event.id}>
                    <th scope="row">
                      {selection.event.name}
                      {!selection.event.isActive && (
                        <span className="event-state">Tidak aktif</span>
                      )}
                    </th>
                    <td>{selection.attending ? "Ya" : "Tidak"}</td>
                    <td>{selection.expectedAttendeeCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Belum ada acara yang dipilih.</p>
        )}
      </section>
      <section className="detail-section">
        <div className="section-heading">
          <h2>Catatan</h2>
          <p>Catatan RSVP keluarga. Pesan tamu tersedia di menu Pesan.</p>
        </div>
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
      </section>
      <section className="detail-section">
        <div className="section-heading">
          <h2>Pembaruan pemilik</h2>
          <p>Periksa apakah pemilik mengirim tanggapan terbaru.</p>
        </div>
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
      </section>
      <section className="detail-section" aria-label="Riwayat perubahan RSVP">
        <h2>Riwayat perubahan RSVP</h2>
        {history.length ? (
          <ol className="rsvp-history">
            {history.map((entry) => (
              <li key={entry.id}>
                <h3>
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
                <p>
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
      </section>
      {invitation && csrfToken ? (
        <RsvpOverrideForm
          csrfToken={csrfToken}
          invitation={invitation}
          rsvp={rsvp}
        />
      ) : (
        <section className="detail-section lifecycle-section">
          <div className="section-heading">
            <h2>Ubah RSVP sebagai pemilik</h2>
            <p>Data undangan terkait belum tersedia.</p>
          </div>
          <p className="notice" role="alert">
            Muat ulang detail RSVP sebelum mengubahnya sebagai pemilik.
          </p>
        </section>
      )}
      <div className="detail-actions">
        <Link href="/rsvps" prefetch={false}>
          Kembali ke RSVP
        </Link>
      </div>
    </div>
  );
}
