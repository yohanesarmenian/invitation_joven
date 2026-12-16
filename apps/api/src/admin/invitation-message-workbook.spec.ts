import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { buildInvitationMessageWorkbook } from "./invitation-message-workbook.js";

describe("buildInvitationMessageWorkbook", () => {
  it("fills each row's effective RSVP deadline into its message and keeps Pengundang", async () => {
    const row = {
      messageTemplate: null,
      recipientPhone: null,
      side: null,
    };
    const buffer = await buildInvitationMessageWorkbook(
      "[Nama] sebelum [BATAS RSVP]: [LINK UNDANGAN]",
      [
        {
          ...row,
          effectiveRsvpDeadlineAt: "2027-01-09T07:00:00.000Z",
          inviter: "FATHER" as const,
          name: "Dengan Batas",
          publicUrl: "https://undangan.test/i/a",
        },
        {
          ...row,
          effectiveRsvpDeadlineAt: null,
          inviter: null,
          name: "Tanpa Batas",
          publicUrl: "https://undangan.test/i/b",
        },
      ],
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const sheet = book.getWorksheet("Daftar undangan")!;
    const messages = sheet.getColumn(5).values.slice(2);
    expect(messages).toEqual([
      "Dengan Batas sebelum 9 Januari 2027 pukul 14.00 WIB: https://undangan.test/i/a",
      "Tanpa Batas sebelum tanpa batas waktu: https://undangan.test/i/b",
    ]);
    expect(sheet.getRow(1).getCell(7).value).toBe("Pengundang");
    expect(sheet.getColumn(7).values.slice(2)).toEqual(["Ayah", ""]);
  });
});
