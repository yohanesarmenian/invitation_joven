import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";
import {
  expectWibDateTime,
  pickWibTime,
  wibDateTimeField,
} from "./helpers/wib-date-time";

// Audit O10/F07/F18: Acara is a table with a sheet editor and server-provided data.
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}
const row = (page: Page, name: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("rowheader").filter({ hasText: name }),
  });
const pageHeight = (page: Page) =>
  page.evaluate(() => document.body.scrollHeight);

test("Acara renders three events compactly with no client fetch", async ({
  page,
}) => {
  await login(page);
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/admin/event-management"))
      reads.push(request.url());
  });
  // A short viewport so the shell's min-height does not mask the content height.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/events");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.waitForLoadState("networkidle");
  expect(reads).toEqual([]);
  await expect(
    page.getByRole("combobox", { name: "Acara yang akan diubah" }),
  ).toHaveCount(0);
  await expect(row(page, "Resepsi")).toContainText("Gedung Serbaguna");
  await expect(row(page, "Resepsi")).toContainText("14 Feb 2027, 10.00–12.00");
  await expect(row(page, "Makan malam keluarga")).toContainText("Nonaktif");
  // The count is RSVP answers in people, not attendance on the day.
  await expect(
    page.getByRole("columnheader", { name: /^RSVP hadir/ }),
  ).toBeVisible();
  expect(await pageHeight(page)).toBeLessThan(800);
  await page.setViewportSize({ width: 375, height: 600 });
  expect(await pageHeight(page)).toBeLessThan(900);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("Ubah opens the editor sheet; a dirty close asks first", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  await expect(sheet.getByLabel("Nama acara")).toHaveValue("Resepsi");
  // Digital check-in is retired; its wording is gone from the editor.
  await expect(sheet).toContainText("digunakan pada undangan atau RSVP.");
  await expect(sheet.getByText(/check-in/i)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(sheet).toHaveCount(0);

  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  await sheet.getByLabel("Nama acara").fill("Resepsi keluarga");
  const discard = page.getByRole("alertdialog", {
    name: "Buang perubahan yang belum disimpan?",
  });
  await sheet.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Batal" }).click();
  await expect(sheet.getByLabel("Nama acara")).toHaveValue("Resepsi keluarga");
  await page.keyboard.press("Escape");
  await discard.getByRole("button", { name: "Buang" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/events$/);

  await page.getByRole("button", { name: "Buat acara", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Buat acara" }).getByLabel("Nama acara"),
  ).toHaveValue("");
});

test("Kosongkan waktu is an icon button on the same row as its date and time", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  for (const [name, clearName] of [
    ["Mulai (WIB)", "Kosongkan waktu mulai"],
    ["Selesai (WIB)", "Kosongkan waktu selesai"],
  ] as const) {
    const field = wibDateTimeField(sheet, name);
    await expect(field.clear).toHaveAccessibleName(clearName);
    await expect(field.clear).toHaveText("");
    const [time, clear] = [
      await field.time.boundingBox(),
      await field.clear.boundingBox(),
    ];
    // Same row, right after the time.
    expect(
      Math.abs(time!.y + time!.height / 2 - (clear!.y + clear!.height / 2)),
    ).toBeLessThan(2);
    expect(clear!.x).toBeGreaterThanOrEqual(time!.x + time!.width);
    await field.clear.click();
    await expectWibDateTime(sheet, name, "");
  }
});

test("event end time: any minute from the lists, and a fixed time drops its error", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  const bodies: Array<{ startsAt: string | null; endsAt: string | null }> = [];
  await page.route("**/api/admin/event-management/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 409,
      json: { error: { code: "CONFLICT", message: "Synthetic conflict" } },
    });
  });
  const end = wibDateTimeField(sheet, "Selesai (WIB)");
  const error = sheet.locator("#managed-endsAt-error");
  const save = sheet.getByRole("button", {
    name: "Simpan perubahan",
    exact: true,
  });
  await end.time.fill("25.99");
  await end.time.blur();
  await expect(end.time).toHaveAttribute("aria-invalid", "true");
  await save.click();
  await expect(error).toHaveText(
    "Jam tidak dikenali. Isi antara 00.00 dan 23.59, misalnya 19.30.",
  );
  await expect(end.date).toHaveAttribute("aria-invalid", "false");
  await expect(end.time).toBeFocused();
  expect(bodies).toHaveLength(0);

  await pickWibTime(sheet, "Selesai (WIB)", "13:47");
  await expect(end.time).toHaveValue("13.47");
  await expect(error).toHaveCount(0);
  await expect(end.time).toHaveAttribute("aria-invalid", "false");
  const put = page.waitForResponse(
    (response) => response.request().method() === "PUT",
  );
  await save.click();
  await put;
  expect(bodies.at(-1)).toMatchObject({
    startsAt: "2027-02-14T03:00:00Z",
    endsAt: "2027-02-14T06:47:00.000Z",
  });
});

test("cancelling the deactivation dialog sends no save request", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  const active = sheet.getByLabel("Acara aktif", { exact: true });
  await active.uncheck();
  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "GET" &&
      request.url().includes("/api/admin/event-management")
    )
      writes.push(request.method());
  });
  await sheet
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  const confirm = page.getByRole("alertdialog", { name: "Nonaktifkan acara?" });
  await expect(confirm).toContainText("Resepsi tidak lagi muncul");
  await expect(
    confirm.getByRole("button", { name: "Nonaktifkan acara", exact: true }),
  ).toBeVisible();
  await confirm.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await expect(active).not.toBeChecked();
  await expect(
    sheet.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeFocused();
  expect(writes).toEqual([]);
});
