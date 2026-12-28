import {
  isSupportedInvitationSessionCount,
  MAX_INVITATION_SESSIONS,
} from "../invitations/eligibility-policy.js";
import { createHash } from "node:crypto";
import path from "node:path";
import { TextDecoder } from "node:util";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from "@nestjs/common";
import { parse as parseCsvSync } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { Prisma } from "../generated/prisma/client.js";
import {
  GuestImportStatus,
  GuestImportPreviewStatus,
  GuestImportSourceFormat,
  InvitationSide,
} from "../generated/prisma/client.js";
import { forbidden, notFound, validationError } from "../auth/auth-errors.js";
import {
  createAdminInvitationGraph,
  normalizeAdminCreateInvitationInput,
  type NormalizedCreateInput,
} from "../admin/admin-mutation.service.js";
import {
  type AdminActor,
  recordAdminActivity,
} from "../admin/admin-activity.js";
import {
  lockHouseholdNames,
  lockMessageTemplates,
} from "../admin/household-lock.js";
import {
  type ImportTemplateSource,
  isUuid,
  loadMessageTemplateCatalog,
  type MessageTemplateCatalog,
  messageTemplateConflict,
  messageTemplateNameKey,
  parseInvitationSide,
  resolveImportTemplate,
} from "../admin/message-templates.js";
import { PrismaService } from "../database/prisma.service.js";
import { lockEvents } from "../events/event-lock.js";
import { CredentialService } from "../security/credential.service.js";
import { isPublicRsvpDomainError } from "../invitations/public-rsvp.errors.js";
import { childLimit } from "../invitations/child-limit.js";
import { PublicRsvpService } from "../invitations/public-rsvp.service.js";
import type {
  GuestImportCommitResponseDto,
  GuestImportIssueCode,
  GuestImportIssueDto,
  GuestImportPreviewRowDto,
  GuestImportPreviewSummaryDto,
  GuestImportUnresolvedMessageTemplateDto,
  GuestImportValidateResponseDto,
} from "./dto/guest-import.dto.js";

import { checkWorkbookArchive } from "./guest-import-archive.js";
import {
  createGuestWorkbook,
  eventReviewSnapshot,
  isGuestWorkbookV2,
  MAX_IMPORT_ROWS,
  type ImportRsvpAnswer,
  readGuestWorkbook,
  workbookError,
  type WorkbookEvent,
} from "./guest-import-workbook.js";

import {
  createSimpleWorkbook,
  readSimpleSheet,
  readTemplateBindings,
  sessionLabels,
  simpleGuestRows,
  simpleHeaders,
  simpleSheet,
} from "./simple-guest-list.js";

const workbookEventSelect = {
  id: true,
  slug: true,
  name: true,
  startsAt: true,
  venueName: true,
} as const;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const PREVIEW_TTL_MS = 30 * 60 * 1000;
const BASE_HEADERS = [
  "displayName",
  "greetingName",
  "allowPlusOne",
  "maxAdditionalChildren",
  "rsvpDeadlineLocal",
  "notes",
  "invitees",
] as const;

const workbookColumns = new Map([
  ["displayName", "DisplayName"],
  ["greetingName", "GreetingName"],
  ["allowPlusOne", "PlusOneAllowed"],
  ["maxAdditionalChildren", "AdditionalChildren"],
  ["rsvpDeadlineLocal", "RSVPDeadlineWIB"],
  ["notes", "Notes"],
]);

type SourceFormat = GuestImportSourceFormat;

type RawRow = {
  cells: unknown[];
  errors?: GuestImportIssueDto[];
  invitees?: NonNullable<GuestImportPreviewRowDto["parsed"]>["invitees"];
  messageTemplateName?: string;
  recipientPhone?: string;
  rowNumber: number;
  inviter?: import("../generated/prisma/client.js").InvitationInviter;
  side?: "GROOM" | "BRIDE" | "SHARED";
  warnings?: GuestImportIssueDto[];
  rsvp?: ImportRsvpAnswer;
};

/** The RSVP an OWNER import records, bound to the RSVP-required sessions seen at preview. */
type ImportRsvp = ImportRsvpAnswer & { eventSlugs: string[] };

type ParsedImportRow = {
  eventSlugs: string[];
  input: NormalizedCreateInput;
};

type ParsedDeadline = {
  at: Date | null;
  local: string | null;
};

type InternalRow = GuestImportPreviewRowDto & {
  messageTemplate?: TemplateSnapshot;
  rsvp?: ImportRsvp;
  normalized?: ParsedImportRow;
  eventSnapshots?: string[];
  duplicateMatchIds?: string[];
};

type UploadSource = {
  buffer: Buffer;
  filename: string;
  mimetype: string;
};

type ValidatePreviewInput = {
  createdByAdminUserId: string;
  /** Multipart text fields other than the file. */
  fields: ReadonlyMap<string, string>;
  manager: boolean;
  source: UploadSource;
};

type ImportOptions = {
  defaultMessageTemplateId: string | null;
  defaultSide: InvitationSide | null;
  messageTemplateMappings: Map<string, string | null>;
};

type TemplateRefSnapshot = {
  archived: boolean;
  id: string;
  nameKey: string;
  side: InvitationSide | null;
};

/** What the preview resolved, so commit can tell whether templates changed since. */
type TemplateSnapshot = {
  archived: boolean;
  id: string | null;
  nameKey: string | null;
  side: InvitationSide | null;
  // Side default and import default at preview time; set only when no row name or import default decided,
  // since a change to either can change what precedence picks.
  sideDefaultId?: string | null;
  importDefault?: TemplateRefSnapshot | null;
  source: ImportTemplateSource | null;
};

export const GUEST_IMPORT_OPTION_FIELDS = new Set([
  "defaultMessageTemplateId",
  "defaultSide",
  "messageTemplateMappings",
]);
const MAX_TEMPLATE_MAPPINGS = 500;

type CommitPreviewInput = {
  body: unknown;
  actor: AdminActor;
  /** RSVP answers in a preview commit only for an OWNER. */
  owner: boolean;
};

type HeaderPlan = {
  eventSlugs: string[];
  headers: string[];
};

type StoredPreviewRow = {
  // Sorted IDs of existing invitations sharing the row's normalized display name at preview time.
  // Absent on previews stored before this field existed; such rows go stale if selected.
  duplicateMatchIds?: string[];
  errors: GuestImportIssueDto[];
  eventSlugs: string[];
  input: StoredCreateInput | null;
  eventSnapshots?: string[];
  // Absent on manager previews and on previews stored before templates existed.
  messageTemplate?: TemplateSnapshot;
  parsed: GuestImportPreviewRowDto["parsed"] | null;
  rowNumber: number;
  rsvp?: ImportRsvp;
  status: GuestImportPreviewRowDto["status"];
  warnings: GuestImportIssueDto[];
};

type StoredCreateInput = Omit<NormalizedCreateInput, "rsvpDeadlineAt"> & {
  rsvpDeadlineAt: string | null;
};

type NormalizedCommitRequest = {
  acknowledgedWarningRowNumbers: number[];
  commitFingerprint: string;
  includeRowNumbers: number[];
  previewId: string;
};

type LockedPreviewRow = {
  committedBatchId: string | null;
  commitFingerprint: string | null;
  createdByAdminUserId: string;
  expiresAt: Date;
  id: string;
  normalizedRows: Prisma.JsonValue;
  sanitizedSourceFilename: string;
  sourceFormat: GuestImportSourceFormat;
  status: GuestImportPreviewStatus;
  summary: Prisma.JsonValue;
};

type BatchReceipt = GuestImportCommitResponseDto["importBatch"];

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const COMMIT_FIELDS = new Set([
  "previewId",
  "includeRowNumbers",
  "acknowledgedWarningRowNumbers",
]);

function fileIssue(): never {
  validationError();
}

function issue(
  rowNumber: number,
  column: string | null,
  field: string | null,
  code: GuestImportIssueCode,
  message: string,
): GuestImportIssueDto {
  return { code, column, field, message, rowNumber };
}

function isBlankCell(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === "";
}

function isBlankRecord(cells: readonly unknown[]): boolean {
  return cells.every((cell) => isBlankCell(cell));
}

function sanitizeFilename(filename: string): string {
  const basename = path
    .basename(filename.replaceAll("\\", "/"))
    .split("")
    .filter((char) => {
      const code = char.charCodeAt(0);

      return code > 0x1f && code !== 0x7f;
    })
    .join("")
    .trim();

  return (basename.length === 0 ? "upload" : basename).slice(0, 160);
}

function sourceDigest(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertKnownKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      validationError();
    }
  }
}

function assertUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    validationError();
  }
}

function normalizeRowNumberArray(
  value: unknown,
  allowEmpty: boolean,
): number[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    validationError();
  }

  const rowNumbers = value.map((rowNumber) => {
    if (
      typeof rowNumber !== "number" ||
      !Number.isSafeInteger(rowNumber) ||
      rowNumber < 1
    ) {
      validationError();
    }

    return rowNumber;
  });

  if (new Set(rowNumbers).size !== rowNumbers.length) {
    validationError();
  }

  return rowNumbers;
}

function sortedUniqueNumbers(values: readonly number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

function normalizeCommitRequest(body: unknown): NormalizedCommitRequest {
  if (!isPlainObject(body)) {
    validationError();
  }

  assertKnownKeys(body, COMMIT_FIELDS);

  if (
    !Object.hasOwn(body, "previewId") ||
    !Object.hasOwn(body, "includeRowNumbers") ||
    !Object.hasOwn(body, "acknowledgedWarningRowNumbers")
  ) {
    validationError();
  }

  if (typeof body.previewId !== "string") {
    validationError();
  }

  assertUuid(body.previewId);
  const includeRowNumbers = normalizeRowNumberArray(
    body.includeRowNumbers,
    false,
  );
  const acknowledgedWarningRowNumbers = normalizeRowNumberArray(
    body.acknowledgedWarningRowNumbers,
    true,
  );
  const canonical = JSON.stringify({
    acknowledgedWarningRowNumbers: sortedUniqueNumbers(
      acknowledgedWarningRowNumbers,
    ),
    includeRowNumbers: sortedUniqueNumbers(includeRowNumbers),
    previewId: body.previewId,
  });
  const commitFingerprint = createHash("sha256")
    .update(canonical)
    .digest("hex");

  return {
    acknowledgedWarningRowNumbers,
    commitFingerprint,
    includeRowNumbers,
    previewId: body.previewId,
  };
}

function importConflict(code: string, message: string): never {
  throw new ConflictException({
    code,
    details: null,
    message,
  });
}

function stalePreview(): never {
  importConflict("IMPORT_PREVIEW_STALE", "Import preview is stale.");
}

/** Every invitation, archived included, grouped by normalized display name; IDs sorted. */
function parseImportOptions(
  fields: ReadonlyMap<string, string>,
  manager: boolean,
): ImportOptions {
  if (
    manager &&
    (fields.has("defaultMessageTemplateId") ||
      fields.has("messageTemplateMappings"))
  ) {
    forbidden();
  }
  const defaultSide = fields.get("defaultSide");
  const defaultMessageTemplateId = fields.get("defaultMessageTemplateId");
  if (
    defaultMessageTemplateId !== undefined &&
    defaultMessageTemplateId !== "" &&
    !isUuid(defaultMessageTemplateId)
  ) {
    validationError();
  }
  const messageTemplateMappings = new Map<string, string | null>();
  const rawMappings = fields.get("messageTemplateMappings");
  if (rawMappings !== undefined && rawMappings !== "") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawMappings);
    } catch {
      validationError();
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      validationError();
    }
    const entries = Object.entries(parsed);
    if (entries.length > MAX_TEMPLATE_MAPPINGS) validationError();
    for (const [rawName, id] of entries) {
      if (
        !rawName.trim() ||
        rawName.length > 200 ||
        (id !== null && !isUuid(id))
      ) {
        validationError();
      }
      messageTemplateMappings.set(
        messageTemplateNameKey(rawName),
        id === null ? null : id.toLowerCase(),
      );
    }
  }
  return {
    defaultMessageTemplateId: defaultMessageTemplateId
      ? defaultMessageTemplateId.toLowerCase()
      : null,
    defaultSide: defaultSide ? parseInvitationSide(defaultSide) : null,
    messageTemplateMappings,
  };
}

function rowStatus(row: InternalRow): GuestImportPreviewRowDto["status"] {
  return row.errors.length > 0
    ? "ERROR"
    : row.warnings.length > 0
      ? "VALID_WITH_WARNINGS"
      : "VALID";
}

function parseTemplateSnapshot(value: unknown): TemplateSnapshot | undefined {
  if (value === undefined) return undefined;
  const sides: unknown[] = [null, ...Object.values(InvitationSide)];
  const sources: unknown[] = [
    null,
    "ROW",
    "MAPPING",
    "IMPORT_DEFAULT",
    "SIDE_DEFAULT",
  ];
  if (
    !isPlainObject(value) ||
    typeof value.archived !== "boolean" ||
    (value.id !== null && typeof value.id !== "string") ||
    (value.nameKey !== null && typeof value.nameKey !== "string") ||
    !sides.includes(value.side) ||
    !sources.includes(value.source) ||
    (value.sideDefaultId !== undefined &&
      value.sideDefaultId !== null &&
      typeof value.sideDefaultId !== "string") ||
    (value.importDefault !== undefined &&
      value.importDefault !== null &&
      (!isPlainObject(value.importDefault) ||
        typeof value.importDefault.archived !== "boolean" ||
        typeof value.importDefault.id !== "string" ||
        typeof value.importDefault.nameKey !== "string" ||
        !sides.includes(value.importDefault.side)))
  ) {
    stalePreview();
  }
  return value as TemplateSnapshot;
}

async function householdMatchIds(
  db: Pick<Prisma.TransactionClient, "invitation">,
): Promise<Map<string, string[]>> {
  const invitations = await db.invitation.findMany({
    select: { displayName: true, id: true },
  });
  const byKey = new Map<string, string[]>();

  for (const invitation of invitations) {
    const key = duplicateKey(invitation.displayName);
    byKey.set(key, [...(byKey.get(key) ?? []), invitation.id]);
  }
  for (const ids of byKey.values()) ids.sort();

  return byKey;
}

function detectFormat(filename: string, buffer: Buffer): SourceFormat {
  const extension = path.extname(filename).toLowerCase();

  if ([".xls", ".xlsm", ".xlsb", ".zip"].includes(extension)) {
    fileIssue();
  }

  if (extension === ".csv") {
    return GuestImportSourceFormat.CSV;
  }

  if (extension === ".xlsx") {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      fileIssue();
    }

    return GuestImportSourceFormat.XLSX;
  }

  fileIssue();
}

function decodeCsv(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    fileIssue();
  }
}

function csvDelimiter(text: string): "," | ";" {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  if (header.includes(";")) {
    try {
      const [fields] = parseCsvSync(header, {
        delimiter: ";",
        bom: true,
      }) as string[][];
      if (simpleHeaders.slice(0, 3).every((field, i) => fields?.[i] === field))
        return ";";
    } catch {
      // A quoted comma-delimited header may be invalid under the alternative delimiter.
    }
  }
  return ",";
}

function parseCsv(buffer: Buffer): RawRow[] {
  const text = decodeCsv(buffer);

  try {
    const records = parseCsvSync(text, {
      bom: true,
      delimiter: csvDelimiter(text),
      quote: '"',
      escape: '"',
      relax_column_count: true,
      skip_empty_lines: false,
    }) as unknown[][];

    return records.map((record, index) => ({
      cells: record,
      rowNumber: index + 1,
    }));
  } catch {
    fileIssue();
  }
}

function xlsxCellValue(cell: ExcelJS.Cell): unknown {
  const value = cell.value;

  if (
    value !== null &&
    typeof value === "object" &&
    ("formula" in value || "sharedFormula" in value)
  ) {
    fileIssue();
  }

  if (value instanceof Date) {
    return value;
  }

  if (
    value !== null &&
    typeof value === "object" &&
    "text" in value &&
    typeof value.text === "string"
  ) {
    return value.text;
  }

  return value;
}

async function loadXlsx(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();

  try {
    await checkWorkbookArchive(buffer);
    await workbook.xlsx.load(
      buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
      {
        ignoreNodes: [
          "cols",
          "dataValidations",
          "conditionalFormatting",
          "extLst",
        ],
      },
    );
  } catch {
    fileIssue();
  }

  return workbook;
}

function parseLegacyXlsx(workbook: ExcelJS.Workbook): RawRow[] {
  const worksheet = workbook.getWorksheet("Invitations");

  if (worksheet === undefined || worksheet.state !== "visible") {
    fileIssue();
  }

  if (
    Object.keys((worksheet as unknown as { _merges?: object })._merges ?? {})
      .length > 0
  ) {
    fileIssue();
  }

  let decodedText = 0;
  function readCell(cell: ExcelJS.Cell) {
    const value = xlsxCellValue(cell);
    if (typeof value === "string") {
      decodedText += value.length;
      if (decodedText > 8_000_000) fileIssue();
    }
    return value;
  }
  const headerRow = worksheet.getRow(1);
  let headerWidth = 0;
  headerRow.eachCell({ includeEmpty: false }, (_cell, columnNumber) => {
    headerWidth = Math.max(headerWidth, columnNumber);
  });

  const rows: RawRow[] = [
    {
      cells: Array.from({ length: headerWidth }, (_value, index) =>
        readCell(headerRow.getCell(index + 1)),
      ),
      rowNumber: 1,
    },
  ];

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    let width = headerWidth;
    row.eachCell({ includeEmpty: false }, (_cell, columnNumber) => {
      width = Math.max(width, columnNumber);
    });

    const cells = Array.from({ length: width }, (_value, index) =>
      readCell(row.getCell(index + 1)),
    );

    if (!isBlankRecord(cells)) {
      rows.push({ cells, rowNumber });
    }
  });

  return rows;
}

function validateHeader(header: RawRow): HeaderPlan {
  const headers = header.cells.map((cell, index) => {
    if (typeof cell !== "string") {
      fileIssue();
    }

    return index === 0 ? cell.replace(/^\uFEFF/, "") : cell;
  });

  if (headers.length < BASE_HEADERS.length) {
    fileIssue();
  }

  for (const [index, baseHeader] of BASE_HEADERS.entries()) {
    if (headers[index] !== baseHeader) {
      fileIssue();
    }
  }

  if (new Set(headers).size !== headers.length) {
    fileIssue();
  }

  const eventSlugs = headers.slice(BASE_HEADERS.length).map((headerName) => {
    if (
      !headerName.startsWith("event:") ||
      headerName.length <= "event:".length
    ) {
      fileIssue();
    }

    return headerName.slice("event:".length);
  });

  return { eventSlugs, headers };
}

function textValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    return null;
  }

  return value.trim();
}

function parseText(
  row: InternalRow,
  cells: readonly unknown[],
  columnIndex: number,
  field: string,
  required: boolean,
): string | null {
  const column = BASE_HEADERS[columnIndex] ?? null;
  const value = textValue(cells[columnIndex]);

  if (value === null) {
    row.errors.push(
      issue(row.rowNumber, column, field, "INVALID_VALUE", "Expected text."),
    );
    return null;
  }

  if (value.length === 0) {
    if (required) {
      row.errors.push(
        issue(
          row.rowNumber,
          column,
          field,
          "REQUIRED_FIELD",
          "Required field.",
        ),
      );
    }

    return null;
  }

  return value;
}

function parseBoolean(
  row: InternalRow,
  value: unknown,
  column: string,
  field: string,
  blankAsFalse: boolean,
): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }

  if (value === null || value === undefined || String(value).trim() === "") {
    if (blankAsFalse) {
      return false;
    }

    row.errors.push(
      issue(row.rowNumber, column, field, "REQUIRED_FIELD", "Required field."),
    );
    return null;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();

    if (normalized === "true") {
      return true;
    }

    if (normalized === "false") {
      return false;
    }
  }

  row.errors.push(
    issue(row.rowNumber, column, field, "INVALID_VALUE", "Invalid boolean."),
  );
  return null;
}

function parseInteger(row: InternalRow, value: unknown): number | null {
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value >= 0) {
      return value;
    }
  } else if (typeof value === "string" && /^[0-9]+$/.test(value.trim())) {
    const parsed = Number(value.trim());

    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }

  row.errors.push(
    issue(
      row.rowNumber,
      "maxAdditionalChildren",
      "maxAdditionalChildren",
      "INVALID_VALUE",
      "Invalid non-negative integer.",
    ),
  );
  return null;
}

function parseJakartaDeadline(
  row: InternalRow,
  value: unknown,
): ParsedDeadline {
  if (value === null || value === undefined || String(value).trim() === "") {
    return { at: null, local: null };
  }

  if (typeof value === "number" || value instanceof Date) {
    fileIssue();
  }

  if (typeof value !== "string") {
    row.errors.push(
      issue(
        row.rowNumber,
        "rsvpDeadlineLocal",
        "rsvpDeadlineAt",
        "INVALID_DATE",
        "Expected text date in YYYY-MM-DD HH:mm.",
      ),
    );
    return { at: null, local: null };
  }

  const local = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(local);

  if (match === null) {
    row.errors.push(
      issue(
        row.rowNumber,
        "rsvpDeadlineLocal",
        "rsvpDeadlineAt",
        "INVALID_DATE",
        "Invalid date format.",
      ),
    );
    return { at: null, local: null };
  }

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));

  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    row.errors.push(
      issue(
        row.rowNumber,
        "rsvpDeadlineLocal",
        "rsvpDeadlineAt",
        "INVALID_DATE",
        "Invalid calendar date.",
      ),
    );
    return { at: null, local: null };
  }

  return {
    at: new Date(Date.UTC(year, month - 1, day, hour - 7, minute)),
    local,
  };
}

function parseInvitees(row: InternalRow, value: unknown) {
  if (typeof value !== "string") {
    row.errors.push(
      issue(
        row.rowNumber,
        "invitees",
        "invitees",
        "INVALID_JSON",
        "Invalid JSON.",
      ),
    );
    return [];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    row.errors.push(
      issue(
        row.rowNumber,
        "invitees",
        "invitees",
        "INVALID_JSON",
        "Invalid JSON.",
      ),
    );
    return [];
  }

  if (!Array.isArray(parsed) || parsed.length !== 1) {
    row.errors.push(
      issue(
        row.rowNumber,
        "invitees",
        "invitees",
        "INVALID_INVITEE",
        'Exactly one invitee is required. Write a couple as one name, for example "Budi & Sisca".',
      ),
    );
    return [];
  }

  return parsed
    .map((invitee) => {
      if (
        typeof invitee !== "object" ||
        invitee === null ||
        Array.isArray(invitee)
      ) {
        row.errors.push(
          issue(
            row.rowNumber,
            "invitees",
            "invitees",
            "INVALID_INVITEE",
            "Invalid invitee.",
          ),
        );
        return null;
      }

      const keys = Object.keys(invitee);
      const allowed = new Set(["fullName", "label"]);

      if (keys.some((key) => !allowed.has(key))) {
        row.errors.push(
          issue(
            row.rowNumber,
            "invitees",
            "invitees",
            "INVALID_INVITEE",
            "Invitee contains unsupported field.",
          ),
        );
        return null;
      }

      const item = invitee as Record<string, unknown>;
      const fullName =
        typeof item.fullName === "string" ? item.fullName.trim() : "";
      const label =
        item.label === undefined || item.label === null
          ? null
          : typeof item.label === "string"
            ? item.label.trim() || null
            : undefined;

      if (fullName.length === 0 || label === undefined) {
        row.errors.push(
          issue(
            row.rowNumber,
            "invitees",
            "invitees",
            "INVALID_INVITEE",
            "Invalid invitee.",
          ),
        );
        return null;
      }

      return { fullName, label };
    })
    .filter(
      (invitee): invitee is NonNullable<typeof invitee> => invitee !== null,
    );
}

function duplicateKey(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\p{White_Space}+/gu, " ")
    .toLowerCase();
}

function parseStoredRsvp(value: unknown): ImportRsvp | undefined {
  if (value === undefined) return undefined;
  if (
    !isPlainObject(value) ||
    (value.status !== "ACCEPTED" && value.status !== "DECLINED") ||
    typeof value.partnerAttending !== "boolean" ||
    typeof value.childrenAttending !== "number" ||
    !Number.isSafeInteger(value.childrenAttending) ||
    value.childrenAttending < 0 ||
    (value.status === "DECLINED" &&
      (value.partnerAttending || value.childrenAttending > 0)) ||
    (value.guestSelfServiceDisabled !== undefined &&
      (value.guestSelfServiceDisabled !== true ||
        value.status !== "ACCEPTED")) ||
    !Array.isArray(value.eventSlugs) ||
    value.eventSlugs.length === 0 ||
    !value.eventSlugs.every((slug) => typeof slug === "string")
  ) {
    stalePreview();
  }
  return {
    childrenAttending: value.childrenAttending,
    eventSlugs: value.eventSlugs as string[],
    partnerAttending: value.partnerAttending,
    status: value.status,
    ...(value.guestSelfServiceDisabled === true
      ? { guestSelfServiceDisabled: true as const }
      : {}),
  };
}

function summary(rows: readonly InternalRow[]): GuestImportPreviewSummaryDto {
  const errorRows = rows.filter((row) => row.errors.length > 0).length;
  const warningRows = rows.filter(
    (row) => row.errors.length === 0 && row.warnings.length > 0,
  ).length;
  const validRows = rows.length - errorRows;

  return {
    errorRows,
    totalRows: rows.length,
    validRows,
    warningRows,
  };
}

@Injectable()
export class GuestImportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CredentialService)
    private readonly credentialService: CredentialService,
    @Inject(PublicRsvpService)
    private readonly publicRsvpService: PublicRsvpService,
  ) {}

  private getWorkbookEvents(): Promise<WorkbookEvent[]> {
    return this.prisma.event.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
      select: workbookEventSelect,
    });
  }

  async downloadTemplate(
    simple = false,
    includeMessageTemplates = false,
  ): Promise<Buffer> {
    const events = await this.getWorkbookEvents();
    if (!simple) return createGuestWorkbook(events);
    const templates = includeMessageTemplates
      ? await this.prisma.messageTemplate.findMany({
          orderBy: [{ nameKey: "asc" }, { id: "asc" }],
          select: { id: true, name: true },
          where: { archivedAt: null },
        })
      : [];
    return createSimpleWorkbook(events, templates, includeMessageTemplates);
  }

  async validatePreview(
    input: ValidatePreviewInput,
  ): Promise<GuestImportValidateResponseDto> {
    const filename = sanitizeFilename(input.source.filename);
    const options = parseImportOptions(input.fields, input.manager);
    const catalog = await loadMessageTemplateCatalog(this.prisma);
    const importDefault =
      options.defaultMessageTemplateId === null
        ? null
        : (catalog.byId.get(options.defaultMessageTemplateId) ?? notFound());
    if (importDefault?.archivedAt) {
      messageTemplateConflict(
        "MESSAGE_TEMPLATE_ARCHIVED",
        "Message template is archived.",
      );
    }
    for (const id of options.messageTemplateMappings.values()) {
      if (id !== null && !catalog.byId.has(id)) notFound();
    }

    if (input.source.buffer.length > MAX_UPLOAD_BYTES) {
      fileIssue();
    }

    const sourceFormat = detectFormat(filename, input.source.buffer);
    const workbook =
      sourceFormat === GuestImportSourceFormat.XLSX
        ? await loadXlsx(input.source.buffer)
        : null;
    const csv = workbook ? null : parseCsv(input.source.buffer);
    const simple = workbook
      ? !workbook.getWorksheet("Invitations") &&
        !!workbook.getWorksheet(simpleSheet)
      : csv?.[0]?.cells[0] === simpleHeaders[0];
    const workbookEvents =
      simple || (workbook && isGuestWorkbookV2(workbook))
        ? await this.getWorkbookEvents()
        : null;
    const parsedRows =
      simple && workbookEvents
        ? simpleGuestRows(
            workbook ? readSimpleSheet(workbook, workbookEvents) : csv!,
            workbookEvents,
            BASE_HEADERS,
            !input.manager,
          )
        : workbook
          ? workbookEvents
            ? readGuestWorkbook(workbook, workbookEvents, BASE_HEADERS)
            : parseLegacyXlsx(workbook)
          : csv!;

    if (parsedRows.length === 0 || isBlankRecord(parsedRows[0]!.cells)) {
      fileIssue();
    }

    const headerPlan = validateHeader(parsedRows[0]!);
    const dataRows = parsedRows
      .slice(1)
      .filter((row) => !isBlankRecord(row.cells));
    for (const row of dataRows) {
      row.side ??= options.defaultSide ?? undefined;
    }

    if (dataRows.length > MAX_IMPORT_ROWS) {
      fileIssue();
    }

    const events =
      workbookEvents?.map((event) => ({ ...event, isActive: true })) ??
      (await this.prisma.event.findMany({
        select: { id: true, isActive: true, slug: true },
        where: { slug: { in: headerPlan.eventSlugs } },
      }));
    const eventsBySlug = new Map(events.map((event) => [event.slug, event]));

    if (workbookEvents && dataRows.length === 0) {
      workbookError(
        simple
          ? "Isi setidaknya satu undangan pada daftar tamu sebelum melihat pratinjau."
          : "Add at least one household on the Invitations worksheet before previewing.",
      );
    }
    const workbookEventsBySlug = new Map(
      workbookEvents?.map((event) => [event.slug, event]),
    );
    const nameCounts = new Map<string, number>();
    for (const event of workbookEvents ?? []) {
      const key = duplicateKey(event.name);
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    const simpleLabels =
      simple && workbookEvents ? sessionLabels(workbookEvents) : [];
    const simpleLabelsBySlug = new Map(
      workbookEvents?.map((event, i) => [event.slug, simpleLabels[i]]),
    );
    const rsvpRequiredSlugs = dataRows.some((row) => row.rsvp)
      ? new Set(
          (
            await this.prisma.event.findMany({
              select: { slug: true },
              where: { isActive: true, rsvpRequired: true },
            })
          ).map((event) => event.slug),
        )
      : new Set<string>();
    const rows = dataRows.map((rawRow) => {
      const row = this.parseRow(rawRow, headerPlan, eventsBySlug);
      if (rawRow.rsvp && row.normalized && row.parsed) {
        const eventSlugs = row.normalized.eventSlugs.filter((slug) =>
          rsvpRequiredSlugs.has(slug),
        );
        if (eventSlugs.length === 0) {
          row.errors.push(
            issue(
              row.rowNumber,
              "Kehadiran",
              "rsvp",
              "INVALID_VALUE",
              "Sesi undangan ini tidak memerlukan RSVP. Kosongkan Kehadiran, Pasangan hadir, Anak hadir, dan Tanpa RSVP, atau pilih sesi yang perlu RSVP.",
            ),
          );
          row.status = "ERROR";
        } else {
          row.rsvp = { ...rawRow.rsvp, eventSlugs };
          row.parsed.rsvp = {
            ...rawRow.rsvp,
            eventSlugs,
            totalGuests:
              rawRow.rsvp.status === "ACCEPTED"
                ? 1 +
                  Number(rawRow.rsvp.partnerAttending) +
                  rawRow.rsvp.childrenAttending
                : 0,
          };
        }
      }
      if (workbookEvents && row.parsed) {
        const selected = row.parsed.eligibleEventSlugs.map((slug) =>
          workbookEventsBySlug.get(slug)!,
        );
        row.parsed.eligibleEventNames = selected.map(
          (event) =>
            simpleLabelsBySlug.get(event.slug) ??
            ((nameCounts.get(duplicateKey(event.name)) ?? 0) > 1
              ? event.name + " (" + event.slug + ")"
              : event.name),
        );
        row.eventSnapshots = selected.map(eventReviewSnapshot);
        if (row.parsed.rsvp)
          row.parsed.rsvp.eventNames = row.parsed.rsvp.eventSlugs.map(
            (slug) =>
              row.parsed!.eligibleEventNames![
                row.parsed!.eligibleEventSlugs.indexOf(slug)
              ]!,
          );
      }
      return row;
    });

    const unresolvedMessageTemplates = this.applyMessageTemplates(
      rows,
      dataRows,
      {
        bindings:
          workbook && simple && !input.manager
            ? readTemplateBindings(workbook, messageTemplateNameKey)
            : new Map(),
        catalog,
        importDefault,
        mappings: options.messageTemplateMappings,
      },
      input.manager,
    );
    await this.addDuplicateWarnings(rows);
    if (workbookEvents) {
      for (const row of rows) {
        for (const item of [...row.errors, ...row.warnings]) {
          if (item.column)
            item.column = workbookColumns.get(item.column) ?? item.column;
        }
      }
    }

    const previewSummary = summary(rows);
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS);
    const storedRows = rows.map((row) => ({
      duplicateMatchIds: row.duplicateMatchIds ?? [],
      errors: row.errors,
      eventSlugs: row.normalized?.eventSlugs ?? [],
      ...(row.eventSnapshots ? { eventSnapshots: row.eventSnapshots } : {}),
      ...(row.messageTemplate ? { messageTemplate: row.messageTemplate } : {}),
      input: row.normalized?.input
        ? {
            ...row.normalized.input,
            rsvpDeadlineAt:
              row.normalized.input.rsvpDeadlineAt?.toISOString() ?? null,
          }
        : null,
      parsed: row.parsed ?? null,
      rowNumber: row.rowNumber,
      ...(row.rsvp && row.errors.length === 0 ? { rsvp: row.rsvp } : {}),
      status: row.status,
      warnings: row.warnings,
    }));

    const preview = await this.prisma.guestImportPreview.create({
      data: {
        createdByAdminUserId: input.createdByAdminUserId,
        expiresAt,
        normalizedRows: storedRows as unknown as Prisma.InputJsonValue,
        sanitizedSourceFilename: filename,
        sourceDigest: sourceDigest(input.source.buffer),
        sourceFormat,
        status: GuestImportPreviewStatus.PENDING,
        summary: previewSummary as unknown as Prisma.InputJsonValue,
      },
      select: { expiresAt: true, id: true },
    });

    return {
      ...(workbookEvents
        ? { templateVersion: simple ? (3 as const) : (2 as const) }
        : {}),
      expiresAt: preview.expiresAt.toISOString(),
      previewId: preview.id,
      rows: rows.map((row) => ({
        errors: row.errors,
        parsed: row.parsed,
        rowNumber: row.rowNumber,
        status: row.status,
        warnings: row.warnings,
      })),
      summary: previewSummary,
      unresolvedMessageTemplates,
    };
  }

  /**
   * OWNER: resolves each household's template and records a snapshot for commit.
   * INVITATION_MANAGER: only the owner's side default applies, never shown back to the manager;
   * a typed template name is ignored with a warning.
   */
  private applyMessageTemplates(
    rows: InternalRow[],
    rawRows: readonly RawRow[],
    context: Parameters<typeof resolveImportTemplate>[0],
    manager: boolean,
  ): GuestImportUnresolvedMessageTemplateDto[] {
    const unresolved = new Map<
      string,
      GuestImportUnresolvedMessageTemplateDto
    >();

    for (const [index, row] of rows.entries()) {
      const raw = rawRows[index]!;
      const rawName = raw.messageTemplateName?.trim() || undefined;

      if (manager && rawName) {
        row.warnings.push(
          issue(
            row.rowNumber,
            "Templat Pesan",
            "messageTemplateId",
            "MESSAGE_TEMPLATE_IGNORED",
            `Nama "${rawName}" di kolom Templat Pesan diabaikan. Hanya pemilik yang dapat menetapkan template.`,
          ),
        );
        row.status = rowStatus(row);
      }

      const side = raw.side ?? null;
      // A manager's context has no bindings, mappings or import default, so only the side default resolves.
      const result = resolveImportTemplate(
        context,
        manager ? undefined : rawName,
        side,
      );

      if ("error" in result) {
        row.errors.push(
          issue(
            row.rowNumber,
            "Templat Pesan",
            "messageTemplateId",
            "UNRESOLVED_MESSAGE_TEMPLATE",
            result.error.message,
          ),
        );
        row.status = rowStatus(row);
        const groupKey =
          messageTemplateNameKey(rawName!) + "\0" + result.error.reason;
        const group = unresolved.get(groupKey);
        if (group) {
          group.rowNumbers.push(row.rowNumber);
        } else {
          unresolved.set(groupKey, {
            rawName: rawName!,
            reason: result.error.reason,
            rowNumbers: [row.rowNumber],
            ...(result.error.suggestion
              ? { suggestion: result.error.suggestion }
              : {}),
          });
        }
        continue;
      }

      if (row.normalized === undefined || row.parsed === undefined) {
        continue;
      }
      const { source, template } = result;
      row.normalized.input.messageTemplateId = template?.id ?? null;
      if (!manager) {
        row.parsed.messageTemplate = template
          ? { id: template.id, name: template.name }
          : null;
        row.parsed.messageTemplateSource = source;
      }
      row.messageTemplate = {
        archived: template?.archivedAt != null,
        id: template?.id ?? null,
        nameKey: template?.nameKey ?? null,
        side: template?.side ?? null,
        source,
        ...(source === "SIDE_DEFAULT" || source === null
          ? {
              sideDefaultId:
                side === null
                  ? null
                  : (context.catalog.sideDefaults.get(side) ?? null),
              importDefault: context.importDefault && {
                archived: context.importDefault.archivedAt !== null,
                id: context.importDefault.id,
                nameKey: context.importDefault.nameKey,
                side: context.importDefault.side,
              },
            }
          : {}),
      };
    }

    return [...unresolved.values()];
  }

  /** Any change to a resolved template or side default since preview makes it stale. */
  private assertTemplatesUnchanged(
    catalog: MessageTemplateCatalog,
    rows: readonly StoredPreviewRow[],
  ): void {
    for (const row of rows) {
      const id = row.input?.messageTemplateId ?? null;
      const snapshot = row.messageTemplate;
      if (snapshot === undefined) {
        if (id !== null) stalePreview();
        continue;
      }
      if (snapshot.id !== id) stalePreview();
      if (id !== null) {
        const current = catalog.byId.get(id);
        if (
          current === undefined ||
          current.archivedAt !== null ||
          current.nameKey !== snapshot.nameKey ||
          current.side !== snapshot.side
        ) {
          stalePreview();
        }
      }
      if (snapshot.source === "SIDE_DEFAULT" || snapshot.source === null) {
        const side = row.input?.side ?? null;
        const currentDefault =
          side === null ? null : (catalog.sideDefaults.get(side) ?? null);
        if (currentDefault !== (snapshot.sideDefaultId ?? null)) stalePreview();
        const importDefault = snapshot.importDefault;
        if (importDefault) {
          const current = catalog.byId.get(importDefault.id);
          if (
            current === undefined ||
            (current.archivedAt !== null) !== importDefault.archived ||
            current.nameKey !== importDefault.nameKey ||
            current.side !== importDefault.side
          ) {
            stalePreview();
          }
        }
      }
    }
  }

  async commitPreview(
    input: CommitPreviewInput,
  ): Promise<GuestImportCommitResponseDto> {
    const committedByAdminUserId = input.actor.id;
    assertUuid(committedByAdminUserId);
    const request = normalizeCommitRequest(input.body);

    const importBatch = await this.prisma.$transaction(
      async (tx) => {
        await lockHouseholdNames(tx);
        await lockMessageTemplates(tx, "assign");
        const preview = await this.lockPreview(tx, request.previewId);

        if (preview.createdByAdminUserId !== committedByAdminUserId) {
          notFound();
        }

        if (preview.status === GuestImportPreviewStatus.COMMITTED) {
          if (
            preview.commitFingerprint === request.commitFingerprint &&
            preview.committedBatchId !== null
          ) {
            return this.readBatchReceipt(tx, preview.committedBatchId);
          }

          importConflict(
            "IMPORT_PREVIEW_ALREADY_COMMITTED",
            "Import preview has already been committed.",
          );
        }

        if (preview.status !== GuestImportPreviewStatus.PENDING) {
          stalePreview();
        }

        if (preview.expiresAt.getTime() <= Date.now()) {
          importConflict(
            "IMPORT_PREVIEW_EXPIRED",
            "Import preview has expired.",
          );
        }

        const rows = this.parseStoredRows(preview.normalizedRows);
        const selectedRows = this.selectRows(rows, request);
        // A preview only holds answers for its OWNER creator; a lost role must not replay them.
        if (!input.owner && selectedRows.some((row) => row.rsvp)) forbidden();
        this.assertTemplatesUnchanged(
          await loadMessageTemplateCatalog(tx),
          selectedRows,
        );
        const preparedRows = await this.revalidateSelectedRows(
          tx,
          rows,
          selectedRows,
          request.acknowledgedWarningRowNumbers,
        );
        const createdInviteeCount = preparedRows.reduce(
          (total, row) => total + row.input.invitees.length,
          0,
        );
        const warningCount = selectedRows.filter(
          (row) => row.warnings.length > 0,
        ).length;

        for (const row of preparedRows) {
          const created = await createAdminInvitationGraph(
            tx,
            this.credentialService,
            row.input,
          );
          if (row.rsvp)
            await this.recordImportRsvp(
              tx,
              created.id,
              committedByAdminUserId,
              row.rsvp,
            );
        }

        const batch = await tx.guestImportBatch.create({
          data: {
            committedByAdminUserId,
            createdInvitationCount: preparedRows.length,
            createdInviteeCount,
            errorCount: 0,
            rowCount: preparedRows.length,
            sourceFilename: preview.sanitizedSourceFilename,
            sourceFormat: preview.sourceFormat,
            status: GuestImportStatus.COMMITTED,
            summary: {
              acknowledgedWarningRowNumbers: sortedUniqueNumbers(
                request.acknowledgedWarningRowNumbers,
              ),
              committedRowNumbers: preparedRows.map((row) => row.rowNumber),
              createdInvitationCount: preparedRows.length,
              createdInviteeCount,
              errorCount: 0,
              sourceSummary: preview.summary,
              warningCount,
            } satisfies Prisma.InputJsonObject,
            warningCount,
          },
          select: {
            createdInvitationCount: true,
            createdInviteeCount: true,
            id: true,
            status: true,
            warningCount: true,
          },
        });
        await recordAdminActivity(tx, input.actor, {
          action: "IMPORT_COMMITTED",
          importBatchId: batch.id,
        });

        await tx.guestImportPreview.update({
          data: {
            commitFingerprint: request.commitFingerprint,
            committedBatchId: batch.id,
            normalizedRows: [] as unknown as Prisma.InputJsonValue,
            status: GuestImportPreviewStatus.COMMITTED,
          },
          where: { id: preview.id },
        });

        return this.mapBatchReceipt(batch);
      },
      {
        maxWait: 5000,
        timeout: 60000,
      },
    );

    return { importBatch };
  }

  private async lockPreview(
    tx: Prisma.TransactionClient,
    previewId: string,
  ): Promise<LockedPreviewRow> {
    const rows = await tx.$queryRaw<LockedPreviewRow[]>`
      SELECT
        "id",
        "created_by_admin_user_id" AS "createdByAdminUserId",
        "committed_batch_id" AS "committedBatchId",
        "source_format"::text AS "sourceFormat",
        "sanitized_source_filename" AS "sanitizedSourceFilename",
        "normalized_rows" AS "normalizedRows",
        "summary",
        "status"::text AS "status",
        "commit_fingerprint" AS "commitFingerprint",
        "expires_at" AS "expiresAt"
      FROM "guest_import_previews"
      WHERE "id" = ${previewId}::uuid
      FOR UPDATE
    `;
    const preview = rows[0];

    if (preview === undefined) {
      notFound();
    }

    return preview;
  }

  private async readBatchReceipt(
    tx: Prisma.TransactionClient,
    batchId: string,
  ): Promise<BatchReceipt> {
    const batch = await tx.guestImportBatch.findUnique({
      select: {
        createdInvitationCount: true,
        createdInviteeCount: true,
        id: true,
        status: true,
        warningCount: true,
      },
      where: { id: batchId },
    });

    if (batch === null) {
      throw new Error("Committed import preview is missing its batch receipt.");
    }

    return this.mapBatchReceipt(batch);
  }

  private parseStoredRows(value: Prisma.JsonValue): StoredPreviewRow[] {
    if (!Array.isArray(value)) {
      stalePreview();
    }

    return value.map((row) => this.parseStoredRow(row));
  }

  private parseStoredRow(value: Prisma.JsonValue): StoredPreviewRow {
    if (!isPlainObject(value)) {
      stalePreview();
    }

    const rowNumber = value.rowNumber;
    const status = value.status;
    const errors = value.errors;
    const warnings = value.warnings;
    const eventSlugs = value.eventSlugs;
    const eventSnapshots = value.eventSnapshots;
    const duplicateMatchIds = value.duplicateMatchIds;
    const input = value.input;
    const messageTemplate = parseTemplateSnapshot(value.messageTemplate);
    const rsvp = parseStoredRsvp(value.rsvp);

    if (
      typeof rowNumber !== "number" ||
      !Number.isSafeInteger(rowNumber) ||
      rowNumber < 1 ||
      (status !== "VALID" &&
        status !== "VALID_WITH_WARNINGS" &&
        status !== "ERROR") ||
      !Array.isArray(errors) ||
      !Array.isArray(warnings) ||
      !Array.isArray(eventSlugs) ||
      !eventSlugs.every((slug) => typeof slug === "string") ||
      (eventSnapshots !== undefined &&
        (!Array.isArray(eventSnapshots) ||
          eventSnapshots.length !== eventSlugs.length ||
          !eventSnapshots.every((snapshot) => typeof snapshot === "string"))) ||
      (duplicateMatchIds !== undefined &&
        (!Array.isArray(duplicateMatchIds) ||
          !duplicateMatchIds.every((id) => typeof id === "string")))
    ) {
      stalePreview();
    }

    return {
      duplicateMatchIds,
      errors: errors as unknown as GuestImportIssueDto[],
      eventSlugs,
      ...(eventSnapshots ? { eventSnapshots } : {}),
      ...(messageTemplate ? { messageTemplate } : {}),
      input: input === null ? null : this.parseStoredCreateInput(input),
      parsed:
        value.parsed === null || value.parsed === undefined
          ? null
          : (value.parsed as unknown as GuestImportPreviewRowDto["parsed"]),
      rowNumber,
      ...(rsvp ? { rsvp } : {}),
      status,
      warnings: warnings as unknown as GuestImportIssueDto[],
    };
  }

  private parseStoredCreateInput(value: unknown): StoredCreateInput {
    if (!isPlainObject(value)) {
      stalePreview();
    }

    try {
      const normalized = normalizeAdminCreateInvitationInput(
        value,
        "stored-import-preview",
      );

      return {
        ...normalized,
        rsvpDeadlineAt: normalized.rsvpDeadlineAt?.toISOString() ?? null,
      };
    } catch (error) {
      if (error instanceof BadRequestException) stalePreview();
      throw error;
    }
  }

  private selectRows(
    rows: readonly StoredPreviewRow[],
    request: NormalizedCommitRequest,
  ): StoredPreviewRow[] {
    const rowsByNumber = new Map(rows.map((row) => [row.rowNumber, row]));
    const acknowledgedRows = new Set(request.acknowledgedWarningRowNumbers);

    for (const rowNumber of request.acknowledgedWarningRowNumbers) {
      const row = rowsByNumber.get(rowNumber);

      if (row === undefined || row.warnings.length === 0) {
        validationError();
      }
    }

    return request.includeRowNumbers.map((rowNumber) => {
      const row = rowsByNumber.get(rowNumber);

      if (row === undefined || row.input === null || row.errors.length > 0) {
        validationError();
      }

      if (row.warnings.length > 0 && !acknowledgedRows.has(row.rowNumber)) {
        validationError();
      }

      return row;
    });
  }

  private async revalidateSelectedRows(
    tx: Prisma.TransactionClient,
    allRows: readonly StoredPreviewRow[],
    selectedRows: readonly StoredPreviewRow[],
    acknowledgedWarningRowNumbers: readonly number[],
  ): Promise<
    Array<{
      input: NormalizedCreateInput;
      rowNumber: number;
      rsvp?: ImportRsvpAnswer & { eventIds: string[] };
    }>
  > {
    if (
      selectedRows.some(
        (row) =>
          !isSupportedInvitationSessionCount(row.eventSlugs.length) ||
          row.input?.eventIds.length !== row.eventSlugs.length,
      )
    ) {
      stalePreview();
    }
    const selectedEventIds = [
      ...new Set(selectedRows.flatMap((row) => row.input?.eventIds ?? [])),
    ];
    await lockEvents(tx, selectedEventIds);
    const events = await tx.event.findMany({
      select: { ...workbookEventSelect, isActive: true, rsvpRequired: true },
      where: { id: { in: selectedEventIds } },
    });
    const eventsById = new Map(events.map((event) => [event.id, event]));
    const acknowledgedRows = new Set(acknowledgedWarningRowNumbers);
    const allValidKeys = allRows
      .map((row) => row.input?.displayName)
      .filter((displayName): displayName is string => displayName !== undefined)
      .map(duplicateKey);
    const rowKeyCounts = new Map<string, number>();

    for (const key of allValidKeys) {
      rowKeyCounts.set(key, (rowKeyCounts.get(key) ?? 0) + 1);
    }

    const matchesByKey = await householdMatchIds(tx);

    return selectedRows.map((row) => {
      if (row.input === null) {
        stalePreview();
      }

      // Preview writes both arrays in header order. Reordering pairs is harmless,
      // but swapping slugs between the same UUIDs changes the approved selection.
      for (const [index, eventId] of row.input.eventIds.entries()) {
        const event = eventsById.get(eventId);
        if (
          !event?.isActive ||
          event.slug !== row.eventSlugs[index] ||
          (row.eventSnapshots &&
            row.eventSnapshots[index] !== eventReviewSnapshot(event))
        ) {
          stalePreview();
        }
      }

      const key = duplicateKey(row.input.displayName);
      const currentMatchIds = matchesByKey.get(key) ?? [];
      // Acknowledging a warning approves these exact invitations, not just the name.
      if (currentMatchIds.join(",") !== row.duplicateMatchIds?.join(",")) {
        stalePreview();
      }
      const hasDuplicateWarning = row.warnings.some(
        (warning) => warning.code === "POSSIBLE_DUPLICATE",
      );
      const hasCurrentDuplicate =
        currentMatchIds.length > 0 || (rowKeyCounts.get(key) ?? 0) > 1;

      if (
        hasCurrentDuplicate &&
        (!hasDuplicateWarning || !acknowledgedRows.has(row.rowNumber))
      ) {
        stalePreview();
      }

      let rsvp: (ImportRsvpAnswer & { eventIds: string[] }) | undefined;
      if (row.rsvp) {
        // Hadir covers the sessions that needed an RSVP at preview; a changed setting needs a new preview.
        const eventIds = row.input.eventIds.filter(
          (id) => eventsById.get(id)?.rsvpRequired,
        );
        const { eventSlugs, ...answer } = row.rsvp;
        if (
          eventIds.map((id) => eventsById.get(id)!.slug).join(",") !==
            eventSlugs.join(",") ||
          (answer.partnerAttending && !row.input.allowPlusOne) ||
          answer.childrenAttending > childLimit(row.input.maxAdditionalChildren)
        ) {
          stalePreview();
        }
        rsvp = { ...answer, eventIds };
      }

      try {
        return {
          input: normalizeAdminCreateInvitationInput({
            ...row.input,
            rsvpDeadlineAt: row.input.rsvpDeadlineAt,
          }),
          rowNumber: row.rowNumber,
          ...(rsvp ? { rsvp } : {}),
        };
      } catch {
        stalePreview();
      }
    });
  }

  private async recordImportRsvp(
    tx: Prisma.TransactionClient,
    invitationId: string,
    adminUserId: string,
    rsvp: ImportRsvpAnswer & { eventIds: string[] },
  ): Promise<void> {
    const accepted = rsvp.status === "ACCEPTED";
    const invitee = await tx.invitee.findFirstOrThrow({
      orderBy: { displayOrder: "asc" },
      select: { id: true },
      where: { invitationId },
    });
    const total = 1 + Number(rsvp.partnerAttending) + rsvp.childrenAttending;
    try {
      await this.publicRsvpService.submitImportInTransaction(tx, {
        attendees: accepted
          ? [
              {
                inviteeId: invitee.id,
                quantity: 1,
                type: "NAMED_INVITEE",
              },
              ...(rsvp.partnerAttending
                ? [{ quantity: 1, type: "PLUS_ONE" as const }]
                : []),
              ...(rsvp.childrenAttending > 0
                ? [
                    {
                      quantity: rsvp.childrenAttending,
                      type: "ADDITIONAL_CHILD" as const,
                    },
                  ]
                : []),
            ]
          : [],
        eventSelections: accepted
          ? rsvp.eventIds.map((eventId) => ({
              attending: true,
              eventId,
              expectedAttendeeCount: total,
            }))
          : [],
        guestSelfServiceDisabled: rsvp.guestSelfServiceDisabled,
        invitationId,
        overrideReason: "Diisi dari impor Excel",
        status: rsvp.status,
        submittedByAdminUserId: adminUserId,
      });
    } catch (error) {
      // The preview promised an answer the lifecycle now refuses, so it no longer matches.
      if (isPublicRsvpDomainError(error)) stalePreview();
      throw error;
    }
  }

  private mapBatchReceipt(batch: {
    createdInvitationCount: number;
    createdInviteeCount: number;
    id: string;
    status: GuestImportStatus;
    warningCount: number;
  }): BatchReceipt {
    return {
      createdInvitationCount: batch.createdInvitationCount,
      createdInviteeCount: batch.createdInviteeCount,
      id: batch.id,
      status: batch.status,
      warningCount: batch.warningCount,
    };
  }

  private parseRow(
    rawRow: RawRow,
    headerPlan: HeaderPlan,
    eventsBySlug: ReadonlyMap<
      string,
      { id: string; isActive: boolean; slug: string }
    >,
  ): InternalRow {
    const row: InternalRow = {
      errors: [...(rawRow.errors ?? [])],
      parsed: undefined,
      rowNumber: rawRow.rowNumber,
      status: "VALID",
      warnings: [...(rawRow.warnings ?? [])],
    };
    const cells = rawRow.cells;
    const displayName = parseText(row, cells, 0, "displayName", true);
    const greetingName = parseText(row, cells, 1, "greetingName", false);
    const allowPlusOne = parseBoolean(
      row,
      cells[2],
      "allowPlusOne",
      "allowPlusOne",
      false,
    );
    const maxAdditionalChildren = parseInteger(row, cells[3]);
    const rsvpDeadline = parseJakartaDeadline(row, cells[4]);
    const notes = parseText(row, cells, 5, "notes", false);
    const invitees = rawRow.invitees ?? parseInvitees(row, cells[6]);
    const eventIds: string[] = [];
    const selectedEventSlugs: string[] = [];

    for (const [index, slug] of headerPlan.eventSlugs.entries()) {
      const column = `event:${slug}`;
      const selected = parseBoolean(
        row,
        cells[BASE_HEADERS.length + index],
        column,
        "eventIds",
        true,
      );
      const event = eventsBySlug.get(slug);

      if (event === undefined) {
        row.errors.push(
          issue(
            row.rowNumber,
            column,
            "eventIds",
            "UNKNOWN_EVENT",
            "Unknown event slug.",
          ),
        );
        continue;
      }

      if (selected === true && !event.isActive) {
        row.errors.push(
          issue(
            row.rowNumber,
            column,
            "eventIds",
            "INACTIVE_EVENT",
            "Inactive event selected.",
          ),
        );
      }

      if (selected === true) {
        eventIds.push(event.id);
        selectedEventSlugs.push(slug);
      }
    }

    if (
      !isSupportedInvitationSessionCount(eventIds.length) &&
      !row.errors.some((error) => error.field === "eventIds")
    ) {
      row.errors.push(
        issue(
          row.rowNumber,
          null,
          "eventIds",
          "INVALID_VALUE",
          `Set 1 or ${MAX_INVITATION_SESSIONS} active event columns to true. Set the rest to false or leave them blank.`,
        ),
      );
    }

    if (
      displayName !== null &&
      allowPlusOne !== null &&
      maxAdditionalChildren !== null &&
      row.errors.length === 0
    ) {
      try {
        row.normalized = {
          eventSlugs: selectedEventSlugs,
          input: normalizeAdminCreateInvitationInput({
            allowPlusOne,
            displayName,
            eventIds,
            greetingName,
            invitees,
            maxAdditionalChildren,
            notes,
            recipientPhone: rawRow.recipientPhone ?? null,
            rsvpDeadlineAt: rsvpDeadline.at?.toISOString() ?? null,
            inviter: rawRow.inviter ?? null,
            side: rawRow.side ?? null,
          }),
        };
        row.parsed = {
          allowPlusOne: row.normalized.input.allowPlusOne,
          displayName: row.normalized.input.displayName,
          eligibleEventSlugs: [...row.normalized.eventSlugs],
          greetingName: row.normalized.input.greetingName,
          invitees: row.normalized.input.invitees.map((invitee) => ({
            fullName: invitee.fullName,
            label: invitee.label,
          })),
          maxAdditionalChildren: row.normalized.input.maxAdditionalChildren,
          rsvpDeadlineAt:
            row.normalized.input.rsvpDeadlineAt?.toISOString() ?? null,
          rsvpDeadlineLocal: rsvpDeadline.local,
          ...(rawRow.inviter ? { inviter: rawRow.inviter } : {}),
          ...(rawRow.side ? { side: rawRow.side } : {}),
          ...(rawRow.recipientPhone
            ? { recipientPhone: rawRow.recipientPhone }
            : {}),
        };
      } catch {
        row.errors.push(
          issue(
            row.rowNumber,
            null,
            null,
            "INVALID_VALUE",
            "Row failed invitation business validation.",
          ),
        );
      }
    }

    row.status =
      row.errors.length > 0
        ? "ERROR"
        : row.warnings.length > 0
          ? "VALID_WITH_WARNINGS"
          : "VALID";

    return row;
  }

  private async addDuplicateWarnings(rows: InternalRow[]): Promise<void> {
    const keys = rows
      .map((row) => row.normalized?.input.displayName)
      .filter((name): name is string => name !== undefined)
      .map(duplicateKey);
    const matchesByKey = await householdMatchIds(this.prisma);
    const rowKeyCounts = new Map<string, number>();

    for (const key of keys) {
      rowKeyCounts.set(key, (rowKeyCounts.get(key) ?? 0) + 1);
    }

    for (const row of rows) {
      const displayName = row.normalized?.input.displayName;

      if (displayName === undefined || row.errors.length > 0) {
        continue;
      }

      const key = duplicateKey(displayName);
      row.duplicateMatchIds = matchesByKey.get(key) ?? [];

      if (
        row.duplicateMatchIds.length > 0 ||
        (rowKeyCounts.get(key) ?? 0) > 1
      ) {
        row.warnings.push(
          issue(
            row.rowNumber,
            "displayName",
            "displayName",
            "POSSIBLE_DUPLICATE",
            "Possible duplicate household by normalized display name.",
          ),
        );
      }

      row.status = row.warnings.length > 0 ? "VALID_WITH_WARNINGS" : "VALID";
    }
  }
}
