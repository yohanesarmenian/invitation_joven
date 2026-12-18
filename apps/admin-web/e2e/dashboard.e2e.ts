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
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  for (const [label, value] of [
    ["Undangan aktif", "16"],
    ["Sudah dibuka", "12"],
    ["Belum dibuka", "4"],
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
  const attendance = page.getByRole("table", { name: "Akan hadir per acara" });
  await expect(attendance.getByRole("columnheader")).toHaveText([
    "Acara",
    "Sudah pasti hadir",
    "Belum menjawab",
    "Perkiraan total",
  ]);
  await expect(attendance.locator("tbody tr")).toHaveText([
    "Wedding ceremony11 orang · 5 undangan3 undangan · ± 7 orang± 18 orang",
    // Every pending invitation answered: the total is exact.
    "Reception6 orang · 4 undangan0 undangan6 orang",
  ]);
  await expect(
    page.getByText(
      "Perkiraan menganggap pasangan dan anak ikut. Angka berubah saat tamu menjawab.",
    ),
  ).toBeVisible();
  const nav = page.getByRole("navigation");
  for (const [label, path] of [
    ["Dashboard", "/"],
    ["Undangan", "/invitations"],
    ["RSVP", "/rsvps"],
    ["Ucapan", "/messages"],
  ])
    await expect(
      nav.getByRole("link", { name: label!, exact: true }),
    ).toHaveAttribute("href", path!);
  await expect(
    nav.getByRole("link", { name: "Dashboard", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByText("13 dari 16 undangan sudah dijawab", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Lihat 3 yang belum menjawab" }),
  ).toHaveAttribute("href", "/invitations?status=ACTIVE&rsvpStatus=PENDING");
});
test("invitation count rows link to their filtered lists with a visible focus ring", async ({
  page,
}) => {
  await login(page);
  const card = page
    .getByTestId("metric")
    .filter({ has: page.getByText("Belum dibuka", { exact: true }) });
  const link = card.getByRole("link", { name: "Belum dibuka" });
  await expect(link).toHaveAttribute(
    "href",
    "/invitations?status=ACTIVE&opening=unopened",
  );
  await link.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await expect(card).toHaveCSS("outline-style", "solid");
  // It looks clickable: a trailing chevron, and the row tints on hover.
  await expect(card.locator("svg.lucide-chevron-right")).toBeVisible();
  const background = await card.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await link.hover();
  await expect(card).not.toHaveCSS("background-color", background);
  // The whole row is the target, not just its label.
  const box = (await card.boundingBox())!;
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8);
  await expect(page).toHaveURL(
    /\/invitations\?status=ACTIVE&opening=unopened$/,
  );
  await expect(
    page.getByRole("heading", { name: "Undangan", exact: true }),
  ).toBeVisible();
});
test("zero and empty attendance remain valid data", async ({ page }) => {
  await login(page, "dashboard-empty@example.com");
  await expect(page.locator("dd")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.getByTestId("metric").getByRole("link")).toHaveCount(0);
  await expect(page.getByText("Belum ada undangan aktif")).toBeVisible();
  // The empty state owns both next steps; the header action hides.
  await expect(
    page.getByRole("link", { name: "Buat undangan", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.locator("[data-slot=empty]").getByRole("link", {
      name: "Buat undangan",
      exact: true,
    }),
  ).toHaveAttribute("href", "/invitations/new");
  await expect(
    page.getByRole("link", { name: "Impor undangan", exact: true }),
  ).toHaveAttribute("href", "/invitations/import");
  await expect(page.getByText("Belum ada acara aktif")).toBeVisible();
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
    // Only temporary failures retry. The dashboard is the home, so access
    // denied names who can help instead of linking back here.
    const forbidden = title === "Akses tidak tersedia";
    if (forbidden) {
      await expect(
        page.getByText("Minta pemilik undangan memeriksa akses akun Anda."),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Buka halaman utama" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Buat undangan", exact: true }),
      ).toHaveCount(0);
    } else
      await expect(
        page.getByRole("link", { name: "Coba lagi" }),
      ).toHaveAttribute("href", "/");
    await expect(page.getByRole("link", { name: "Coba lagi" })).toHaveCount(
      forbidden ? 0 : 1,
    );
    await expect(page.getByText("Private backend diagnostic")).toHaveCount(0);
  });
test("dashboard 401 ends the session", async ({ page }) => {
  await login(page, "dashboard-ended@example.com");
  await expect(page.getByText("Anda perlu masuk lagi.")).toBeVisible();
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
    // The follow-up shows without scrolling, not below the counts.
    await expect(
      page.getByRole("link", { name: "Lihat 3 yang belum menjawab" }),
    ).toBeInViewport();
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
        page.getByRole("link", { name: "Dashboard", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.click();
      await page.getByRole("link", { name: "Dashboard", exact: true }).click();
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
  await page.getByRole("button", { name: "Buka/tutup menu" }).click();
  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("dialog", { name: "Menu" })).toHaveCount(0);
});
