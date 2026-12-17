import { expect, test, type Page, type Route } from "@playwright/test";
import { chooseOption } from "./helpers/choose-option";
import { optionFields, templatePreview } from "./helpers/import-templates";
import { mockTemplateIds } from "./mock-message-templates";

// msgtpl-down-once-*: the first library read fails, "Coba lagi" loads it. msgtpl-error-*: it always fails.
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
const unavailable = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "Daftar template gagal dimuat." });
const retry = (page: Page) =>
  unavailable(page).getByRole("button", { name: "Coba lagi" });
// The editor's Back guard is armed once the form has hydrated.
const hydrated = (page: Page) =>
  page.waitForFunction(() => history.state?.adminEditorSentinel);
const field = (page: Page) =>
  page.getByRole("combobox", { name: "Template pesan" });

test("create waits for the template list instead of silently using pesan umum", async ({
  page,
}) => {
  const posts: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/admin/invitations"
    )
      posts.push(request.postDataJSON());
  });
  await login(page, "msgtpl-down-once-create@example.com");
  await page.goto("/invitations/new");
  await hydrated(page);
  await expect(unavailable(page)).toContainText(
    "Isian Anda tetap ada; undangan bisa dibuat setelah daftar dimuat.",
  );
  await expect(field(page)).toHaveCount(0);
  await expect(page.getByText("Pakai pesan umum")).toHaveCount(0);
  const name = page.getByLabel("Nama lengkap", { exact: true });
  await name.fill("Tamu tertunda");
  await page
    .getByRole("group", { name: "Acara", exact: true })
    .getByRole("checkbox", { name: "Ceremony" })
    .check();
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByText(
      "Undangan belum dibuat. Muat daftar template dengan Coba lagi, lalu buat undangan.",
    ),
  ).toBeVisible();
  expect(posts).toEqual([]);

  await retry(page).click();
  await expect(unavailable(page)).toHaveCount(0);
  await expect(field(page)).toHaveText("Pakai pesan umum");
  await expect(field(page)).toBeFocused();
  await expect(name).toHaveValue("Tamu tertunda");
  await chooseOption(page, "Template pesan", "Teman Kantor");
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Undangan berhasil dibuat" }),
  ).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({
    messageTemplateId: mockTemplateIds.friends,
  });
});

test("edit keeps the saved template while the list is unavailable", async ({
  page,
}) => {
  const editPath = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit";
  await login(page, "msgtpl-down-once-edit@example.com");
  await page.goto(editPath);
  await hydrated(page);
  await expect(unavailable(page)).toContainText(
    "Template tersimpan (Keluarga Pria) tidak berubah saat Anda menyimpan.",
  );
  await expect(field(page)).toHaveCount(0);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await page.getByLabel("Catatan internal").fill("Disimpan tanpa daftar");
  const patch = page.waitForRequest(
    (candidate) => candidate.method() === "PATCH",
  );
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  const body = (await patch).postDataJSON();
  expect(body).toMatchObject({ notes: "Disimpan tanpa daftar" });
  expect(body).not.toHaveProperty("messageTemplateId");
  await expect(page).toHaveURL(/updated=1/);

  // The next read loads; the saved assignment was not overwritten.
  await page.goto(editPath);
  await page
    .getByRole("button", { name: "Nama di undangan dan pesan", exact: true })
    .click();
  await expect(field(page)).toHaveText("Keluarga Pria");
});

test("edit retry brings back the select with the saved template and keeps other edits", async ({
  page,
}) => {
  await login(page, "msgtpl-down-once-edit-retry@example.com");
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000003/edit");
  await hydrated(page);
  await expect(unavailable(page)).toContainText(
    "Template tersimpan (Teman Kantor)",
  );
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  const notes = page.getByLabel("Catatan internal");
  await notes.fill("Belum disimpan");
  await retry(page).click();
  await expect(field(page)).toHaveText("Teman Kantor");
  await expect(field(page)).toBeFocused();
  await expect(notes).toHaveValue("Belum disimpan");
});

test("import stays usable without the template list and offers template choices after retry", async ({
  page,
}) => {
  const sent: Record<string, string>[] = [];
  await page.route(
    "**/api/admin/imports/guest/validate",
    async (route: Route) => {
      const fields = await optionFields(route.request());
      sent.push(fields);
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(templatePreview(fields)),
      });
    },
  );
  await login(page, "msgtpl-down-once-import@example.com");
  await page.goto("/invitations/import");
  await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
  await expect(unavailable(page)).toContainText(
    "Template bawaan dan pilihan untuk nama template di file tersedia setelah daftar dimuat. File yang dipilih tetap ada.",
  );
  await expect(
    page.getByRole("combobox", { name: "Template default" }),
  ).toHaveCount(0);
  await chooseOption(page, "Pihak bawaan", "Mempelai Wanita");
  await page
    .locator('input[type="file"]')
    .setInputFiles("e2e/fixtures/import.csv");
  await page.getByRole("button", { name: "Periksa file", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Pratinjau undangan" }),
  ).toBeVisible();
  expect(sent[0]).toEqual({ defaultSide: "BRIDE" });
  // Unknown names stay unresolved rows; no pesan umum mapping is offered without the list.
  await expect(page.getByTestId("unresolved-templates")).toHaveCount(0);

  await retry(page).click();
  await expect(unavailable(page)).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Template default" }),
  ).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Pihak bawaan" })).toHaveText(
    "Mempelai Wanita",
  );
  await expect(page.getByText("import.csv", { exact: true })).toBeVisible();
  await expect(page.getByTestId("unresolved-templates")).toBeVisible();
});

test("lists say the template list did not load instead of offering no templates", async ({
  page,
}) => {
  await login(page, "msgtpl-error-lists@example.com");
  await page.goto("/invitations");
  await expect(unavailable(page)).toContainText(
    "Filter template dan penetapan template muncul setelah daftar dimuat.",
  );
  await page
    .getByRole("button", { name: "Filter lainnya", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Kriteria acara" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Template pesan" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
  const dialog = page.getByRole("dialog", { name: "Unduh daftar pesan" });
  await expect(
    dialog
      .getByRole("alert")
      .filter({ hasText: "Daftar template gagal dimuat." }),
  ).toContainText("Unduhan tetap memakai pilihan template dari daftar.");
  await expect(dialog.getByRole("combobox", { name: "Template" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");

  await page.goto("/pengiriman");
  await expect(unavailable(page)).toContainText(
    "Filter template muncul setelah daftar dimuat.",
  );
  await page
    .getByRole("button", { name: "Filter lainnya", exact: true })
    .click();
  await expect(page.getByRole("combobox", { name: "Nomor" })).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Template", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
});
