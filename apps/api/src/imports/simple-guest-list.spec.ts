import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  createSimpleWorkbook,
  simpleGuestRows,
  simpleHeaders,
} from "./simple-guest-list.js";

const events = ["Sakramen", "Resepsi"].map((name) => ({
  name,
  slug: name.toLowerCase(),
  id: name,
  startsAt: null,
  venueName: null,
}));
function parse(data: string[][]) {
  return simpleGuestRows(
    [simpleHeaders.slice(0, 3), ...data].map((cells, i) => ({
      cells,
      rowNumber: i + 1,
    })),
    events,
    [
      "displayName",
      "greetingName",
      "allowPlusOne",
      "maxAdditionalChildren",
      "rsvpDeadlineLocal",
      "notes",
      "invitees",
    ],
  ).slice(1);
}
describe("simple guest list", () => {
  it("offers the both-sessions shortcut only in the primary session dropdown", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(
      (await createSimpleWorkbook(events)) as unknown as Parameters<
        typeof book.xlsx.load
      >[0],
    );
    const sheet = book.getWorksheet("Daftar tamu")!;
    const first = sheet.getCell("C2").dataValidation.formulae![0];
    const second = sheet.getCell("D2").dataValidation.formulae![0];
    expect(book.definedNames.getRanges(String(first)).ranges).toEqual([
      "'Pilihan sesi'!$A$1:$A$3",
    ]);
    expect(book.definedNames.getRanges(String(second)).ranges).toEqual([
      "'Pilihan sesi'!$A$1:$A$2",
    ]);
  });

  it("starts a new household explicitly and continues its named guests with inherited sessions and deadline", () => {
    const rows = parse([
      ["Keluarga Bima", "Bima", "Kedua sesi"],
      ["", "Sari", ""],
      ["Rina", "Rina", "Resepsi"],
    ]);
    expect(rows.map((r) => r.invitees?.map((g) => g.fullName))).toEqual([
      ["Bima", "Sari"],
      ["Rina"],
    ]);
    expect(rows.map((r) => r.cells.slice(7))).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(rows.every((r) => r.cells[4] === null)).toBe(true);
  });
  it("keeps namesakes separate and flags conflicting session choices on the source row", () => {
    const rows = parse([
      ["Keluarga Bima", "Bima", "Resepsi"],
      ["", "Sari", "Sakramen"],
      ["Keluarga Bima", "Ayu", "Sakramen"],
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.errors?.[0]?.message).toContain("Baris tamu 3");
    expect(rows[0]?.errors?.[0]?.rowNumber).toBe(2);
  });
  it("rejects an unnamed first group and an unknown session", () => {
    expect(parse([["", "Sari", "Resepsi"]])[0]?.errors?.length).toBeGreaterThan(
      0,
    );
    expect(
      parse([["Rina", "Rina", "Sesi lain"]])[0]?.errors?.length,
    ).toBeGreaterThan(0);
  });
});
