export const MAX_MESSAGE_TEMPLATE_LENGTH = 4000;

// Used by the detail page and the settings preview. The API fills the Excel download with its
// twin in apps/api/src/admin/message-template.ts; tests/message-template.test.ts keeps them identical.
export function fillMessageTemplate(
  template: string,
  values: { name: string; link: string },
) {
  return template.replace(/\[(nama|link undangan)\]/gi, (_, key: string) =>
    key.toLowerCase() === "nama" ? values.name : values.link,
  );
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
