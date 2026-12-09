// Guest link path segment: `<name-slug>-<ref><tag>` or a legacy 43-char credential.
// The API cannot import workspace sources, so apps/api/src/security/short-link.ts
// keeps its own copy; apps/invitation-web/src/server/public-invitation.spec.ts
// checks this file against the pattern and max length the API publishes in apps/api/openapi.json.
export const SHORT_LINK_SEGMENT =
  "(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?[1-9][0-9]{0,8}[0-9a-z]{8}";
export const LEGACY_LINK_SEGMENT = "[A-Za-z0-9_-]{43}";
export const PUBLIC_LINK_SEGMENT_PATTERN = `^(?:${SHORT_LINK_SEGMENT}|${LEGACY_LINK_SEGMENT})$`;
export const PUBLIC_LINK_SEGMENT_MAX_LENGTH = 64;
const PUBLIC_LINK_SEGMENT = new RegExp(PUBLIC_LINK_SEGMENT_PATTERN);

export function isPublicLinkSegment(segment: string): boolean {
  return (
    segment.length <= PUBLIC_LINK_SEGMENT_MAX_LENGTH &&
    PUBLIC_LINK_SEGMENT.test(segment)
  );
}
