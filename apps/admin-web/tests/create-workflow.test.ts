import { expect, it } from "vitest";
import {
  initialCreateFields,
  safeInvitationUrl,
  weddingEventIssue,
  whatsappInvitationUrl,
  withGuestDisplayName,
} from "../src/invitations/create-workflow";
import { prepareInvitation } from "../src/invitations/form-state";
import { events } from "./invitation-fixtures";
const single = [events[0]!];
const publicUrl = "https://invite.example.com/i/" + "A".repeat(43);
it("uses exactly the existing active event and defaults optional fields without guessing guest data", () => {
  const fields = initialCreateFields(single);
  expect(fields.eventIds).toEqual([single[0]!.id]);
  expect(fields.invitees[0]!.fullName).toBe("");
  fields.invitees[0]!.fullName = "  Guest  ";
  expect(prepareInvitation(withGuestDisplayName(fields), single)).toEqual({
    errors: {},
    body: {
      displayName: "Guest",
      greetingName: null,
      allowPlusOne: false,
      maxAdditionalChildren: 0,
      rsvpDeadlineAt: null,
      notes: null,
      side: null,
      eventIds: [single[0]!.id],
      invitees: [{ fullName: "Guest", category: "ADULT", label: null }],
    },
  });
  expect(
    withGuestDisplayName({ ...fields, displayName: " Household " }).displayName,
  ).toBe("Household");
});
it("blocks empty, inactive and invalid event configuration", () => {
  for (const catalog of [
    [],
    [{ ...events[0]!, isActive: false }],
    [{ ...events[0]!, name: " " }],
  ]) {
    expect(weddingEventIssue(catalog)).toBeTypeOf("string");
    expect(initialCreateFields(catalog).eventIds).toEqual([]);
  }
});
it("requires an explicit choice with multiple active sessions and ignores inactive sessions", () => {
  expect(weddingEventIssue(events)).toBeNull();
  expect(initialCreateFields(events).eventIds).toEqual([]);
  const mixed = [events[0]!, { ...events[1]!, isActive: false }];
  expect(initialCreateFields(mixed).eventIds).toEqual([events[0]!.id]);
});
it("accepts only a usable bearer route and explicitly encoded WhatsApp sharing", () => {
  expect(safeInvitationUrl(publicUrl)).toBe(true);
  const message = "Halo Dita, buka undangan: " + publicUrl;
  const share = whatsappInvitationUrl(publicUrl, message)!;
  for (const href of [share.app, share.web])
    expect(new URL(href).searchParams.get("text")).toBe(message);
  for (const invalid of [
    "javascript:alert(1)",
    "https://user:secret@invite.example.com/i/" + "A".repeat(43),
    "https://invite.example.com/",
    publicUrl + "?token=secret",
    publicUrl + "#fragment",
    "https://invite.example.com/i/short",
    "http://invite.example.com/i/" + "A".repeat(43),
  ]) {
    expect(safeInvitationUrl(invalid)).toBe(false);
    expect(whatsappInvitationUrl(invalid, "Halo")).toBeNull();
  }
});
it("accepts named short links alongside legacy links", () => {
  const short =
    "https://invite.example.com/i/yohanes-armenian-putra-42k3f9xq2m";
  expect(safeInvitationUrl(short)).toBe(true);
  expect(safeInvitationUrl("https://invite.example.com/i/42k3f9xq2m")).toBe(
    true,
  );
  expect(safeInvitationUrl(publicUrl)).toBe(true);
  for (const invalid of [
    short + "?x=1",
    short + "#x",
    "https://invite.example.com/i/Yohanes-42k3f9xq2m",
    "https://invite.example.com/i/042k3f9xq2m",
    "https://invite.example.com/i/" + "a".repeat(54) + "-42k3f9xq2m",
  ]) {
    expect(safeInvitationUrl(invalid)).toBe(false);
  }
});
