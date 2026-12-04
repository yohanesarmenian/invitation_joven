// Synthetic state shared by browser tabs. Each credential owns at most one editable wish.
import type { OwnWish, WishCard, WishRequest } from "../src/messages/state";
export type WishWrite = WishRequest;
export type WishesFixture = {
  own?: OwnWish | null;
  multipleLegacy?: boolean;
  cards?: WishCard[];
  failure?: { status: number; code: string; method: "GET" | "PUT" };
  loseResponse?: boolean;
  malformed?: boolean;
};
export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createWishesFixture() {
  const own = new Map<string, OwnWish>();
  const legacy = new Set<string>();
  const receipts = new Map<string, WishWrite>();
  const requests: WishWrite[] = [];
  let cards: WishCard[] = [];
  let commits = 0;
  let controls: WishesFixture = {};

  function view(credential: string) {
    const visible = [...own.values()]
      .reverse()
      .filter((wish) => wish.published && wish.nameMode !== null);
    return {
      own: own.get(credential) ?? null,
      multipleLegacy: legacy.has(credential),
      cards: [
        ...visible.map(({ authorName, message }) => ({ authorName, message })),
        ...cards,
      ],
    };
  }
  function error(status: number, code: string) {
    return {
      status,
      body: {
        error: { code, message: "Synthetic wish response", details: null },
      },
    };
  }
  return {
    configure(credential: string, options: WishesFixture) {
      controls = options;
      if (options.own !== undefined) {
        if (options.own) own.set(credential, options.own);
        else own.delete(credential);
      }
      if (options.multipleLegacy !== undefined) {
        if (options.multipleLegacy) legacy.add(credential);
        else legacy.delete(credential);
      }
      if (options.cards) cards = options.cards;
    },
    state() {
      return { requests, commits };
    },
    read(credential: string) {
      return controls.failure?.method === "GET"
        ? error(controls.failure.status, controls.failure.code)
        : { status: 200, body: view(credential) };
    },
    write(credential: string, body: WishWrite, invitationName: string) {
      requests.push(body);
      if (controls.failure?.method === "PUT")
        return error(controls.failure.status, controls.failure.code);
      if (
        !uuidPattern.test(body.submissionId) ||
        !Number.isSafeInteger(body.expectedRevision) ||
        body.expectedRevision < 0 ||
        typeof body.message !== "string" ||
        !body.message.trim() ||
        [...body.message.trim()].length > 1000 ||
        !["CUSTOM", "INVITATION", "ANONYMOUS"].includes(body.nameMode) ||
        (body.nameMode === "CUSTOM"
          ? typeof body.authorName !== "string" ||
            !body.authorName.trim() ||
            [...body.authorName.trim()].length > 100
          : body.authorName !== undefined)
      ) {
        return error(400, "VALIDATION_ERROR");
      }
      const key = credential + ":" + body.submissionId;
      const prior = receipts.get(key);
      if (prior) {
        if (
          prior.message !== body.message ||
          prior.authorName !== body.authorName ||
          prior.nameMode !== body.nameMode ||
          prior.expectedRevision !== body.expectedRevision
        ) {
          return error(409, "WISH_SUBMISSION_CONFLICT");
        }
      } else {
        const current = own.get(credential);
        if (legacy.has(credential)) return error(409, "MULTIPLE_LEGACY_WISHES");
        if (body.expectedRevision !== (current?.revision ?? 0))
          return error(409, "WISH_REVISION_CONFLICT");
        const authorName =
          body.nameMode === "CUSTOM"
            ? body.authorName!.trim()
            : body.nameMode === "INVITATION"
              ? invitationName
              : null;
        own.set(credential, {
          authorName,
          message: body.message.trim(),
          nameMode: body.nameMode,
          revision: body.expectedRevision + 1,
          published: !current || current.nameMode === null || current.published,
        });
        receipts.set(key, body);
        commits++;
      }
      return {
        status: 200,
        body: controls.malformed ? { cards: "invalid" } : view(credential),
        drop: controls.loseResponse,
      };
    },
  };
}
