import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { InvitationOpeningFlow } from "@/components/invitation/invitation-opening-flow";
import {
  attendanceSchedule,
  PublicInvitationLongPage,
  type PublicInvitationLongPageModel,
} from "@/components/invitation/public-invitation-long-page";
import { INVITATION_OPEN_HEADER } from "@/src/server/guest-view";
import { retrievePublicInvitation } from "@/src/server/public-invitation";
import { retrievePublishedVenue } from "@/src/server/published-venue";
import { retrieveInvitationMusic } from "@/src/server/invitation-music";
import {
  retrievePublicRsvp,
  submitPublicRsvp,
  type EditRsvpDietary,
} from "@/src/server/public-rsvp";
import { PublicRsvpForm } from "@/components/invitation/public-rsvp-form";
import { awaitsRsvp } from "@/components/invitation/public-rsvp-state";
import { GuestMessageForm } from "@/components/invitation/guest-message-form";
import {
  retrievePublicWishes,
  savePublicWish,
} from "@/src/server/public-guest-message";
import type { SubmitPublicRsvpRequest } from "../../../../../packages/api-client/src/index";

import type { WishRequest } from "@/src/messages/state";

export const dynamic = "force-dynamic";
// Each URL is a personal invitation carrying a guest name.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

type PublicInvitationPageProps = {
  params: Promise<{
    publicCredential: string;
  }>;
};

export default async function PublicInvitationPage({
  params,
}: PublicInvitationPageProps) {
  const { publicCredential } = await params;
  const result = await retrievePublicInvitation(publicCredential, {
    recordOpen: (await headers()).get(INVITATION_OPEN_HEADER) === "1",
  });

  if (result.status === "unavailable") {
    notFound();
  }
  // A page cannot answer 429 itself; this route can.
  if (result.status === "throttled") {
    redirect(`/i/${encodeURIComponent(publicCredential)}/terlalu-banyak`);
  }

  const [initialRsvp, venueContent, soundtrack, initialWishes] =
    await Promise.all([
      retrievePublicRsvp(publicCredential),
      retrievePublishedVenue(publicCredential, result.data.invitation.events),
      retrieveInvitationMusic(publicCredential),
      retrievePublicWishes(publicCredential),
    ]);
  async function sendGuestMessage(request: WishRequest) {
    "use server";
    return savePublicWish(publicCredential, request);
  }
  async function reloadWishes() {
    "use server";
    return retrievePublicWishes(publicCredential);
  }
  async function reloadRsvp() {
    "use server";
    return retrievePublicRsvp(publicCredential);
  }
  async function submitRsvp(
    request: SubmitPublicRsvpRequest | EditRsvpDietary,
  ) {
    "use server";
    // Next encrypts the captured credential in the server action closure.
    // The API remains authoritative for every submitted field and version.
    return submitPublicRsvp(publicCredential, request);
  }

  const invitation: PublicInvitationLongPageModel = {
    displayName: result.data.invitation.displayName,
    events: result.data.invitation.events.map((event) => ({
      id: event.id,
      endsAt: event.endsAt,
      address: event.address,
      googleMapsUrl: event.googleMapsUrl,
      name: event.name,
      startsAt: event.startsAt,
      venueName: event.venueName,
    })),
    greetingName: result.data.invitation.greetingName,
    rsvpDeadlineAt: result.data.invitation.rsvpDeadlineAt,
    awaitingRsvp: awaitsRsvp(
      initialRsvp.status === "success" ? initialRsvp.data : null,
    ),
  };

  return (
    <InvitationOpeningFlow soundtrack={soundtrack}>
      <PublicInvitationLongPage
        initialNow={result.receivedAt}
        invitation={invitation}
        venueContent={venueContent}
        guestMessageForm={
          <GuestMessageForm
            submitAction={sendGuestMessage}
            reloadAction={reloadWishes}
            initial={initialWishes}
            invitationName={invitation.greetingName ?? invitation.displayName}
            key={createHash("sha256").update(publicCredential).digest("hex")}
          />
        }
        rsvpForm={
          <PublicRsvpForm
            invitation={{
              invitees: result.data.invitation.invitees,
              rules: result.data.invitation.rules,
              events: result.data.invitation.events.map((event) => ({
                id: event.id,
                name: event.name,
                slug: event.slug,
                schedule: attendanceSchedule(event),
              })),
            }}
            initialResult={initialRsvp}
            contactPhone={result.data.invitation.rsvpContactPhone}
            submitAction={submitRsvp}
            reloadAction={reloadRsvp}
          />
        }
      />
    </InvitationOpeningFlow>
  );
}
import { createHash } from "node:crypto";
