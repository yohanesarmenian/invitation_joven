import { formatWib } from "../forms/wib-date-time";

/** The wedding-wide first-reply deadline; undefined where the role cannot read the RSVP policy. */
export type GeneralDeadline =
  { kind: "set"; at: string } | { kind: "unset" } | { kind: "unavailable" };

/** One line for a closed section: which deadline this invitation follows. */
export function deadlineSummary(
  custom: string | null,
  incomplete: boolean,
  general?: GeneralDeadline,
): string {
  if (incomplete) return "Tanggal dan jam belum lengkap";
  if (custom) return "Khusus undangan ini · " + formatWib(custom);
  if (general?.kind === "set") return "Batas umum · " + formatWib(general.at);
  if (general?.kind === "unset") return "Belum ada batas umum";
  if (general?.kind === "unavailable")
    return "Batas waktu umum belum dapat dimuat";
  return "Mengikuti batas umum";
}

/** Help under the deadline field; a failed policy read never blocks saving. */
export function deadlineHelp(filled: boolean, general?: GeneralDeadline) {
  const at = general?.kind === "set" ? formatWib(general.at) : null;
  if (filled)
    return at
      ? `Khusus undangan ini. Kosongkan untuk kembali ke batas umum (${at}).`
      : "Khusus undangan ini. Kosongkan untuk kembali ke batas umum.";
  if (at) return `Mengikuti batas umum: ${at}. Isi untuk batas khusus.`;
  if (general?.kind === "unset")
    return "Belum ada batas umum. Isi untuk batas khusus.";
  if (general?.kind === "unavailable")
    return "Mengikuti batas waktu umum. Tanggalnya belum dapat dimuat.";
  return "Kosongkan untuk mengikuti batas umum.";
}
