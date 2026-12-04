import { describe, expect, it } from "vitest";
import {
  editableWish,
  validateWish,
  matchesSavedWish,
  buildWishRequest,
  type OwnWish,
} from "./state";
const legacy: OwnWish = {
  revision: 1,
  message: "Private original",
  published: false,
  nameMode: null,
  authorName: null,
};
describe("wish drafts and canonical recovery", () => {
  it("uses the invitation label for new wishes but preserves legacy privacy", () => {
    expect(editableWish(null).nameMode).toBe("INVITATION");
    expect(editableWish(legacy).nameMode).toBe("ANONYMOUS");
    expect(editableWish({ ...legacy, authorName: "Contoh" })).toEqual({
      nameMode: "CUSTOM",
      authorName: "Contoh",
      message: "Private original",
    });
  });
  it("normalizes custom text and omits stale custom input in other modes", () => {
    const draft = {
      message: " Selamat! ",
      nameMode: "CUSTOM" as const,
      authorName: " Contoh ",
    };
    expect(buildWishRequest(draft, 1, "id")).toEqual({
      message: "Selamat!",
      nameMode: "CUSTOM",
      authorName: "Contoh",
      expectedRevision: 1,
      submissionId: "id",
    });
    expect(
      buildWishRequest({ ...draft, nameMode: "ANONYMOUS" }, 1, "id"),
    ).not.toHaveProperty("authorName");
  });
  it("checks trimmed Unicode code points and required custom names", () => {
    const d = editableWish(null);
    expect(validateWish({ ...d, message: "   " })).toBeTruthy();
    expect(validateWish({ ...d, message: "🍀".repeat(1000) })).toBeNull();
    expect(validateWish({ ...d, message: "🍀".repeat(1001) })).toBeTruthy();
    for (const name of ["  ", "🍀".repeat(101)])
      expect(
        validateWish({
          ...d,
          message: "OK",
          nameMode: "CUSTOM",
          authorName: name,
        }),
      ).toBeTruthy();
    expect(
      validateWish({
        ...d,
        message: "OK",
        nameMode: "CUSTOM",
        authorName: "🍀".repeat(100),
      }),
    ).toBeNull();
  });
  it("requires the exact saved edit for read recovery, including moderated edits", () => {
    const body = buildWishRequest(
      { ...editableWish(legacy), nameMode: "CUSTOM", authorName: "Contoh" },
      1,
      "id",
    );
    const next = {
      ...legacy,
      nameMode: body.nameMode,
      authorName: "Contoh",
      revision: 2,
    };
    expect(matchesSavedWish(body, next)).toBe(true);
    for (const other of [
      null,
      { ...next, revision: 3 },
      { ...next, message: "Different" },
      { ...next, authorName: "Different" },
      { ...next, nameMode: null },
    ])
      expect(matchesSavedWish(body, other)).toBe(false);
  });
});
