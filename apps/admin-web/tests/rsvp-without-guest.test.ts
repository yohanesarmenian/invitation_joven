import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  applyItem,
  draftProblem,
  failureLabel,
  initialDraft,
  partySize,
  sessionTotals,
  skipReasonLabel,
  withParty,
  type Eligible,
} from "../src/invitations/rsvp-without-guest";
import {
  applyRsvpWithoutGuest,
  previewRsvpWithoutGuest,
} from "../src/invitations/lifecycle";
import { auth, failure, json } from "./fixtures";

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

const blessing = { eventId: "e-1", name: "Pemberkatan", startsAt: null };
const reception = { eventId: "e-2", name: "Resepsi", startsAt: null };
const family: Eligible = {
  outcome: "ELIGIBLE",
  invitationId: "i-1",
  displayName: "Keluarga Budi",
  rsvpVersion: null,
  inviteeId: "p-1",
  partnerAllowed: true,
  childLimit: 5,
  prefill: { partnerAttending: true, childrenAttending: 2 },
  sessions: [blessing, reception],
};

it("prefills every session with the whole party", () => {
  const draft = initialDraft(family);
  expect(partySize(draft)).toBe(4);
  expect(draft.sessions).toEqual({
    "e-1": { chosen: true, count: "4" },
    "e-2": { chosen: true, count: "4" },
  });
  expect(draftProblem(draft)).toBeNull();
});

it("moves session counts that followed the party size and keeps edited ones", () => {
  const draft = initialDraft(family);
  draft.sessions["e-2"] = { chosen: true, count: "2" };
  const smaller = withParty(draft, { children: "0" });
  expect(partySize(smaller)).toBe(2);
  expect(smaller.sessions["e-1"]!.count).toBe("2");
  expect(smaller.sessions["e-2"]!.count).toBe("2");
  const alone = withParty(smaller, { partner: false });
  expect(alone.sessions["e-1"]!.count).toBe("1");
});

it("explains each invalid draft in Indonesian", () => {
  const draft = initialDraft(family);
  expect(draftProblem(withParty(draft, { children: "6" }))).toBe(
    "Anak hadir harus bilangan bulat 0 sampai 5.",
  );
  expect(draftProblem(withParty(draft, { children: "1.5" }))).toBe(
    "Anak hadir harus bilangan bulat 0 sampai 5.",
  );
  expect(
    draftProblem({
      ...draft,
      sessions: {
        "e-1": { chosen: false, count: "4" },
        "e-2": { chosen: false, count: "4" },
      },
    }),
  ).toBe("Pilih setidaknya satu acara.");
  expect(
    draftProblem({
      ...draft,
      sessions: { ...draft.sessions, "e-2": { chosen: true, count: "5" } },
    }),
  ).toBe("Jumlah tamu di Resepsi harus 1 sampai 4.");
  expect(
    draftProblem({
      ...draft,
      sessions: { ...draft.sessions, "e-1": { chosen: true, count: "0" } },
    }),
  ).toBe("Jumlah tamu di Pemberkatan harus 1 sampai 4.");
  const legacy = initialDraft({
    ...family,
    inviteeId: null,
    partnerAllowed: false,
    prefill: { partnerAttending: false, childrenAttending: 0 },
  });
  expect(draftProblem(legacy)).toBe("Isi setidaknya satu tamu yang hadir.");
});

it("builds the create-only apply item from the chosen sessions", () => {
  const draft = initialDraft({ ...family, rsvpVersion: 3 });
  draft.sessions["e-1"] = { chosen: false, count: "4" };
  draft.sessions["e-2"] = { chosen: true, count: "3" };
  expect(applyItem(draft)).toEqual({
    invitationId: "i-1",
    expectedVersion: 3,
    eventSelections: [
      { eventId: "e-2", attending: true, expectedAttendeeCount: 3 },
    ],
    attendees: [
      { type: "NAMED_INVITEE", inviteeId: "p-1", quantity: 1 },
      { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
      { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 2 },
    ],
  });
  expect(
    applyItem(withParty(draft, { partner: false, children: "0" })).attendees,
  ).toEqual([{ type: "NAMED_INVITEE", inviteeId: "p-1", quantity: 1 }]);
});

it("totals people and households per session in event order", () => {
  const solo = initialDraft({
    ...family,
    invitationId: "i-2",
    partnerAllowed: false,
    prefill: { partnerAttending: false, childrenAttending: 0 },
    sessions: [reception],
  });
  const first = initialDraft(family);
  first.sessions["e-2"] = { chosen: false, count: "4" };
  expect(sessionTotals([first, solo])).toEqual([
    { eventId: "e-1", name: "Pemberkatan", people: 4, households: 1 },
    { eventId: "e-2", name: "Resepsi", people: 1, households: 1 },
  ]);
});

it("labels skip reasons and per-item failures", () => {
  expect(skipReasonLabel("ANSWERED")).toBe("Sudah ada jawaban RSVP");
  expect(skipReasonLabel("ARCHIVED")).toBe("Undangan diarsipkan");
  expect(skipReasonLabel("NO_RSVP_SESSION")).toBe(
    "Tidak ada acara yang perlu RSVP",
  );
  expect(skipReasonLabel("DISABLED")).toBe("Sudah tercatat datang di lokasi");
  expect(skipReasonLabel("NOT_FOUND")).toBe("Undangan tidak ditemukan");
  expect(
    failureLabel({
      invitationId: "i-1",
      outcome: "SKIPPED",
      code: "ANSWERED",
      message: "x",
    }),
  ).toBe("Sudah ada jawaban RSVP");
  expect(
    failureLabel({
      invitationId: "i-1",
      outcome: "CONFLICT",
      code: "RSVP_VERSION_CONFLICT",
      message: "x",
    }),
  ).toBe("RSVP berubah sejak dibuka. Muat ulang untuk melihat data terbaru.");
  expect(
    failureLabel({
      invitationId: "i-1",
      outcome: "INVALID",
      code: "RSVP_CAPACITY_EXCEEDED",
      message: "Private backend diagnostic",
    }),
  ).toBe("Data RSVP tidak valid. Periksa jumlah tamu dan acara.");
});

it("previews and applies with CSRF and maps session and CSRF failures", async () => {
  fetchMock.mockResolvedValueOnce(json({ items: [family] }));
  expect(await previewRsvpWithoutGuest(["i-1"], "csrf-token")).toEqual({
    kind: "loaded",
    items: [family],
  });
  const preview = fetchMock.mock.calls[0]![0] as Request;
  expect(preview.method).toBe("POST");
  expect(preview.url).toBe(
    "http://localhost:3001/api/admin/invitations/rsvp-without-guest/preview",
  );
  expect(preview.headers.get("x-csrf-token")).toBe("csrf-token");
  expect(await preview.json()).toEqual({ invitationIds: ["i-1"] });

  const item = applyItem(initialDraft(family));
  const results = [{ invitationId: "i-1", outcome: "SAVED", rsvpVersion: 1 }];
  fetchMock.mockResolvedValueOnce(json({ results }));
  expect(await applyRsvpWithoutGuest([item], "csrf-token")).toEqual({
    kind: "done",
    results,
  });
  const apply = fetchMock.mock.calls[1]![0] as Request;
  expect(apply.url).toBe(
    "http://localhost:3001/api/admin/invitations/rsvp-without-guest",
  );
  expect(await apply.json()).toEqual({ items: [item] });

  fetchMock.mockResolvedValueOnce(failure("UNAUTHENTICATED", 401));
  expect(await applyRsvpWithoutGuest([item], "csrf-token")).toEqual({
    kind: "session-ended",
  });
  fetchMock
    .mockResolvedValueOnce(failure("CSRF_INVALID", 403))
    .mockResolvedValueOnce(json(auth));
  expect(await previewRsvpWithoutGuest(["i-1"], "csrf-token")).toMatchObject({
    kind: "csrf",
    csrfToken: auth.csrfToken,
  });
  fetchMock.mockRejectedValueOnce(new TypeError("network"));
  expect(await applyRsvpWithoutGuest([item], "csrf-token")).toEqual({
    kind: "uncertain",
  });
  fetchMock.mockResolvedValueOnce(json({ results: "nope" }));
  expect(await applyRsvpWithoutGuest([item], "csrf-token")).toEqual({
    kind: "uncertain",
  });
});
