import ExcelJS from "exceljs";

export const RSVP_WORKBOOK_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const RSVP_WORKBOOK_FILENAME = "wedding-report-rsvp.xlsx";

type Session = { id: string; name: string };

export type RsvpWorkbookRow = {
  displayName: string;
  rsvpStatus: "PENDING" | "ACCEPTED" | "DECLINED";
  rsvpRequired: boolean;
  invitationStatus: "ACTIVE" | "ARCHIVED";
  dietaryNotes: string | null;
  adultCount: number;
  childCount: number;
  sessionCounts: Record<string, number>;
};

const statusLabels = {
  PENDING: "Belum Menjawab",
  ACCEPTED: "Hadir",
  DECLINED: "Tidak Hadir",
};

export async function buildRsvpWorkbook(
  sessions: Session[],
  rows: RsvpWorkbookRow[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const detail = workbook.addWorksheet("Detail RSVP", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  const summary = workbook.addWorksheet("Ringkasan per sesi", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  detail.columns = [
    { header: "Nama undangan", width: 32 },
    { header: "Status RSVP", width: 20 },
    { header: "Status undangan", width: 20 },
    { header: "Dewasa", width: 12 },
    { header: "Anak", width: 12 },
    ...sessions.map(({ name }) => ({ header: name, width: 24 })),
    { header: "Catatan makanan", width: 48 },
  ];
  detail.getColumn(detail.columnCount).alignment = {
    vertical: "top",
    wrapText: true,
  };
  summary.columns = [
    { header: "Sesi", width: 32 },
    { header: "Perkiraan tamu hadir", width: 25 },
    { header: "Undangan terkonfirmasi", width: 28 },
  ];

  const totals = sessions.map(({ id, name }) => ({
    id,
    name,
    guests: 0,
    invitations: 0,
  }));
  for (const row of rows) {
    const counts = totals.map((total) => {
      const count = row.sessionCounts[total.id] ?? 0;
      if (count > 0) {
        total.guests += count;
        total.invitations++;
      }
      return count;
    });
    // Explicit strings remain spreadsheet text even when they begin with "=".
    detail.addRow([
      row.displayName,
      row.rsvpStatus === "PENDING" && !row.rsvpRequired
        ? "Tanpa RSVP"
        : statusLabels[row.rsvpStatus],
      row.invitationStatus === "ARCHIVED" ? "Arsip" : "Aktif",
      row.adultCount,
      row.childCount,
      ...counts,
      row.dietaryNotes,
    ]);
  }
  for (const total of totals) {
    summary.addRow([total.name, total.guests, total.invitations]);
  }
  for (const worksheet of [detail, summary]) {
    const header = worksheet.getRow(1);
    header.font = { bold: true };
    header.alignment = { wrapText: true, vertical: "middle" };
    header.height = 30;
    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: worksheet.rowCount, column: worksheet.columnCount },
    };
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
