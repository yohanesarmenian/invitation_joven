// The API cannot import workspace sources; admin-web keeps the twin in
// src/invitations/message-template.ts and tests/message-template.test.ts proves both agree.
export const NO_RSVP_DEADLINE = "tanpa batas waktu";

const jakarta = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "9 Januari 2027 pukul 14.00 WIB"; a missing or invalid timestamp reads "tanpa batas waktu". */
export function formatRsvpDeadline(deadlineAt?: string | null) {
  const date = deadlineAt ? new Date(deadlineAt) : undefined;
  if (!date || Number.isNaN(date.getTime())) return NO_RSVP_DEADLINE;
  // Built from parts: ICU versions differ in the literal between date and time.
  const part = Object.fromEntries(
    jakarta.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${part.day} ${part.month} ${part.year} pukul ${part.hour}.${part.minute} WIB`;
}

export function fillMessageTemplate(
  template: string,
  values: { name: string; link: string; deadlineAt?: string | null },
) {
  return template.replace(
    /\[(nama|link undangan|batas rsvp)\]/gi,
    (_, key: string) => {
      const token = key.toLowerCase();
      if (token === "nama") return values.name;
      if (token === "link undangan") return values.link;
      return formatRsvpDeadline(values.deadlineAt);
    },
  );
}
