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

export type RecordedRsvp = {
  status: string;
  sessions: {
    name: string;
    count: number;
    isActive: boolean;
    rsvpRequired: boolean;
  }[];
  guestSelfServiceDisabled?: boolean;
};

export const TANPA_RSVP_MESSAGE =
  "Halo [nama],\n\nDengan penuh sukacita kami mengundang Anda untuk hadir dan berbagi kebahagiaan di hari pernikahan kami. Detail acara dapat dilihat lewat tautan undangan berikut.\n[link undangan]\n\nSampai jumpa di hari bahagia kami.";

export const RECORDED_RSVP_LABEL = "Konfirmasi kehadiran";
export const TANPA_RSVP_LABEL = "Undangan tanpa RSVP";

// "onfirmasi" catches "mengonfirmasi", which has no "konfirm".
const RSVP_ASK =
  /\brsvp\b|konfirm|onfirmasi|confirm|batas waktu|deadline|paling lambat|\b(?:meng|di|per)?ubah|\bedit|jawab|\bbalas|\breply|\brespond|formulir|\b(?:meng|di)?isi(?:kan|nya)?\b|kabar(?:i|kan)\b|beri kabar|kabar kehadiran|ditunggu kabar|informasikan|let us know|tell us/i;
const PERSONAL_TOKEN = /\[(?:nama|link undangan)\]/i;

function withoutRsvpParagraphs(body: string) {
  const parts = body.split(/(\r?\n\s*\n)/);
  let kept = "";
  for (let i = 0; i < parts.length; i += 2) {
    const paragraph = parts[i] ?? "";
    if (!RSVP_ASK.test(paragraph))
      kept += (kept && (parts[i - 1] ?? "")) + paragraph;
    else if (PERSONAL_TOKEN.test(paragraph)) return null;
  }
  return /\[link undangan\]/i.test(kept) ? kept : null;
}

export function recordedRsvpMessage(
  rsvp: RecordedRsvp | null | undefined,
  assigned?: { archived: boolean; body: string; name: string } | null,
): { label: string; template: string } | null {
  if (rsvp?.status !== "ACCEPTED" && rsvp?.status !== "DECLINED") return null;
  if (rsvp.status === "ACCEPTED" && rsvp.guestSelfServiceDisabled) {
    if (!assigned || assigned.archived)
      return { label: TANPA_RSVP_LABEL, template: TANPA_RSVP_MESSAGE };
    const adapted = withoutRsvpParagraphs(assigned.body);
    return adapted === null
      ? {
          label: `${TANPA_RSVP_LABEL} (template ${assigned.name} tidak dapat disesuaikan)`,
          template: TANPA_RSVP_MESSAGE,
        }
      : { label: `${assigned.name} (tanpa RSVP)`, template: adapted };
  }
  const sessions = rsvp.sessions.filter(
    (session) => session.isActive && session.rsvpRequired && session.count > 0,
  );
  const answer =
    rsvp.status === "DECLINED"
      ? "Terima kasih sudah memberi kabar. Kami mencatat Anda berhalangan hadir."
      : sessions.length === 0
        ? "Terima kasih, konfirmasi kehadiran Anda sudah kami catat."
        : [
            "Terima kasih, konfirmasi kehadiran Anda sudah kami catat:",
            ...sessions.map(({ name, count }) => `- ${name}: ${count} orang`),
          ].join("\n");
  return {
    label: RECORDED_RSVP_LABEL,
    template: `Halo [nama],\n\n${answer}\n\nJawaban Anda dapat dilihat lewat tautan undangan berikut. Bila perlu mengubahnya dan perubahan sudah tidak tersedia di sana, silakan hubungi kami.\n[link undangan]`,
  };
}
