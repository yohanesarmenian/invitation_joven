import type { Request } from "@playwright/test";
import { preview } from "../../tests/import-fixtures";
import { mockTemplateIds } from "../mock-message-templates";

/** The validate request's option fields, as the API would read them. */
export async function optionFields(request: Request) {
  const form = await new Response(
    new Uint8Array(request.postDataBuffer() ?? Buffer.alloc(0)),
    { headers: { "Content-Type": request.headers()["content-type"]! } },
  ).formData();
  return Object.fromEntries(
    [...form.entries()].filter(([key]) => key !== "file"),
  ) as Record<string, string>;
}
type Side = "GROOM" | "BRIDE" | "SHARED";
const named: Record<string, { name: string; side: Side | null }> = {
  [mockTemplateIds.family]: { name: "Keluarga Pria", side: "GROOM" },
  [mockTemplateIds.friends]: { name: "Teman Kantor", side: null },
};
/**
 * A small stand-in for the API's template resolution: file cell, then mapping, then import
 * default, then side default (Pria → Keluarga Pria). Unknown names stay errors until mapped.
 */
export function templatePreview(fields: Record<string, string>) {
  const mappings = JSON.parse(fields.messageTemplateMappings ?? "{}") as Record<
    string,
    string | null
  >;
  const fits = (id: string, side: Side | null) =>
    !named[id]?.side || !side || named[id]!.side === side;
  const ref = (id: string) => ({ id, name: named[id]?.name ?? "Kerabat Baru" });
  const sheet: {
    rowNumber: number;
    name: string;
    side: Side | null;
    cell: string | null;
  }[] = [
    {
      rowNumber: 2,
      name: "Keluarga Cedar",
      side: "GROOM",
      cell: "Keluarga Pria",
    },
    {
      rowNumber: 5,
      name: "Keluarga Maple",
      side: "GROOM",
      cell: "Keluarga Pria Lama",
    },
    { rowNumber: 8, name: "Keluarga Birch", side: null, cell: null },
    { rowNumber: 11, name: "Keluarga Oak", side: null, cell: "Kerabat Baru" },
  ];
  type Group = {
    rawName: string;
    reason: "RENAMED" | "NOT_FOUND" | "INCOMPATIBLE";
    rowNumbers: number[];
    suggestion?: { id: string; name: string };
  };
  const unresolved = (
    [
      {
        rawName: "Keluarga Pria Lama",
        reason: "RENAMED",
        rowNumbers: [5],
        suggestion: ref(mockTemplateIds.family),
      },
      { rawName: "Kerabat Baru", reason: "NOT_FOUND", rowNumbers: [11] },
    ] satisfies Group[] as Group[]
  ).filter((group) => !(group.rawName in mappings));
  const sideOf = (line: (typeof sheet)[number]) =>
    line.side ?? (fields.defaultSide as Side | undefined) ?? null;
  // A mapping to a template of the other side fails again, as in the API.
  for (const line of sheet) {
    const id = line.cell ? mappings[line.cell] : undefined;
    if (id && !fits(id, sideOf(line)))
      unresolved.push({
        rawName: line.cell!,
        reason: "INCOMPATIBLE",
        rowNumbers: [line.rowNumber],
      });
  }
  const rows = sheet.map((line) => {
    const side = sideOf(line);
    const open = unresolved.find((g) => g.rowNumbers.includes(line.rowNumber));
    const mapped = line.cell && line.cell in mappings;
    const fallback =
      fields.defaultMessageTemplateId &&
      fits(fields.defaultMessageTemplateId, side)
        ? ([fields.defaultMessageTemplateId, "IMPORT_DEFAULT"] as const)
        : side === "GROOM"
          ? ([mockTemplateIds.family, "SIDE_DEFAULT"] as const)
          : ([null, null] as const);
    const [id, source] = mapped
      ? ([mappings[line.cell!] ?? null, "MAPPING"] as const)
      : line.cell === "Keluarga Pria"
        ? ([mockTemplateIds.family, "ROW"] as const)
        : fallback;
    const parsed = {
      ...preview.rows[0]!.parsed!,
      displayName: line.name,
      greetingName: null,
      maxAdditionalChildren: 0,
      invitees: [
        { fullName: line.name, category: "ADULT" as const, label: null },
      ],
      eligibleEventSlugs: ["ceremony"],
      eligibleEventNames: ["Ceremony"],
      ...(side && { side }),
      messageTemplate: id ? ref(id) : null,
      messageTemplateSource: source,
    };
    return open
      ? {
          rowNumber: line.rowNumber,
          status: "ERROR" as const,
          errors: [
            {
              rowNumber: line.rowNumber,
              column: "Templat Pesan",
              field: "messageTemplate",
              code: "UNRESOLVED_MESSAGE_TEMPLATE" as const,
              message: `Template "${open.rawName}" belum dikenali.`,
            },
          ],
          warnings: [],
          parsed,
        }
      : {
          rowNumber: line.rowNumber,
          status: "VALID" as const,
          errors: [],
          warnings: [],
          parsed,
        };
  });
  const errorRows = rows.filter((row) => row.status === "ERROR").length;
  return {
    ...preview,
    templateVersion: 3 as const,
    summary: {
      totalRows: rows.length,
      validRows: rows.length - errorRows,
      warningRows: 0,
      errorRows,
    },
    rows,
    unresolvedMessageTemplates: unresolved,
  };
}
