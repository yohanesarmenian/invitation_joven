import { expect, test, type Page } from "@playwright/test";

// Audit F13/F24/O7: RSVP, Ucapan and Staf share the Undangan list pattern.
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

async function expectListPattern(page: Page) {
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await expect(page.locator("tbody button.bg-primary")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(
    /[0-9a-f]{8}-[0-9a-f]{4}-/,
  );
}

async function expectEmptyPattern(page: Page) {
  await expect(page.locator("[data-slot=empty]")).toBeVisible();
  await expect(page.locator("[data-slot=pagination]")).toHaveCount(0);
  await expect(page.getByText(/Halaman \d+ dari/)).toHaveCount(0);
}

test("Ucapan rows use the shared list pattern", async ({ page }) => {
  await login(page, "message-owner@example.com");
  await page.goto("/messages");
  await expectListPattern(page);
  await expect(page.locator("[data-slot=pagination]")).toBeVisible();
});

test("RSVP rows use the shared list pattern", async ({ page }) => {
  await login(page, "rsvp-owner@example.com");
  await page.goto("/rsvps");
  await expectListPattern(page);
  await expect(page.locator("[data-slot=pagination]")).toBeVisible();
});

test("empty Ucapan and RSVP lists show one empty state, no pagination", async ({
  page,
}) => {
  await login(page, "message-empty@example.com");
  await page.goto("/messages");
  await expectEmptyPattern(page);
  await page.context().clearCookies();
  await login(page, "rsvp-empty@example.com");
  await page.goto("/rsvps");
  await expectEmptyPattern(page);
});

test("Staf shows an empty state, then a table row with a row menu", async ({
  page,
}) => {
  // A dedicated owner: the mock keeps staff per owner login.
  await login(page, "staff-pattern-owner@example.com");
  // Owners are always listed, so only a filter can empty the list.
  await page.goto("/settings/staff?status=DISABLED");
  await expectEmptyPattern(page);
  // The page action stays in the header; the empty state only offers to clear the filter.
  await expect(
    page.locator("[data-slot=empty]").getByRole("button"),
  ).toHaveText(["Hapus filter"]);
  await expect(page.getByText(/check-in|buku tamu/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await expect(page).toHaveURL("http://localhost:3001/settings/staff");
  await page.getByRole("button", { name: "Tambah staf", exact: true }).click();
  await page.getByLabel("Email staf").fill("list-pattern@example.com");
  await page
    .getByRole("button", { name: "Buat akun staf", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Tutup kata sandi sementara" })
    .click();
  await expect(
    page.getByRole("rowheader", { name: /list-pattern@example\.com/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Aksi untuk list-pattern@example.com" }),
  ).toBeVisible();
  await expectListPattern(page);
});
