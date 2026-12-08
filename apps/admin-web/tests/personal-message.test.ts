import { expect, it } from "vitest";
import {
  personalMessage,
  withoutInvitationLinks,
} from "../src/invitations/personal-message";

it("keeps custom wording and other URLs while stripping any pasted invite bearer", () => {
  const origin = "https://invite.example.test";
  const bearer = origin + "/i/" + "x".repeat(43);
  expect(
    withoutInvitationLinks(
      `Please RSVP (${bearer}). Map: https://maps.example.test/venue`,
      origin,
    ),
  ).toBe("Please RSVP (). Map: https://maps.example.test/venue");
});

it("strips pasted named short links but leaves partial link text alone", () => {
  const origin = "https://invite.example.test";
  expect(
    withoutInvitationLinks(
      `Buka ${origin}/i/yohanes-armenian-putra-42k3f9xq2m ya. ${origin}/i/yohanes saja.`,
      origin,
    ),
  ).toBe(`Buka  ya. ${origin}/i/yohanes saja.`);
  expect(withoutInvitationLinks(`${origin}/i/42k3f9xq2mX`, origin)).toBe(
    `${origin}/i/42k3f9xq2mX`,
  );
});

it("strips named short links whatever the origin's letter case", () => {
  expect(
    withoutInvitationLinks(
      "Buka Https://Invite.Example.test/i/budi-42k3f9xq2m ya",
      "https://invite.example.test",
    ),
  ).toBe("Buka  ya");
});

it("offers Indonesian wording without changing the supplied WIB times or link", () => {
  const text = personalMessage(
    {
      greeting: "Keluarga Uji",
      deadline: "2026-12-25T16:59:59Z",
      events: [
        {
          id: "event",
          name: "Resepsi",
          slug: "reception",
          isActive: true,
          displayOrder: 1,
          startsAt: "2027-01-09T05:00:00Z",
          venueName: "Venue Uji",
          address: "Alamat Uji",
        },
      ],
    },
    "https://invitation.example.test/current",
    "id",
  );
  expect(text).toContain("Kepada Keluarga Uji");
  expect(text).toMatch(/9 Januari 2027.*(?:12[:.]00).*WIB/);
  expect(text).toMatch(/25 Desember 2026.*(?:23[:.]59).*WIB/);
  expect(text).toContain("Venue Uji · Alamat Uji");
  expect(text).toContain("https://invitation.example.test/current");
});
it("uses only supplied eligible event data and formats Jakarta instants without inventing missing details", () => {
  const text = personalMessage(
    {
      greeting: "Synthetic household",
      deadline: "2026-12-25T16:59:59Z",
      events: [
        {
          id: "event",
          name: "Reception",
          slug: "reception",
          isActive: true,
          displayOrder: 1,
          startsAt: "2027-01-09T05:00:00Z",
          venueName: "Synthetic venue",
          address: null,
        },
      ],
    },
    "https://invitation.example.test/current",
  );
  expect(text).toContain("Dear Synthetic household");
  expect(text).toContain("9 January 2027 at 12:00");
  expect(text).toContain("25 December 2026 at 23:59");
  expect(text).toContain("Synthetic venue");
  expect(text).not.toContain("null");
  expect(text).toContain("https://invitation.example.test/current");
});
