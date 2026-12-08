"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  googleCalendarUrl,
  type CalendarEvent,
} from "../../src/events/calendar";
import { nextEvent } from "../../src/events/countdown";
const noSubscription = () => () => {};
const isAndroid = () => /Android/i.test(navigator.userAgent);
export function EventCalendar({ event }: { event: CalendarEvent }) {
  const [requested, setRequested] = useState(false);
  const pathname = usePathname();
  // Android calendar apps do not import .ics files, so Google Calendar is the one-tap path there.
  const android = useSyncExternalStore(noSubscription, isAndroid, () => false);
  const fallbackUrl = googleCalendarUrl(event);
  if (!fallbackUrl || !pathname) return null;
  if (android)
    return (
      <a
        className="map-link calendar-button"
        href={fallbackUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        Tambahkan ke kalender
      </a>
    );
  return (
    <>
      <a
        className="map-link calendar-button"
        href={`${pathname}/calendar/${encodeURIComponent(event.id)}`}
        // The page cannot know whether the calendar opened, so never claim it did.
        onClick={() => setRequested(true)}
      >
        Tambahkan ke kalender
      </a>
      <span className="calendar-fallback" role="status">
        {requested ? (
          <>
            Jika kalender tidak terbuka,{" "}
            <a href={fallbackUrl} target="_blank" rel="noopener noreferrer">
              tambahkan lewat Google Calendar
            </a>
            .
          </>
        ) : null}
      </span>
    </>
  );
}
export function EventCountdown({
  events,
  initialNow,
}: {
  events: CalendarEvent[];
  initialNow: number;
}) {
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const next = nextEvent(events, now);
  if (!next) return null;
  const seconds = Math.max(
    0,
    Math.floor((Date.parse(next.startsAt!) - now) / 1000),
  );
  const parts = [
    { unit: "days", label: "Hari", value: Math.floor(seconds / 86400) },
    {
      unit: "hours",
      label: "Jam",
      value: Math.floor((seconds % 86400) / 3600),
    },
    {
      unit: "minutes",
      label: "Menit",
      value: Math.floor((seconds % 3600) / 60),
    },
    { unit: "seconds", label: "Detik", value: seconds % 60 },
  ];
  return (
    <section
      className="event-countdown"
      aria-labelledby="wedding-countdown-label"
      aria-live="off"
    >
      <p className="countdown-kicker" id="wedding-countdown-label">
        Menghitung hari menuju momen bahagia
      </p>
      <div className="countdown-grid">
        {parts.map(({ unit, label, value }) => (
          <div className="countdown-part" key={unit}>
            <span className="countdown-value" data-countdown-unit={unit}>
              {String(value).padStart(2, "0")}
            </span>
            <span className="countdown-label">{label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
