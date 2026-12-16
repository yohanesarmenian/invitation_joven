import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPrepared, markOpened } from "../src/distribution/client";
import type { DistributionPrepared } from "../src/distribution/contract";
import { openWhatsApp } from "../src/distribution/handoff";
import { loadPublicUrl } from "../src/invitations/lifecycle";
import { json } from "./fixtures";

vi.mock("../src/distribution/client", () => ({
  loadPrepared: vi.fn(),
  markOpened: vi.fn(),
}));

const link = "https://undangan.example/i/current";
const fresh = {
  invitationId: "inv-1",
  status: "PENDING",
  recipientPhone: "6281234567890",
  publicUrl: link,
  message: `Halo, buka ${link}`,
} as DistributionPrepared;

const NativeRequest = Request;
const fetchMock = vi.fn();
beforeEach(() => {
  vi.mocked(loadPrepared).mockReset();
  vi.mocked(markOpened).mockReset();
  vi.mocked(loadPrepared).mockResolvedValue({ kind: "ok", data: fresh });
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

it.each([
  ["no link at all", "Halo Budi, sampai jumpa."],
  ["a stale link", "Halo, buka https://undangan.example/i/old"],
  ["the link glued to other text", `Halo, buka ${link}x`],
])("refuses %s before recording WhatsApp dibuka", async (_, message) => {
  expect(
    await openWhatsApp("inv-1", "csrf", fresh.recipientPhone, () => message),
  ).toEqual({ kind: "no-link" });
  expect(markOpened).not.toHaveBeenCalled();
});

it("still reports a changed number first", async () => {
  expect(
    await openWhatsApp("inv-1", "csrf", null, () => "tanpa tautan"),
  ).toEqual({ kind: "phone-changed", data: fresh });
  expect(markOpened).not.toHaveBeenCalled();
});

it.each([
  ["an ISO deadline", "2027-01-09T07:00:00.000Z"],
  ["no deadline", null],
  ["an older API without the field", undefined],
])("loads the public URL with %s", async (_, deadline) => {
  const body = {
    publicTokenVersion: 3,
    publicUrl: link,
    effectiveRsvpDeadlineAt: deadline,
  };
  fetchMock.mockResolvedValue(json(body));
  expect(await loadPublicUrl("inv-1")).toMatchObject({ kind: "loaded" });
});

it.each([["not a date"], [1736406000000], [{}]])(
  "refuses a garbled deadline %j instead of sending tanpa batas waktu",
  async (deadline) => {
    fetchMock.mockResolvedValue(
      json({
        publicTokenVersion: 3,
        publicUrl: link,
        effectiveRsvpDeadlineAt: deadline,
      }),
    );
    expect(await loadPublicUrl("inv-1")).toEqual({ kind: "unavailable" });
  },
);
