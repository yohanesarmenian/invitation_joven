import { firstWeddingDate } from "../../../src/presentation/wedding-date";
import { notFound } from "next/navigation";
import { InvitationOpeningFlow } from "@/components/invitation/invitation-opening-flow";
import {
  attendanceSchedule,
  PublicInvitationLongPage,
  type PublicInvitationLongPageModel,
} from "@/components/invitation/public-invitation-long-page";
import { retrievePublicInvitation } from "@/src/server/public-invitation";
import { retrievePublishedVenue } from "@/src/server/published-venue";
import { retrieveInvitationMusic } from "@/src/server/invitation-music";
import {
  retrievePublicRsvp,
  submitPublicRsvp,
  type EditRsvpDietary,
} from "@/src/server/public-rsvp";
import { PublicRsvpForm } from "@/components/invitation/public-rsvp-form";
import { GuestMessageForm } from "@/components/invitation/guest-message-form";
import {
  readPublicGuestMessageReceipt,
  submitPublicGuestMessage,
} from "@/src/server/public-guest-message";
import type {
  SubmitPublicRsvpRequest,
  SubmitPublicGuestMessageRequest,
} from "../../../../../packages/api-client/src/index";

export const dynamic = "force-dynamic";

type PublicInvitationPageProps = {
  params: Promise<{
    publicCredential: string;
  }>;
};

export default async function PublicInvitationPage({
  params,
}: PublicInvitationPageProps) {
  const { publicCredential } = await params;
  const result = await retrievePublicInvitation(publicCredential);

  if (result.status === "unavailable") {
    notFound();
  }

  const [initialRsvp, venueContent, soundtrack] = await Promise.all([
    retrievePublicRsvp(publicCredential),
    retrievePublishedVenue(publicCredential, result.data.invitation.events),
    retrieveInvitationMusic(publicCredential),
  ]);
  async function sendGuestMessage(request: SubmitPublicGuestMessageRequest) {
    "use server";
    return submitPublicGuestMessage(publicCredential, request);
  }
  async function verifyGuestMessage(submissionId: string) {
    "use server";
    return readPublicGuestMessageReceipt(publicCredential, submissionId);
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
  };

  return (
    <InvitationOpeningFlow
      weddingDate={firstWeddingDate(invitation.events)}
      soundtrack={soundtrack}
    >
      <PublicInvitationLongPage
        initialNow={result.receivedAt}
        invitation={invitation}
        venueContent={venueContent}
        guestMessageForm={
          <GuestMessageForm
            submitAction={sendGuestMessage}
            receiptAction={verifyGuestMessage}
            receiptKey={`guest-message:${createHash("sha256").update(publicCredential).digest("hex")}`}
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
            submitAction={submitRsvp}
            reloadAction={reloadRsvp}
          />
        }
      />
    </InvitationOpeningFlow>
  );
}
import { createHash } from "node:crypto";
