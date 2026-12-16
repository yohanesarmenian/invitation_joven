import { expect, it } from "vitest";
import { fillMessageTemplate as fillInApi } from "../../api/src/admin/message-template";
import { whatsappUrl, whatsappWebUrl } from "../src/distribution/contract";
import { whatsappInvitationUrl } from "../src/invitations/create-workflow";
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

// Every WhatsApp handoff (queue, row, detail, share) goes straight to its destination, no wa.me
// redirect (which turned emoji into U+FFFD), with the filled text code point for code point.
it("hands the filled message to WhatsApp with every emoji intact", () => {
  const link = "https://invite.example.com/i/budi-1abcdefgh";
  const name = "Budi \u{1F60A} & Sari";
  const message = fillMessageTemplate(
    "Dear [Nama],\né ❤ & + % 100%\n[LINK UNDANGAN]\nnanti ya! \u{1F60A}\nkeluarga \u{1F468}‍\u{1F469}‍\u{1F467}\nkami! \u{1FAF6}\u{1F3FD}",
    { name, link },
  );
  const share = whatsappInvitationUrl(link, message)!;
  for (const [href, destination, phone] of [
    [whatsappUrl("6281200000001", message), "whatsapp://send", "6281200000001"],
    [whatsappUrl(null, message), "whatsapp://send", null],
    [
      whatsappWebUrl("6281200000001", message),
      "https://web.whatsapp.com/send",
      "6281200000001",
    ],
    [whatsappWebUrl(null, message), "https://web.whatsapp.com/send", null],
    [share.app, "whatsapp://send", null],
    [share.web, "https://web.whatsapp.com/send", null],
  ] as const) {
    const url = new URL(href);
    expect(href.slice(0, href.indexOf("?"))).toBe(destination);
    expect(url.searchParams.get("phone")).toBe(phone);
    expect(url.searchParams.get("text")).toBe(message);
    // WhatsApp receives UTF-8 percent-encoding: 😊 and 🫶🏽 as their 4-byte sequences.
    expect(href).toContain("%F0%9F%98%8A");
    expect(href).toContain("%F0%9F%AB%B6%F0%9F%8F%BD");
  }
});
