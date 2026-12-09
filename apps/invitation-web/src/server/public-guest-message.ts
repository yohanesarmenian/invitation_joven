import "server-only";
import { createInvitationApiClient } from "../../../../packages/api-client/src/index";
import {
  getInvitationApiBaseUrl,
  guestAddressHeaders,
  type RetrievePublicInvitationOptions,
} from "./public-invitation";
import {
  buildWishRequest,
  matchesSavedWish,
  validateWish,
  type OwnWish,
  type WishCard,
  type WishNameMode,
  type WishRead,
  type WishRequest,
  type Wishes,
  type WishWrite,
} from "../messages/state";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nameMode(value: unknown): value is WishNameMode {
  return value === "INVITATION" || value === "CUSTOM" || value === "ANONYMOUS";
}
function card(value: unknown): WishCard | null {
  if (
    !record(value) ||
    typeof value.message !== "string" ||
    !value.message.trim() ||
    !(typeof value.authorName === "string" || value.authorName === null)
  )
    return null;
  return { message: value.message, authorName: value.authorName };
}
function parseWishes(value: unknown): Wishes | null {
  if (
    !record(value) ||
    !Array.isArray(value.cards) ||
    typeof value.multipleLegacy !== "boolean"
  )
    return null;
  const cards: WishCard[] = [];
  for (const entry of value.cards) {
    const safe = card(entry);
    if (!safe) return null;
    cards.push(safe);
  }
  let own: OwnWish | null = null;
  if (value.own !== null) {
    const entry = value.own;
    const safe = card(entry);
    if (
      !record(entry) ||
      !safe ||
      typeof entry.revision !== "number" ||
      !Number.isSafeInteger(entry.revision) ||
      entry.revision < 1 ||
      typeof entry.published !== "boolean" ||
      !(entry.nameMode === null || nameMode(entry.nameMode)) ||
      (entry.nameMode === "ANONYMOUS" && entry.authorName !== null)
    )
      return null;
    own = {
      ...safe,
      revision: entry.revision,
      published: entry.published,
      nameMode: entry.nameMode,
    };
  }
  return { own, multipleLegacy: value.multipleLegacy, cards };
}
function parseRequest(value: unknown): WishRequest | null {
  if (
    !record(value) ||
    typeof value.message !== "string" ||
    !nameMode(value.nameMode) ||
    typeof value.expectedRevision !== "number" ||
    !Number.isSafeInteger(value.expectedRevision) ||
    value.expectedRevision < 0 ||
    typeof value.submissionId !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(
      value.submissionId,
    ) ||
    (value.nameMode === "CUSTOM"
      ? typeof value.authorName !== "string"
      : value.authorName !== undefined)
  )
    return null;
  const draft = {
    message: value.message,
    nameMode: value.nameMode,
    authorName: typeof value.authorName === "string" ? value.authorName : "",
  };
  return validateWish(draft)
    ? null
    : buildWishRequest(draft, value.expectedRevision, value.submissionId);
}

async function request(
  publicCredential: string,
  options: RetrievePublicInvitationOptions,
  body?: WishRequest,
) {
  const client = createInvitationApiClient({
    baseUrl: getInvitationApiBaseUrl(options.env),
    fetch: options.fetch,
  });
  const path = "/api/public/invitations/{publicCredential}/wishes";
  const init = {
    params: { path: { publicCredential } },
    headers: await guestAddressHeaders(),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  } as const;
  return body ? client.PUT(path, { ...init, body }) : client.GET(path, init);
}
export async function retrievePublicWishes(
  credential: string,
  options: RetrievePublicInvitationOptions = {},
): Promise<WishRead> {
  try {
    const result = await request(credential, options);
    const data =
      result.response.status === 200 ? parseWishes(result.data) : null;
    if (data) return { status: "success", data };
  } catch {
    /* The rest of the invitation remains usable. */
  }
  return { status: "unavailable" };
}
export async function savePublicWish(
  credential: string,
  input: unknown,
  options: RetrievePublicInvitationOptions = {},
): Promise<WishWrite> {
  const body = parseRequest(input);
  if (!body) return { status: "invalid" };
  try {
    const { response, data: raw } = await request(credential, options, body);
    if (response.status === 409) return { status: "conflict" };
    if (response.status === 400 || response.status === 422)
      return { status: "invalid" };
    if (response.status === 404) return { status: "unavailable" };
    // The API throttle answers 429 before any handler runs, so nothing was saved.
    if (response.status === 429) return { status: "throttled" };
    if (response.status === 200) {
      const data = parseWishes(raw);
      if (data)
        return matchesSavedWish(body, data.own)
          ? { status: "success", data }
          : { status: "conflict", data };
    }
  } catch {
    /* A lost response may follow a committed write. */
  }
  return { status: "uncertain" };
}
