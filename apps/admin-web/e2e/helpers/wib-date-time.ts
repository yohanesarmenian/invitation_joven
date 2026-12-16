import { expect, type Locator, type Page } from "@playwright/test";

// Drives WibDateTimeField (components/wib-date-time-field.tsx) the way a user does.
const months = "Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des".split(" ");

function parse(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Expected YYYY-MM-DDTHH:MM, got "${value}"`);
  const [, year, month, day, hour, minute] = match;
  return {
    date: `${year}-${month}-${day}`,
    year: year!,
    month: Number(month) - 1,
    label: `${Number(day)} ${months[Number(month) - 1]} ${year}`,
    time: `${hour}.${minute}`,
  };
}

/** The field's labelled group; `name` is its visible label. */
export function wibDateTimeField(scope: Page | Locator, name: string) {
  const group = scope.getByRole("group", { name, exact: true });
  return {
    group,
    date: group.locator('button[aria-haspopup="dialog"]:not([aria-label])'),
    time: group.getByRole("textbox", { name: "Jam (WIB)", exact: true }),
    picker: group.getByRole("button", { name: "Pilih jam", exact: true }),
    clear: group.locator("button[title]"),
  };
}

/** Picks the date in the calendar and types the time, e.g. "2027-01-09T19:30". */
export async function setWibDateTime(
  scope: Page | Locator,
  name: string,
  value: string,
) {
  await pickWibDate(scope, name, value.slice(0, 10));
  const field = wibDateTimeField(scope, name);
  await field.time.fill(parse(value).time);
  await field.time.blur();
}

/** Picks only the date in the calendar, e.g. "2027-01-09". */
export async function pickWibDate(
  scope: Page | Locator,
  name: string,
  date: string,
) {
  const target = parse(`${date}T00:00`);
  const field = wibDateTimeField(scope, name);
  const page = "page" in scope ? scope.page() : scope;
  const calendar = page.locator("[data-slot=popover-content]");
  // Reopening during a close animation loses focus return; wait it out.
  await expect(calendar).toHaveCount(0);
  await field.date.click();
  await calendar
    .getByRole("combobox", { name: "Pilih tahun" })
    .selectOption(target.year);
  await calendar
    .getByRole("combobox", { name: "Pilih bulan" })
    .selectOption(String(target.month));
  await calendar
    .locator(`td[data-day="${target.date}"]:not([data-outside]) button`)
    .click();
  await expect(calendar).toHaveCount(0);
  await expect(field.date).toBeFocused();
}

export async function clearWibDateTime(scope: Page | Locator, name: string) {
  await wibDateTimeField(scope, name).clear.click();
}

/** Asserts the shown value; "" means empty. */
export async function expectWibDateTime(
  scope: Page | Locator,
  name: string,
  value: string,
) {
  const field = wibDateTimeField(scope, name);
  const shown = value ? parse(value) : { label: "Pilih tanggal", time: "" };
  await expect(field.date).toHaveText(shown.label);
  await expect(field.time).toHaveValue(shown.time);
}

/** The clock dial inside the field's open picker. */
export function wibClockDial(scope: Page | Locator) {
  const page = "page" in scope ? scope.page() : scope;
  const panel = page.getByRole("dialog", { name: "Pilih jam (WIB)" });
  return { panel, dial: panel.getByRole("slider") };
}

/** Viewport point of an hour (face "Jam") or minute ("Menit") on the dial. */
export async function wibDialPoint(
  dial: Locator,
  face: "Jam" | "Menit",
  value: number,
) {
  const box = (await dial.boundingBox())!;
  const radius = box.width / 2;
  // Hours 00 and 13-23 sit on the inner ring, the rest on the outer one.
  const inner = face === "Jam" && (value === 0 || value > 12);
  const angle = (face === "Jam" ? (value % 12) / 12 : value / 60) * 2 * Math.PI;
  const distance = (inner ? 0.45 : 0.85) * radius;
  return {
    x: box.x + radius + distance * Math.sin(angle),
    y: box.y + radius - distance * Math.cos(angle),
  };
}

/** Picks "HH:MM" on the clock dial by pointer: the hour, then the minute. */
export async function pickWibTime(
  scope: Page | Locator,
  name: string,
  value: string,
) {
  const [hour, minute] = value.split(":").map(Number);
  const page = "page" in scope ? scope.page() : scope;
  const field = wibDateTimeField(scope, name);
  const { panel, dial } = wibClockDial(scope);
  await expect(page.locator("[data-slot=popover-content]")).toHaveCount(0);
  await field.picker.click();
  for (const [face, target] of [
    ["Jam", hour!],
    ["Menit", minute!],
  ] as const) {
    await expect(dial).toHaveAccessibleName(face);
    const point = await wibDialPoint(dial, face, target);
    await page.mouse.click(point.x, point.y);
  }
  await expect(panel).toHaveCount(0);
  await expect(field.picker).toBeFocused();
}
