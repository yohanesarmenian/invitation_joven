"use client";
import { useEffect, useState } from "react";
import {
  calendarFile,
  calendarFileName,
  googleCalendarUrl,
  type CalendarEvent,
} from "../../src/events/calendar";
import { nextEvent } from "../../src/events/countdown";
export function EventCalendar({ event }: { event: CalendarEvent }) {
  const [requested, setRequested] = useState(false);
  const fallbackUrl = googleCalendarUrl(event);
  if (!fallbackUrl) return null;
  function download() {
    const content = calendarFile(event);
    if (!content) return;
    const url = URL.createObjectURL(
        new Blob([content], { type: "text/calendar;charset=utf-8" }),
      ),
      link = document.createElement("a");
    link.href = url;
    link.download = calendarFileName(event);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    // The page cannot know whether the download succeeded, so never claim it did.
    setRequested(true);
  }
  return (
    <>
      <button
        type="button"
        className="map-link calendar-button"
        onClick={download}
      >
        Tambahkan ke kalender
      </button>
      <span className="calendar-fallback" role="status">
        {requested ? (
          <>
            Berkas kalender sedang diunduh. Jika berkas tidak muncul,{" "}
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
