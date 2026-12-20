import {
  distributionHref,
  parseDistributionQuery,
} from "../src/distribution/query";
import { listHref, parseInvitationQuery } from "../src/invitations/query";
import type { SearchParams } from "../src/invitations/query";
import { messageListHref, parseMessageQuery } from "../src/messages/query";
import { parseRsvpQuery, rsvpListHref } from "../src/rsvps/query";

/** The list a detail page was opened from, as that list's own canonical URL. */
export type ListReturn = { section: string; href: string };

/** Parses with the list's own parser and rebuilds its href, so only values that list accepts survive. */
const rebuild =
  <Q extends { page: number }>(
    parse: (params: SearchParams) => Q | null,
    href: (query: Q, page: number) => string,
  ) =>
  (params: SearchParams) => {
    const query = parse(params);
    return query && href(query, query.page);
  };

/** Each list, the detail pages its rows open, and its own parser and href builder. */
const lists: Record<
  string,
  { detail: string; href: (params: SearchParams) => string | null }
> = {
  "/invitations": {
    detail: "/invitations/",
    href: rebuild(parseInvitationQuery, listHref),
  },
  "/rsvps": { detail: "/rsvps/", href: rebuild(parseRsvpQuery, rsvpListHref) },
  "/messages": {
    detail: "/invitations/",
    href: rebuild(parseMessageQuery, messageListHref),
  },
  "/pengiriman": {
    detail: "/invitations/",
    href: rebuild(parseDistributionQuery, distributionHref),
  },
};

/**
 * Reads `?back=` on a detail page; anything that is not one of the lists above, for this detail, is dropped.
 * Takes the server value or the browser's `getAll("back")`, so a repeated `back` is dropped on both sides.
 */
export function readListReturn(
  pathname: string,
  back: string | readonly string[] | null | undefined,
): ListReturn | null {
  const value =
    typeof back === "string" ? back : back?.length === 1 ? back[0] : null;
  // A path-absolute value with no backslash or control character never reaches the URL authority, so parsing cannot throw.
  if (
    !value?.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\x00-\x1f\x7f]/.test(value)
  )
    return null;
  const url = new URL(value, "http://admin.invalid");
  if (url.origin !== "http://admin.invalid" || url.hash) return null;
  const list = lists[url.pathname];
  if (!list || !pathname.startsWith(list.detail)) return null;
  const params: SearchParams = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    params[key] = values.length > 1 ? values : values[0];
  }
  const href = list.href(params);
  return href ? { section: url.pathname, href } : null;
}

/** Adds the return target to a detail-area link; `back` must come from a list href builder or readListReturn. */
export function withListReturn(href: string, back: string | null | undefined) {
  if (!back) return href;
  const [path, hash] = href.split("#");
  const join = path!.includes("?") ? "&" : "?";
  return `${path}${join}back=${encodeURIComponent(back)}${hash ? `#${hash}` : ""}`;
}

/** Browser-only, at event time: keeps the current page's return target on a detail redirect. */
export function keepListReturn(href: string) {
  const back = new URLSearchParams(window.location.search).getAll("back");
  return withListReturn(
    href,
    readListReturn(window.location.pathname, back)?.href,
  );
}

/** Server pages: the validated return target from their search params. */
export function listReturnHref(
  pathname: string,
  search: Record<string, string | string[] | undefined>,
) {
  return readListReturn(pathname, search.back)?.href;
}
