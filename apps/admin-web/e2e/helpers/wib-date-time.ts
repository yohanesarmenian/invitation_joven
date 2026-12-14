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
    date: group.locator('button[aria-haspopup="dialog"]'),
    time: group.getByRole("textbox", { name: "Jam (WIB)", exact: true }),
    clear: group.locator("button[title]"),
  };
}

/** Picks the date in the calendar and types the time, e.g. "2027-01-09T19:30". */
export async function setWibDateTime(
  scope: Page | Locator,
  name: string,
  value: string,
) {
  const target = parse(value);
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
  await field.time.fill(target.time);
  await field.time.blur();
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
