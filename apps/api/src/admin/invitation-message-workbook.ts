import ExcelJS from "exceljs";
import { dropdown, worksheet } from "../imports/guest-import-workbook.js";
import type { AdminInvitationSide } from "./dto/admin-read.dto.js";
import { fillMessageTemplate } from "./message-template.js";

export const INVITATION_MESSAGES_FILENAME = "daftar-undangan.xlsx";

const sideLabels: Record<AdminInvitationSide, string> = {
  GROOM: "Pria",
  BRIDE: "Wanita",
  SHARED: "Bersama",
};

export async function buildInvitationMessageWorkbook(
  template: string,
  invitations: {
    name: string;
    side: AdminInvitationSide | null;
    publicUrl: string;
  }[],
) {
  const book = new ExcelJS.Workbook();
  const sheet = worksheet(
    book,
    "Daftar undangan",
    ["Nama", "Sisi", "Link undangan", "Pesan"],
    [32, 14, 56, 80],
  );
  for (const { name, side, publicUrl } of invitations) {
    // Plain strings in "@"-formatted columns stay text, so a leading "=" is never a formula.
    const row = sheet.addRow([
      name,
      side ? sideLabels[side] : "",
      publicUrl,
      fillMessageTemplate(template, { name, link: publicUrl }),
    ]);
    row.alignment = { vertical: "top" };
    row.getCell(4).alignment = { vertical: "top", wrapText: true };
  }
  dropdown(sheet, "B", Math.max(2, sheet.rowCount), '"Pria,Wanita,Bersama"');
  return Buffer.from(await book.xlsx.writeBuffer());
}
