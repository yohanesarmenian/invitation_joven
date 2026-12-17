import { expect, test, type Page } from "@playwright/test";

const editPath = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit";
const detailPath = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(heading(page, "Dashboard")).toBeVisible();
}
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });
const sidebarLink = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name, exact: true });
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", {
    name: "Buang perubahan yang belum disimpan?",
  });
const stay = (page: Page) =>
  discardDialog(page).getByRole("button", { name: "Batal", exact: true });
const discard = (page: Page) =>
  discardDialog(page).getByRole("button", { name: "Buang perubahan" });

/** Opens a page holding an invitation form once its navigation guard is listening. */
async function openForm(page: Page, email: string, path: string) {
  await login(page, email);
  await page.goto(path);
  await page.waitForFunction(() => history.state?.adminEditorSentinel);
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser page error");
  });
});

test("a dirty invitation edit asks before a sidebar link leaves; a clean one leaves at once", async ({
  page,
}) => {
  await openForm(page, "dirty-edit-link@example.com", editPath);
  // Clean form: no dialog.
  await sidebarLink(page, "Ucapan").click();
  await expect(heading(page, "Ucapan")).toBeVisible();
  await expect(discardDialog(page)).toHaveCount(0);

  await page.goto(editPath);
  await page.waitForFunction(() => history.state?.adminEditorSentinel);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  const notes = page.getByLabel("Catatan internal");
  await notes.fill("Catatan belum disimpan");
  const link = sidebarLink(page, "Ucapan");
  await link.click();
  await expect(discardDialog(page)).toBeVisible();
  await stay(page).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${editPath}$`));
  await expect(notes).toHaveValue("Catatan belum disimpan");
  // Staying returns focus to the control that started the leave.
  await expect(link).toBeFocused();

  await link.click();
  await discard(page).click();
  await expect(heading(page, "Ucapan")).toBeVisible();
  await expect(page).toHaveURL(/\/messages$/);
});

test("browser Back on a dirty invitation edit asks first", async ({ page }) => {
  await openForm(page, "dirty-edit-back@example.com", editPath);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  const notes = page.getByLabel("Catatan internal");
  await notes.fill("Catatan belum disimpan");
  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
  await stay(page).click();
  await expect(page).toHaveURL(new RegExp(`${editPath}$`));
  await expect(notes).toHaveValue("Catatan belum disimpan");
  // Back has no opener on the page, so focus returns to the field being edited.
  await expect(notes).toBeFocused();

  await page.goBack();
  await discard(page).click();
  await expect(heading(page, "Dashboard")).toBeVisible();
});

test("browser Back on a phone asks before a dirty invitation edit is lost", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openForm(page, "dirty-edit-phone@example.com", editPath);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  const notes = page.getByLabel("Catatan internal");
  await notes.fill("Catatan belum disimpan");
  await page.goBack();
  await stay(page).click();
  await expect(notes).toHaveValue("Catatan belum disimpan");
  await page.goBack();
  await discard(page).click();
  await expect(heading(page, "Dashboard")).toBeVisible();
});

test("the edit form's Batal asks first, and a save never prompts", async ({
  page,
}) => {
  await openForm(page, "dirty-edit-cancel@example.com", editPath);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  const notes = page.getByLabel("Catatan internal");
  await notes.fill("Catatan belum disimpan");
  const cancel = page
    .locator("form")
    .getByRole("link", { name: "Batal", exact: true });
  await cancel.click();
  await stay(page).click();
  await expect(notes).toHaveValue("Catatan belum disimpan");
  await expect(cancel).toBeFocused();
  await cancel.click();
  await discard(page).click();
  await expect(page).toHaveURL(new RegExp(`${detailPath}$`));

  // A confirmed save leaves without the in-app dialog or the browser's prompt.
  const prompts: string[] = [];
  page.on("dialog", (dialog) => {
    prompts.push(dialog.type());
    void dialog.dismiss();
  });
  await page.goto(editPath);
  await page.waitForFunction(() => history.state?.adminEditorSentinel);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await notes.fill("Catatan tersimpan");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page).toHaveURL(/\?updated=1$/);
  await expect(discardDialog(page)).toHaveCount(0);
  expect(prompts).toEqual([]);
});

test("a dirty create form asks before leaving and lets go once the invitation exists", async ({
  page,
}) => {
  await openForm(page, "msgtpl-dirty-create@example.com", "/invitations/new");
  const name = page.getByLabel("Nama lengkap", { exact: true });
  await name.fill("Tamu belum disimpan");
  await sidebarLink(page, "Ucapan").click();
  await stay(page).click();
  await expect(name).toHaveValue("Tamu belum disimpan");

  await page
    .getByRole("group", { name: "Acara", exact: true })
    .getByRole("checkbox", { name: "Ceremony" })
    .check();
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Undangan berhasil dibuat" }),
  ).toBeVisible();
  await sidebarLink(page, "Ucapan").click();
  await expect(heading(page, "Ucapan")).toBeVisible();
  await expect(discardDialog(page)).toHaveCount(0);
});
