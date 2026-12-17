"use client";

import { useEffect, useId, useRef, useState } from "react";
import { id as indonesian } from "react-day-picker/locale";
import { CalendarIcon, ClockIcon, XIcon } from "lucide-react";
import {
  formatWibDate,
  parseWibTime,
  toWibMinute,
  wibMinuteEdit,
  wibMinuteError,
  wibMinuteProblem,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { Calendar } from "./ui/calendar";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "./ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cn } from "../lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");
// The calendar works in host-local Dates; only their wall date is used.
const toDate = (day: Date) =>
  `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const fromDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return date ? new Date(y!, m! - 1, d) : undefined;
};

/**
 * WIB date (calendar) plus a time typed or picked on a clock dial. Starts from
 * `edit` or `original`; callers remount it (key) when loading saved data.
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
  const [clockOpen, setClockOpen] = useState(false);
  // A half-typed time is not marked until the time's blur or Enter.
  const [typing, setTyping] = useState(false);
  const problem = wibMinuteProblem(date, time);
  // Re-derived from the entry, so a fixed problem never lingers; callers'
  // wibMinuteError only says a save was attempted. The text stays while a
  // retyped time is still unfinished, so the layout holds for the next click.
  const message = problem
    ? error && problem.message
    : error === wibMinuteError
      ? undefined
      : error;
  // Before a save only a finished, unreadable time is marked.
  const marked = (part: "date" | "time") =>
    problem
      ? problem[part] &&
        (Boolean(error) || (part === "time" && !typing && !!time.trim()))
      : Boolean(message);
  const describedBy =
    [help && `${id}-help`, message && `${id}-error`]
      .filter(Boolean)
      .join(" ") || undefined;
  const control = (part: "date" | "time") => ({
    "aria-invalid": marked(part),
    "aria-describedby": describedBy,
    disabled: off,
  });
  const selected = fromDate(date);
  const minute = parseWibTime(time);
  function update(nextDate: string, nextTime: string) {
    setDate(nextDate);
    setTime(nextTime);
    onEdit(wibMinuteEdit(nextDate, nextTime));
  }
  return (
    <Field
      aria-labelledby={`${id}-label`}
      aria-describedby={describedBy}
      data-invalid={marked("date") || marked("time") || undefined}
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
              className="min-h-10 min-w-0 flex-1 basis-40 justify-start font-normal"
              // Name = label + chosen date, which a label[for] alone would hide.
              aria-labelledby={`${id}-label ${id}`}
              {...control("date")}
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
                update(toDate(day), time);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        {/* Shrinks under enlarged text instead of pushing the clear button off screen. */}
        <div className="flex max-w-full min-w-0 grow basis-48 items-center gap-2">
          <Popover open={clockOpen} onOpenChange={setClockOpen}>
            <InputGroup className="h-10 min-w-0 flex-1">
              <InputGroupInput
                aria-label="Jam (WIB)"
                autoComplete="off"
                inputMode="numeric"
                // Dashes, not an example time, so an empty box never reads as filled.
                placeholder="--.--"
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
                  if (minute) setTime(minute.replace(":", "."));
                }}
                {...control("time")}
              />
              <InputGroupAddon align="inline-end">
                WIB
                <PopoverTrigger asChild>
                  <InputGroupButton
                    size="icon-sm"
                    aria-label="Pilih jam"
                    disabled={off}
                  >
                    <ClockIcon aria-hidden="true" />
                  </InputGroupButton>
                </PopoverTrigger>
              </InputGroupAddon>
            </InputGroup>
            {/* Outside the addon, whose click handler would pull focus to the input. */}
            <PopoverContent
              className="w-auto p-3"
              align="end"
              collisionPadding={8}
              aria-label="Pilih jam (WIB)"
            >
              <ClockDial
                time={minute}
                onPick={(picked) => {
                  update(date, picked);
                  setClockOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="icon"
            className="size-10"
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
      {message && (
        <FieldError id={`${id}-error`} role={undefined}>
          {message}
        </FieldError>
      )}
    </Field>
  );
}

type Face = "hour" | "minute";
// Ring radii in dial radii. The 24-hour inner ring holds 00 and 13–23, as on phone clocks.
const OUTER = 0.8;
const INNER = 0.52;
const steps: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
};

/** The hour or minute under a point, given in dial radii from the centre (y down). */
export function dialValue(face: Face, x: number, y: number) {
  const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
  if (face === "minute") return Math.round(turn * 60) % 60;
  const hour = Math.round(turn * 12) % 12;
  if (Math.hypot(x, y) < (OUTER + INNER) / 2) return hour && hour + 12;
  return hour || 12;
}

function dialPoint(face: Face, value: number) {
  const inner = face === "hour" && (value === 0 || value > 12);
  const radius = (inner ? INNER : OUTER) * 128;
  const angle =
    (face === "hour" ? (value % 12) / 12 : value / 60) * 2 * Math.PI;
  return {
    x: radius * Math.sin(angle),
    y: -radius * Math.cos(angle),
    inner,
  };
}

/** Hour face, then minute face; only a confirmed minute picks a time ("HH.MM"). */
function ClockDial({
  time,
  onPick,
}: {
  time: string | null;
  onPick: (time: string) => void;
}) {
  const [face, setFace] = useState<Face>("hour");
  const [hour, setHour] = useState(time ? Number(time.slice(0, 2)) : undefined);
  const [minute, setMinute] = useState(
    time ? Number(time.slice(3)) : undefined,
  );
  const dial = useRef<HTMLDivElement>(null);
  // Focused before Radix looks for a first control, so arrows work at once.
  useEffect(() => dial.current?.focus({ preventScroll: true }), []);
  const value = face === "hour" ? hour : minute;
  const set = face === "hour" ? setHour : setMinute;
  const name = face === "hour" ? "Jam" : "Menit";
  const labels =
    face === "hour"
      ? Array.from({ length: 24 }, (_, i) => i)
      : Array.from({ length: 12 }, (_, i) => i * 5);
  const hand = value === undefined ? undefined : dialPoint(face, value);
  function confirm(next: number) {
    if (face === "minute") return onPick(`${pad(hour!)}.${pad(next)}`);
    setHour(next);
    setFace("minute");
  }
  function at(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const radius = box.width / 2;
    return dialValue(
      face,
      (event.clientX - box.left - radius) / radius,
      (event.clientY - box.top - radius) / radius,
    );
  }
  const readout = (shown: Face, label: string, current?: number) => (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        "h-12 px-1 text-3xl tabular-nums",
        face === shown ? "text-primary" : "text-muted-foreground",
      )}
      disabled={shown === "minute" && hour === undefined}
      onClick={() => {
        setFace(shown);
        dial.current?.focus();
      }}
    >
      <span className="sr-only">{label} </span>
      {current === undefined ? "--" : pad(current)}
    </Button>
  );

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center text-3xl">
        {readout("hour", "Jam", hour)}.{readout("minute", "Menit", minute)}
        <span className="ml-2 text-base text-muted-foreground">WIB</span>
      </div>
      <div
        ref={dial}
        role="slider"
        tabIndex={0}
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={face === "hour" ? 23 : 59}
        aria-valuenow={value ?? 0}
        aria-valuetext={
          value === undefined
            ? `${name} belum dipilih`
            : `${name} ${pad(value)}`
        }
        // touch-none: a finger drag turns the hand instead of scrolling the page.
        className="size-64 cursor-pointer touch-none rounded-full bg-muted select-none"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          set(at(event));
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            set(at(event));
        }}
        onPointerUp={(event) => confirm(at(event))}
        onKeyDown={(event) => {
          const step = steps[event.key];
          const size = face === "hour" ? 24 : 60;
          if (step) set(value === undefined ? 0 : (value + step + size) % size);
          else if (event.key === "Enter" && value !== undefined) confirm(value);
          else return;
          event.preventDefault();
        }}
      >
        <svg
          viewBox="-128 -128 256 256"
          className="size-full"
          aria-hidden="true"
        >
          {hand && (
            <g className="fill-primary stroke-primary">
              <circle r={3} />
              <line x2={hand.x} y2={hand.y} strokeWidth={2} />
              <circle cx={hand.x} cy={hand.y} r={hand.inner ? 15 : 18} />
              {value! % 5 > 0 && face === "minute" && (
                <circle
                  cx={hand.x}
                  cy={hand.y}
                  r={2.5}
                  className="fill-primary-foreground stroke-none"
                />
              )}
            </g>
          )}
          {labels.map((label) => {
            const point = dialPoint(face, label);
            return (
              <text
                key={label}
                x={point.x}
                y={point.y}
                textAnchor="middle"
                dominantBaseline="central"
                className={cn(
                  point.inner ? "text-xs" : "text-sm",
                  label === value
                    ? "fill-primary-foreground"
                    : "fill-foreground",
                )}
              >
                {pad(label)}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
