import { isUuid } from "../invitations/contract";
import { isSideFilter, type InvitationSide } from "../invitations/side";

/** One page is at most what the assign endpoint takes at once. */
export const DISTRIBUTION_PAGE_SIZE = 100;
const statuses = ["PENDING", "SENT", "SKIPPED", "NEEDS_CHECK"] as const;
const phones = ["present", "missing"] as const;

export type DistributionQuery = {
  page: number;
  search?: string;
  side?: InvitationSide | "UNASSIGNED";
  /** Template id or UNASSIGNED. */
  messageTemplate?: string;
  /** Account id, UNASSIGNED or ME. */
  assignee?: string;
  status?: (typeof statuses)[number];
  phone?: (typeof phones)[number];
};
export type SearchParams = Record<string, string | string[] | undefined>;

const idOr = (value: string, ...words: string[]) =>
  words.includes(value) || isUuid(value);

/** null when the URL holds anything the page does not offer. */
export function parseDistributionQuery(
  params: SearchParams,
): DistributionQuery | null {
  const allowed = [
    "page",
    "search",
    "side",
    "messageTemplate",
    "assignee",
    "status",
    "phone",
  ];
  if (
    Object.entries(params).some(
      ([key, value]) => !allowed.includes(key) || Array.isArray(value),
    )
  )
    return null;
  const value = (key: string) => (params[key] as string | undefined) || undefined;
  const page = value("page") ?? "1";
  if (!/^\d{1,6}$/.test(page) || Number(page) < 1) return null;
  const search = value("search")?.trim() || undefined;
  if (search && [...search].length > 100) return null;
  const side = value("side");
  const messageTemplate = value("messageTemplate");
  const assignee = value("assignee");
  const status = value("status");
  const phone = value("phone");
  if (
    (side && !isSideFilter(side)) ||
    (messageTemplate && !idOr(messageTemplate, "UNASSIGNED")) ||
    (assignee && !idOr(assignee, "UNASSIGNED", "ME")) ||
    (status && !statuses.some((s) => s === status)) ||
    (phone && !phones.some((p) => p === phone))
  )
    return null;
  return {
    page: Number(page),
    search,
    side: side as DistributionQuery["side"],
    messageTemplate,
    assignee,
    status: status as DistributionQuery["status"],
    phone: phone as DistributionQuery["phone"],
  };
}

export function distributionHref(query: DistributionQuery, page = 1) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, page }))
    if (value !== undefined && !(key === "page" && value === 1))
      params.set(key, String(value));
  const search = params.toString();
  return search ? `/pengiriman?${search}` : "/pengiriman";
}
