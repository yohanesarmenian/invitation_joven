// "YYYY-MM-DDTHH:MM" Jakarta wall time, independent of host timezone.
export function toWibMinute(value: string | null): string {
  if (!value) return "";
  const instant = Date.parse(value);
  return Number.isFinite(instant)
    ? new Date(instant + 7 * 3600000).toISOString().slice(0, 16)
    : "";
}
export function fromWibMinute(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const instant = new Date(`${value}:00+07:00`);
  if (
    !Number.isFinite(instant.getTime()) ||
    toWibMinute(instant.toISOString()) !== value
  )
    return null;
  return instant.toISOString();
}

export const wibMinuteError =
  "Pilih tanggal dan isi jam dalam WIB, misalnya 19.30.";

// undefined = untouched: callers keep the original timestamp, seconds included.
export type WibMinuteEdit =
  | { kind: "valid"; input: string; timestamp: string }
  | { kind: "invalid"; input: string }
  | { kind: "clear"; input: "" };

/** Typed time ("19.30", "19:30", "1930", "7.30") to "HH:MM", or null. */
export function parseWibTime(text: string): string | null {
  const match = /^(\d{1,2})[.:]?(\d{2})$/.exec(text.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1]!.padStart(2, "0")}:${match[2]}`;
}

/** Edit for a WIB wall date ("YYYY-MM-DD" or "") and typed time text. */
export function wibMinuteEdit(date: string, time: string): WibMinuteEdit {
  if (!date && !time.trim()) return { kind: "clear", input: "" };
  const minute = parseWibTime(time);
  const input = `${date}T${minute ?? time.trim()}`;
  const timestamp = date && minute ? fromWibMinute(input) : null;
  return timestamp
    ? { kind: "valid", input, timestamp }
    : { kind: "invalid", input };
}

/** The part of an unfinished WIB date and time to fix, or null when it is complete or empty. */
export function wibMinuteProblem(
  date: string,
  time: string,
): { date: boolean; time: boolean; message: string } | null {
  if (wibMinuteEdit(date, time).kind !== "invalid") return null;
  const typed = time.trim();
  const badTime = !parseWibTime(typed);
  if (!date)
    return badTime
      ? { date: true, time: true, message: wibMinuteError }
      : { date: true, time: false, message: "Pilih tanggal." };
  return {
    date: false,
    time: true,
    message: typed
      ? "Jam tidak dikenali. Isi antara 00.00 dan 23.59, misalnya 19.30."
      : "Pilih atau ketik jam, misalnya 19.30.",
  };
}

const wibParts = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
// Built from parts so the separators stay "9 Jan 2027, 19.30" on every ICU.
function wibLabel(iso: string) {
  const part = Object.fromEntries(
    wibParts
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  return {
    day: `${part.day} ${part.month}`,
    date: `${part.day} ${part.month} ${part.year}`,
    time: `${part.hour}.${part.minute}`,
  };
}

/** "9 Jan 2027, 19.30 WIB". */
export function formatWib(iso: string): string {
  const { date, time } = wibLabel(iso);
  return `${date}, ${time} WIB`;
}

/** "9 Jan, 19.30" in WIB for tight list cells; pair it with a formatWib title. */
export function formatWibShort(iso: string): string {
  const { day, time } = wibLabel(iso);
  return `${day}, ${time}`;
}

/** WIB wall date "2027-01-09" to "9 Jan 2027". */
export function formatWibDate(date: string): string {
  const instant = fromWibMinute(`${date}T00:00`);
  return instant ? wibLabel(instant).date : date;
}

// Invalid input leaves the draft timestamp intact, and callers block its submission.
export function wibMinuteTimestamp<T extends string | null>(
  original: T,
  edit: WibMinuteEdit | undefined,
  empty: T,
): string | T {
  if (edit?.kind === "valid") return edit.timestamp;
  if (edit?.kind === "clear") return empty;
  return original;
}
