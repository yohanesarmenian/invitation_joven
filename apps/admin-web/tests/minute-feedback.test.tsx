import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionFeedback } from "../components/action-feedback";
import {
  fromWibMinute,
  toWibMinute,
  formatWib,
  formatWibDate,
  formatWibShort,
  parseWibTime,
  wibMinuteEdit,
  wibMinuteError,
  wibMinuteProblem,
  wibMinuteTimestamp,
} from "../src/forms/wib-date-time";
import { dialValue, WibDateTimeField } from "../components/wib-date-time-field";
describe("minute editing and confirmed-action feedback", () => {
  it("converts midnight and WIB minutes independently of host timezone", () => {
    expect(toWibMinute("2027-01-02T17:30:45.678Z")).toBe("2027-01-03T00:30");
    expect(fromWibMinute("2027-01-03T00:30")).toBe("2027-01-02T17:30:00.000Z");
    expect(fromWibMinute("2027-02-30T10:00")).toBeNull();
    expect(fromWibMinute("2027-01-02T10:00:01")).toBeNull();
  });
  it("parses typed WIB times and rejects impossible ones", () => {
    for (const [typed, minute] of [
      ["19.30", "19:30"],
      ["19:30", "19:30"],
      ["1930", "19:30"],
      ["7.30", "07:30"],
      [" 730 ", "07:30"],
      ["00.00", "00:00"],
      ["0000", "00:00"],
      ["23.59", "23:59"],
      ["23:59", "23:59"],
      [" 19:30 ", "19:30"],
      ["\t19.30\n", "19:30"],
    ])
      expect(parseWibTime(typed!)).toBe(minute);
    for (const typed of [
      "24.00",
      "24:00",
      "19.60",
      "1960",
      "19",
      "7.3",
      "7.5",
      "19.30.00",
      "",
      "ab",
      "19.3a",
      "jam 7",
    ])
      expect(parseWibTime(typed)).toBeNull();
  });
  it("builds a minute edit from a WIB date and typed time", () => {
    expect(wibMinuteEdit("2027-01-09", "19.30")).toEqual({
      kind: "valid",
      input: "2027-01-09T19:30",
      timestamp: "2027-01-09T12:30:00.000Z",
    });
    expect(wibMinuteEdit("2027-01-10", "0.15")).toEqual({
      kind: "valid",
      input: "2027-01-10T00:15",
      timestamp: "2027-01-09T17:15:00.000Z",
    });
    expect(wibMinuteEdit("", " ")).toEqual({ kind: "clear", input: "" });
    expect(wibMinuteEdit("2027-01-09", "").kind).toBe("invalid");
    expect(wibMinuteEdit("", "19.30").kind).toBe("invalid");
    expect(wibMinuteEdit("2027-01-09", "24.00").kind).toBe("invalid");
    expect(wibMinuteEdit("2027-01-09", "00.00")).toMatchObject({
      timestamp: "2027-01-08T17:00:00.000Z",
    });
    expect(wibMinuteEdit("2027-01-09", "2359")).toMatchObject({
      input: "2027-01-09T23:59",
      timestamp: "2027-01-09T16:59:00.000Z",
    });
    // The picker's hour and minute lists commit "HH.MM", any minute included.
    expect(wibMinuteEdit("2027-01-09", "19.47")).toEqual({
      kind: "valid",
      input: "2027-01-09T19:47",
      timestamp: "2027-01-09T12:47:00.000Z",
    });
  });
  it("names only the missing or unreadable part of an unfinished entry", () => {
    expect(wibMinuteProblem("", "")).toBeNull();
    expect(wibMinuteProblem("2027-01-09", "19.30")).toBeNull();
    expect(wibMinuteProblem("2027-01-09", "")).toEqual({
      date: false,
      time: true,
      message: "Pilih atau ketik jam, misalnya 19.30.",
    });
    expect(wibMinuteProblem("2027-01-09", "24.00")).toEqual({
      date: false,
      time: true,
      message:
        "Jam tidak dikenali. Isi antara 00.00 dan 23.59, misalnya 19.30.",
    });
    expect(wibMinuteProblem("", "19.30")).toEqual({
      date: true,
      time: false,
      message: "Pilih tanggal.",
    });
    expect(wibMinuteProblem("", "1")).toEqual({
      date: true,
      time: true,
      message: wibMinuteError,
    });
  });
  it.each(["UTC", "America/Los_Angeles", "Asia/Jakarta"])(
    "formats and converts WIB independently of a %s host",
    (zone) => {
      const old = process.env.TZ;
      process.env.TZ = zone;
      try {
        expect(formatWib("2027-01-09T12:30:00.000Z")).toBe(
          "9 Jan 2027, 19.30 WIB",
        );
        expect(formatWib("2027-01-09T17:05:00.000Z")).toBe(
          "10 Jan 2027, 00.05 WIB",
        );
        expect(formatWibDate("2027-08-17")).toBe("17 Agu 2027");
        expect(formatWibShort("2027-01-09T17:05:00.000Z")).toBe(
          "10 Jan, 00.05",
        );
        expect(wibMinuteEdit("2027-01-09", "19.30")).toMatchObject({
          timestamp: "2027-01-09T12:30:00.000Z",
        });
      } finally {
        if (old === undefined) delete process.env.TZ;
        else process.env.TZ = old;
      }
    },
  );
  it("preserves unedited precision and distinguishes an explicit minute edit or clear", () => {
    const original = "2027-01-02T10:30:45.678Z";
    expect(wibMinuteTimestamp(original, undefined, null)).toBe(original);
    expect(
      wibMinuteTimestamp(original, wibMinuteEdit("2027-01-02", "17.30"), null),
    ).toBe("2027-01-02T10:30:00.000Z");
    for (const invalid of [
      wibMinuteEdit("2027-01-02", ""),
      wibMinuteEdit("", "17.30"),
      wibMinuteEdit("2027-01-02", "17.3"),
    ]) {
      expect(invalid.kind).toBe("invalid");
      expect(wibMinuteTimestamp(original, invalid, null)).toBe(original);
    }
    expect(
      wibMinuteTimestamp(original, { kind: "clear", input: "" }, null),
    ).toBeNull();
    expect(wibMinuteTimestamp("", undefined, "")).toBe("");
  });
  it("renders the saved WIB value with controls disabled before hydration", () => {
    const html = renderToStaticMarkup(
      <WibDateTimeField
        id="deadline"
        label="Batas waktu RSVP"
        clearLabel="Kosongkan batas waktu RSVP"
        original="2027-01-09T12:30:45.678Z"
        onEdit={() => {}}
      />,
    );
    expect(html).toContain("9 Jan 2027");
    expect(html).toContain('value="19.30"');
    expect(html).toContain('placeholder="--.--"');
    // Date, time, picker and clear controls.
    for (const control of [
      /<button[^>]*id="deadline"[^>]*>/,
      /<input[^>]*aria-label="Jam \(WIB\)"[^>]*>/,
      /<button[^>]*aria-label="Pilih jam"[^>]*>/,
      /<button[^>]*aria-label="Kosongkan batas waktu RSVP"[^>]*>/,
    ])
      expect(html.match(control)?.[0]).toContain('disabled=""');
  });
  it("explains a save error on the unfinished part and drops it once the entry is valid", () => {
    const render = (edit: ReturnType<typeof wibMinuteEdit>) =>
      renderToStaticMarkup(
        <WibDateTimeField
          id="deadline"
          label="Batas waktu RSVP"
          clearLabel="Kosongkan batas waktu RSVP"
          original={null}
          edit={edit}
          onEdit={() => {}}
          error={wibMinuteError}
        />,
      );
    const missing = render(wibMinuteEdit("2027-01-09", ""));
    expect(missing).toContain("Pilih atau ketik jam, misalnya 19.30.");
    expect(missing).not.toContain(wibMinuteError);
    expect(missing.match(/<button[^>]*id="deadline"[^>]*>/)?.[0]).toContain(
      'aria-invalid="false"',
    );
    expect(missing.match(/<input[^>]*>/)?.[0]).toContain('aria-invalid="true"');
    const fixed = render(wibMinuteEdit("2027-01-09", "19.30"));
    expect(fixed).not.toContain("deadline-error");
    expect(fixed).not.toContain('aria-invalid="true"');
  });
  it("reads the clock dial's hour rings and 60 minute positions", () => {
    // Points in dial radii from the centre, y down; 0.8 outer ring, 0.5 inner.
    const at = (turn: number, radius: number) =>
      [
        radius * Math.sin(turn * 2 * Math.PI),
        -radius * Math.cos(turn * 2 * Math.PI),
      ] as const;
    for (const [turn, outer, inner] of [
      [0, 12, 0],
      [3 / 12, 3, 15],
      [7 / 12, 7, 19],
      [11 / 12, 11, 23],
      [0.99, 12, 0],
    ] as const) {
      expect(dialValue("hour", ...at(turn, 0.8))).toBe(outer);
      expect(dialValue("hour", ...at(turn, 0.5))).toBe(inner);
    }
    for (const [turn, minute] of [
      [0, 0],
      [47 / 60, 47],
      [59 / 60, 59],
      [0.995, 0],
      [0.25, 15],
    ] as const)
      expect(dialValue("minute", ...at(turn, 0.9))).toBe(minute);
  });
  it("announces persisted success politely and rejected operations assertively", () => {
    expect(renderToStaticMarkup(<ActionFeedback>{""}</ActionFeedback>)).toBe(
      "",
    );
    const success = renderToStaticMarkup(
      <ActionFeedback tone="success">Event saved successfully.</ActionFeedback>,
    );
    expect(success).toContain('role="status"');
    expect(success).toContain('aria-atomic="true"');
    expect(success).toContain('data-slot="alert"');
    expect(success).toContain('data-variant="success"');
    expect(
      renderToStaticMarkup(
        <ActionFeedback tone="error">Review the fields.</ActionFeedback>,
      ),
    ).toContain('role="alert"');
    expect(
      renderToStaticMarkup(
        <ActionFeedback tone="warning">
          Check the original result.
        </ActionFeedback>,
      ),
    ).toContain('role="status"');
  });
});
