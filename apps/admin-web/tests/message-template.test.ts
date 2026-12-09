import { expect, it } from "vitest";
import {
  fillMessageTemplate,
  invitationMessagesCsv,
} from "../src/invitations/message-template";

const values = {
  name: "Budi & Sari",
  link: "https://invite.test/i/budi-1abcdefgh",
};

it("fills every placeholder in any letter case and leaves other brackets alone", () => {
  expect(
    fillMessageTemplate(
      "Dear [Nama], [nama]! [LINK UNDANGAN] [link undangan] [Tanggal] [Nama ] [LINK  UNDANGAN]",
      values,
    ),
  ).toBe(
    "Dear Budi & Sari, Budi & Sari! https://invite.test/i/budi-1abcdefgh https://invite.test/i/budi-1abcdefgh [Tanggal] [Nama ] [LINK  UNDANGAN]",
  );
});

it("inserts names literally, without replacement patterns", () => {
  expect(fillMessageTemplate("Hi [Nama]", { name: "$& $1 $$", link: "" })).toBe(
    "Hi $& $1 $$",
  );
});

it("builds a BOM-prefixed CSV that escapes quotes, newlines and formulas", () => {
  const csv = invitationMessagesCsv(
    'Dear [Nama],\n"Hadir" 😊\n[LINK UNDANGAN]',
    [
      { name: "Budi", side: "GROOM", publicUrl: values.link },
      { name: "=HYPERLINK(1)", side: null, publicUrl: values.link },
      { name: "@Sari", side: "BRIDE", publicUrl: values.link },
      { name: "-1", side: "SHARED", publicUrl: values.link },
    ],
  );
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv.slice(1).split("\r\n")).toEqual([
    '"Nama","Sisi","Link undangan","Pesan"',
    `"Budi","pria","${values.link}","Dear Budi,\n""Hadir"" 😊\n${values.link}"`,
    `"'=HYPERLINK(1)","","${values.link}","Dear =HYPERLINK(1),\n""Hadir"" 😊\n${values.link}"`,
    `"'@Sari","wanita","${values.link}","Dear @Sari,\n""Hadir"" 😊\n${values.link}"`,
    `"'-1","bersama","${values.link}","Dear -1,\n""Hadir"" 😊\n${values.link}"`,
  ]);
  expect(
    invitationMessagesCsv("+[Nama]", [
      { name: "A", side: null, publicUrl: "u" },
    ]),
  ).toContain(`"'+A"`);
});
