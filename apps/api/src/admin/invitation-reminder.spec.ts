import { describe, expect, it } from "vitest";

import { InvitationStatus, RSVPStatus } from "../generated/prisma/client.js";
import {
  reminderBlockedReason,
  reminderMessage,
} from "./invitation-reminder.service.js";

const deadline = new Date("2027-01-09T07:00:00.000Z");
const before = new Date("2027-01-09T06:59:59.000Z");
const after = new Date("2027-01-09T07:00:01.000Z");
const rsvpEvent = { event: { isActive: true, rsvpRequired: true } };
const open = {
  invitationEvents: [rsvpEvent],
  rsvp: null,
  rsvpDeadlineAt: null,
  status: InvitationStatus.ACTIVE,
};

describe("reminderBlockedReason", () => {
  it("allows an active invitation without an answer before the deadline", () => {
    expect(reminderBlockedReason(before, open, deadline)).toBeNull();
    expect(
      reminderBlockedReason(
        before,
        { ...open, rsvp: { status: RSVPStatus.PENDING } },
        deadline,
      ),
    ).toBeNull();
  });

  it("still allows the deadline instant itself", () => {
    expect(reminderBlockedReason(deadline, open, deadline)).toBeNull();
  });

  it("allows any time when no deadline is set", () => {
    expect(reminderBlockedReason(after, open, null)).toBeNull();
  });

  it("blocks an archived invitation", () => {
    expect(
      reminderBlockedReason(
        before,
        { ...open, status: InvitationStatus.ARCHIVED },
        deadline,
      ),
    ).toBe("ARCHIVED");
  });

  it.each([RSVPStatus.ACCEPTED, RSVPStatus.DECLINED])(
    "blocks an invitation answered %s",
    (status) => {
      expect(
        reminderBlockedReason(before, { ...open, rsvp: { status } }, deadline),
      ).toBe("ANSWERED");
    },
  );

  it("blocks an invitation whose events ask for no RSVP", () => {
    const noRsvp = { event: { isActive: true, rsvpRequired: false } };
    const inactiveRsvp = { event: { isActive: false, rsvpRequired: true } };
    expect(
      reminderBlockedReason(
        before,
        { ...open, invitationEvents: [noRsvp, inactiveRsvp] },
        deadline,
      ),
    ).toBe("RSVP_NOT_REQUIRED");
    expect(
      reminderBlockedReason(
        before,
        { ...open, invitationEvents: [noRsvp, rsvpEvent] },
        deadline,
      ),
    ).toBeNull();
  });

  it("blocks after the general deadline", () => {
    expect(reminderBlockedReason(after, open, deadline)).toBe(
      "DEADLINE_PASSED",
    );
  });

  it("uses the invitation's own deadline over the general one", () => {
    const own = { ...open, rsvpDeadlineAt: before };
    expect(reminderBlockedReason(deadline, own, after)).toBe("DEADLINE_PASSED");
    const later = { ...open, rsvpDeadlineAt: after };
    expect(reminderBlockedReason(deadline, later, before)).toBeNull();
  });
});

describe("reminderMessage", () => {
  const link = "https://undangan.example/i/ABC123#token";

  it("greets the guest and carries the link and the WIB deadline", () => {
    const message = reminderMessage({
      deadlineAt: deadline,
      link,
      name: "Budi",
    });
    expect(message.startsWith("Halo Budi,\n")).toBe(true);
    expect(message).toContain(link);
    expect(message).toContain("sebelum 9 Januari 2027 pukul 14.00 WIB");
  });

  it("omits the deadline when none is set", () => {
    const message = reminderMessage({ deadlineAt: null, link, name: "Budi" });
    expect(message).toContain(link);
    expect(message).not.toContain("sebelum");
    expect(message).not.toContain("WIB");
  });
});
