import { describe, expect, it } from "vitest";

import { DEFAULT_MESSAGE_TEMPLATE } from "./admin-message-template.controller.js";
import { effectiveRsvpDeadline } from "./admin-read.service.js";
import {
  fillMessageTemplate,
  formatRsvpDeadline,
  NO_RSVP_DEADLINE,
  recordedRsvpMessage,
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

describe("recordedRsvpMessage without guest RSVP", () => {
  const sessions = [
    { name: "Resepsi", count: 2, isActive: true, rsvpRequired: true },
  ];

  it("sends a warm invitation with no RSVP, deadline or edit wording", () => {
    const message = recordedRsvpMessage({
      guestSelfServiceDisabled: true,
      sessions,
      status: "ACCEPTED",
    })?.template;
    expect(message).toBe(TANPA_RSVP_MESSAGE);
    expect(message).toContain("[nama]");
    expect(message).toContain("[link undangan]");
    expect(message).not.toMatch(
      /rsvp|konfirmasi|batas|deadline|ubah|edit|jawaban/i,
    );
  });

  const tanpa = {
    guestSelfServiceDisabled: true,
    sessions,
    status: "ACCEPTED",
  };
  const parentSender = {
    archived: false,
    name: "Pengirim Keluarga Contoh",
    body: [
      "Dear [Nama],",
      "Dengan penuh sukacita, kami sekeluarga mengundang Bapak/Ibu/Saudara/i untuk hadir di pernikahan putra kami.",
      "Detail acara dapat dilihat melalui link berikut:\n[LINK UNDANGAN]",
      "Mohon konfirmasi kehadiran sebelum [BATAS RSVP] melalui tautan di atas. Jawaban dapat diubah kapan saja. 😊",
      "Salam hangat,\nKeluarga Contoh 🫶🏽",
    ].join("\n\n"),
  };

  it("uses the assigned template without its RSVP paragraph", () => {
    expect(recordedRsvpMessage(tanpa, parentSender)).toEqual({
      label: "Pengirim Keluarga Contoh (tanpa RSVP)",
      template: [
        "Dear [Nama],",
        "Dengan penuh sukacita, kami sekeluarga mengundang Bapak/Ibu/Saudara/i untuk hadir di pernikahan putra kami.",
        "Detail acara dapat dilihat melalui link berikut:\n[LINK UNDANGAN]",
        "Salam hangat,\nKeluarga Contoh 🫶🏽",
      ].join("\n\n"),
    });
  });

  it("fills the default template into a send-ready message with no RSVP ask", () => {
    const message = fillMessageTemplate(
      recordedRsvpMessage(tanpa, {
        ...parentSender,
        body: DEFAULT_MESSAGE_TEMPLATE,
      })!.template,
      { ...values, deadlineAt: "2027-01-09T07:00:00.000Z" },
    );
    expect(message).toMatch(/^Dear Bapak Budi,\n\n/);
    expect(message).toContain(`melalui link berikut:\n${values.link}\n\n`);
    expect(message).toMatch(/sampai jumpa di hari bahagia kami! 🫶🏽$/);
    expect(message).not.toMatch(/rsvp|konfirmasi|WIB|\[/i);
  });

  it("leaves custom prose that only sounds like a deadline or a change", () => {
    const body =
      "Halo [nama],\n\nKasih tanpa batas yang terus berubah menjadi bahagia.\n\n[link undangan]";
    expect(
      recordedRsvpMessage(tanpa, { ...parentSender, body })?.template,
    ).toBe(body);
  });

  it("drops every common way of asking for an answer", () => {
    for (const ask of [
      "Mohon kesediaannya mengonfirmasi kehadiran.",
      "Silakan isi formulir kehadiran paling lambat 9 Januari.",
      "Please confirm by replying to this message.",
      "Balas pesan ini bila berkenan hadir.",
      "Mohon kabari kehadiran Anda sebelum 5 Januari ya.",
      "Mohon informasikan kehadiran Anda sebelum 5 Januari.",
      "Mohon diisi kehadirannya lewat tautan di atas ya 🙏",
      "Ditunggu kabar kehadirannya ya!",
      "Mohon beri kabar apakah bisa hadir.",
      "Please let us know if you can make it by January 5.",
      "Will you be joining us? Tell us by January 5.",
    ])
      expect(
        recordedRsvpMessage(tanpa, {
          ...parentSender,
          body: `Halo [nama],\n\n${ask}\n\n[link undangan]`,
        })?.template,
      ).toBe("Halo [nama],\n\n[link undangan]");
  });

  it("keeps good-news prose and Windows line breaks intact", () => {
    expect(
      recordedRsvpMessage(tanpa, {
        ...parentSender,
        body: "Halo [nama],\r\n\r\nDengan kabar bahagia ini kami mengundang Anda.\r\n[link undangan]\r\n\r\nMohon konfirmasi sebelum [batas rsvp].",
      })?.template,
    ).toBe(
      "Halo [nama],\r\n\r\nDengan kabar bahagia ini kami mengundang Anda.\r\n[link undangan]",
    );
  });

  it("keeps a template that never asks for an RSVP word for word", () => {
    const body = "Halo [nama],\n\n\nKami mengundang Anda.\n[link undangan]\n";
    expect(
      recordedRsvpMessage(tanpa, { ...parentSender, body })?.template,
    ).toBe(body);
  });

  it.each([
    [
      "the RSVP ask shares the link paragraph",
      "Halo [nama],\n\nSilakan konfirmasi kehadiran di [link undangan]",
    ],
    [
      "the RSVP ask shares the greeting",
      "Halo [nama], mohon RSVP ya.\n\n[link undangan]",
    ],
    ["no link is left", "Halo [nama],\n\nRSVP di sini: https://contoh.test"],
  ])("falls back to the fixed message and says why when %s", (_, body) => {
    expect(recordedRsvpMessage(tanpa, { ...parentSender, body })).toEqual({
      label:
        "Undangan tanpa RSVP (template Pengirim Keluarga Contoh tidak dapat disesuaikan)",
      template: TANPA_RSVP_MESSAGE,
    });
  });

  it.each([null, { ...parentSender, archived: true }])(
    "keeps the fixed message for %s",
    (assigned) => {
      expect(recordedRsvpMessage(tanpa, assigned)).toEqual({
        label: "Undangan tanpa RSVP",
        template: TANPA_RSVP_MESSAGE,
      });
    },
  );

  it("never uses the template for ordinary answers", () => {
    for (const status of ["ACCEPTED", "DECLINED"])
      expect(
        recordedRsvpMessage({ sessions, status }, parentSender)?.label,
      ).toBe("Konfirmasi kehadiran");
    expect(
      recordedRsvpMessage({ ...tanpa, status: "PENDING" }, parentSender),
    ).toBeNull();
  });

  it("keeps the recorded answer when guests still answer for themselves", () => {
    expect(
      recordedRsvpMessage({
        guestSelfServiceDisabled: false,
        sessions,
        status: "ACCEPTED",
      })?.template,
    ).toContain("Resepsi: 2 orang");
  });
});
