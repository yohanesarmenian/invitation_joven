// Path segment accepted by every public invitation route; see security/short-link.ts.
export const PUBLIC_LINK_PARAM = {
  name: "publicCredential",
  required: true,
  description:
    "Guest link segment: `<name-slug>-<ref><tag>` or legacy 43-char credential.",
  schema: {
    maxLength: 64,
    minLength: 9,
    pattern:
      "^(?:(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?[1-9][0-9]{0,8}[0-9a-z]{8}|[A-Za-z0-9_-]{43})$",
    type: "string",
  },
} as const;
