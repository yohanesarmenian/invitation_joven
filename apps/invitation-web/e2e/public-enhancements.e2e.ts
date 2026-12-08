import { MOCK_API_ORIGIN } from "./harness";
import { expect, test } from "@playwright/test";
test.use({ screenshot: "off", trace: "off" });
test.beforeEach(async ({ page, request }) => {
  await request.post(`${MOCK_API_ORIGIN}/__reset`);
  await page.goto(`/i/${"A".repeat(43)}`);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
});
test("calendar link serves the eligible event instant without invitation or QR credentials", async ({
  page,
}) => {
  const event = page
      .locator(".event-card")
      .filter({ hasText: "Holy Matrimony Test" }),
    link = event.getByRole("link", { name: "Tambahkan ke kalender" });
  // A server URL (not a blob) lets iOS open its native "Add to Calendar" sheet.
  await expect(link).toHaveAttribute(
    "href",
    new RegExp(`^/i/${"A".repeat(43)}/calendar/[^/]+$`),
  );
  await expect(link).not.toHaveAttribute("download");
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.headers()["content-type"]).toBe(
    "text/calendar; charset=utf-8",
  );
  expect(response.headers()["cache-control"]).toBe("no-store");
  const downloadEvent = page.waitForEvent("download");
  await link.click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("holy-matrimony-test.ics");
  const stream = await download.createReadStream();
  let content = "";
  for await (const chunk of stream!) content += String(chunk);
  expect(content).toContain("DTSTART:20270109T010000Z");
  expect(content).toContain("Test Church");
  expect(content.includes("A".repeat(43))).toBe(false);
  expect(content.includes("qrPayload")).toBe(false);
  expect(content.includes("URL:")).toBe(false);
  // The page cannot confirm the calendar opened (in-app webviews may block it), so offer a fallback.
  await expect(event.getByRole("status")).toContainText(
    "Jika kalender tidak terbuka",
  );
  const fallback = event.getByRole("link", { name: /Google Calendar/ });
  await expect(fallback).toBeVisible();
  await expect(fallback).toHaveAttribute(
    "href",
    /^https:\/\/calendar\.google\.com\/calendar\/render\?.*dates=20270109T010000Z/,
  );
  await expect(fallback).not.toHaveAttribute("href", /AAAA/);
  await expect(page.getByText("Parking guide deferred")).toHaveCount(0);
});

test("calendar route answers 404 for unknown events and unavailable invitations", async ({
  page,
}) => {
  for (const path of [
    `/i/${"A".repeat(43)}/calendar/unknown-event`,
    `/i/${"B".repeat(43)}/calendar/unknown-event`,
    "/i/not-a-credential/calendar/unknown-event",
  ])
    expect((await page.request.get(path)).status()).toBe(404);
});

test.describe("on Android", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  // Android calendar apps do not import .ics files, so go straight to Google Calendar.
  test("calendar opens Google Calendar with the event prefilled", async ({
    page,
  }) => {
    const link = page
      .locator(".event-card")
      .filter({ hasText: "Holy Matrimony Test" })
      .getByRole("link", { name: "Tambahkan ke kalender" });
    await expect(link).toHaveAttribute(
      "href",
      /^https:\/\/calendar\.google\.com\/calendar\/render\?.*dates=20270109T010000Z/,
    );
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).not.toHaveAttribute("href", /AAAA/);
  });
});

test("personal invitation pages ask search engines not to index them", async ({
  page,
}) => {
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("countdown seconds visibly advance while the page stays open", async ({
  page,
}) => {
  const seconds = page.locator('[data-countdown-unit="seconds"]');
  await expect(seconds).toBeVisible();
  await page.clock.install();
  const before = await seconds.textContent();
  await page.clock.fastForward(3000);
  await expect(seconds).not.toHaveText(before!);
  await expect(page.locator(".countdown-part")).toHaveCount(4);
});
test("gallery contains keyboard focus, navigates photos and restores its trigger on Escape", async ({
  page,
}) => {
  const trigger = page.getByRole("button", {
    name: "Lihat foto pranikah 1",
    exact: true,
  });
  await trigger.click();
  const modal = page.getByRole("dialog", { name: "Penampil foto pranikah" });
  await expect(modal).toBeVisible();
  await expect(
    modal.getByRole("button", { name: "Tutup galeri foto" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    modal.getByRole("button", { name: "Foto Berikutnya" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(modal.getByText("Foto 2 dari 6", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
test("gallery locks page scroll and restores its trigger even when the click did not focus it", async ({
  page,
}) => {
  const trigger = page.getByRole("button", {
    name: "Lihat foto pranikah 2",
    exact: true,
  });
  // Safari does not focus buttons on click; dispatchEvent reproduces that.
  await trigger.dispatchEvent("click");
  const modal = page.getByRole("dialog", { name: "Penampil foto pranikah" });
  await expect(modal).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden");
  await page.keyboard.press("Escape");
  await expect(modal).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
});
for (const width of [360, 390, 412])
  test(`enhancements fit ${width}px and reduced motion`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(
      page.getByRole("region", {
        name: "Menghitung hari menuju momen bahagia",
      }),
    ).toBeVisible();
    await page
      .getByRole("button", {
        name: "Lihat foto pranikah 4",
        exact: true,
      })
      .click();
    const modal = page.getByRole("dialog", {
      name: "Penampil foto pranikah",
    });
    const box = await modal.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
