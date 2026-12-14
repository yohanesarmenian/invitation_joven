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
  wibMinuteTimestamp,
} from "../src/forms/wib-date-time";
import { WibDateTimeField } from "../components/wib-date-time-field";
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
      ["23.59", "23:59"],
    ])
      expect(parseWibTime(typed!)).toBe(minute);
    for (const typed of ["24.00", "19.60", "19", "7.3", "19.30.00", "", "ab"])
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
    expect(html).toContain('aria-label="Kosongkan batas waktu RSVP"');
    expect(html.match(/disabled=""/g)).toHaveLength(3);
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
