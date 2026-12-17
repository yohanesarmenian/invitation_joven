import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { confirmReminder, loadReminder } from "../src/invitations/reminders";
import { failure, json } from "./fixtures";

const id = "11111111-1111-4111-8111-111111111111";
const publicUrl = "https://invite.example.com/i/" + "A".repeat(43);
const draft = {
  message: `Halo Budi, mohon konfirmasi kehadiran sebelum 20 Desember 2026 pukul 18.00 WIB: ${publicUrl}`,
  publicUrl,
  recipientPhone: "6281234567890",
  history: [{ id: "r2", sentAt: "2026-12-15T03:00:00.000Z" }],
};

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

it("reads the reminder fresh and refuses a message without its verified link", async () => {
  fetchMock.mockResolvedValueOnce(json(draft));
  expect(await loadReminder(id)).toEqual({ kind: "ok", data: draft });
  const req = fetchMock.mock.calls[0]![0] as Request;
  expect(req.method).toBe("GET");
  expect(req.url).toBe(
    `http://localhost:3001/api/admin/invitations/${id}/reminders`,
  );
  expect(req.cache).toBe("no-store");

  fetchMock.mockResolvedValueOnce(
    json({ ...draft, message: "Halo Budi, https://evil.example/i/x" }),
  );
  expect(await loadReminder(id)).toEqual({ kind: "uncertain" });
});

it("confirms with the caller's operation id and maps refusals", async () => {
  fetchMock.mockResolvedValueOnce(
    json({ id: "r3", sentAt: "2026-12-16T03:00:00.000Z" }),
  );
  expect(await confirmReminder(id, "op-1", "csrf-token")).toMatchObject({
    kind: "ok",
  });
  const req = fetchMock.mock.calls[0]![0] as Request;
  expect(req.method).toBe("POST");
  expect(req.headers.get("x-csrf-token")).toBe("csrf-token");
  expect(await req.json()).toEqual({ operationId: "op-1" });

  fetchMock.mockResolvedValueOnce(failure("REMINDER_NOT_ELIGIBLE", 409));
  expect(await confirmReminder(id, "op-1", "t")).toEqual({
    kind: "ineligible",
  });
  fetchMock.mockResolvedValueOnce(failure("CSRF_INVALID", 403));
  expect(await confirmReminder(id, "op-1", "t")).toEqual({ kind: "csrf" });
  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  expect(await confirmReminder(id, "op-1", "t")).toEqual({
    kind: "uncertain",
  });
});
