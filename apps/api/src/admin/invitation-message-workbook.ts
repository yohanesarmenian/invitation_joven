import { sideDropdown, sideLabels } from "./invitation-side.js";
import { inviterLabels } from "./inviter.js";
import type { InvitationInviter } from "../generated/prisma/client.js";
import ExcelJS from "exceljs";
import { dropdown, worksheet } from "../imports/guest-import-workbook.js";
import type { AdminInvitationSide } from "./dto/admin-read.dto.js";
import {
  fillMessageTemplate,
  recordedRsvpMessage,
  type RecordedRsvp,
} from "./message-template.js";

export const INVITATION_MESSAGES_FILENAME = "daftar-undangan.xlsx";
export const GENERAL_TEMPLATE_LABEL = "Pesan umum";

export const assignedTemplateLabel = (
  messageTemplate: { archived: boolean; name: string } | null,
) =>
  messageTemplate === null
    ? GENERAL_TEMPLATE_LABEL
    : messageTemplate.archived
      ? messageTemplate.name + " (diarsipkan)"
      : messageTemplate.name;

export async function buildInvitationMessageWorkbook(
  generalTemplate: string,
  invitations: {
    effectiveRsvpDeadlineAt: string | null;
    messageTemplate: { archived: boolean; body: string; name: string } | null;
    name: string;
    rsvp?: RecordedRsvp | null;
    side: AdminInvitationSide | null;
    publicUrl: string;
    inviter: InvitationInviter | null;
    recipientPhone: string | null;
  }[],
) {
  const book = new ExcelJS.Workbook();
  const sheet = worksheet(
    book,
    "Daftar undangan",
    [
      "Nama",
      "Pihak",
      "Template",
      "Link undangan",
      "Pesan",
      "Nomor WhatsApp",
      "Pengundang",
    ],
    [32, 22, 28, 56, 80, 20, 18],
  );
  for (const {
    effectiveRsvpDeadlineAt,
    messageTemplate,
    name,
    rsvp,
    side,
    publicUrl,
    inviter,
    recipientPhone,
  } of invitations) {
    const recorded = recordedRsvpMessage(rsvp, messageTemplate);
    // Plain strings in "@"-formatted columns stay text, so a leading "=" is never a formula.
    const row = sheet.addRow([
      name,
      side ? sideLabels[side] : "",
      recorded?.label ?? assignedTemplateLabel(messageTemplate),
      publicUrl,
      fillMessageTemplate(
        recorded?.template ?? messageTemplate?.body ?? generalTemplate,
        {
          deadlineAt: effectiveRsvpDeadlineAt,
          name,
          link: publicUrl,
        },
      ),
      recipientPhone === null ? "" : `+${recipientPhone}`,
      inviter ? inviterLabels[inviter] : "",
    ]);
    row.alignment = { vertical: "top" };
    row.getCell(5).alignment = { vertical: "top", wrapText: true };
  }
  dropdown(sheet, "B", Math.max(2, sheet.rowCount), sideDropdown);
  return Buffer.from(await book.xlsx.writeBuffer());
}
