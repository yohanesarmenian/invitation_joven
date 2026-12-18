import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { restoreInvitation } from "../src/invitations/lifecycle";
import { FORBIDDEN } from "../src/auth/auth-state";
import { auth, failure, json } from "./fixtures";
import { detail } from "./invitation-fixtures";

const NativeRequest = Request;
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal(
    "Request",
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string"
            ? new URL(input, "http://localhost:3001")
            : input,
          init,
        );
      }
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

it("restores with an empty CSRF-guarded POST to the unarchive route", async () => {
  fetchMock.mockResolvedValue(
    json({ invitation: { id: detail.invitation.id, status: "ACTIVE" } }),
  );
  expect(await restoreInvitation(detail.invitation.id, "csrf")).toEqual({
    kind: "restored",
  });
  const req = fetchMock.mock.calls[0]![0] as Request;
  expect(req.method).toBe("POST");
  expect(req.url).toBe(
    `http://localhost:3001/api/admin/invitations/${detail.invitation.id}/unarchive`,
  );
  expect(req.headers.get("x-csrf-token")).toBe("csrf");
  expect(await req.text()).toBe("");
});

it("maps restore failures without replaying the POST", async () => {
  fetchMock.mockResolvedValueOnce(failure("FORBIDDEN", 403));
  expect(await restoreInvitation(detail.invitation.id, "csrf")).toEqual({
    kind: "rejected",
    message: FORBIDDEN,
  });
  fetchMock.mockResolvedValueOnce(failure("NOT_FOUND", 404));
  expect(await restoreInvitation(detail.invitation.id, "csrf")).toEqual({
    kind: "not-found",
  });
  fetchMock.mockResolvedValueOnce(failure("UNAUTHENTICATED", 401));
  expect(await restoreInvitation(detail.invitation.id, "csrf")).toEqual({
    kind: "session-ended",
  });
  // A 200 that is not an ACTIVE invitation does not prove the restore landed.
  fetchMock.mockResolvedValueOnce(json({ invitation: { status: "ARCHIVED" } }));
  expect(await restoreInvitation(detail.invitation.id, "csrf")).toEqual({
    kind: "uncertain",
  });
  fetchMock
    .mockResolvedValueOnce(failure("CSRF_INVALID", 403))
    .mockResolvedValueOnce(json(auth));
  expect(await restoreInvitation(detail.invitation.id, "old")).toMatchObject({
    kind: "csrf",
    csrfToken: auth.csrfToken,
  });
  expect(fetchMock.mock.calls.at(-1)![0].method).toBe("GET");
});
