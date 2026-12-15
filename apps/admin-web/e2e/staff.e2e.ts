import { expect, test, type Page } from "@playwright/test";
import { chooseOption } from "./helpers/choose-option";
import { chooseRowAction, openRowMenu } from "./helpers/row-menu";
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
// The sheet preselects the only assignable role, so a plain create makes an invitation manager.
async function openCreateSheet(page: Page) {
  await page.getByRole("button", { name: "Tambah staf", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Tambah staf" });
  await expect(
    sheet.getByRole("checkbox", { name: /Admin undangan/ }),
  ).toBeChecked();
  return sheet;
}
const staffRow = (page: Page, email: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: new RegExp(email) }),
  });
const confirmDialog = (page: Page) => page.getByRole("alertdialog");
test("OWNER creates, disables, activates and resets staff with one-time credentials", async ({
  page,
}) => {
  await login(page);
  await page.goto("/settings/staff");
  await openCreateSheet(page);
  await page.getByLabel("Email staf").fill("venue-operator@example.com");
  await page
    .getByRole("button", { name: "Buat akun staf", exact: true })
    .click();
  const secret = page.getByRole("region", { name: "Akses sementara" });
  await expect(secret).toContainText("synthetic temporary password");
  await expect(
    staffRow(page, "venue-operator@example.com").getByText("Admin undangan"),
  ).toBeVisible();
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
  await openCreateSheet(page);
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

test("the primary owner sees protected rows and can change additional owners", async ({
  page,
}) => {
  await login(page, "primary-view-owner@example.com");
  await page.goto("/settings/staff");
  const self = staffRow(page, "primary-view-owner@example.com");
  await expect(self.getByText("Pemilik utama", { exact: true })).toBeVisible();
  await expect(self.getByText("Anda", { exact: true })).toBeVisible();
  await expect(
    self.getByText("Akun pemilik utama dilindungi dan tidak dapat diubah."),
  ).toBeVisible();
  await expect(self.getByRole("button", { name: /^Aksi untuk / })).toHaveCount(
    0,
  );
  const coOwner = staffRow(page, "co-owner@example.com");
  await expect(
    coOwner.getByText("Pemilik tambahan", { exact: true }),
  ).toBeVisible();
  const coMenu = await openRowMenu(coOwner);
  await expect(coMenu.getByRole("menuitem")).toHaveText([
    "Cabut kepemilikan",
    "Nonaktifkan",
    "Atur ulang kata sandi",
  ]);
  await page.keyboard.press("Escape");
  const managerMenu = await openRowMenu(
    staffRow(page, "eligible-manager@example.com"),
  );
  await expect(managerMenu.getByRole("menuitem")).toHaveText([
    "Ubah peran",
    "Jadikan pemilik",
    "Nonaktifkan",
    "Atur ulang kata sandi",
  ]);
  await page.keyboard.press("Escape");
  await expect(
    staffRow(page, "retired-guest@example.com").getByText("Pengelola tamu"),
  ).toBeVisible();
});

test("an additional owner cannot change owners or promote anyone", async ({
  page,
}) => {
  await login(page, "additional-owner-view@example.com");
  await page.goto("/settings/staff");
  const primary = staffRow(page, "primary-owner@example.com");
  await expect(
    primary.getByText("Pemilik utama", { exact: true }),
  ).toBeVisible();
  await expect(
    primary.getByText("Akun pemilik utama dilindungi dan tidak dapat diubah."),
  ).toBeVisible();
  const self = staffRow(page, "additional-owner-view@example.com");
  await expect(
    self.getByText("Pemilik tambahan", { exact: true }),
  ).toBeVisible();
  await expect(
    self.getByText("Akun Anda sendiri tidak dapat diubah dari halaman ini."),
  ).toBeVisible();
  const menu = await openRowMenu(
    staffRow(page, "eligible-manager@example.com"),
  );
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Ubah peran",
    "Nonaktifkan",
    "Atur ulang kata sandi",
  ]);
});

test("promotion asks for the owner's password, keeps the dialog on a wrong one, and revokes back to Admin undangan", async ({
  page,
}) => {
  await login(page, "promote-owner@example.com");
  await page.goto("/settings/staff");
  const row = staffRow(page, "eligible-manager@example.com");
  await chooseRowAction(row, "Jadikan pemilik");
  const dialog = confirmDialog(page);
  const password = dialog.getByLabel("Kata sandi Anda");
  await password.fill("wrong synthetic password");
  await dialog
    .getByRole("button", { name: "Jadikan pemilik", exact: true })
    .click();
  await expect(
    dialog.getByText("Masukkan kata sandi akun Anda yang benar."),
  ).toBeVisible();
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await password.fill("synthetic test password");
  await password.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(
    row.getByText("Pemilik tambahan", { exact: true }),
  ).toBeVisible();

  await chooseRowAction(row, "Cabut kepemilikan");
  await expect(dialog).toContainText("Akun ini kembali menjadi Admin undangan");
  await dialog.getByLabel("Kata sandi Anda").fill("synthetic test password");
  await dialog
    .getByRole("button", { name: "Cabut kepemilikan", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(row.getByText("Admin undangan", { exact: true })).toBeVisible();
  await expect(row.getByText("Pemilik tambahan", { exact: true })).toHaveCount(
    0,
  );
});

test("roles edit replaces a retired role and filters keep their place in the URL", async ({
  page,
}) => {
  await login(page, "roles-edit-owner@example.com");
  await page.goto("/settings/staff");
  const row = staffRow(page, "retired-guest@example.com");
  await chooseRowAction(row, "Ubah peran");
  const sheet = page.getByRole("dialog", { name: "Ubah peran" });
  const save = sheet.getByRole("button", { name: "Simpan peran" });
  await expect(save).toBeDisabled();
  await sheet.getByRole("checkbox", { name: /Pengelola tamu/ }).uncheck();
  await save.click();
  await expect(sheet.getByText("Pilih minimal satu peran.")).toBeVisible();
  await sheet.getByRole("checkbox", { name: /Admin undangan/ }).check();
  await save.click();
  await expect(sheet).toHaveCount(0);
  await expect(row.getByText("Admin undangan", { exact: true })).toBeVisible();

  await chooseOption(page, "Peran", "Pemilik");
  await expect(page).toHaveURL(/\/settings\/staff\?role=OWNER$/);
  await expect(staffRow(page, "retired-guest@example.com")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Peran" })).toHaveText(
    "Pemilik",
  );
  await expect(staffRow(page, "co-owner@example.com")).toBeVisible();
  await expect(staffRow(page, "eligible-manager@example.com")).toHaveCount(0);
});

test("a change made elsewhere first is reported and the list reloads", async ({
  page,
}) => {
  await login(page, "stale-owner@example.com");
  const other = await page.context().newPage();
  await Promise.all([
    page.goto("/settings/staff"),
    other.goto("/settings/staff"),
  ]);
  await chooseRowAction(
    staffRow(other, "eligible-manager@example.com"),
    "Nonaktifkan",
  );
  await confirmDialog(other)
    .getByRole("button", { name: "Nonaktifkan akun", exact: true })
    .click();
  await expect(
    staffRow(other, "eligible-manager@example.com").getByText("Nonaktif", {
      exact: true,
    }),
  ).toBeVisible();

  const row = staffRow(page, "eligible-manager@example.com");
  await chooseRowAction(row, "Atur ulang kata sandi");
  await confirmDialog(page)
    .getByRole("button", { name: "Atur ulang kata sandi", exact: true })
    .click();
  await expect(
    page.getByText(/Data ini baru diubah di tempat lain/),
  ).toBeVisible();
  await expect(row.getByText("Nonaktif", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Akses sementara" }),
  ).toHaveCount(0);
});
