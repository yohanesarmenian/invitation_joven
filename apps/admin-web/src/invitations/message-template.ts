import type { InvitationSide } from "./side";

export const MAX_MESSAGE_TEMPLATE_LENGTH = 4000;

// The single substitution used by the detail page, the settings preview and the CSV download.
export function fillMessageTemplate(
  template: string,
  values: { name: string; link: string },
) {
  return template.replace(/\[(nama|link undangan)\]/gi, (_, key: string) =>
    key.toLowerCase() === "nama" ? values.name : values.link,
  );
}

const csvSides: Record<InvitationSide, string> = {
  GROOM: "pria",
  BRIDE: "wanita",
  SHARED: "bersama",
};

function csvCell(value: string) {
  // A leading formula character would make Excel or Sheets evaluate the cell.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function invitationMessagesCsv(
  template: string,
  invitations: {
    name: string;
    side: InvitationSide | null;
    publicUrl: string;
  }[],
) {
  const rows = [
    ["Nama", "Sisi", "Link undangan", "Pesan"],
    ...invitations.map(({ name, side, publicUrl }) => [
      name,
      side ? csvSides[side] : "",
      publicUrl,
      fillMessageTemplate(template, { name, link: publicUrl }),
    ]),
  ];
  // The BOM makes Excel read UTF-8, so emoji and Indonesian text survive.
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function isMessageTemplate(
  value: unknown,
): value is { template: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "template" in value &&
    typeof value.template === "string" &&
    value.template.trim() !== "" &&
    value.template.length <= MAX_MESSAGE_TEMPLATE_LENGTH
  );
}
