import { useEffect, useState } from "react";
import { rsvpPolicy } from "../reports/client";
import { fillMessageTemplate } from "./message-template";

/** The made-up guest every template preview is written for; never real guest data. */
export const templateSample = {
  name: "Bapak Budi & Ibu Sari",
  link: "https://undangan.contoh/i/budi-sari",
};

/** Shown for [BATAS RSVP] until Aturan RSVP has been read, so the preview never invents a date. */
export const UNREAD_RSVP_DEADLINE = "(batas RSVP umum dari Aturan RSVP)";

/** `deadlineAt`: the general deadline, null when there is none, undefined while unread or unreadable. */
export function fillTemplateSample(
  body: string,
  deadlineAt: string | null | undefined,
) {
  return fillMessageTemplate(
    deadlineAt === undefined
      ? body.replace(/\[batas rsvp\]/gi, UNREAD_RSVP_DEADLINE)
      : body,
    { ...templateSample, deadlineAt },
  );
}

/** The general RSVP deadline from Aturan RSVP (OWNER read); undefined while loading or on failure. */
export function useGeneralRsvpDeadline() {
  const [deadlineAt, setDeadlineAt] = useState<string | null>();
  useEffect(() => {
    let live = true;
    void rsvpPolicy().then((result) => {
      if (live && result.kind === "ok")
        setDeadlineAt(result.data.initialDeadlineAt);
    });
    return () => {
      live = false;
    };
  }, []);
  return deadlineAt;
}
