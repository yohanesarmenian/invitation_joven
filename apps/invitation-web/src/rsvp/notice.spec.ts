import { describe, expect, it } from "vitest";
import {
  rsvpFailureNotice,
  rsvpLoadFailureNotice,
  rsvpSuccessNotice,
} from "./notice";
import type { RsvpFailure } from "./result";

function api(httpStatus: number, code: string): RsvpFailure {
  return { kind: "api", httpStatus, code };
}

describe("RSVP result notices", () => {
  it.each(["ACCEPTED", "DECLINED"] as const)(
    "acknowledges a saved %s response",
    (status) => {
      const notice = rsvpSuccessNotice(status);
      expect(notice.tone).toBe("success");
      expect(notice.message).toContain(
        status === "ACCEPTED"
          ? "Konfirmasi kehadiran Anda telah tersimpan"
          : "tersimpan sebagai tidak hadir",
      );
      expect(notice.title).toMatch(/^Terima Kasih/);
      expect(notice.message).not.toMatch(/QR|pass|ticket|check-in/i);
    },
  );
  it("explains conflict and explicit draft replacement without offering mutation retry", () => {
    const notice = rsvpFailureNotice(api(409, "RSVP_VERSION_CONFLICT"));
    expect(notice.recovery).toBe("reload");
    expect(notice.tone).toBe("conflict");
    expect(notice.message).toContain("Draf perubahan Anda masih tersedia");
    expect(notice.message).toContain("draf akan diganti");
  });
  it("closes RSVP without a retry or hardcoded deadline", () => {
    const notice = rsvpFailureNotice(api(422, "RSVP_DEADLINE_PASSED"));
    expect(notice.title).toBe("RSVP sudah ditutup");
    expect(notice.recovery).toBe("none");
    expect(notice.message).not.toMatch(/2026|2027|December|override|contact/);
  });
  it("closes RSVP for an invitation that needs no reply", () => {
    expect(rsvpFailureNotice(api(422, "RSVP_NOT_REQUIRED"))).toMatchObject({
      tone: "closed",
      message: "Undangan ini tidak memerlukan konfirmasi kehadiran.",
      recovery: "none",
    });
  });
  it.each([
    ["EVENT_NOT_ALLOWED", "sudah tidak tersedia", "events"],
    ["EVENT_NOT_SELECTED", "setidaknya satu sesi", "events"],
    [
      "PLUS_ONE_NOT_ALLOWED",
      "tidak mencakup tamu dewasa tambahan",
      "attendees",
    ],
    [
      "ADDITIONAL_CHILD_LIMIT_EXCEEDED",
      "melebihi batas undangan ini",
      "attendees",
    ],
    ["RSVP_ATTENDEE_INVALID", "tidak valid atau sudah berubah", "attendees"],
  ])(
    "maps %s to a correction in the existing section",
    (code, message, section) => {
      const notice = rsvpFailureNotice(api(422, code!));
      expect(notice.message).toContain(message);
      expect(notice.recovery).toBe("correct");
      expect(notice.section).toBe(section);
      expect(JSON.stringify(notice)).not.toContain(code);
    },
  );
  it("maps structural 400 without backend details", () => {
    expect(rsvpFailureNotice(api(400, "VALIDATION_ERROR"))).toMatchObject({
      recovery: "correct",
      section: "attendance",
    });
  });
  it("says a throttled save was not stored and can be retried later", () => {
    const notice = rsvpFailureNotice(api(429, "TOO_MANY_REQUESTS"));
    expect(notice).toMatchObject({
      tone: "error",
      title: "Terlalu banyak percobaan",
      recovery: "retry",
    });
    expect(notice.message).toContain("belum tersimpan");
    expect(notice.message).toContain("beberapa menit lagi");
    expect(notice.message).not.toContain("TOO_MANY_REQUESTS");
  });
  it("keeps unavailable copy non-enumerating", () => {
    const notice = rsvpFailureNotice(api(404, "INVITATION_NOT_AVAILABLE"));
    expect(notice.message).toBe("Undangan ini sudah tidak tersedia.");
    expect(notice.recovery).toBe("none");
    expect(JSON.stringify(notice)).not.toMatch(
      /archived|expired|token|credential|hash/,
    );
  });
  it.each([
    { kind: "network", httpStatus: null, code: null },
    { kind: "invalid-response", httpStatus: 200, code: null },
    api(500, "INTERNAL_SERVER_ERROR"),
    api(422, "UNKNOWN_CODE"),
    api(422, "constructor"),
    api(500, "RSVP_DEADLINE_PASSED"),
    api(400, "RSVP_VERSION_CONFLICT"),
  ] satisfies RsvpFailure[])("safely maps unexpected failure %#", (failure) => {
    const notice = rsvpFailureNotice(failure);
    expect(notice.tone).toBe("error");
    if (failure.httpStatus !== 400)
      expect(notice.title).toBe("Penyimpanan RSVP belum terverifikasi");
    expect(notice.recovery).toBe(
      failure.httpStatus === 400 ? "correct" : "reload",
    );
    expect(JSON.stringify(notice)).not.toContain(failure.code ?? "__unused__");
  });
  it("preserves a failed conflict reload's replacement warning", () => {
    const notice = rsvpLoadFailureNotice(api(503, "UNEXPECTED"), true);
    expect(notice.recovery).toBe("reload");
    expect(notice.message).toContain("Draf perubahan Anda masih tersedia");
    expect(notice.message).toContain("sebelum mengirim jawaban");
  });
  it("offers a safe initial GET retry", () => {
    const notice = rsvpLoadFailureNotice(
      { kind: "network", httpStatus: null, code: null },
      false,
    );
    expect(notice.title).toContain("belum bisa dimuat");
    expect(notice.recovery).toBe("reload");
  });
  it("keeps terminal load messages specific", () => {
    expect(
      rsvpLoadFailureNotice(api(404, "INVITATION_NOT_AVAILABLE"), false),
    ).toMatchObject({
      message: "Undangan ini sudah tidak tersedia.",
      recovery: "reload",
    });
    expect(
      rsvpLoadFailureNotice(api(422, "RSVP_DEADLINE_PASSED"), true),
    ).toMatchObject({ title: "RSVP sudah ditutup", recovery: "none" });
  });
});
