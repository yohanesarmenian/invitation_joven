import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";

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

test("Hapus waktu is an icon button attached to its time field", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  for (const [field, clear] of [
    ["Mulai (WIB)", "Hapus waktu mulai"],
    ["Selesai (WIB)", "Hapus waktu selesai"],
  ] as const) {
    const input = sheet.getByLabel(field, { exact: true });
    const button = sheet.getByRole("button", { name: clear, exact: true });
    await expect(button).toHaveText("");
    const [a, b] = [await input.boundingBox(), await button.boundingBox()];
    // Same row, right after the input.
    expect(
      Math.abs(a!.y + a!.height / 2 - (b!.y + b!.height / 2)),
    ).toBeLessThan(2);
    expect(b!.x).toBeGreaterThanOrEqual(a!.x + a!.width);
    await button.click();
    await expect(input).toHaveValue("");
  }
});
