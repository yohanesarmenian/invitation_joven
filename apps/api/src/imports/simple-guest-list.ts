import { sideDropdown, sideLabels } from "../admin/invitation-side.js";
import { inviterLabels, inviters } from "../admin/inviter.js";
import ExcelJS from "exceljs";
import { normalizeWhatsappNumber } from "../admin/whatsapp-number.js";
import {
  dropdown,
  eventBinding,
  MAX_IMPORT_ROWS,
  readRows,
  rowError,
  workbookError,
  worksheet,
  type WorkbookEvent,
  type WorkbookRow,
} from "./guest-import-workbook.js";

export const simpleSheet = "Daftar tamu";
export const simpleHeaders = [
  "Nama di undangan",
  "Nama tamu",
  "Sesi",
  "Sesi kedua",
  "Kategori",
  "Pendamping",
  "Jumlah anak",
  "Pihak",
  "Templat Pesan",
  "Nomor WhatsApp",
  "Pengundang",
];
// Files downloaded before the 2026-12-17 rename keep the old child column label.
const legacyChildHeader = "Tambahan anak";
const isSimpleHeader = (header: unknown, index: number) =>
  header === simpleHeaders[index] ||
  (index === 6 && header === legacyChildHeader);
// Template rows written before the Pihak column existed keep importing.
const legacyWidth = 7;
const sides = new Map<string, "GROOM" | "BRIDE" | "SHARED">([
  [sideLabels.GROOM.toLowerCase(), "GROOM"],
  ["pria", "GROOM"],
  ["groom", "GROOM"],
  [sideLabels.BRIDE.toLowerCase(), "BRIDE"],
  ["wanita", "BRIDE"],
  ["bride", "BRIDE"],
  ["bersama", "SHARED"],
  ["shared", "SHARED"],
]);
const both = "Kedua sesi";
const maxGuests = 20;
const maxRows = MAX_IMPORT_ROWS * maxGuests;
const referenceSheet = "Pilihan sesi";
const templateSheet = "Pilihan templat";
const key = (s: string) =>
  s.normalize("NFKC").trim().toLocaleLowerCase("id-ID");

export function sessionLabels(events: readonly WorkbookEvent[]) {
  if (!events.length || events.length > 100)
    workbookError("Periksa daftar sesi aktif di menu Acara sebelum mengimpor.");
  const counts = new Map<string, number>();
  for (const event of events)
    counts.set(key(event.name), (counts.get(key(event.name)) ?? 0) + 1);
  const labels = events.map((event) =>
    counts.get(key(event.name)) === 1 && key(event.name) !== key(both)
      ? event.name.trim()
      : event.name.trim() + " (" + event.slug + ")",
  );
  if (new Set(labels.map(key)).size !== labels.length)
    workbookError(
      "Nama sesi belum dapat dibedakan. Periksa nama sesi di menu Acara.",
    );
  return labels;
}

/** `templates` lists active message templates; pass [] for a manager download. */
export async function createSimpleWorkbook(
  events: readonly WorkbookEvent[],
  templates: readonly { id: string; name: string }[] = [],
) {
  const labels = sessionLabels(events);
  const book = new ExcelJS.Workbook();
  const sheet = worksheet(
    book,
    simpleSheet,
    simpleHeaders,
    [32, 32, 34, 34, 16, 16, 18, 22, 28, 20, 18],
  );
  const choices = book.addWorksheet(referenceSheet, { state: "veryHidden" });
  labels.forEach((label, i) => {
    choices.addRow([label, eventBinding(events[i]!)]);
  });
  if (events.length === 2) choices.addRow([both]);
  book.definedNames.add(
    "'Pilihan sesi'!$A$1:$A$" + choices.rowCount,
    "PilihanSesi",
  );
  dropdown(sheet, "C", maxRows + 1, "PilihanSesi");
  book.definedNames.add(
    "'Pilihan sesi'!$A$1:$A$" + labels.length,
    "SesiTunggal",
  );
  dropdown(sheet, "D", maxRows + 1, "SesiTunggal");
  dropdown(sheet, "E", maxRows + 1, '"Dewasa,Anak"');
  dropdown(sheet, "F", maxRows + 1, '"Ya,Tidak"');
  dropdown(sheet, "H", maxRows + 1, sideDropdown);
  // The id column lets a later import tell a renamed template from an unknown one.
  const templateChoices = book.addWorksheet(templateSheet, {
    state: "veryHidden",
  });
  for (const template of templates) {
    templateChoices.addRow([template.name, template.id]);
  }
  if (templates.length > 0) {
    book.definedNames.add(
      "'Pilihan templat'!$A$1:$A$" + templates.length,
      "PilihanTemplat",
    );
    // A warning, not an error, so a template that does not exist yet can still be typed.
    dropdown(sheet, "I", maxRows + 1, "PilihanTemplat", "warning");
  }
  dropdown(
    sheet,
    "K",
    maxRows + 1,
    '"' + Object.values(inviterLabels).join(",") + '"',
  );
  sheet.getCell("K1").note =
    "Opsional. Pilih Ayah, Ibu, atau Mempelai di baris pertama undangan. Kosongkan jika belum ditentukan.";
  sheet.getCell("A1").note =
    "Isi untuk memulai undangan baru. Kosongkan untuk menambahkan tamu ke undangan tepat di atasnya.";
  sheet.getCell("C1").note =
    "Pilih sesi di baris pertama setiap undangan. Anggota pada baris berikutnya mengikuti pilihan itu.";
  sheet.getCell("H1").note =
    "Opsional. Pilih Mempelai Pria, Mempelai Wanita, atau Bersama di baris pertama undangan. Kosongkan bila belum ditentukan.";
  sheet.getCell("I1").note =
    "Opsional. Nama template pesan WhatsApp di baris pertama undangan. Kosongkan untuk memakai template default pihak ini atau pesan umum.";
  sheet.getCell("J1").note =
    "Opsional. Nomor WhatsApp di baris pertama undangan, misalnya 0812 3456 7890 atau +62 812 3456 7890. Nomor luar negeri diawali + dan kode negara.";
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function readSimpleSheet(
  book: ExcelJS.Workbook,
  events: readonly WorkbookEvent[],
) {
  const labels = sessionLabels(events);
  const choices = book.getWorksheet(referenceSheet);
  const sheetCount = book.worksheets.length;
  if (
    (sheetCount !== 2 &&
      (sheetCount !== 3 || !book.getWorksheet(templateSheet))) ||
    !choices ||
    choices.rowCount !== labels.length + Number(labels.length === 2) ||
    labels.some(
      (label, i) =>
        choices.getCell(i + 1, 1).value !== label ||
        choices.getCell(i + 1, 2).value !== eventBinding(events[i]!),
    ) ||
    (labels.length === 2 && choices.getCell(3, 1).value !== both)
  ) {
    workbookError(
      "Daftar sesi telah berubah. Unduh Excel terbaru lalu salin kembali daftar tamu Anda.",
    );
  }
  let size = 0;
  // getCell would create H1, so count the header cells instead.
  // Older downloads have 7 (no Pihak), 8 (no Templat Pesan), 9 (no Nomor WhatsApp) or 10 (no Pengundang) columns.
  const header = book.getWorksheet(simpleSheet)?.getRow(1);
  const headers = simpleHeaders.slice(
    0,
    Math.min(
      Math.max(header?.cellCount ?? 0, legacyWidth),
      simpleHeaders.length,
    ),
  );
  if (header?.getCell(7).value === legacyChildHeader)
    headers[6] = legacyChildHeader;
  const rows = readRows(
    book,
    simpleSheet,
    headers,
    maxRows,
    (value, location) => {
      size += value.length;
      if (value.length > 32767 || size > 8_000_000)
        workbookError("Isi terlalu panjang di " + location + ".");
      return value;
    },
  );
  return [{ cells: headers, rowNumber: 1 }, ...rows];
}

/**
 * Name -> template id pairs from the hidden sheet, keyed by `nameKey`.
 * Lenient: a missing or edited sheet only loses rename detection.
 */
export function readTemplateBindings(
  book: ExcelJS.Workbook,
  nameKey: (name: string) => string,
): Map<string, string> {
  const bindings = new Map<string, string>();
  book.getWorksheet(templateSheet)?.eachRow((row) => {
    const [name, id] = [row.getCell(1).value, row.getCell(2).value];
    if (typeof name === "string" && typeof id === "string") {
      bindings.set(nameKey(name), id.toLowerCase());
    }
  });
  return bindings;
}

export function simpleGuestRows(
  rows: WorkbookRow[],
  events: readonly WorkbookEvent[],
  baseHeaders: readonly string[],
): WorkbookRow[] {
  const headers = rows[0]?.cells ?? [];
  if (
    headers.length < 3 ||
    headers.length > simpleHeaders.length ||
    !headers.every(isSimpleHeader)
  )
    workbookError("Gunakan nama dan urutan kolom dari contoh Excel.");
  const labels = sessionLabels(events).map(key);
  const result: WorkbookRow[] = [
    {
      rowNumber: 1,
      cells: [...baseHeaders, ...events.map((e) => "event:" + e.slug)],
    },
  ];
  let group: WorkbookRow | undefined;
  let last = 0,
    count = 0;
  for (const { cells, rowNumber } of rows.slice(1)) {
    const values = cells.map((v) => (v == null ? "" : String(v).trim()));
    if (values.every((v) => !v)) continue;
    if (++count > maxRows)
      workbookError("Gunakan maksimal " + maxRows + " baris tamu per file.");
    const [
      household = "",
      guest = "",
      session = "",
      second = "",
      category = "",
      companion = "",
      children = "",
      side = "",
      template = "",
      phone = "",
      inviter = "",
    ] = values;
    const starts = !!household || !group || last !== rowNumber - 1;
    if (starts || !group) {
      group = {
        rowNumber,
        cells: [
          household,
          "",
          key(companion) === "ya",
          children || 0,
          null,
          "",
          null,
          ...events.map(() => false),
        ],
        invitees: [],
        errors: [],
      };
      result.push(group);
      if (result.length > MAX_IMPORT_ROWS + 1)
        workbookError("Gunakan maksimal 500 undangan per file.");
    }
    const family = group;
    const error = (col: string, message: string) =>
      family.errors!.push(
        rowError(
          family.rowNumber,
          col,
          rowNumber === family.rowNumber
            ? message
            : "Baris tamu " + rowNumber + ": " + message,
        ),
      );
    for (const [index, value] of cells.entries()) {
      if (
        value != null &&
        typeof value !== "string" &&
        !((index === 6 || index === 9) && typeof value === "number")
      )
        error(
          simpleHeaders[index] ?? "Daftar tamu",
          "Gunakan teks biasa pada kolom ini.",
        );
    }
    if (cells.length > headers.length)
      error("Daftar tamu", "Ada data di luar kolom contoh Excel.");
    if (starts && !household)
      error(
        simpleHeaders[0]!,
        "Isi nama di undangan untuk memulai keluarga ini.",
      );
    if (starts && companion && !["ya", "tidak"].includes(key(companion)))
      error("Pendamping", "Pilih Ya atau Tidak.");
    if (
      starts &&
      children &&
      (!/^\d+$/.test(children) || Number(children) > 2147483647)
    )
      error(
        "Jumlah anak",
        "Isi jumlah anak dengan bilangan bulat nol atau lebih.",
      );
    if (inviter) {
      const picked = inviters.find(
        (item) => key(inviterLabels[item]) === key(inviter),
      );
      if (!picked) error("Pengundang", "Pilih Ayah, Ibu, atau Mempelai.");
      else if (starts) group.inviter = picked;
      else if (picked !== group.inviter)
        error(
          "Pengundang",
          "Samakan pengundang dengan baris pertama atau mulai undangan baru.",
        );
    }
    if (side) {
      const picked = sides.get(key(side).replace(/^pihak\s+/, ""));
      if (!picked)
        error("Pihak", "Pilih Mempelai Pria, Mempelai Wanita, atau Bersama.");
      else if (starts) group.side = picked;
      else if (picked !== group.side)
        error(
          "Pihak",
          "Anggota satu undangan mengikuti pihak yang sama. Untuk pihak berbeda, mulai undangan baru.",
        );
    }
    if (template) {
      if (starts) group.messageTemplateName = template;
      else if (key(template) !== key(group.messageTemplateName ?? ""))
        error(
          "Templat Pesan",
          "Anggota satu undangan memakai template yang sama. Untuk template berbeda, mulai undangan baru.",
        );
    }
    if (phone) {
      // Excel may store the number as a numeric cell that dropped its leading 0.
      const raw = cells[9];
      const result = normalizeWhatsappNumber(
        typeof raw === "number" ? raw : phone,
      );
      if (!result.ok) error("Nomor WhatsApp", result.message);
      else if (starts) {
        group.recipientPhone = result.digits;
        if (result.warning)
          (group.warnings ??= []).push({
            ...rowError(rowNumber, "Nomor WhatsApp", result.warning),
            code: "RECIPIENT_PHONE_REFORMATTED",
            field: "recipientPhone",
          });
      } else if (result.digits !== group.recipientPhone)
        error(
          "Nomor WhatsApp",
          "Anggota satu undangan memakai nomor WhatsApp yang sama. Untuk nomor berbeda, mulai undangan baru.",
        );
    }
    if (!starts && (companion || children))
      error(
        "Pendamping",
        "Atur pendamping dan jumlah anak hanya di baris pertama undangan.",
      );
    if (starts || session || second) {
      let picked = [session, second]
        .filter(Boolean)
        .map((s) => labels.indexOf(key(s)));
      if (labels.length === 1 && !session && !second) picked = [0];
      if (labels.length === 2 && key(session) === key(both) && !second)
        picked = [0, 1];
      const flags = labels.map((_, i) => picked.includes(i));
      if (
        !picked.length ||
        picked.includes(-1) ||
        new Set(picked).size !== picked.length ||
        (!session && second)
      )
        error("Sesi", "Pilih satu atau dua sesi aktif dari daftar.");
      else if (starts)
        group.cells.splice(baseHeaders.length, labels.length, ...flags);
      else if (
        flags.some((value, i) => group!.cells[baseHeaders.length + i] !== value)
      )
        error(
          "Sesi",
          "Anggota satu undangan mengikuti sesi yang sama. Untuk sesi berbeda, mulai undangan baru.",
        );
    }
    if (!guest || (category && !["anak", "dewasa"].includes(key(category))))
      error(
        "Nama tamu",
        "Isi nama tamu. Untuk kategori pilih Dewasa atau Anak.",
      );
    else if (group.invitees!.length >= maxGuests)
      error("Nama tamu", "Satu undangan dapat memuat maksimal 20 nama.");
    else
      group.invitees!.push({
        fullName: guest,
        category: key(category) === "anak" ? "CHILD" : "ADULT",
        label: null,
      });
    last = rowNumber;
  }
  if (result.length === 1)
    workbookError("Isi setidaknya satu nama tamu sebelum mengunggah daftar.");
  return result;
}
