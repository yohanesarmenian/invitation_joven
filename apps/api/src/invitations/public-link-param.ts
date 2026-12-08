import {
  PUBLIC_LINK_SEGMENT_PATTERN,
  SHORT_SEGMENT_MAX_LENGTH,
} from "../security/short-link.js";

// Path segment accepted by every public invitation route.
export const PUBLIC_LINK_PARAM = {
  name: "publicCredential",
  required: true,
  description:
    "Guest link segment: `<name-slug>-<ref><tag>` or legacy 43-char credential.",
  schema: {
    maxLength: SHORT_SEGMENT_MAX_LENGTH,
    minLength: 9,
    pattern: PUBLIC_LINK_SEGMENT_PATTERN,
    type: "string",
  },
} as const;
