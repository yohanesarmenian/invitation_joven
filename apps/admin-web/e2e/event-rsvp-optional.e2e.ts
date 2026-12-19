import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";

// no-rsvp-*: the mock turns RSVP off for Pemberkatan (Wedding ceremony on the dashboard).
async function login(page: Page, email = "no-rsvp@example.com") {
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
const row = (page: Page, name: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("rowheader").filter({ hasText: name }),
  });

test("switching RSVP off for an answered event asks first, then saves the flag", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await expect(row(page, "Pemberkatan")).toContainText("Tanpa RSVP");
  await expect(row(page, "Resepsi")).not.toContainText("Tanpa RSVP");

  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/admin/event-management/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 409,
      json: { error: { code: "CONFLICT", message: "Synthetic conflict" } },
    });
  });
  await chooseRowAction(row(page, "Resepsi"), "Ubah");
  const sheet = page.getByRole("dialog", { name: "Ubah acara" });
  const required = sheet.getByLabel("Perlu RSVP", { exact: true });
  await expect(required).toBeChecked();
  await expect(sheet).toContainText(
    "Jika aktif, tamu acara ini diminta mengonfirmasi kehadiran.",
  );
  await required.uncheck();
  await sheet
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  const confirm = page.getByRole("alertdialog", {
    name: "Matikan RSVP untuk Resepsi?",
  });
  await expect(confirm).toContainText(
    "8 jawaban RSVP untuk acara ini tetap tersimpan sebagai riwayat. Tamu tidak akan diminta menjawab lagi.",
  );
  expect(bodies).toHaveLength(0);
  const put = page.waitForResponse(
    (response) => response.request().method() === "PUT",
  );
  await confirm
    .getByRole("button", { name: "Matikan RSVP", exact: true })
    .click();
  await put;
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ rsvpRequired: false, isActive: true });
});

test("Undangan marks invitations that need no RSVP and counts them in a tab", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  const tab = page.getByRole("link", { name: /^Tanpa RSVP/ });
  await expect(tab).toContainText("1");
  await tab.click();
  await expect(page).toHaveURL(/rsvpStatus=NOT_REQUIRED/);
  // The tab counts active invitations; the list also keeps the archived one.
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Soedarsono" })).toContainText(
    "Tanpa RSVP",
  );
  await expect(rows.filter({ hasNotText: "Tanpa RSVP" })).toHaveCount(0);
});

test("owners whose events all ask for RSVP see no Tanpa RSVP tab", async ({
  page,
}) => {
  await login(page, "owner@example.com");
  await page.goto("/invitations");
  await expect(
    page.getByRole("link", { name: /^Belum menjawab/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^Tanpa RSVP/ })).toHaveCount(0);
});

test("Dashboard counts invitations without RSVP apart from pending", async ({
  page,
}) => {
  await login(page);
  const progress = page
    .locator("dl > div")
    .filter({ has: page.locator("dt", { hasText: /^Tanpa RSVP$/ }) });
  await expect(progress.locator("dd")).toHaveText(/^1 \(/);
  await expect(
    page.getByText("13 dari 15 undangan sudah dijawab"),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Wedding ceremony" }),
  ).toContainText("Tanpa RSVP");
});
