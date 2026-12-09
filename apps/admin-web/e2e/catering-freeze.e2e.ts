import { expect, test } from "@playwright/test";

const totals = {
  households: 0,
  namedInvitees: 0,
  accepted: 0,
  declined: 0,
  pending: 0,
  events: [
    {
      id: "event-1",
      name: "Resepsi",
      expected: 0,
      rsvpExpected: 0,
      capacityAdjustment: 0,
      actual: 0,
      partialHouseholds: 0,
      walkinActual: 0,
    },
  ],
};

test("catering freeze explains a refreshed session after CSRF rejection", async ({
  page,
}) => {
  await page.route(/\/api\/admin\/reports\/catering\/live/, (route) =>
    route.fulfill({
      json: {
        generatedAt: new Date().toISOString(),
        eventId: null,
        includeArchived: false,
        totals,
      },
    }),
  );
  await page.route(/\/api\/admin\/reports\/catering\/snapshots$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: [] })
      : route.fulfill({
          status: 403,
          json: {
            error: {
              code: "CSRF_INVALID",
              message: "Synthetic",
              details: null,
            },
          },
        }),
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Ringkasan", exact: true }),
  ).toBeVisible();
  await page.goto("/reports");
  await page
    .getByRole("button", { name: "Simpan jumlah tamu sebagai versi resmi" })
    .click();
  await expect(
    page.getByText("Sesi diperbarui. Simpan versi resmi sekali lagi."),
  ).toBeVisible();
});
