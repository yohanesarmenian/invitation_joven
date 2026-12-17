export const MAX_MESSAGE_TEMPLATE_LENGTH = 4000;

export const NO_RSVP_DEADLINE = "tanpa batas waktu";

const deadlineParts = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "9 Januari 2027 pukul 14.00 WIB", or "tanpa batas waktu" when missing or invalid. */
export function formatRsvpDeadline(deadlineAt?: string | null) {
  const date = deadlineAt ? new Date(deadlineAt) : null;
  if (!date || Number.isNaN(date.getTime())) return NO_RSVP_DEADLINE;
  const part = Object.fromEntries(
    deadlineParts.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${part.day} ${part.month} ${part.year} pukul ${part.hour}.${part.minute} WIB`;
}

// Used by the detail page and the settings preview. The API fills the Excel download with its
// twin in apps/api/src/admin/message-template.ts; tests/message-template.test.ts keeps them identical.
export function fillMessageTemplate(
  template: string,
  values: { name: string; link: string; deadlineAt?: string | null },
) {
  return template.replace(
    /\[(nama|link undangan|batas rsvp)\]/gi,
    (_, key: string) => {
      const token = key.toLowerCase();
      if (token === "nama") return values.name;
      if (token === "batas rsvp") return formatRsvpDeadline(values.deadlineAt);
      return values.link;
    },
  );
}

/** The rendered message carries the exact link as its own token; trailing sentence punctuation is fine. */
export function hasInvitationLink(message: string, link: string) {
  if (!link) return false;
  const escaped = link.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?:^|[\\s([{"'«<])${escaped}(?=[.,;:!?)\\]}"'»>]*(?:\\s|$))`,
  ).test(message);
}

export function isMessageTemplate(
  value: unknown,
): value is { template: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "template" in value &&
    typeof value.template === "string" &&
    value.template.trim() !== "" &&
    value.template.length <= MAX_MESSAGE_TEMPLATE_LENGTH
  );
}
