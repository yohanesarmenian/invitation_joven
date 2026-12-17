import { useId } from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { formatWibDate, toWibMinute } from "../src/forms/wib-date-time";

type WeddingSession = AdminEventsResponse["events"][number];
// WIB wall clock: "25 Des 2026" and "19.30", matching formatWib.
const wibDay = (iso: string) => formatWibDate(toWibMinute(iso).slice(0, 10));
const wibTime = (iso: string) => toWibMinute(iso).slice(11).replace(":", ".");

function parseDate(value: string | null | undefined): string | null {
  return value && toWibMinute(value) ? value : null;
}

export function WeddingSessionDetails({
  session,
  id,
  compact,
}: {
  session: WeddingSession;
  id?: string;
  /** Known facts on one line and every missing part in a single "belum diisi" line. */
  compact?: boolean;
}) {
  const start = parseDate(session.startsAt);
  const end = parseDate(session.endsAt);
  const startDate = start && wibDay(start);
  const endDate = end && wibDay(end);
  const schedule = start
    ? end && startDate === endDate
      ? `${startDate} · ${wibTime(start)}–${wibTime(end)} WIB`
      : `Mulai ${startDate} · ${wibTime(start)} WIB`
    : "Tanggal dan jam mulai belum diisi";

  if (compact) {
    const venue = session.venueName?.trim();
    const known = [
      start && schedule,
      start && end && startDate !== endDate
        ? `Selesai ${endDate} · ${wibTime(end)} WIB`
        : null,
      venue,
    ].filter(Boolean);
    const missing = [
      !start ? "jadwal" : !end ? "jam selesai" : null,
      !venue && "lokasi",
      // undefined means the address was not read, not that it is empty.
      session.address !== undefined && !session.address?.trim() && "alamat",
    ].filter((part): part is string => Boolean(part));
    const gap = missing.length
      ? missing.join(", ").replace(/, ([^,]+)$/, " dan $1") + " belum diisi"
      : "";
    return (
      <span
        className="flex min-w-0 flex-col text-sm text-muted-foreground wrap-anywhere"
        id={id}
      >
        {known.length > 0 && <span>{known.join(" · ")}</span>}
        {gap && <span>{gap[0]!.toUpperCase() + gap.slice(1)}</span>}
      </span>
    );
  }

  return (
    <span
      className="flex min-w-0 flex-col text-sm text-muted-foreground wrap-anywhere"
      id={id}
    >
      <span>{schedule}</span>
      {!end ? (
        <span>Tanggal dan jam selesai belum diisi</span>
      ) : startDate !== endDate ? (
        <span>
          Selesai {endDate} · {wibTime(end)} WIB
        </span>
      ) : null}
      <span>{session.venueName?.trim() || "Lokasi belum diisi"}</span>
    </span>
  );
}

export function WeddingSessionOption({
  session,
  checked,
  disabled,
  current,
  invalid,
  describedBy,
  compact,
  onChange,
}: {
  session: WeddingSession;
  checked: boolean;
  disabled?: boolean;
  current?: boolean;
  compact?: boolean;
  invalid?: boolean;
  describedBy: string;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <Label
      data-testid="wedding-session-option"
      className="grid min-h-11 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 rounded-md border border-input bg-card p-3 text-sm has-aria-checked:border-primary has-aria-checked:bg-muted has-aria-checked:ring-1 has-aria-checked:ring-primary has-aria-checked:ring-inset has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:cursor-default has-disabled:bg-muted"
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-details ${describedBy}`}
        aria-invalid={invalid || undefined}
        onCheckedChange={(value) => onChange(value === true)}
        className="mt-0.5"
      />
      <span className="block min-w-0 wrap-anywhere">
        <strong id={`${id}-name`}>{session.name}</strong>
        <span id={`${id}-details`}>
          <WeddingSessionDetails session={session} compact={compact} />
          {(current || !session.isActive) && (
            <span className="block font-semibold">
              {session.isActive
                ? "Sudah dipilih"
                : current
                  ? "Nonaktif, sudah dipilih"
                  : "Nonaktif, tidak dapat ditambahkan"}
            </span>
          )}
        </span>
      </span>
    </Label>
  );
}
