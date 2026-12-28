import { inviterLabel } from "../src/invitations/inviter";
import { formatWib } from "../src/forms/wib-date-time";
import Link from "next/link";
import type { ReactNode } from "react";
import type {
  AdminEventsResponse,
  AdminInvitationDetailResponse,
} from "@wedding-invitation/api-client/src/index";
import { InviteeEventManagement } from "./invitee-event-management";
import {
  InvitationActions,
  RestoreInvitationButton,
} from "./invitation-actions";
import { sideLabel } from "../src/invitations/side";
import { displayPhone } from "../src/invitations/phone";
import { PersonalInviteMessage } from "./personal-invite-message";
import { InvitationRowSharing } from "./invitation-row-sharing";
import { AssignedSend } from "./send-confirmation";
import { InvitationSessionLabels } from "./invitation-session-labels";
import { InvitationDetailTabs } from "./invitation-detail-tabs";
import { GuestRsvpOffBadge, RsvpStatusBadge } from "./status-badge";
import { RsvpOverrideForm } from "./rsvp-override-form";
import {
  deadlineSummary,
  type GeneralDeadline,
} from "../src/invitations/deadline-help";
import { TabsContent } from "./ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

type Invitation = AdminInvitationDetailResponse["invitation"];
type EventOption = AdminEventsResponse["events"][number];

function DateValue({ empty, value }: { empty: string; value: string | null }) {
  return value ? (
    <time dateTime={value}>{formatWib(value)}</time>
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

const tabPanel =
  "flex min-w-0 flex-col gap-6 text-base data-[state=inactive]:hidden";

export function InvitationDetail({
  csrfToken,
  events,
  invitation,
  owner,
  sender = false,
  publicInvitationOrigin,
  generalDeadline,
}: {
  csrfToken: string;
  events: EventOption[];
  invitation: Invitation;
  /** Admin undangan: link copy only, read-only guests, no activity or lifecycle actions. */
  owner: boolean;
  /** Admin undangan with the sender role: the assigned invitation goes through the queue's handoff. */
  sender?: boolean;
  publicInvitationOrigin?: string | null;
  /** OWNER only; without it a deadline-less invitation just says it follows the general one. */
  generalDeadline?: GeneralDeadline;
}) {
  const rsvpStatus = (
    <RsvpStatusBadge
      status={invitation.rsvp?.status ?? "PENDING"}
      rsvpRequired={invitation.rsvpRequired}
    />
  );
  return (
    <div data-invitation-detail className="[&_[tabindex='-1']]:scroll-mt-22">
      <InvitationDetailTabs invitationId={invitation.id} owner={owner}>
        {/* forceMount keeps unsaved guest and event edits when switching tabs. */}
        <TabsContent value="ringkasan" forceMount className={tabPanel}>
          <Card
            className="flex flex-col gap-4"
            aria-labelledby="invitation-overview"
          >
            {/* The Ringkasan tab is the visible title; the heading stays for screen readers and #invitation-overview. */}
            <CardTitle asChild className="sr-only">
              <h2 id="invitation-overview" tabIndex={-1}>
                Ringkasan
              </h2>
            </CardTitle>
            <CardContent>
              <DefinitionList
                rows={[
                  ...(invitation.greetingName &&
                  invitation.greetingName !== invitation.displayName
                    ? [{ label: "Sapaan", value: invitation.greetingName }]
                    : []),
                  {
                    label: "Acara dalam undangan ini",
                    value: (
                      <InvitationSessionLabels
                        sessions={invitation.eligibility.map(
                          ({ event }) => event,
                        )}
                        empty="Belum ada acara dalam undangan ini"
                      />
                    ),
                  },
                  { label: "Pihak", value: sideLabel(invitation.side) },
                  {
                    label: "Pengundang",
                    value: inviterLabel(invitation.inviter),
                  },
                  {
                    label: "Nomor WhatsApp",
                    value: invitation.recipientPhone ? (
                      <span className="tabular-nums">
                        {displayPhone(invitation.recipientPhone)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Tanpa nomor</span>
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
              <CardTitle asChild className="text-base leading-tight">
                <h2 id="invitation-sharing-heading" tabIndex={-1}>
                  Bagikan undangan
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {invitation.status === "ARCHIVED" ? (
                <div className="grid justify-items-start gap-3">
                  <p>
                    Undangan ini diarsipkan, jadi tamu tidak bisa membukanya.{" "}
                    {owner
                      ? "Pulihkan untuk membagikannya lagi."
                      : "Arsip dan pemulihan dilakukan oleh pemilik."}
                  </p>
                  {owner && (
                    <RestoreInvitationButton
                      invitationId={invitation.id}
                      csrfToken={csrfToken}
                    />
                  )}
                </div>
              ) : publicInvitationOrigin && !owner && sender ? (
                <AssignedSend
                  invitationId={invitation.id}
                  recipientPhone={invitation.recipientPhone ?? null}
                  csrfToken={csrfToken}
                  copyLink={
                    <InvitationRowSharing
                      invitationId={invitation.id}
                      publicInvitationOrigin={publicInvitationOrigin}
                      copyOnly
                    />
                  }
                />
              ) : publicInvitationOrigin && !owner ? (
                <div className="grid justify-items-start gap-3">
                  <p>Salin tautan lalu kirim ke tamu.</p>
                  <InvitationRowSharing
                    invitationId={invitation.id}
                    publicInvitationOrigin={publicInvitationOrigin}
                    copyOnly
                  />
                </div>
              ) : publicInvitationOrigin ? (
                <PersonalInviteMessage
                  key={invitation.updatedAt}
                  csrfToken={csrfToken}
                  invitationId={invitation.id}
                  publicInvitationOrigin={publicInvitationOrigin}
                  recipientPhone={invitation.recipientPhone ?? null}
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
        </TabsContent>
        <TabsContent value="tamu" forceMount className={tabPanel}>
          <section
            className="grid min-w-0 gap-3"
            aria-labelledby="guest-management"
          >
            {/* The Tamu tab and the card titles name this panel; the heading stays for #guest-management. */}
            <CardTitle asChild className="sr-only">
              <h2 id="guest-management" tabIndex={-1}>
                Tamu dan acara
              </h2>
            </CardTitle>
            {owner ? (
              <InviteeEventManagement
                key={`${invitation.id}:${invitation.eligibility
                  .map(({ event }) => event.id)
                  .sort()
                  .join(",")}`}
                csrfToken={csrfToken}
                events={events}
                invitation={invitation}
              />
            ) : (
              <Card>
                <CardContent>
                  <ul className="flex flex-col gap-1">
                    {[...invitation.invitees]
                      .sort((a, b) => a.displayOrder - b.displayOrder)
                      .map((invitee) => (
                        <li key={invitee.id}>{invitee.fullName}</li>
                      ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </section>
        </TabsContent>
        {owner && (
          <TabsContent value="aktivitas" forceMount className={tabPanel}>
            <Card
              className="flex flex-col gap-4"
              aria-labelledby="invitation-activity"
            >
              <CardHeader>
                <CardTitle asChild className="text-base">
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
                      value: (
                        <div className="flex flex-wrap items-center gap-3">
                          {invitation.rsvp || invitation.rsvpRequired === false
                            ? rsvpStatus
                            : "Belum ada RSVP"}
                          {invitation.rsvp?.guestSelfServiceDisabled && (
                            <GuestRsvpOffBadge />
                          )}
                          {/* First answers only; a saved answer is changed from its RSVP detail page. */}
                          {invitation.status === "ACTIVE" &&
                            invitation.rsvpRequired &&
                            (invitation.rsvp?.status ?? "PENDING") ===
                              "PENDING" && (
                              <RsvpOverrideForm
                                csrfToken={csrfToken}
                                invitation={invitation}
                                rsvp={null}
                                expectedVersion={
                                  invitation.rsvp?.version ?? null
                                }
                              />
                            )}
                        </div>
                      ),
                    },
                    ...(owner && invitation.reminderSentAt?.length
                      ? [
                          {
                            label: "Pengingat ditandai terkirim",
                            value: (
                              <ol>
                                {invitation.reminderSentAt.map((at, index) => (
                                  <li key={at + index}>
                                    <DateValue value={at} empty="" />
                                  </li>
                                ))}
                              </ol>
                            ),
                          },
                        ]
                      : []),
                    {
                      label: "Kehadiran sesuai RSVP tersimpan",
                      value: (
                        <InvitationSessionLabels
                          sessions={invitation.rsvp?.attendingEvents ?? []}
                          empty="Belum ada acara yang dijawab"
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
                      label: "Ucapan tamu",
                      value: (
                        <>
                          {invitation.messages?.total ?? 0} seluruhnya,{" "}
                          {invitation.messages?.hidden ?? 0} disembunyikan
                          <Link
                            className="mt-1 block w-fit underline underline-offset-4"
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
                          value={invitation.firstOpenedAt ?? null}
                          empty="Belum dibuka"
                        />
                      ),
                    },
                    {
                      label: "Terakhir dibuka",
                      value: (
                        <DateValue
                          value={invitation.lastOpenedAt ?? null}
                          empty="Belum dibuka"
                        />
                      ),
                    },
                  ]}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}
        <TabsContent
          value="pengaturan"
          forceMount
          id="invitation-advanced"
          tabIndex={-1}
          className={tabPanel}
        >
          <Card className="flex flex-col gap-4">
            <CardHeader>
              <CardTitle asChild className="text-base">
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
                  ...(invitation.archivedAt
                    ? [
                        {
                          label: "Diarsipkan",
                          value: (
                            <DateValue value={invitation.archivedAt} empty="" />
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </CardContent>
          </Card>
          <Card className="flex flex-col gap-4">
            <CardHeader>
              <CardTitle asChild className="text-base">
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
                    label: "Perkiraan jumlah anak",
                    value: invitation.maxAdditionalChildren,
                  },
                  {
                    label: "Batas waktu RSVP",
                    // Same wording as the create and edit forms' deadline summary.
                    value: deadlineSummary(
                      invitation.rsvpDeadlineAt,
                      false,
                      generalDeadline,
                    ),
                  },
                  {
                    label: "Catatan internal",
                    value: invitation.notes ?? "—",
                  },
                ]}
              />
            </CardContent>
          </Card>
          {owner && (
            <InvitationActions
              archivedAt={invitation.archivedAt}
              csrfToken={csrfToken}
              invitationId={invitation.id}
              invitationName={invitation.displayName}
              publicTokenVersion={invitation.publicTokenVersion}
              status={invitation.status}
            />
          )}
        </TabsContent>
      </InvitationDetailTabs>
    </div>
  );
}
