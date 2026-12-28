import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { MOCK_API_ORIGIN } from "./harness";

const PATH = `/i/${"A".repeat(43)}`;

async function open(page: Page) {
  await page.goto(PATH);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
}

async function turnOffGuestRsvp(request: APIRequestContext) {
  const response = await request.post(`${MOCK_API_ORIGIN}/__rsvp-fixture`, {
    data: { guestSelfServiceDisabled: true },
  });
  expect(response.status()).toBe(200);
}

async function expectNoRsvp(page: Page) {
  await expect(page.locator(".rsvp-information-section")).toContainText(
    "Kami menantikan kehadiran Anda.",
  );
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  await expect(page.locator("#rsvp-title")).toHaveCount(0);
  await expect(
    page.getByText(/Mohon konfirmasi|Paling lambat|Batas/),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Ubah konfirmasi|Kirim RSVP/ }),
  ).toHaveCount(0);
  await page
    .locator("#couple-title")
    .evaluate((heading) =>
      heading.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  await expect(page.locator(".invitation-sticky-rsvp")).toHaveCount(0);
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API_ORIGIN}/__reset`)).status()).toBe(204);
});

test("an ordinary invitation keeps the RSVP form", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toBeVisible();
});

test("a guest whose RSVP the OWNER turned off sees no RSVP, even after refresh", async ({
  page,
  request,
}) => {
  await turnOffGuestRsvp(request);
  await open(page);
  await expectNoRsvp(page);
  await page.reload();
  await open(page);
  await expectNoRsvp(page);
});

test("a stale submit after the OWNER turned off RSVP shows the closed notice", async ({
  page,
  request,
}) => {
  await open(page);
  const form = page.getByRole("form", { name: "RSVP Anda" });
  await form.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await form.getByRole("radio", { name: "Kedua sesi" }).check();
  await turnOffGuestRsvp(request);
  await form.getByRole("button", { name: "Kirim RSVP" }).click();
  await expect(page.getByText("RSVP tidak diperlukan")).toBeVisible();
  await page.reload();
  await open(page);
  await expectNoRsvp(page);
});

test("phones show the invitation without RSVP", async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await turnOffGuestRsvp(request);
  await open(page);
  await expectNoRsvp(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
