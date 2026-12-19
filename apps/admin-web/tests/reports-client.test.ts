import { beforeEach, expect, it, vi } from "vitest";
import { isSummary, saveRsvpPolicy } from "../src/reports/client";
import { policyResponse } from "../src/reports/contract";

const { put } = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock("@wedding-invitation/api-client/src/index", () => ({
  createInvitationApiClient: () => ({ PUT: put }),
}));
const body = {
  initialDeadlineAt: null,
  finalEditDeadlineAt: null,
  allowLateEdits: false,
  expectedVersion: 1,
};
beforeEach(() => put.mockReset());
it.each([
  [401, "UNAUTHENTICATED", "UNAUTHENTICATED"],
  [403, "CSRF_INVALID", "CSRF_INVALID"],
  [403, "FORBIDDEN", "FORBIDDEN"],
  [409, "CONFLICT", "CONFLICT"],
  [400, "VALIDATION_ERROR", "VALIDATION_ERROR"],
])(
  "classifies a %i %s policy save so the form can recover",
  async (status, code, expected) => {
    put.mockResolvedValue({
      response: new Response(null, { status }),
      error: { error: { code } },
    });
    expect(await saveRsvpPolicy(body, "csrf")).toEqual({
      kind: "error",
      code: expected,
    });
  },
);
it("names the refused contact field without echoing the number", async () => {
  put.mockResolvedValue({
    response: new Response(null, { status: 400 }),
    error: {
      error: {
        code: "VALIDATION_ERROR",
        details: { field: "rsvpContactPhone" },
      },
    },
  });
  const result = await saveRsvpPolicy(
    { ...body, rsvpContactPhone: "12" },
    "csrf",
  );
  expect(result).toEqual({
    kind: "error",
    code: "VALIDATION_ERROR",
    field: "rsvpContactPhone",
  });
});
it.each([
  ["6281234567890", true],
  [null, true],
  ["+6281234567890", false],
  ["081234567890", false],
  [undefined, false],
])(
  "accepts only a stored contact of E.164 digits or null: %s",
  (rsvpContactPhone, ok) => {
    const policy = {
      version: 1,
      initialDeadlineAt: null,
      finalEditDeadlineAt: null,
      allowLateEdits: false,
      rsvpContactPhone,
      activeExceptionCount: 0,
      activeExceptions: [],
    };
    expect(policyResponse(policy)).toBe(ok);
  },
);
it("accepts per-side totals, including unassigned, and rejects unknown sides", () => {
  const side = (value: unknown) => ({
    side: value,
    invitations: 2,
    pending: 1,
    accepted: 1,
    declined: 0,
    notRequired: 0,
    attendingHeadcount: 3,
  });
  const summary = {
    generatedAt: "2026-12-08T00:00:00.000Z",
    archived: "exclude",
    events: [],
    sides: ["GROOM", "BRIDE", "SHARED", null].map(side),
  };
  expect(isSummary(summary)).toBe(true);
  expect(isSummary({ ...summary, sides: [side("OTHER")] })).toBe(false);
  expect(isSummary({ ...summary, sides: undefined })).toBe(false);
});
