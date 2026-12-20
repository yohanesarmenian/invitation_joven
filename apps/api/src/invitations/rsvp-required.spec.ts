import { describe, expect, it } from "vitest";
import { eventNeedsRsvp, invitationNeedsRsvp } from "./rsvp-required.js";

const resepsi = { isActive: true, rsvpRequired: true };
const pemberkatan = { isActive: true, rsvpRequired: false };
const inactiveResepsi = { isActive: false, rsvpRequired: true };

describe("RSVP-required rule", () => {
  it("asks no RSVP for a Pemberkatan-only invitation", () => {
    expect(eventNeedsRsvp(pemberkatan)).toBe(false);
    expect(invitationNeedsRsvp([pemberkatan])).toBe(false);
  });

  it("asks an RSVP for a mixed invitation", () => {
    expect(invitationNeedsRsvp([pemberkatan, resepsi])).toBe(true);
  });

  it("ignores an inactive event even when it asks for an RSVP", () => {
    expect(eventNeedsRsvp(inactiveResepsi)).toBe(false);
    expect(invitationNeedsRsvp([pemberkatan, inactiveResepsi])).toBe(false);
  });

  it("keeps an invitation with no linked event asking for an RSVP", () => {
    expect(invitationNeedsRsvp([])).toBe(true);
  });
});
