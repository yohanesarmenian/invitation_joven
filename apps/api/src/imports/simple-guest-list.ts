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
  type ImportRsvpAnswer,
  type WorkbookEvent,
  type WorkbookRow,
} from "./guest-import-workbook.js";
import { childLimit } from "../invitations/child-limit.js";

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
  "Kehadiran",
  "Pasangan hadir",
  "Anak hadir",
  "Tanpa RSVP",
];
// Optional OWNER-only RSVP answer; a manager download stops before these columns.
const rsvpHeaderCount = 4;
// Children are a count only, so new downloads drop "Kategori". Files that still
// have it are read in the legacy layout; files without it get a blank inserted.
const categoryIndex = 4;
export const templateHeaders = simpleHeaders.filter(
  (_, i) => i !== categoryIndex,
);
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
// Leaves room for stray rows so they get a row error instead of a file error.
const maxRows = MAX_IMPORT_ROWS * 20;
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

/** `templates` lists active message templates; pass [] and no RSVP columns for a manager download. */
export async function createSimpleWorkbook(
  events: readonly WorkbookEvent[],
  templates: readonly { id: string; name: string }[] = [],
  rsvpColumns = false,
) {
  const labels = sessionLabels(events);
  const book = new ExcelJS.Workbook();
  const sheet = worksheet(
    book,
    simpleSheet,
    rsvpColumns ? templateHeaders : templateHeaders.slice(0, -rsvpHeaderCount),
    [32, 32, 34, 34, 16, 18, 22, 28, 20, 18, 16, 16, 12, 14],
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
  dropdown(sheet, "E", maxRows + 1, '"Ya,Tidak"');
  dropdown(sheet, "G", maxRows + 1, sideDropdown);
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
    dropdown(sheet, "H", maxRows + 1, "PilihanTemplat", "warning");
  }
  dropdown(
    sheet,
    "J",
    maxRows + 1,
    '"' + Object.values(inviterLabels).join(",") + '"',
  );
  sheet.getCell("J1").note =
    "Opsional. Pilih Ayah, Ibu, atau Mempelai. Kosongkan jika belum ditentukan.";
  sheet.getCell("A1").note =
    'Isi satu baris per undangan dengan satu nama, misalnya "Budi & Sisca".';
  sheet.getCell("C1").note = "Pilih sesi untuk undangan ini.";
  sheet.getCell("G1").note =
    "Opsional. Pilih Mempelai Pria, Mempelai Wanita, atau Bersama. Kosongkan bila belum ditentukan.";
  sheet.getCell("H1").note =
    "Opsional. Nama template pesan WhatsApp. Kosongkan untuk memakai template default pihak ini atau pesan umum.";
  sheet.getCell("I1").note =
    "Opsional. Nomor WhatsApp, misalnya 0812 3456 7890 atau +62 812 3456 7890. Nomor luar negeri diawali + dan kode negara.";
  if (rsvpColumns) {
    dropdown(sheet, "K", maxRows + 1, '"Hadir,Tidak hadir"');
    dropdown(sheet, "L", maxRows + 1, '"Ya,Tidak"');
    dropdown(sheet, "N", maxRows + 1, '"Ya,Tidak"');
    sheet.getCell("K1").note =
      "Opsional. Isi hanya bila tamu sudah menjawab. Hadir berlaku untuk semua sesi undangan yang perlu RSVP. Kosongkan keempat kolom RSVP (Kehadiran sampai Tanpa RSVP) bila belum ada jawaban.";
    sheet.getCell("L1").note =
      "Wajib bila Hadir: Ya atau Tidak. Ya hanya bila Pendamping diisi Ya.";
    sheet.getCell("M1").note =
      "Wajib bila Hadir: jumlah anak yang ikut datang, isi 0 bila tidak ada. Jumlah anak di kolom F tetap perkiraan.";
    sheet.getCell("N1").note =
      "Opsional. Ya untuk tamu Hadir yang tidak perlu mengisi RSVP sendiri: undangannya tampil tanpa formulir RSVP. Kosongkan atau Tidak untuk RSVP biasa.";
  }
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
  const legacy = header?.getCell(categoryIndex + 1).value === "Kategori";
  const layout = legacy ? simpleHeaders : templateHeaders;
  const headers = layout.slice(
    0,
    Math.min(
      Math.max(header?.cellCount ?? 0, legacyWidth - Number(!legacy)),
      layout.length,
    ),
  );
  if (legacy && header?.getCell(7).value === legacyChildHeader)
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

/** Reads a row whose RSVP section is not blank; reports and returns undefined when it is partial or contradictory. */
function readRsvpAnswer(
  attendance: string,
  partner: string,
  children: string,
  partnerAllowed: boolean,
  expectedChildren: number,
  error: (column: string, message: string) => void,
): ImportRsvpAnswer | undefined {
  const status =
    key(attendance) === "hadir"
      ? "ACCEPTED"
      : key(attendance) === "tidak hadir"
        ? "DECLINED"
        : null;
  if (!status) {
    error(
      "Kehadiran",
      attendance
        ? "Pilih Hadir atau Tidak hadir."
        : "Isi Kehadiran, atau kosongkan Pasangan hadir dan Anak hadir bila tamu belum menjawab.",
    );
    return undefined;
  }
  const partnerKey = key(partner);
  if (partner && partnerKey !== "ya" && partnerKey !== "tidak") {
    error("Pasangan hadir", "Pilih Ya atau Tidak.");
    return undefined;
  }
  if (children && !/^\d+$/.test(children)) {
    error(
      "Anak hadir",
      "Isi jumlah anak yang hadir dengan bilangan bulat nol atau lebih.",
    );
    return undefined;
  }
  const childCount = children ? Number(children) : 0;
  if (status === "DECLINED") {
    if (partnerKey === "ya" || childCount > 0) {
      error(
        "Kehadiran",
        "Tamu yang tidak hadir tidak membawa pasangan atau anak. Kosongkan Pasangan hadir dan Anak hadir.",
      );
      return undefined;
    }
    return { status, partnerAttending: false, childrenAttending: 0 };
  }
  if (!partner || !children) {
    error(
      !partner ? "Pasangan hadir" : "Anak hadir",
      "Untuk tamu yang hadir, isi Pasangan hadir (Ya atau Tidak) dan Anak hadir (0 bila tidak ada anak).",
    );
    return undefined;
  }
  if (partnerKey === "ya" && !partnerAllowed) {
    error(
      "Pasangan hadir",
      "Undangan ini tidak mengizinkan pendamping. Isi Pendamping dengan Ya atau pilih Tidak di Pasangan hadir.",
    );
    return undefined;
  }
  if (childCount > childLimit(expectedChildren)) {
    error(
      "Anak hadir",
      "Paling banyak " +
        childLimit(expectedChildren) +
        " anak untuk undangan ini. Naikkan Jumlah anak bila memang lebih banyak.",
    );
    return undefined;
  }
  return {
    status,
    partnerAttending: partnerKey === "ya",
    childrenAttending: childCount,
  };
}

export function simpleGuestRows(
  rows: WorkbookRow[],
  events: readonly WorkbookEvent[],
  baseHeaders: readonly string[],
  /** OWNER only; anyone else gets a row error for a filled RSVP column. */
  rsvpAllowed = false,
): WorkbookRow[] {
  if (rows[0] && rows[0].cells[categoryIndex] !== "Kategori")
    rows = rows.map((row, i) => ({
      ...row,
      cells: [
        ...row.cells.slice(0, categoryIndex),
        ...(row.cells.length > categoryIndex ? [i ? "" : "Kategori"] : []),
        ...row.cells.slice(categoryIndex),
      ],
    }));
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
      attendance = "",
      partner = "",
      attendingChildren = "",
      withoutRsvp = "",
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
    if (!starts) {
      // One name per invitation (OWNER 2026-12-18); couples share one name.
      error(
        "Nama tamu",
        'Satu undangan hanya memuat satu nama. Tulis nama bersama di satu baris, misalnya "Budi & Sisca", atau isi Nama di undangan untuk memulai undangan baru.',
      );
      last = rowNumber;
      continue;
    }
    for (const [index, value] of cells.entries()) {
      if (
        value != null &&
        typeof value !== "string" &&
        !(
          (index === 6 || index === 9 || index === 13) &&
          typeof value === "number"
        )
      )
        error(
          simpleHeaders[index] ?? "Daftar tamu",
          "Gunakan teks biasa pada kolom ini.",
        );
    }
    if (cells.length > headers.length)
      error("Daftar tamu", "Ada data di luar kolom contoh Excel.");
    if (!household)
      error(
        simpleHeaders[0]!,
        "Isi nama di undangan untuk memulai keluarga ini.",
      );
    if (companion && !["ya", "tidak"].includes(key(companion)))
      error("Pendamping", "Pilih Ya atau Tidak.");
    if (children && (!/^\d+$/.test(children) || Number(children) > 2147483647))
      error(
        "Jumlah anak",
        "Isi jumlah anak dengan bilangan bulat nol atau lebih.",
      );
    if (inviter) {
      const picked = inviters.find(
        (item) => key(inviterLabels[item]) === key(inviter),
      );
      if (!picked) error("Pengundang", "Pilih Ayah, Ibu, atau Mempelai.");
      else group.inviter = picked;
    }
    if (side) {
      const picked = sides.get(key(side).replace(/^pihak\s+/, ""));
      if (!picked)
        error("Pihak", "Pilih Mempelai Pria, Mempelai Wanita, atau Bersama.");
      else group.side = picked;
    }
    if (
      (attendance || partner || attendingChildren || withoutRsvp) &&
      !rsvpAllowed
    ) {
      error(
        "Kehadiran",
        "Hanya pemilik yang dapat mengisi RSVP lewat impor. Kosongkan Kehadiran, Pasangan hadir, Anak hadir, dan Tanpa RSVP.",
      );
    } else if (withoutRsvp && !["ya", "tidak"].includes(key(withoutRsvp))) {
      error("Tanpa RSVP", "Pilih Ya atau Tidak.");
    } else if (key(withoutRsvp) === "ya" && key(attendance) !== "hadir") {
      error(
        "Tanpa RSVP",
        "Tanpa RSVP hanya untuk tamu yang hadir. Isi Kehadiran dengan Hadir, lalu Pasangan hadir dan Anak hadir.",
      );
    } else if (attendance || partner || attendingChildren) {
      const rsvp = readRsvpAnswer(
        attendance,
        partner,
        attendingChildren,
        key(companion) === "ya",
        /^\d+$/.test(children) ? Number(children) : 0,
        error,
      );
      if (rsvp && key(withoutRsvp) === "ya")
        rsvp.guestSelfServiceDisabled = true;
      if (rsvp) group.rsvp = rsvp;
    }
    if (template) group.messageTemplateName = template;
    if (phone) {
      // Excel may store the number as a numeric cell that dropped its leading 0.
      const raw = cells[9];
      const result = normalizeWhatsappNumber(
        typeof raw === "number" ? raw : phone,
      );
      if (!result.ok) error("Nomor WhatsApp", result.message);
      else {
        group.recipientPhone = result.digits;
        if (result.warning)
          (group.warnings ??= []).push({
            ...rowError(rowNumber, "Nomor WhatsApp", result.warning),
            code: "RECIPIENT_PHONE_REFORMATTED",
            field: "recipientPhone",
          });
      }
    }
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
    else group.cells.splice(baseHeaders.length, labels.length, ...flags);
    if (!guest) error("Nama tamu", "Isi nama tamu.");
    else if (key(category) === "anak")
      error(
        "Kategori",
        "Anak tidak dicatat sebagai nama tamu. Hapus baris ini dan isi kolom Jumlah anak di baris undangan.",
      );
    else if (category && key(category) !== "dewasa")
      error("Kategori", "Kosongkan kolom Kategori atau isi Dewasa.");
    else group.invitees!.push({ fullName: guest, label: null });
    last = rowNumber;
  }
  if (result.length === 1)
    workbookError("Isi setidaknya satu nama tamu sebelum mengunggah daftar.");
  return result;
}
