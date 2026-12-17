import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { RsvpPolicySettings } from "../components/rsvp-policy-settings";
import type { RsvpPolicy } from "../src/reports/client";

const policy = (rsvpContactPhone: string | null): RsvpPolicy => ({
  version: 3,
  initialDeadlineAt: null,
  finalEditDeadlineAt: null,
  allowLateEdits: false,
  rsvpContactPhone,
  activeExceptionCount: 0,
  activeExceptions: [],
});

it("says the RSVP contact is public before anything is saved", () => {
  const html = renderToStaticMarkup(
    <RsvpPolicySettings csrfToken="csrf" initial={policy(null)} />,
  );
  expect(html).toContain("Kontak saat RSVP ditutup");
  expect(html).toMatch(
    /<label[^>]*for="rsvpContactPhone"[^>]*>Nomor WhatsApp kontak/,
  );
  expect(html).toContain("terlihat oleh setiap tamu");
  expect(html).toMatch(
    /id="rsvpContactPhone"[^>]*aria-describedby="rsvpContactPhone-help"/,
  );
  // Consent is asked only once a new number is typed.
  expect(html).not.toContain("rsvpContactConsent");
});

it("shows the saved contact in + form without asking consent again", () => {
  const html = renderToStaticMarkup(
    <RsvpPolicySettings csrfToken="csrf" initial={policy("6281234567890")} />,
  );
  expect(html).toMatch(/id="rsvpContactPhone"[^>]*value="\+6281234567890"/);
  expect(html).not.toContain("rsvpContactConsent");
});
