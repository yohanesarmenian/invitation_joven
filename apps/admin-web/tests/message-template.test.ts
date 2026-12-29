import { expect, it } from "vitest";
import {
  fillMessageTemplate as fillInApi,
  recordedRsvpMessage as recordedInApi,
} from "../../api/src/admin/message-template";
import { whatsappUrl, whatsappWebUrl } from "../src/distribution/contract";
import { whatsappInvitationUrl } from "../src/invitations/create-workflow";
import {
  fillMessageTemplate,
  formatRsvpDeadline,
  hasInvitationLink,
  recordedRsvpMessage,
} from "../src/invitations/message-template";
import { fillTemplateSample } from "../src/invitations/template-sample";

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

it("fills [BATAS RSVP] in any letter case with the effective deadline in WIB", () => {
  expect(
    fillMessageTemplate(
      "[BATAS RSVP] / [batas rsvp] / [Batas Rsvp] / [BATAS  RSVP]",
      {
        ...values,
        deadlineAt: "2027-01-09T07:00:00.000Z",
      },
    ),
  ).toBe(
    "9 Januari 2027 pukul 14.00 WIB / 9 Januari 2027 pukul 14.00 WIB / 9 Januari 2027 pukul 14.00 WIB / [BATAS  RSVP]",
  );
  // Late evening UTC is already the next day in Jakarta.
  expect(formatRsvpDeadline("2026-12-31T17:05:00Z")).toBe(
    "1 Januari 2027 pukul 00.05 WIB",
  );
});

it("says tanpa batas waktu when the deadline is missing or invalid", () => {
  for (const deadlineAt of [undefined, null, "", "not a date"])
    expect(
      fillMessageTemplate("Batas: [BATAS RSVP]", { ...values, deadlineAt }),
    ).toBe("Batas: tanpa batas waktu");
});

it("finds the exact invitation link, allowing sentence punctuation only", () => {
  const link = values.link;
  for (const message of [
    link,
    `Buka ${link}`,
    `Buka ${link}.`,
    `Buka ${link}!\nTerima kasih`,
    `(${link}).`,
    `"${link}"`,
  ])
    expect(hasInvitationLink(message, link), message).toBe(true);
  for (const message of [
    "",
    "Tanpa tautan.",
    "[LINK UNDANGAN]",
    `${link}x`,
    `${link}/lain`,
    `${link}.html`,
    `${link}?a=1`,
    `x${link}`,
    `https://invite.test/i/budi-1abcdefg`,
    "https://invite.test/i/budi-1abcdefgH",
  ])
    expect(hasInvitationLink(message, link), message).toBe(false);
  // No link to check means no link was sent; regex characters in the link match literally.
  expect(hasInvitationLink("Buka ", "")).toBe(false);
  expect(
    hasInvitationLink("https://a.test/i/x+y", "https://a.test/i/x+y"),
  ).toBe(true);
  expect(hasInvitationLink("https://aXtest/i/x", "https://a.test/i/x")).toBe(
    false,
  );
});

// The copy button fills messages here; the Excel download fills them in the API.
it("fills exactly like the API twin used for the Excel download", () => {
  const cases: [
    string,
    { name: string; link: string; deadlineAt?: string | null },
  ][] = [
    ["Dear [Nama],\n\n[LINK UNDANGAN]\n😊🫶🏽", values],
    ["[nama][NAMA][Link Undangan][link undangan]", values],
    ["[Tanggal] [Nama ] [LINK  UNDANGAN] [Nama", values],
    ["Hi [Nama] [LINK UNDANGAN]", { name: "$& $1 $$ $'", link: "$`" }],
    ["=[Nama]", { name: '=HYPERLINK("x")', link: "" }],
    ["Tanpa placeholder.", values],
    ["", values],
    [
      "Batas [BATAS RSVP] [batas rsvp]",
      { ...values, deadlineAt: "2027-01-09T07:00:00.000Z" },
    ],
    ["Batas [BATAS RSVP]", { ...values, deadlineAt: null }],
    ["Batas [BATAS RSVP]", { ...values, deadlineAt: "bukan tanggal" }],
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

it("fills the template sample with the general deadline, or a label until it is read", () => {
  const body = "[Nama] sebelum [BATAS RSVP]: [LINK UNDANGAN]";
  const guest = "Bapak Budi & Ibu Sari";
  const link = "https://undangan.contoh/i/budi-sari";
  expect(fillTemplateSample(body, "2027-01-01T16:59:00.000Z")).toBe(
    `${guest} sebelum 1 Januari 2027 pukul 23.59 WIB: ${link}`,
  );
  expect(fillTemplateSample(body, null)).toBe(
    `${guest} sebelum tanpa batas waktu: ${link}`,
  );
  expect(fillTemplateSample("[batas rsvp]", undefined)).toBe(
    "(batas RSVP umum dari Aturan RSVP)",
  );
});

it("replaces the RSVP request with the recorded per-session answer, like the API", () => {
  const session = (name: string, count: number, over = {}) => ({
    name,
    count,
    isActive: true,
    rsvpRequired: true,
    ...over,
  });
  const accepted = {
    status: "ACCEPTED",
    sessions: [
      session("Pemberkatan", 2),
      session("Sesi Lama", 3, { isActive: false }),
      session("Makan Malam", 4, { rsvpRequired: false }),
      session("Resepsi", 4),
    ],
  };
  const noCurrent = {
    status: "ACCEPTED",
    sessions: [session("Sesi Lama", 2, { isActive: false })],
  };
  const declined = { status: "DECLINED", sessions: [] };
  const withoutGuestRsvp = { ...accepted, guestSelfServiceDisabled: true };
  const template = {
    archived: false,
    name: "Pengirim Keluarga Contoh",
    body: "Dear [Nama],\n\nKami mengundang Anda.\n[LINK UNDANGAN]\n\nMohon konfirmasi sebelum [BATAS RSVP].",
  };
  for (const rsvp of [
    accepted,
    noCurrent,
    declined,
    withoutGuestRsvp,
    { ...declined, guestSelfServiceDisabled: true },
    { status: "PENDING", sessions: [] },
    null,
  ])
    for (const assigned of [null, template, { ...template, archived: true }])
      for (const body of [
        template.body,
        "Halo [nama],\n\nMohon RSVP di [link undangan]",
        "Halo [nama],\n\nKami mengundang Anda.\n[link undangan]",
      ])
        expect(
          recordedRsvpMessage(rsvp, assigned && { ...assigned, body }),
        ).toEqual(recordedInApi(rsvp, assigned && { ...assigned, body }));
  expect(recordedRsvpMessage(null)).toBeNull();
  expect(recordedRsvpMessage({ status: "PENDING", sessions: [] })).toBeNull();
  const message = fillMessageTemplate(
    recordedRsvpMessage(accepted)!.template,
    values,
  );
  expect(message).toContain(
    "sudah kami catat:\n- Pemberkatan: 2 orang\n- Resepsi: 4 orang\n\n",
  );
  expect(message).not.toMatch(/Sesi Lama|Makan Malam|batas|mohon konfirmasi/i);
  expect(message).toContain("silakan hubungi kami");
  expect(hasInvitationLink(message, values.link)).toBe(true);
  expect(
    fillMessageTemplate(recordedRsvpMessage(noCurrent)!.template, values),
  ).toContain("konfirmasi kehadiran Anda sudah kami catat.\n\n");
  expect(
    fillMessageTemplate(recordedRsvpMessage(declined)!.template, values),
  ).toContain("berhalangan hadir");
  const warm = fillMessageTemplate(
    recordedRsvpMessage(withoutGuestRsvp)!.template,
    values,
  );
  expect(warm).not.toMatch(/rsvp|konfirmasi|batas|ubah|edit|jawaban/i);
  expect(hasInvitationLink(warm, values.link)).toBe(true);
});
