import { afterEach, describe, expect, it, vi } from "vitest";
import { retrievePublicRsvp, submitPublicRsvp } from "./public-rsvp";
import {
  acceptedRsvp,
  activePass,
} from "../../components/invitation/public-rsvp.fixtures";
import type { SubmitPublicRsvpRequest } from "../../../../packages/api-client/src/index";

const credential = "test-credential-not-a-secret";
const env = { INVITATION_API_BASE_URL: "https://api.example.test" };
const request: SubmitPublicRsvpRequest = {
  expectedVersion: null,
  status: "DECLINED",
  eventSelections: [],
  attendees: [],
  dietaryNotes: null,
};

describe("generated public RSVP networking", () => {
  it("sends a versioned dietary-only PATCH and keeps the canonical party", async () => {
    const body = { expectedVersion: 7, dietaryNotes: "Updated notes" };
    const rsvp = {
      ...acceptedRsvp,
      dietaryNotes: body.dietaryNotes,
      version: 8,
    };
    const fetch = vi.fn(async (input: Request) => {
      expect(input.method).toBe("PATCH");
      expect(input.cache).toBe("no-store");
      expect(await input.json()).toEqual(body);
      return Response.json({ rsvp, checkinPass: activePass });
    });
    expect(await submitPublicRsvp(credential, body, { env, fetch })).toEqual({
      status: "success",
      data: { rsvp, checkinPass: null },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each(["GET", "PUT"])(
    "strips legacy credentials from %s",
    async (method) => {
      const data = {
        canEdit: true,
        editBlockedReason: null,
        rsvp: acceptedRsvp,
        checkinPass: activePass,
      };
      const options = { env, fetch: async () => Response.json(data) };
      const result =
        method === "GET"
          ? await retrievePublicRsvp(credential, options)
          : await submitPublicRsvp(credential, request, options);
      expect(result.status).toBe("success");
      if (result.status === "success") {
        expect(result.data.checkinPass).toBeNull();
        expect(result.data.rsvp?.version).toBe(acceptedRsvp.version);
      }
    },
  );
  it("loads detailed state using the generated GET with no caching", async () => {
    const fetch = vi.fn(async (input: Request) => {
      expect(input.url).toBe(
        `https://api.example.test/api/public/invitations/${credential}/rsvp`,
      );
      expect(input.method).toBe("GET");
      expect(input.cache).toBe("no-store");
      return Response.json({
        canEdit: true,
        editBlockedReason: null,
        rsvp: null,
        checkinPass: null,
      });
    });
    expect(await retrievePublicRsvp(credential, { env, fetch })).toEqual({
      status: "success",
      data: {
        canEdit: true,
        editBlockedReason: null,
        rsvp: null,
        checkinPass: null,
      },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([null, 7])(
    "sends exact generated PUT payload with version %s",
    async (expectedVersion) => {
      const body = { ...request, expectedVersion };
      const data = {
        rsvp: {
          ...acceptedRsvp,
          status: "DECLINED",
          version: 42,
          attendees: [],
          eventSelections: [],
          dietaryNotes: null,
          attendeeQuantityTotal: 0,
        },
        checkinPass: null,
      };
      const fetch = vi.fn(async (input: Request) => {
        expect(input.method).toBe("PUT");
        expect(input.cache).toBe("no-store");
        expect(await input.json()).toEqual(body);
        return Response.json(data);
      });
      expect(await submitPublicRsvp(credential, body, { env, fetch })).toEqual({
        status: "success",
        data,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    [409, "RSVP_VERSION_CONFLICT"],
    [422, "RSVP_DEADLINE_PASSED"],
    [422, "EVENT_NOT_ALLOWED"],
    [404, "INVITATION_NOT_AVAILABLE"],
  ] as const)(
    "preserves %s / %s without raw messages",
    async (httpStatus, code) => {
      const fetch = async () =>
        Response.json(
          { error: { code, message: `Unsafe ${credential}`, details: null } },
          { status: httpStatus },
        );
      const result = await submitPublicRsvp(credential, request, {
        env,
        fetch,
      });
      expect(result).toEqual({
        status: "error",
        error: { kind: "api", httpStatus, code },
      });
      expect(JSON.stringify(result)).not.toContain(credential);
    },
  );
  it("preserves initial read failures rather than treating them as an unanswered RSVP", async () => {
    const result = await retrievePublicRsvp(credential, {
      env,
      fetch: async () =>
        Response.json(
          { error: { code: "INVITATION_NOT_AVAILABLE" } },
          { status: 404 },
        ),
    });
    expect(result).toEqual({
      status: "error",
      error: { kind: "api", httpStatus: 404, code: "INVITATION_NOT_AVAILABLE" },
    });
  });
  it("returns a safe network error without exception messages", async () => {
    const result = await submitPublicRsvp(credential, request, {
      env,
      fetch: async () => {
        throw new Error(`Failed URL ${credential}`);
      },
    });
    expect(result).toEqual({
      status: "error",
      error: { kind: "network", httpStatus: null, code: null },
    });
  });
  it.each([
    {},
    { rsvp: null },
    { rsvp: { ...acceptedRsvp, version: null }, checkinPass: null },
    { rsvp: { ...acceptedRsvp, eventSelections: "broken" }, checkinPass: null },
  ])("rejects malformed success data", async (data) => {
    expect(
      await retrievePublicRsvp(credential, {
        env,
        fetch: async () => Response.json(data),
      }),
    ).toEqual({
      status: "error",
      error: { kind: "invalid-response", httpStatus: 200, code: null },
    });
  });
  it("rejects a mutation without a persisted RSVP", async () => {
    expect(
      await submitPublicRsvp(credential, request, {
        env,
        fetch: async () =>
          Response.json({
            canEdit: true,
            editBlockedReason: null,
            rsvp: null,
            checkinPass: null,
          }),
      }),
    ).toEqual({
      status: "error",
      error: { kind: "invalid-response", httpStatus: 200, code: null },
    });
  });
  it.each([
    {},
    { canEdit: true, editBlockedReason: "CHECKED_IN" },
    { canEdit: false, editBlockedReason: null },
    { canEdit: true, editBlockedReason: "UNKNOWN" },
  ])(
    "rejects missing or contradictory server editing policy",
    async (policy) => {
      const result = await retrievePublicRsvp(credential, {
        env,
        fetch: async () =>
          Response.json({
            rsvp: acceptedRsvp,
            checkinPass: activePass,
            ...policy,
          }),
      });
      expect(result.status).toBe("error");
    },
  );
});

describe("public RSVP request timeout", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["GET", "PUT"])(
    "maps a hung %s to a network error after 8 seconds",
    async (method) => {
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockReturnValue(
          AbortSignal.abort(new DOMException("timed out", "TimeoutError")),
        );
      // Hangs forever unless the request carries the (already fired) timeout signal.
      const fetch = (input: Request) =>
        new Promise<Response>((_, reject) => {
          if (input.signal.aborted) reject(input.signal.reason);
        });
      const result =
        method === "GET"
          ? await retrievePublicRsvp(credential, { env, fetch })
          : await submitPublicRsvp(credential, request, { env, fetch });

      expect(result).toEqual({
        status: "error",
        error: { kind: "network", httpStatus: null, code: null },
      });
      expect(timeout).toHaveBeenCalledWith(8_000);
    },
  );
});
