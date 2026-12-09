import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import {
  LEGACY_LINK_SEGMENT,
  SHORT_LINK_SEGMENT,
} from "../../../../packages/shared-types/src/public-link";
export type MessageContext = {
  greeting: string;
  deadline: string | null;
  events: AdminEventsResponse["events"];
};
export type MessageLanguage = "en" | "id";

export function withoutInvitationLinks(wording: string, origin: string) {
  const escapedOrigin = origin.replace(/[.*+?^$|{}()[\]\\]/g, "\\$&");
  return wording
    .replace(
      new RegExp(
        `${escapedOrigin}/i/${LEGACY_LINK_SEGMENT}(?![A-Za-z0-9_-])`,
        "gi",
      ),
      "",
    )
    .replace(
      new RegExp(
        `${escapedOrigin}/i/${SHORT_LINK_SEGMENT}(?![A-Za-z0-9_-])`,
        "gi",
      ),
      "",
    );
}

const dateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Jakarta",
  hourCycle: "h23",
  dateStyle: "long",
  timeStyle: "short",
};

const textByLanguage = {
  en: {
    format: new Intl.DateTimeFormat("en-GB", dateOptions),
    greeting: (name: string) => `Dear ${name},`,
    invitation: "We would love to celebrate our wedding with you.",
    deadline: (date: string) => `Kindly RSVP by ${date} WIB.`,
    link: "Your invitation and RSVP:",
  },
  id: {
    format: new Intl.DateTimeFormat("id-ID", dateOptions),
    greeting: (name: string) => `Kepada ${name},`,
    invitation: "Kami mengundang Anda untuk merayakan pernikahan kami.",
    deadline: (date: string) =>
      `Mohon konfirmasi kehadiran paling lambat ${date} WIB.`,
    link: "Undangan dan konfirmasi kehadiran:",
  },
};

export function personalWording(greeting: string, language: MessageLanguage) {
  const copy = textByLanguage[language];
  return [copy.greeting(greeting), "", copy.invitation, "Jo & Venta"].join(
    "\n",
  );
}

export function personalMessage(
  context: MessageContext,
  publicUrl: string,
  language: MessageLanguage = "en",
  wording = personalWording(context.greeting, language),
) {
  const copy = textByLanguage[language];
  const lines = [wording, ""];
  for (const event of context.events) {
    const time =
      event.startsAt && Number.isFinite(Date.parse(event.startsAt))
        ? `${copy.format.format(new Date(event.startsAt))} WIB`
        : null;
    lines.push(
      [event.name, time, event.venueName, event.address]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (context.deadline && Number.isFinite(Date.parse(context.deadline)))
    lines.push(
      "",
      copy.deadline(copy.format.format(new Date(context.deadline))),
    );
  lines.push("", copy.link, publicUrl);
  return lines.join("\n");
}
