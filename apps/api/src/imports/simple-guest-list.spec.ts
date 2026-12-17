import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  createSimpleWorkbook,
  readSimpleSheet,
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
function parse(
  data: (string | number)[][],
  headers = simpleHeaders.slice(0, 3),
) {
  return simpleGuestRows(
    [headers, ...data].map((cells, i) => ({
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
  it("keeps the inviter per household and rejects conflicting or unknown values", () => {
    const guest = (name: string, inviter: string) => [
      name,
      "Rina",
      name ? "Resepsi" : "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      inviter,
    ];
    const rows = parse(
      [
        guest("One", " ayah "),
        guest("", ""),
        guest("Two", "Ibu"),
        guest("", "Ayah"),
        guest("Three", "Lain"),
        guest("Four", "Mempelai"),
      ],
      simpleHeaders,
    );
    expect(rows.map((row) => row.inviter)).toEqual([
      "FATHER",
      "MOTHER",
      undefined,
      "COUPLE",
    ]);
    expect(rows[0]?.errors).toEqual([]);
    expect(rows[1]?.errors?.[0]?.column).toBe("Pengundang");
    expect(rows[2]?.errors?.[0]?.column).toBe("Pengundang");
  });
  it("reads the optional Pihak column case-insensitively per household", () => {
    const rows = parse(
      [
        ["Keluarga Bima", "Bima", "Resepsi", "", "", "", "", "pria"],
        ["", "Sari", "", "", "", "", "", "Pria"],
        ["Rina", "Rina", "Resepsi", "", "", "", "", "BRIDE"],
        ["Ayu", "Ayu", "Resepsi", "", "", "", "", "Pihak Wanita"],
        ["Adi", "Adi", "Resepsi", "", "", "", "", "Mempelai Pria"],
        ["Ida", "Ida", "Resepsi", "", "", "", "", "mempelai wanita"],
        ["Dodi", "Dodi", "Resepsi", "", "", "", "", "bersama"],
        ["Eka", "Eka", "Resepsi", "", "", "", "", ""],
      ],
      simpleHeaders,
    );
    expect(rows.map((r) => r.side)).toEqual([
      "GROOM",
      "BRIDE",
      "BRIDE",
      "GROOM",
      "BRIDE",
      "SHARED",
      undefined,
    ]);
    expect(rows.every((r) => r.errors?.length === 0)).toBe(true);
  });
  it("flags an unknown Pihak value and a member that changes Pihak", () => {
    const rows = parse(
      [
        ["Rina", "Rina", "Resepsi", "", "", "", "", "tetangga"],
        ["Keluarga Bima", "Bima", "Resepsi", "", "", "", "", "Pria"],
        ["", "Sari", "", "", "", "", "", "Wanita"],
      ],
      simpleHeaders,
    );
    expect(rows[0]?.errors?.[0]).toMatchObject({
      column: "Pihak",
      message: "Pilih Mempelai Pria, Mempelai Wanita, atau Bersama.",
    });
    expect(rows[0]?.side).toBeUndefined();
    expect(rows[1]?.side).toBe("GROOM");
    expect(rows[1]?.errors?.[0]?.message).toContain("Baris tamu 4");
  });
  it("reads the Pihak column from Excel and still accepts templates without it", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(
      (await createSimpleWorkbook(events)) as unknown as Parameters<
        typeof book.xlsx.load
      >[0],
    );
    const sheet = book.getWorksheet("Daftar tamu")!;
    expect(sheet.getCell("H2").dataValidation.formulae).toEqual([
      '"Mempelai Pria,Mempelai Wanita,Bersama"',
    ]);
    sheet.getRow(2).values = ["Rina", "Rina", "Resepsi"];
    sheet.getCell("H2").value = "Wanita";
    expect(readSimpleSheet(book, events)[1]?.cells[7]).toBe("Wanita");
    // Simulate a pre-Pihak template: ExcelJS keeps spliced cells as empty slots.
    sheet.spliceColumns(8, 1);
    for (const row of [sheet.getRow(1), sheet.getRow(2)])
      (row as unknown as { _cells: unknown[] })._cells.length = 7;
    const legacy = readSimpleSheet(book, events);
    expect(legacy[0]?.cells).toEqual(simpleHeaders.slice(0, 7));
    expect(legacy[1]?.cells).toHaveLength(7);
  });
  it("reads Jumlah anak and still accepts the old Tambahan anak header in CSV and Excel", async () => {
    const legacyHeaders = simpleHeaders.map((h, i) =>
      i === 6 ? "Tambahan anak" : h,
    );
    const data = [["Keluarga Bima", "Bima", "Resepsi", "", "", "Ya", "2"]];
    const csv = parse(data, simpleHeaders);
    expect(csv[0]?.errors).toEqual([]);
    expect(csv[0]?.cells.slice(2, 4)).toEqual([true, "2"]);
    expect(parse(data, legacyHeaders)).toEqual(csv);

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(
      (await createSimpleWorkbook(events)) as unknown as Parameters<
        typeof book.xlsx.load
      >[0],
    );
    const sheet = book.getWorksheet("Daftar tamu")!;
    expect(sheet.getCell("G1").value).toBe("Jumlah anak");
    sheet.getRow(2).values = [...data[0]!.slice(0, 6), 2];
    const excel = () => {
      const [header, ...rows] = readSimpleSheet(book, events);
      return parse(
        rows.map((row) => row.cells as (string | number)[]),
        header!.cells as string[],
      );
    };
    expect(excel()).toEqual(csv);
    sheet.getCell("G1").value = "Tambahan anak";
    expect(excel()).toEqual(csv);
  });
  it("normalizes the Nomor WhatsApp column per household", () => {
    const pad = ["", "", "", "", "", ""];
    const rows = parse(
      [
        ["Keluarga Bima", "Bima", "Resepsi", ...pad, "0812-3456-7890"],
        ["", "Sari", "", ...pad, "+62 812 3456 7890"],
        ["Rina", "Rina", "Resepsi", ...pad, 81234567890],
        ["Ayu", "Ayu", "Resepsi", ...pad, "12ab"],
        ["Dodi", "Dodi", "Resepsi", ...pad, ""],
        ["", "Eka", "", ...pad, "081299999999"],
      ],
      simpleHeaders,
    );
    expect(rows.map((r) => r.recipientPhone)).toEqual([
      "6281234567890",
      "6281234567890",
      undefined,
      undefined,
    ]);
    expect(rows[0]?.errors).toEqual([]);
    expect(rows[1]?.warnings).toEqual([
      expect.objectContaining({
        code: "RECIPIENT_PHONE_REFORMATTED",
        field: "recipientPhone",
        rowNumber: 4,
      }),
    ]);
    expect(rows[2]?.errors?.[0]).toMatchObject({
      column: "Nomor WhatsApp",
      message: "Gunakan format 08… atau +kode negara",
      rowNumber: 5,
    });
    expect(rows[3]?.errors?.[0]).toMatchObject({
      column: "Nomor WhatsApp",
      rowNumber: 6,
    });
    expect(rows[3]?.errors?.[0]?.message).toContain("Baris tamu 7");
  });
});
