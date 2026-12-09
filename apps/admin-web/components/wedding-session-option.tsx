import { useId } from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";

type WeddingSession = AdminEventsResponse["events"][number];
const dateFormat = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeZone: "Asia/Jakarta",
});
const timeFormat = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function WeddingSessionDetails({
  session,
  id,
}: {
  session: WeddingSession;
  id?: string;
}) {
  const start = parseDate(session.startsAt);
  const end = parseDate(session.endsAt);
  const startDate = start && dateFormat.format(start);
  const endDate = end && dateFormat.format(end);
  const schedule = start
    ? end && startDate === endDate
      ? `${startDate} · ${timeFormat.format(start)}–${timeFormat.format(end)} WIB`
      : `Mulai ${startDate} · ${timeFormat.format(start)} WIB`
    : "Tanggal dan jam mulai belum diisi";

  return (
    <span className="wedding-session-details" id={id}>
      <span>{schedule}</span>
      {!end ? (
        <span>Tanggal dan jam selesai belum diisi</span>
      ) : startDate !== endDate ? (
        <span>
          Selesai {endDate} · {timeFormat.format(end)} WIB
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
  onChange,
}: {
  session: WeddingSession;
  checked: boolean;
  disabled?: boolean;
  current?: boolean;
  invalid?: boolean;
  describedBy: string;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <Label className="wedding-session-option">
      <Checkbox
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-details ${describedBy}`}
        aria-invalid={invalid || undefined}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <span className="wedding-session-content">
        <strong id={`${id}-name`}>{session.name}</strong>
        <span id={`${id}-details`}>
          <WeddingSessionDetails session={session} />
          {(current || !session.isActive) && (
            <span className="wedding-session-state">
              {session.isActive
                ? "Sudah diizinkan"
                : current
                  ? "Tidak aktif, sudah diizinkan"
                  : "Tidak aktif, tidak dapat ditambahkan"}
            </span>
          )}
        </span>
      </span>
    </Label>
  );
}
