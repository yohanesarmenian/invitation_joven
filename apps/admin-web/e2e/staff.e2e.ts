import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";
test.use({ screenshot: "off", trace: "off" });
async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL("http://localhost:3001/login");
}
test("OWNER creates, disables, activates and resets staff with one-time credentials", async ({
  page,
}) => {
  await login(page);
  await page.goto("/settings/staff");
  await page.getByLabel("Email staf").fill("venue-operator@example.com");
  await page
    .getByRole("button", { name: "Buat akun staf", exact: true })
    .click();
  const secret = page.getByRole("region", { name: "Akses sementara" });
  await expect(secret).toContainText("synthetic temporary password");
  await page
    .getByRole("button", { name: "Tutup kata sandi sementara" })
    .click();
  await expect(secret).toHaveCount(0);
  const row = page
    .getByRole("row")
    .filter({ hasText: "venue-operator@example.com" });
  const confirm = (name: string) =>
    page
      .getByRole("alertdialog")
      .getByRole("button", { name, exact: true })
      .click();
  await chooseRowAction(row, "Nonaktifkan");
  await confirm("Nonaktifkan akun");
  await expect(row.getByText("Nonaktif", { exact: true })).toBeVisible();
  await chooseRowAction(row, "Aktifkan");
  await confirm("Aktifkan akun");
  await expect(row.getByText("Aktif", { exact: true })).toBeVisible();
  await chooseRowAction(row, "Atur ulang kata sandi");
  await confirm("Atur ulang kata sandi");
  await expect(secret).toContainText("synthetic replacement password");
  await page.reload();
  await expect(secret).toHaveCount(0);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});
test("uncertain create is not retried and must be reviewed", async ({
  page,
}) => {
  await login(page);
  await page.goto("/settings/staff");
  let writes = 0;
  page.on("request", (r) => {
    if (
      r.method() === "POST" &&
      new URL(r.url()).pathname === "/api/admin/staff"
    )
      writes++;
  });
  await page
    .getByLabel("Email staf")
    .fill("lost-response-operator@example.com");
  await page
    .getByRole("button", { name: "Buat akun staf", exact: true })
    .click();
  await expect(
    page.getByText(/Perubahan akun belum dapat dipastikan/),
  ).toBeVisible();
  expect(writes).toBe(1);
  await page.getByRole("button", { name: "Periksa status akun staf" }).click();
  await expect(
    page.getByRole("rowheader", {
      name: /lost-response-operator@example\.com/,
    }),
  ).toBeVisible();
  expect(writes).toBe(1);
});
test("staff never receives staff-management HTML or fetches the list", async ({
  page,
}) => {
  await login(page, "staff@example.com");
  let requests = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/admin/staff")) requests++;
  });
  await page.goto("/settings/staff");
  await expect(page).toHaveURL("http://localhost:3001/checkin");
  await expect(
    page.getByRole("heading", { name: "Staf", exact: true }),
  ).toHaveCount(0);
  expect(requests).toBe(0);
});
