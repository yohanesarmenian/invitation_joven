import { expect, test, type Page } from "@playwright/test";
import { signOutFromMenu } from "./helpers/user-menu";
async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser page error");
  });
});
test("real DTO fields, exact navigation and backend event order", async ({
  page,
}) => {
  await login(page);
  await expect(
    page.getByRole("heading", { name: "Ringkasan", exact: true }),
  ).toBeVisible();
  for (const [label, value] of [
    ["Undangan aktif", "7"],
    ["Sudah dibuka", "5"],
    ["Belum dibuka", "2"],
    ["Diarsipkan", "2"],
  ])
    await expect(
      page
        .getByTestId("metric")
        .filter({ has: page.getByText(label!, { exact: true }) })
        .locator("dd"),
    ).toHaveText(value!);
  await expect(
    page.getByRole("img", {
      name: "9 hadir, 4 tidak hadir, 3 belum menjawab dari 16 undangan aktif.",
    }),
  ).toBeVisible();
  await expect(page.locator("dd").filter({ hasText: "(" })).toHaveText([
    "9 (56%)",
    "4 (25%)",
    "3 (19%)",
  ]);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveText([
    "Wedding ceremony11",
    "Reception6",
  ]);
  const nav = page.getByRole("navigation");
  for (const [label, path] of [
    ["Ringkasan", "/"],
    ["Undangan", "/invitations"],
    ["RSVP", "/rsvps"],
    ["Ucapan", "/messages"],
  ])
    await expect(
      nav.getByRole("link", { name: label!, exact: true }),
    ).toHaveAttribute("href", path!);
  await expect(
    nav.getByRole("link", { name: "Ringkasan", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("link", { name: "Tinjau yang belum menjawab" }),
  ).toHaveAttribute("href", "/invitations?status=ACTIVE&rsvpStatus=PENDING");
});
test("zero and empty attendance remain valid data", async ({ page }) => {
  await login(page, "dashboard-empty@example.com");
  await expect(page.locator("dd")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.getByText("Belum ada undangan aktif")).toBeVisible();
  await expect(page.getByText("Belum ada tamu yang akan hadir")).toBeVisible();
});
for (const [email, title] of [
  ["dashboard-error@example.com", "Belum dapat memuat ringkasan"],
  ["dashboard-malformed@example.com", "Belum dapat memuat ringkasan"],
  ["dashboard-forbidden@example.com", "Akses tidak tersedia"],
])
  test(`safe dashboard failure ${email}`, async ({ page }) => {
    await login(page, email);
    await expect(
      page.getByRole("heading", { name: title!, exact: true }),
    ).toBeVisible();
    await expect(page.locator("dd")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Coba lagi" })).toHaveAttribute(
      "href",
      "/",
    );
    await expect(page.getByText("Private backend diagnostic")).toHaveCount(0);
  });
test("dashboard 401 ends the session", async ({ page }) => {
  await login(page, "dashboard-ended@example.com");
  await expect(
    page.getByText("Sesi admin Anda telah berakhir. Silakan masuk kembali."),
  ).toBeVisible();
  await expect(page.locator("dd")).toHaveCount(0);
});
test("loading announces progress without fake metrics", async ({ page }) => {
  await login(page, "dashboard-slow@example.com");
  await expect(page.getByText("Memuat ringkasan…")).toBeVisible();
  await expect(page.locator("dd")).toHaveCount(0);
  await expect(page.locator("dd")).toHaveCount(7);
});
for (const width of [320, 375, 412, 768, 1280])
  test(`dashboard responsive ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await login(page);
    await expect(page.locator("dd")).toHaveCount(7);
    if (width <= 760) {
      const toggle = page.locator("button[aria-controls='primary-navigation']");
      const navigation = page.getByRole("navigation", {
        name: "Navigasi utama",
      });
      await expect(navigation).toBeHidden();
      await expect(toggle).toBeEnabled();
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(navigation).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("link", { name: "Ringkasan", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await page.getByRole("link", { name: "Ringkasan", exact: true }).click();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`dashboard-${width}.png`),
      fullPage: true,
      caret: "initial",
    });
    await signOutFromMenu(page);
    await expect(page).toHaveURL("http://localhost:3001/login");
  });
test("mobile navigation sheet closes when the viewport grows to desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.getByRole("button", { name: "Buka navigasi" }).click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
});
