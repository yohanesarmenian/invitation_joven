import { describe, expect, it } from "vitest";
import { RSVP_CONTACT_MESSAGE, rsvpContactLinks } from "./contact";

describe("RSVP contact links", () => {
  it("opens WhatsApp with a generic message and a web fallback", () => {
    const links = rsvpContactLinks("6281234567890");
    const text = encodeURIComponent(RSVP_CONTACT_MESSAGE);
    expect(links).toEqual({
      app: `whatsapp://send?phone=6281234567890&text=${text}`,
      web: `https://web.whatsapp.com/send?phone=6281234567890&text=${text}`,
    });
  });

  it("keeps links, credentials and guest names out of the message", () => {
    expect(RSVP_CONTACT_MESSAGE).not.toMatch(/https?:|\/i\/|www\./);
  });

  it.each([
    null,
    undefined,
    "",
    "+6281234567890",
    "081234567890",
    "6281234",
    "6281234567890123",
    "62 812 3456 7890",
    "62812345678x",
  ])("offers no link for missing or malformed phone %j", (phone) => {
    expect(rsvpContactLinks(phone)).toBeNull();
  });
});
