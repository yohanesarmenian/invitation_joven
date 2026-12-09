// The API cannot import workspace sources; admin-web keeps the twin in
// src/invitations/message-template.ts and tests/message-template.test.ts proves both agree.
export function fillMessageTemplate(
  template: string,
  values: { name: string; link: string },
) {
  return template.replace(/\[(nama|link undangan)\]/gi, (_, key: string) =>
    key.toLowerCase() === "nama" ? values.name : values.link,
  );
}
