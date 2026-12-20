import { expect, test, type Page } from "@playwright/test";
import { MOCK_API_ORIGIN } from "./harness";

const NO_RSVP_PATH = `/i/${"N".repeat(43)}`;
const MIXED_RSVP_PATH = `/i/${"X".repeat(43)}`;

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_API_ORIGIN}/__reset`)).status()).toBe(204);
});

test("a Pemberkatan-only guest is welcomed without an RSVP request", async ({
  page,
}) => {
  await open(page, NO_RSVP_PATH);
  const section = page.locator(".rsvp-information-section");
  await expect(section).toContainText("Kami menantikan kehadiran Anda.");
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  await expect(page.locator("#rsvp-title")).toHaveCount(0);
  await expect(page.getByText(/Mohon konfirmasi|Paling lambat/)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Pemberkatan", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: /Ucapan untuk Jo/ }),
  ).toBeAttached();

  await page
    .locator("#couple-title")
    .evaluate((heading) =>
      heading.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  await expect(page.locator(".invitation-sticky-rsvp")).toHaveCount(0);
});

test("a mixed invitation offers only the reception in the RSVP form", async ({
  page,
  request,
}) => {
  await open(page, MIXED_RSVP_PATH);
  await expect(
    page.getByRole("heading", { name: "Pemberkatan", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Reception Test", exact: true }),
  ).toBeVisible();

  const form = page.getByRole("form", { name: "RSVP Anda" });
  await form.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await expect(
    form.getByText("Sesi untuk undangan ini: Reception Test."),
  ).toBeVisible();
  await expect(form.getByText("Pemberkatan")).toHaveCount(0);
  await expect(form.getByRole("radio", { name: "Kedua sesi" })).toHaveCount(0);

  await form.getByRole("button", { name: "Kirim RSVP" }).click();
  await expect(
    page.getByRole("heading", { name: "Terima Kasih!" }),
  ).toBeVisible();
  const state = await (
    await request.get(`${MOCK_API_ORIGIN}/__rsvp-state`)
  ).json();
  expect(state.requests[0].eventSelections).toEqual([
    { eventId: "event-test-2", attending: true, expectedAttendeeCount: 1 },
  ]);
});
