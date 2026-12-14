"use client";

import { useId, useState } from "react";
import { id as indonesian } from "react-day-picker/locale";
import { CalendarIcon, XIcon } from "lucide-react";
import {
  formatWibDate,
  parseWibTime,
  toWibMinute,
  wibMinuteEdit,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { Calendar } from "./ui/calendar";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const pad = (n: number) => String(n).padStart(2, "0");
// The calendar works in host-local Dates; only their wall date is used.
const toDate = (day: Date) =>
  `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const fromDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return date ? new Date(y!, m! - 1, d) : undefined;
};

/**
 * WIB date (calendar) plus typed time. Starts from `edit` or `original`;
 * callers remount it (key) when loading saved data.
 */
export function WibDateTimeField({
  id: triggerId,
  label,
  clearLabel,
  original,
  edit,
  onEdit,
  disabled,
  clearDisabled,
  error,
  help,
}: {
  id?: string;
  label: string;
  clearLabel: string;
  original: string | null;
  edit?: WibMinuteEdit;
  onEdit: (edit: WibMinuteEdit) => void;
  disabled?: boolean;
  clearDisabled?: boolean;
  error?: string;
  help?: string;
}) {
  const generatedId = useId();
  const id = triggerId ?? generatedId;
  const hydrated = useHydrated();
  // Disabled until hydrated so no edit is made before React can record it.
  const off = disabled || !hydrated;
  const [initial] = useState(() => {
    const input = edit?.input ?? toWibMinute(original);
    const at = input.indexOf("T");
    return at < 0
      ? { date: "", time: "" }
      : {
          date: input.slice(0, at),
          time: input.slice(at + 1).replace(":", "."),
        };
  });
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [open, setOpen] = useState(false);
  // A half-typed time, or a picked date still waiting for its time, is not an
  // error yet; it is marked on the time's blur or Enter.
  const [typing, setTyping] = useState(false);
  // The mark does not move the layout; the text waits for the caller's submit
  // `error`, so a click on Save right after typing a bad time still lands.
  const invalid = (edit?.kind === "invalid" && !typing) || Boolean(error);
  const describedBy =
    [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") ||
    undefined;
  const control = {
    "aria-invalid": invalid,
    "aria-describedby": describedBy,
    disabled: off,
  };
  const selected = fromDate(date);
  function update(nextDate: string, nextTime: string) {
    setDate(nextDate);
    setTime(nextTime);
    onEdit(wibMinuteEdit(nextDate, nextTime));
  }

  return (
    <Field
      aria-labelledby={`${id}-label`}
      aria-describedby={describedBy}
      data-invalid={invalid || undefined}
      data-disabled={off || undefined}
    >
      <FieldLabel id={`${id}-label`} htmlFor={id}>
        {label}
      </FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="secondary"
              className="min-w-0 flex-1 basis-32 justify-start font-normal"
              // Name = label + chosen date, which a label[for] alone would hide.
              aria-labelledby={`${id}-label ${id}`}
              {...control}
            >
              <CalendarIcon data-icon="inline-start" aria-hidden="true" />
              {date ? (
                formatWibDate(date)
              ) : (
                <span className="text-muted-foreground">Pilih tanggal</span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            className="w-auto p-0"
            align="start"
            collisionPadding={8}
          >
            <Calendar
              mode="single"
              required
              autoFocus
              locale={indonesian}
              weekStartsOn={1}
              captionLayout="dropdown"
              startMonth={new Date(2020, 0)}
              endMonth={new Date(new Date().getFullYear() + 10, 11)}
              selected={selected}
              defaultMonth={selected}
              onSelect={(day) => {
                if (!time) setTyping(true);
                update(toDate(day), time);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        <div className="flex items-center gap-2">
          <InputGroup className="w-28">
            <InputGroupInput
              aria-label="Jam (WIB)"
              autoComplete="off"
              inputMode="numeric"
              placeholder="19.30"
              value={time}
              onChange={(event) => {
                setTyping(true);
                update(date, event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") setTyping(false);
              }}
              onBlur={() => {
                setTyping(false);
                const minute = parseWibTime(time);
                if (minute) setTime(minute.replace(":", "."));
              }}
              {...control}
            />
            <InputGroupAddon align="inline-end">WIB</InputGroupAddon>
          </InputGroup>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={clearLabel}
            title={clearLabel}
            disabled={off || clearDisabled}
            onClick={() => update("", "")}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      {help && <FieldDescription id={`${id}-help`}>{help}</FieldDescription>}
      {error && (
        <FieldError id={`${id}-error`} role={undefined}>
          {error}
        </FieldError>
      )}
    </Field>
  );
}
