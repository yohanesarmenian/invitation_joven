import type { ApiComponents } from "../../../../packages/api-client/src/index";
type Schemas = ApiComponents["schemas"];
export type Wishes = Schemas["PublicWishesDto"];
export type WishCard = Schemas["WishCardDto"];
export type OwnWish = Schemas["OwnWishDto"];
export type WishRequest = Schemas["SavePublicWishDto"];
export type WishNameMode = WishRequest["nameMode"];
export type WishRead =
  { status: "success"; data: Wishes } | { status: "unavailable" };
export type WishWrite =
  | WishRead
  | { status: "conflict"; data?: Wishes }
  | { status: "invalid" | "uncertain" | "throttled" };
export type WishDraft = {
  message: string;
  nameMode: WishNameMode;
  authorName: string;
};

export function editableWish(own: OwnWish | null): WishDraft {
  return {
    message: own?.message ?? "",
    nameMode: own
      ? (own.nameMode ?? (own.authorName ? "CUSTOM" : "ANONYMOUS"))
      : "INVITATION",
    authorName:
      own && (own.nameMode === "CUSTOM" || own.nameMode === null)
        ? (own.authorName ?? "")
        : "",
  };
}
export function validateWish(draft: WishDraft) {
  const message = draft.message.trim();
  if (!message) return "Tulis ucapan Anda terlebih dahulu.";
  if ([...message].length > 1000) return "Ucapan maksimal 1.000 karakter.";
  if (draft.nameMode === "CUSTOM") {
    if (!draft.authorName.trim()) return "Isi nama yang akan ditampilkan.";
    if ([...draft.authorName.trim()].length > 100)
      return "Nama maksimal 100 karakter.";
  }
  return null;
}
export function buildWishRequest(
  draft: WishDraft,
  expectedRevision: number,
  submissionId: string,
): WishRequest {
  return {
    message: draft.message.trim(),
    nameMode: draft.nameMode,
    ...(draft.nameMode === "CUSTOM"
      ? { authorName: draft.authorName.trim() }
      : {}),
    expectedRevision,
    submissionId,
  };
}
// Recover only when the canonical publication matches this exact edit and revision.
export function matchesSavedWish(request: WishRequest, own: OwnWish | null) {
  return (
    own !== null &&
    own.revision === request.expectedRevision + 1 &&
    own.message === request.message &&
    own.nameMode === request.nameMode &&
    (request.nameMode !== "CUSTOM" || own.authorName === request.authorName)
  );
}
