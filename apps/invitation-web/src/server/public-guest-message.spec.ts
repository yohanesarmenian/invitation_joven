import { describe, expect, it, vi } from "vitest";
import { retrievePublicWishes, savePublicWish } from "./public-guest-message";

const env = { INVITATION_API_BASE_URL: "https://api.example.test" };
const credential = "synthetic-household";
const own = {
  message: "Selamat!",
  authorName: null,
  nameMode: "ANONYMOUS",
  revision: 2,
  published: false,
};
const data = {
  own,
  multipleLegacy: false,
  cards: [{ authorName: "Contoh", message: "Selamat!" }],
};
const body = {
  message: own.message,
  nameMode: "ANONYMOUS",
  expectedRevision: 1,
  submissionId: "11111111-1111-4111-8111-111111111111",
};
describe("server-scoped wishes", () => {
  it("reads canonical wishes uncached and allowlists each serialized object", async () => {
    const fetch = vi.fn(async (req: Request) => {
      expect(req.method).toBe("GET");
      expect(req.cache).toBe("no-store");
      expect(req.url).toBe(
        "https://api.example.test/api/public/invitations/synthetic-household/wishes",
      );
      return Response.json({
        ...data,
        secret: "private",
        own: { ...own, invitationId: "private" },
        cards: [{ ...data.cards[0], id: "private" }],
      });
    });
    expect(await retrievePublicWishes(credential, { env, fetch })).toEqual({
      status: "success",
      data,
    });
  });
  it("returns the superseding canonical edit as an explicit conflict on HTTP 200 replay", async () => {
    const newest = { ...data, own: { ...own, message: "Newer", revision: 5 } };
    const fetch = vi.fn(async (req: Request) => {
      expect(req.method).toBe("PUT");
      expect(req.cache).toBe("no-store");
      expect(req.url).toContain("/synthetic-household/wishes");
      expect(await req.json()).toEqual(body);
      return Response.json(newest);
    });
    expect(
      await savePublicWish(
        credential,
        { ...body, publicCredential: "another-household" },
        { env, fetch },
      ),
    ).toEqual({ status: "conflict", data: newest });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("confirms the exact saved edit when moderation hides it", async () => {
    const fetch = async () => Response.json(data);
    expect(await savePublicWish(credential, body, { env, fetch })).toEqual({
      status: "success",
      data,
    });
  });
  it.each([
    {},
    null,
    { ...data, own: { ...own, revision: 0 } },
    { ...data, own: { ...own, nameMode: "other" } },
    { ...data, cards: [{}] },
    { ...data, multipleLegacy: null },
  ])("fails closed on an invalid public shape", async (raw) => {
    const fetch = async () => Response.json(raw);
    expect(await retrievePublicWishes(credential, { env, fetch })).toEqual({
      status: "unavailable",
    });
    expect(await savePublicWish(credential, body, { env, fetch })).toEqual({
      status: "uncertain",
    });
  });
  it.each([
    [409, "conflict"],
    [400, "invalid"],
    [404, "unavailable"],
    // The API answers 429 before the handler runs, so nothing was saved.
    [429, "throttled"],
    [500, "uncertain"],
  ])("maps HTTP %i to a bounded write outcome", async (status, kind) => {
    const fetch = vi.fn(async () =>
      Response.json(
        { error: { message: "private" } },
        { status: Number(status) },
      ),
    );
    expect(await savePublicWish(credential, body, { env, fetch })).toEqual({
      status: kind,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("distinguishes a failed read from an uncertain write without retrying", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("private");
    });
    expect(await retrievePublicWishes(credential, { env, fetch })).toEqual({
      status: "unavailable",
    });
    expect(await savePublicWish(credential, body, { env, fetch })).toEqual({
      status: "uncertain",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each([
    null,
    { ...body, message: " " },
    { ...body, authorName: "private" },
    { ...body, nameMode: "CUSTOM" },
    { ...body, expectedRevision: -1 },
    { ...body, submissionId: "malformed" },
  ])("validates action input before sending", async (input) => {
    const fetch = vi.fn();
    expect(await savePublicWish(credential, input, { env, fetch })).toEqual({
      status: "invalid",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
