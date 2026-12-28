import { describe, expect, it } from "vitest";

import { effectiveRsvpDeadline } from "./admin-read.service.js";
import {
  fillMessageTemplate,
  formatRsvpDeadline,
  NO_RSVP_DEADLINE,
  recordedRsvpTemplate,
  TANPA_RSVP_MESSAGE,
} from "./message-template.js";

const values = { name: "Bapak Budi", link: "https://undangan.test/i/abc" };

describe("formatRsvpDeadline", () => {
  it("reads the timestamp in WIB", () => {
    expect(formatRsvpDeadline("2027-01-09T07:00:00.000Z")).toBe(
      "9 Januari 2027 pukul 14.00 WIB",
    );
    // 17:00 UTC is already the next day in Jakarta; midnight reads 00, not 24.
    expect(formatRsvpDeadline("2026-12-31T17:00:00.000Z")).toBe(
      "1 Januari 2027 pukul 00.00 WIB",
    );
  });

  it.each([undefined, null, "", "bukan tanggal"])(
    "reads %s as no deadline",
    (deadlineAt) => {
      expect(formatRsvpDeadline(deadlineAt)).toBe(NO_RSVP_DEADLINE);
    },
  );
});

describe("fillMessageTemplate", () => {
  it("fills [BATAS RSVP] in any case, beside the name and link", () => {
    expect(
      fillMessageTemplate(
        "[Nama]: balas sebelum [BATAS RSVP] ([batas rsvp]) di [LINK UNDANGAN]",
        { ...values, deadlineAt: "2027-01-09T07:00:00.000Z" },
      ),
    ).toBe(
      "Bapak Budi: balas sebelum 9 Januari 2027 pukul 14.00 WIB (9 Januari 2027 pukul 14.00 WIB) di https://undangan.test/i/abc",
    );
  });

  it("says tanpa batas waktu when there is no deadline", () => {
    expect(fillMessageTemplate("Batas: [Batas RSVP]", values)).toBe(
      "Batas: tanpa batas waktu",
    );
  });

  it("leaves templates without the token unchanged", () => {
    expect(
      fillMessageTemplate("Halo [Nama], [LINK UNDANGAN] [BATAS]", values),
    ).toBe("Halo Bapak Budi, https://undangan.test/i/abc [BATAS]");
  });
});

describe("effectiveRsvpDeadline", () => {
  const own = new Date("2027-01-05T03:00:00.000Z");
  const general = new Date("2027-01-09T07:00:00.000Z");

  it("prefers the invitation's own deadline, else the general one", () => {
    expect(effectiveRsvpDeadline(own, general)).toBe(own.toISOString());
    expect(effectiveRsvpDeadline(null, general)).toBe(general.toISOString());
    expect(effectiveRsvpDeadline(null, null)).toBeNull();
  });
});

describe("recordedRsvpTemplate without guest RSVP", () => {
  const sessions = [
    { name: "Resepsi", count: 2, isActive: true, rsvpRequired: true },
  ];

  it("sends a warm invitation with no RSVP, deadline or edit wording", () => {
    const message = recordedRsvpTemplate({
      guestSelfServiceDisabled: true,
      sessions,
      status: "ACCEPTED",
    });
    expect(message).toBe(TANPA_RSVP_MESSAGE);
    expect(message).toContain("[nama]");
    expect(message).toContain("[link undangan]");
    expect(message).not.toMatch(
      /rsvp|konfirmasi|batas|deadline|ubah|edit|jawaban/i,
    );
  });

  it("keeps the recorded answer when guests still answer for themselves", () => {
    expect(
      recordedRsvpTemplate({
        guestSelfServiceDisabled: false,
        sessions,
        status: "ACCEPTED",
      }),
    ).toContain("Resepsi: 2 orang");
  });
});
