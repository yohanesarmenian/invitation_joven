import { expect, it } from "vitest";
import { fillMessageTemplate as fillInApi } from "../../api/src/admin/message-template";
import { fillMessageTemplate } from "../src/invitations/message-template";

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

// The copy button fills messages here; the Excel download fills them in the API.
it("fills exactly like the API twin used for the Excel download", () => {
  const cases: [string, { name: string; link: string }][] = [
    ["Dear [Nama],\n\n[LINK UNDANGAN]\n😊🫶🏽", values],
    ["[nama][NAMA][Link Undangan][link undangan]", values],
    ["[Tanggal] [Nama ] [LINK  UNDANGAN] [Nama", values],
    ["Hi [Nama] [LINK UNDANGAN]", { name: "$& $1 $$ $'", link: "$`" }],
    ["=[Nama]", { name: '=HYPERLINK("x")', link: "" }],
    ["Tanpa placeholder.", values],
    ["", values],
  ];
  for (const [template, input] of cases)
    expect(fillMessageTemplate(template, input)).toBe(
      fillInApi(template, input),
    );
});
