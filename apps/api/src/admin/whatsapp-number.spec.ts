import { describe, expect, it } from "vitest";

import { normalizeWhatsappNumber } from "./whatsapp-number.js";

describe("normalizeWhatsappNumber", () => {
  it.each([
    "0812 3456 7890",
    "+62 812-3456-7890",
    "6281234567890",
    "(0812) 3456.7890",
    "0062 812 3456 7890",
  ])("reads %s as 6281234567890", (input) => {
    expect(normalizeWhatsappNumber(input)).toEqual({
      digits: "6281234567890",
      ok: true,
    });
  });

  it("reads a foreign number with its country code", () => {
    expect(normalizeWhatsappNumber("+44 20 7946 0958")).toEqual({
      digits: "442079460958",
      ok: true,
    });
  });

  it("recovers an Excel numeric cell that lost its leading zero, with a warning", () => {
    expect(normalizeWhatsappNumber(81234567890)).toEqual({
      digits: "6281234567890",
      ok: true,
      warning: "Excel menghapus angka 0 di depan; dibaca sebagai +62…",
    });
    expect(normalizeWhatsappNumber(6281234567890)).toEqual({
      digits: "6281234567890",
      ok: true,
    });
  });

  it("reads a typed local number without 0 as Indonesian, with a warning", () => {
    const result = normalizeWhatsappNumber("812 3456 7890");
    expect(result).toMatchObject({ digits: "6281234567890", ok: true });
    expect(result).toHaveProperty("warning");
  });

  it.each<string | number>([
    "12345",
    "08abc",
    "",
    "+",
    "+0812345678",
    "+1234567",
    "+1234567890123456",
    "71234567890",
    81234567890.5,
    1e15,
    -81234567890,
  ])("rejects %s without echoing it", (input) => {
    const result = normalizeWhatsappNumber(input);
    expect(result).toEqual({
      message: "Gunakan format 08… atau +kode negara",
      ok: false,
    });
  });
});
