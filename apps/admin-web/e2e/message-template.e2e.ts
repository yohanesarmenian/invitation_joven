import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { interceptWhatsApp } from "./helpers/whatsapp";
import { chooseOption } from "./helpers/choose-option";
import { deleteDialogLook } from "./helpers/delete-dialog";
import { chooseRowAction, openRowMenu } from "./helpers/row-menu";
import { mockTemplateIds } from "./mock-message-templates";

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

test("a saved message template drives the preview and the copied message", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "template-owner@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByRole("textbox", { name: "Pesan umum" });
  await expect(template).toHaveValue("Dear [Nama],\n\n[LINK UNDANGAN]");
  const save = page.getByRole("button", { name: "Simpan pesan umum" });
  await expect(save).toBeDisabled();

  await template.fill("Halo [nama]!");
  await expect(
    page.getByText("Template belum memuat [LINK UNDANGAN]"),
  ).toBeVisible();
  await template.fill("Halo [nama]! [Acara] [link undangan]");
  await expect(
    page.getByText(
      "Halo Bapak Budi & Ibu Sari! [Acara] https://undangan.contoh/i/budi-sari",
    ),
  ).toBeVisible();
  await save.click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Pesan umum disimpan." }),
  ).toHaveAttribute("data-type", "success");
  await expect(save).toBeDisabled();

  await page.reload();
  await expect(template).toHaveValue("Halo [nama]! [Acara] [link undangan]");

  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page.getByRole("button", { name: "Siapkan pesan WhatsApp" }).click();
  await expect(page.getByLabel("Pratinjau pesan")).toHaveValue(
    /^Halo Greeting 1! \[Acara\] http:\/\/localhost:3000\/i\/\S+$/,
  );
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect
    .poll(clipboard)
    .toMatch(/^Halo Greeting 1! \[Acara\] http:\/\/localhost:3000\/i\//);
  const detailText = await clipboard();

  // The list row menu copies and sends exactly the detail page's message.
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.goto("/invitations");
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "Household 01" }) });
  await chooseRowAction(row, "Salin pesan");
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Pesan WhatsApp disalin." }),
  ).toBeVisible();
  expect(await clipboard()).toBe(detailText);

  const opened = await interceptWhatsApp(page);
  await chooseRowAction(row, "Kirim WhatsApp");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Pratinjau pesan")).toHaveValue(detailText);
  await dialog.getByRole("button", { name: "Buka WhatsApp" }).click();
  await expect.poll(() => opened.length).toBe(1);
  expect(opened[0]!.searchParams.get("text")).toBe(detailText);
});

test("the invitation list downloads the Excel list the API builds", async ({
  page,
}) => {
  await login(page, "xlsx-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
  const dialog = page.getByRole("dialog", { name: "Unduh daftar pesan" });
  // 14 of the mock's 27 invitations are active; the export holds active ones only.
  await expect(dialog.getByTestId("messages-download-count")).toHaveText(
    "14 undangan aktif akan diunduh.",
  );
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Unduh", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("daftar-undangan.xlsx");
  // The mock serves fixed bytes; the API tests cover the workbook itself.
  expect(await readFile((await file.path())!, "utf8")).toBe(
    "mock daftar-undangan workbook",
  );
  await expect(dialog).toBeHidden();
});

test("the export dialog counts and downloads exactly the chosen side and template", async ({
  page,
}) => {
  await login(page, "msgtpl-export@example.com");
  await page.goto("/invitations");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
  const dialog = page.getByRole("dialog", { name: "Unduh daftar pesan" });
  const count = dialog.getByTestId("messages-download-count");
  await expect(count).toHaveText("14 undangan aktif akan diunduh.");
  await chooseOption(dialog, "Template", "Keluarga Pria");
  await expect(count).toHaveText("1 undangan aktif akan diunduh.");
  await chooseOption(dialog, "Pihak", "Mempelai Wanita");
  await expect(count).toHaveText(
    "Tidak ada undangan yang cocok dengan pilihan ini.",
  );
  const submit = dialog.getByRole("button", { name: "Unduh", exact: true });
  await expect(submit).toBeDisabled();
  await chooseOption(dialog, "Pihak", "Mempelai Pria");
  await expect(count).toHaveText("1 undangan aktif akan diunduh.");
  const download = page.waitForEvent("download");
  await submit.click();
  // The mock echoes the query: the file was built from the same filters as the count.
  expect(await readFile((await (await download).path())!, "utf8")).toBe(
    `mock daftar-undangan workbook?side=GROOM&messageTemplate=${mockTemplateIds.family}`,
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
  await chooseOption(dialog, "Template", "Belum ada template (pesan umum)");
  await expect(count).toHaveText("11 undangan aktif akan diunduh.");
});

test("the template library creates, duplicates, archives and sets side defaults", async ({
  page,
}) => {
  await login(page, "msgtpl-library@example.com");
  await page.goto("/settings/message-template");
  const rows = page.getByTestId("message-template-row");
  const row = (name: string) => rows.filter({ hasText: name });
  await expect(rows).toHaveCount(2);
  await expect(row("Keluarga Pria")).toContainText("Default Mempelai Pria");
  await page.getByRole("link", { name: /^Diarsipkan/ }).click();
  await expect(rows).toHaveCount(1);
  await expect(row("Kerabat Lama")).toContainText("Diarsipkan");
  await page.getByRole("link", { name: /^Aktif/ }).click();
  await chooseOption(page, "Pihak template", "Mempelai Pria");
  await expect(rows).toHaveCount(1);
  await chooseOption(page, "Pihak template", "Semua template");
  await expect(rows).toHaveCount(2);
  // "Berlaku untuk semua pihak" keeps only side-less templates; "Semua template" is no filter.
  await chooseOption(page, "Pihak template", "Berlaku untuk semua pihak");
  await expect(rows).toHaveCount(1);
  await expect(row("Teman Kantor")).toContainText("Berlaku untuk semua pihak");
  await page
    .getByRole("searchbox", { name: "Cari nama template" })
    .fill("Keluarga");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Hapus filter" }).click();
  await expect(
    page.getByRole("combobox", { name: "Pihak template" }),
  ).toHaveText("Semua template");
  await expect(rows).toHaveCount(2);

  // Create: a taken name (also among archived templates) stays on the form.
  await page.getByRole("link", { name: "Buat template" }).first().click();
  await expect(page).toHaveURL(/\/settings\/message-template\/new$/);
  const name = page.getByLabel("Nama template");
  await name.fill("kerabat lama");
  await page
    .getByLabel("Isi pesan")
    .fill("Halo [Nama], mampir ya: [LINK UNDANGAN]");
  await expect(page.getByTestId("message-template-preview")).toHaveText(
    "Halo Bapak Budi & Ibu Sari, mampir ya: https://undangan.contoh/i/budi-sari",
  );
  await page.getByRole("button", { name: "Simpan template" }).click();
  await expect(
    page.getByText("Nama ini sudah dipakai template lain"),
  ).toBeVisible();
  await name.fill("Tetangga");
  // A field error clears as soon as the field changes.
  await expect(
    page.getByText("Nama ini sudah dipakai template lain"),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Simpan template" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Template Tetangga dibuat." }),
  ).toBeVisible();
  await expect(row("Tetangga")).toContainText("Berlaku untuk semua pihak");

  // Duplicate pre-fills a new template and never saves on its own.
  await chooseRowAction(row("Keluarga Pria"), "Duplikat");
  await expect(
    page.getByRole("heading", { name: "Duplikat template" }),
  ).toBeVisible();
  await expect(name).toHaveValue("Salinan Keluarga Pria");
  await expect(page.getByRole("combobox", { name: "Pihak" })).toHaveText(
    "Mempelai Pria",
  );
  await page.getByRole("button", { name: "Batal" }).click();
  await expect(rows).toHaveCount(3);

  // A side change that would strand an assigned invitation is refused with a way to see it.
  await row("Keluarga Pria")
    .getByRole("link", { name: "Keluarga Pria" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Keluarga Pria" }),
  ).toBeVisible();
  await chooseOption(page, "Pihak", "Mempelai Wanita");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page.getByText("Pihak belum dapat diganti")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Lihat undangan" }),
  ).toHaveAttribute(
    "href",
    `/invitations?messageTemplate=${mockTemplateIds.family}`,
  );
  await page.getByRole("button", { name: "Batal" }).click();
  await page
    .getByRole("alertdialog", { name: "Buang perubahan?" })
    .getByRole("button", { name: "Buang perubahan" })
    .click();

  // Archive explains that assignments stay put.
  await chooseRowAction(row("Teman Kantor"), "Arsipkan");
  const confirm = page.getByRole("alertdialog", { name: "Arsipkan template?" });
  await expect(confirm).toContainText("Dipakai 1 undangan");
  await expect(confirm).toContainText("tidak dipindahkan ke template lain");
  await expect(
    confirm.getByRole("link", { name: "Lihat undangan" }),
  ).toHaveAttribute(
    "href",
    `/invitations?messageTemplate=${mockTemplateIds.friends}`,
  );
  await confirm.getByRole("button", { name: "Arsipkan template" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Teman Kantor diarsipkan." }),
  ).toBeVisible();
  await expect(row("Teman Kantor")).toHaveCount(0);

  // Side defaults offer only active compatible templates.
  await chooseOption(page, "Bersama", "Tetangga");
  await expect(row("Tetangga")).toContainText("Default Bersama");
  await page.getByRole("combobox", { name: "Mempelai Wanita" }).click();
  await expect(page.getByRole("option", { name: "Keluarga Pria" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("option", { name: "Teman Kantor" })).toHaveCount(
    0,
  );
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: /^Diarsipkan/ }).click();
  await chooseRowAction(row("Teman Kantor"), "Pulihkan");
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Teman Kantor dipulihkan." }),
  ).toBeVisible();
  await expect(row("Teman Kantor")).toHaveCount(0);

  // A template that was no side default can be brought back from the archive toast.
  await page.getByRole("link", { name: /^Aktif/ }).click();
  await chooseRowAction(row("Teman Kantor"), "Arsipkan");
  await page
    .getByRole("alertdialog", { name: "Arsipkan template?" })
    .getByRole("button", { name: "Arsipkan template" })
    .click();
  await expect(row("Teman Kantor")).toHaveCount(0);
  // Older toasts stay in the DOM behind the front one.
  await page
    .locator('[data-sonner-toast][data-visible="true"]')
    .getByRole("button", { name: "Urungkan" })
    .click();
  await expect(row("Teman Kantor")).toHaveCount(1);
});

test("a template changed elsewhere reloads before it can be saved", async ({
  page,
}) => {
  await login(page, "msgtpl-stale@example.com");
  await page.goto(`/settings/message-template/${mockTemplateIds.family}`);
  const body = page.getByLabel("Isi pesan");
  await body.fill("Halo [Nama]: [LINK UNDANGAN]");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page.getByText("Data ini sudah berubah.")).toBeVisible();
  await page.getByRole("button", { name: "Muat versi terbaru" }).click();
  await expect(body).toHaveValue(/Salam hangat, keluarga besar\.$/);
  await body.fill("Halo [Nama]: [LINK UNDANGAN]");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Perubahan template disimpan." }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/message-template$/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("an archived template opens read-only and can be restored in place", async ({
  page,
}) => {
  await login(page, "msgtpl-archived-edit@example.com");
  await page.goto(`/settings/message-template/${mockTemplateIds.old}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Kerabat Lama" }),
  ).toBeVisible();
  await expect(page.getByText("Diarsipkan", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Nama template")).toHaveCount(0);
  await page.getByRole("button", { name: "Pulihkan template" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Kerabat Lama dipulihkan." }),
  ).toBeVisible();
  await expect(page.getByLabel("Nama template")).toHaveValue("Kerabat Lama");
  await expect(page.getByRole("button", { name: "Arsipkan" })).toBeVisible();
});

test("cancelling a changed template asks first and keeps the draft unless it is discarded", async ({
  page,
}) => {
  await login(page, "msgtpl-cancel@example.com");
  const library = /\/settings\/message-template$/;
  const rows = page.getByTestId("message-template-row");
  const name = page.getByLabel("Nama template");
  const body = page.getByLabel("Isi pesan");
  const batal = page.getByRole("button", { name: "Batal", exact: true });
  const discard = page.getByRole("alertdialog", { name: "Buang perubahan?" });

  // An untouched form leaves at once.
  await page.goto("/settings/message-template/new");
  await batal.click();
  await expect(page).toHaveURL(library);
  await expect(discard).toHaveCount(0);

  // Create: keep editing and Escape both keep every value.
  await page.goto("/settings/message-template/new");
  await name.fill("Draf Batal");
  await body.fill("Halo [Nama]: [LINK UNDANGAN]");
  await batal.click();
  await expect(discard).toHaveAccessibleDescription(
    "Perubahan yang belum disimpan akan hilang.",
  );
  await discard.getByRole("button", { name: "Lanjut mengedit" }).click();
  await expect(discard).toHaveCount(0);
  await expect(batal).toBeFocused();
  await expect(name).toHaveValue("Draf Batal");
  await expect(body).toHaveValue("Halo [Nama]: [LINK UNDANGAN]");
  await batal.press("Enter");
  const keepEditing = discard.getByRole("button", { name: "Lanjut mengedit" });
  await expect(keepEditing).toBeFocused();
  await expect(keepEditing).not.toHaveCSS("outline-style", "none");
  await page.keyboard.press("Escape");
  await expect(discard).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings\/message-template\/new$/);
  await expect(name).toHaveValue("Draf Batal");

  // Kept drafts still hold the refresh and tab-close warning.
  const warnsOnLeave = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  expect(await warnsOnLeave()).toBe(true);

  // Discarding returns to the library and saves nothing.
  await batal.click();
  await discard.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(library);
  await expect(rows.first()).toBeVisible();
  await expect(rows.filter({ hasText: "Draf Batal" })).toHaveCount(0);

  // Edit: discarding leaves the saved text alone.
  await page.goto(`/settings/message-template/${mockTemplateIds.family}`);
  const savedBody = await body.inputValue();
  await body.fill("Teks yang dibuang [LINK UNDANGAN]");
  await batal.click();
  await discard.getByRole("button", { name: "Buang perubahan" }).click();
  await expect(page).toHaveURL(library);
  await page.goto(`/settings/message-template/${mockTemplateIds.family}`);
  await expect(body).toHaveValue(savedBody);
});

test("sharing uses the assigned template and a one-time override that is never saved", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page, "msgtpl-share@example.com");
  await page.goto("/invitations");
  const results = page.getByRole("region", {
    name: "Hasil pencarian undangan",
  });
  const row = (name: string) =>
    results.getByRole("row").filter({ hasText: name });
  await expect(
    row("Household 01").getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Keluarga Pria");
  await expect(
    row("Household 05").getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Kerabat Lama (diarsipkan)");
  await expect(
    row("Household 09").getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Pesan umum");

  await page
    .getByRole("button", { name: "Filter lainnya", exact: true })
    .click();
  await chooseOption(page, "Template pesan", "Teman Kantor");
  await expect(page).toHaveURL(
    new RegExp(`messageTemplate=${mockTemplateIds.friends}`),
  );
  await expect(results.locator("tbody tr")).toHaveCount(1);
  await expect(row("Household 03")).toBeVisible();

  await page.goto("/invitations");
  await chooseRowAction(row("Household 01"), "Kirim WhatsApp");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("share-template")).toHaveText(
    "Keluarga Pria",
  );
  await expect(dialog.getByLabel("Pratinjau pesan")).toHaveValue(
    /^Halo Greeting 1, keluarga pria mengundang Anda: http:\/\/localhost:3000\/i\//,
  );
  await chooseOption(dialog, "Template untuk pesan ini", "Pesan umum");
  await expect(dialog.getByTestId("share-template")).toHaveText(
    "Pesan umum · hanya untuk pesan ini",
  );
  await expect(dialog.getByLabel("Pratinjau pesan")).toHaveValue(
    /^Dear Greeting 1,/,
  );
  await expect(dialog).toContainText("bukan bukti pesan sudah terkirim");
  await page.keyboard.press("Escape");

  // The override was for one message only: the detail panel starts from the assignment again.
  await row("Household 01")
    .getByRole("link", { name: "Household 01", exact: true })
    .click();
  await page.getByRole("button", { name: "Siapkan pesan WhatsApp" }).click();
  await expect(page.getByTestId("share-template")).toHaveText("Keluarga Pria");
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(/^Halo Greeting 1, keluarga pria mengundang Anda: /);
});

test("bulk side changes block the whole selection when one assigned template does not fit", async ({
  page,
}) => {
  await login(page, "msgtpl-bulk-side@example.com");
  await page.goto("/invitations");
  for (const name of ["Pilih Household 01", "Pilih Household 03"])
    await page.getByRole("checkbox", { name }).check();
  const open = page.getByRole("button", { name: "Ubah Pihak & Pengundang" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Ubah Pihak & Pengundang" });
  const save = dialog.getByRole("button", { name: "Simpan perubahan" });
  await expect(dialog.getByRole("combobox")).toHaveText([
    "Tidak diubah",
    "Tidak diubah",
  ]);
  await expect(save).toBeDisabled();
  await chooseOption(dialog, "Pengundang", "Ayah");
  await expect(save).toBeEnabled();
  await chooseOption(dialog, "Pihak", "Mempelai Wanita");
  await expect(dialog.getByRole("status")).toContainText(
    "Template pada 1 undangan tidak cocok",
  );
  await expect(save).toBeDisabled();
  await chooseOption(dialog, "Pihak", "Tidak diubah");
  await expect(save).toBeEnabled();
  await chooseOption(dialog, "Pengundang", "Tidak diubah");
  await expect(save).toBeDisabled();
  await chooseOption(dialog, "Pihak", "Belum ditentukan");
  await expect(save).toBeEnabled();
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(dialog.getByRole("combobox")).toHaveText([
    "Tidak diubah",
    "Tidak diubah",
  ]);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("region", { name: "Pilihan undangan" }),
  ).toContainText("2 dipilih");
});

test("bulk template assignment joins the archive toolbar, counts the change and applies to every row", async ({
  page,
}) => {
  await login(page, "msgtpl-bulk@example.com");
  await page.goto("/invitations");
  const results = page.getByRole("region", {
    name: "Hasil pencarian undangan",
  });
  const row = (name: string) =>
    results.getByRole("row").filter({ hasText: name });
  const toolbar = page.getByRole("region", { name: "Pilihan undangan" });
  const templates = toolbar.getByRole("button", { name: "Template…" });
  await expect(toolbar).toHaveCount(0);

  // An archived first pick locks the selection to permanent delete: no template action.
  await page.getByRole("checkbox", { name: "Pilih Household 02" }).check();
  await expect(toolbar).toContainText("1 dipilih");
  await expect(templates).toHaveCount(0);
  await expect(
    toolbar.getByRole("button", { name: "Ubah Pihak & Pengundang" }),
  ).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Pilih Household 02" }).uncheck();
  await expect(toolbar).toHaveCount(0);

  const dialog = page.getByRole("dialog", { name: "Template pesan" });
  const plan = dialog.getByTestId("bulk-template-plan");
  const offered = async (names: string[]) => {
    await dialog
      .getByRole("combobox", { name: "Template", exact: true })
      .click();
    await expect(page.getByRole("option")).toHaveText(names);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-slot=select-content]")).toHaveCount(0);
  };

  // Same side: Household 01 is the groom's, so the groom-only template is offered.
  await page.getByRole("checkbox", { name: "Pilih Household 01" }).check();
  await templates.click();
  await offered([
    "Keluarga Pria",
    "Teman Kantor",
    "Pesan umum (kosongkan template)",
  ]);
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toBeHidden();

  // Mixed sides: Household 03 is the bride's, so only templates that fit both remain.
  await page.getByRole("checkbox", { name: "Pilih Household 03" }).check();
  await expect(toolbar).toContainText("2 dipilih");
  await expect(
    toolbar.getByRole("button", { name: "Arsipkan…" }),
  ).toBeVisible();
  await templates.click();
  await expect(dialog).toContainText(
    "Hanya template aktif yang cocok dengan pihak semua undangan ini yang ditampilkan.",
  );
  await offered(["Teman Kantor", "Pesan umum (kosongkan template)"]);
  await expect(dialog.getByRole("button", { name: "Terapkan" })).toBeDisabled();
  await chooseOption(dialog, "Template", "Teman Kantor");
  await expect(plan).toContainText("1 undangan akan memakai Teman Kantor.");
  await expect(plan).toContainText(
    "1 di antaranya sudah punya template lain yang akan diganti.",
  );
  await expect(plan).toContainText(
    "1 sudah memakai Teman Kantor dan tidak berubah.",
  );
  await dialog.getByRole("button", { name: "Tetapkan ke 1 undangan" }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({
      hasText: "Teman Kantor ditetapkan untuk 1 undangan.",
    }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(toolbar).toHaveCount(0);
  await expect(
    row("Household 01").getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Teman Kantor");

  // Clearing returns every selected row to the general template.
  await page.getByRole("checkbox", { name: "Pilih Household 01" }).check();
  await page.getByRole("checkbox", { name: "Pilih Household 03" }).check();
  await templates.click();
  await chooseOption(dialog, "Template", "Pesan umum (kosongkan template)");
  await expect(plan).toContainText("2 undangan akan memakai pesan umum.");
  await dialog.getByRole("button", { name: "Kosongkan 2 undangan" }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({
      hasText: "2 undangan kembali memakai pesan umum.",
    }),
  ).toBeVisible();
  await expect(
    row("Household 03").getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Pesan umum");

  // A new list URL starts with nothing selected.
  await page.getByRole("checkbox", { name: "Pilih Household 05" }).check();
  await expect(toolbar).toContainText("1 dipilih");
  await page.goto("/invitations?page=2");
  await expect(toolbar).toHaveCount(0);
});

test("a bulk assignment that meets someone else's edit changes nothing and can be retried", async ({
  page,
}) => {
  await login(page, "msgtpl-bulk-conflict@example.com");
  await page.goto("/invitations");
  await page.getByRole("checkbox", { name: "Pilih Household 01" }).check();
  await page.getByRole("checkbox", { name: "Pilih Household 09" }).check();
  const toolbar = page.getByRole("region", { name: "Pilihan undangan" });
  await toolbar.getByRole("button", { name: "Template…" }).click();
  const dialog = page.getByRole("dialog", { name: "Template pesan" });
  await chooseOption(dialog, "Template", "Teman Kantor");
  await dialog.getByRole("button", { name: "Tetapkan ke 2 undangan" }).click();
  await expect(dialog).toContainText(
    "Sebagian undangan baru saja diubah atau diarsipkan di tempat lain, jadi belum ada yang diubah.",
  );
  // The other edit cleared Household 01's template; the open dialog hides the page from the
  // accessibility tree, so check the refreshed list by DOM.
  await expect(
    page
      .locator("tbody tr")
      .filter({ hasText: "Household 01" })
      .getByTestId("invitation-template"),
  ).toHaveAttribute("data-template", "Template: Pesan umum");
  await expect(dialog.getByTestId("bulk-template-plan")).not.toContainText(
    "akan diganti",
  );
  // The refreshed list carries the new versions; the same selection now goes through.
  await dialog.getByRole("button", { name: "Tetapkan ke 2 undangan" }).click();
  await expect(
    page.locator("[data-sonner-toast]").filter({
      hasText: "Teman Kantor ditetapkan untuk 2 undangan.",
    }),
  ).toBeVisible();
});

test("invitation forms offer only fitting templates and flag a side change", async ({
  page,
}) => {
  await login(page, "msgtpl-form@example.com");
  await page.goto("/invitations/new");
  await page.getByText("Nama di undangan dan pesan", { exact: true }).click();
  const template = page.getByRole("combobox", { name: "Template pesan" });
  await expect(template).toHaveText("Pakai pesan umum");
  await chooseOption(page, "Template pesan", "Keluarga Pria");
  await chooseOption(page, "Pihak", "Mempelai Wanita");
  await expect(page.locator("#messageTemplateId-error")).toHaveText(
    "Keluarga Pria khusus pihak Mempelai Pria. Pilih template lain atau pesan umum.",
  );
  await template.click();
  await expect(page.getByRole("option", { name: "Keluarga Pria" })).toHaveCount(
    1,
  );
  await expect(page.getByRole("option", { name: "Kerabat Lama" })).toHaveCount(
    0,
  );
  await page.getByRole("option", { name: "Teman Kantor", exact: true }).click();
  await expect(page.locator("#messageTemplateId-error")).toHaveCount(0);
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Tamu template");
  const sessions = page.getByRole("group", { name: "Acara", exact: true });
  await sessions.getByRole("checkbox", { name: "Ceremony" }).check();
  const request = page.waitForRequest(
    (candidate) =>
      candidate.method() === "POST" &&
      new URL(candidate.url()).pathname === "/api/admin/invitations",
  );
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  expect((await request).postDataJSON()).toMatchObject({
    side: "BRIDE",
    messageTemplateId: mockTemplateIds.friends,
  });

  // Edit shows an archived assignment as such and sends the template only when it changed.
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000005/edit");
  await page
    .getByRole("button", { name: "Nama di undangan dan pesan", exact: true })
    .click();
  await expect(template).toHaveText("Kerabat Lama (diarsipkan)");
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await page.getByLabel("Catatan internal").fill("Catatan baru");
  let patch = page.waitForRequest(
    (candidate) => candidate.method() === "PATCH",
  );
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  expect((await patch).postDataJSON()).not.toHaveProperty("messageTemplateId");
  await expect(page).toHaveURL(/updated=1/);
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000005/edit");
  await page
    .getByRole("button", { name: "Nama di undangan dan pesan", exact: true })
    .click();
  await chooseOption(page, "Template pesan", "Pakai pesan umum");
  patch = page.waitForRequest((candidate) => candidate.method() === "PATCH");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  expect((await patch).postDataJSON()).toMatchObject({
    messageTemplateId: null,
  });
  await expect(page).toHaveURL(/updated=1/);
});

test("a manager's refused side change asks for the owner without naming a template", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill("msgtpl-manager@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/invitations$/);
  // The API refuses: the owner gave this invitation a side-specific template.
  await page.route("**/api/admin/invitations/*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "MESSAGE_TEMPLATE_INCOMPATIBLE",
              message: "Message template does not fit the invitation side.",
            },
          }),
        })
      : route.fallback(),
  );
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit");
  await page
    .getByRole("button", { name: "Nama di undangan dan pesan", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Template pesan" }),
  ).toHaveCount(0);
  await chooseOption(page, "Pihak", "Mempelai Wanita");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByText(
      "Pihak undangan ini tidak dapat diubah karena pemilik menetapkan pesan khusus pihak untuk undangan ini. Minta pemilik untuk mengubahnya.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText("Pilih template lain")).toHaveCount(0);
  await expect(page).toHaveURL(/\/edit$/);
});

test("the export dialog starts from the list's side, inviter and template filters", async ({
  page,
}) => {
  await login(page, "msgtpl-prefill@example.com");
  await page.goto(
    `/invitations?side=GROOM&inviter=FATHER&messageTemplate=${mockTemplateIds.family}`,
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Unduh daftar (Excel)" }).click();
  const dialog = page.getByRole("dialog", { name: "Unduh daftar pesan" });
  await expect(dialog.getByRole("combobox", { name: "Pihak" })).toHaveText(
    "Mempelai Pria",
  );
  await expect(dialog.getByRole("combobox", { name: "Pengundang" })).toHaveText(
    "Ayah",
  );
  await expect(dialog.getByRole("combobox", { name: "Template" })).toHaveText(
    "Keluarga Pria",
  );
  await expect(dialog.getByTestId("messages-download-count")).toHaveText(
    "1 undangan aktif akan diunduh.",
  );
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Unduh", exact: true }).click();
  expect(await readFile(await (await download).path(), "utf8")).toBe(
    `mock daftar-undangan workbook?side=GROOM&inviter=FATHER&messageTemplate=${mockTemplateIds.family}`,
  );
});

test("the filter popover fits every screen width and scrolls when the screen is short", async ({
  page,
}) => {
  await login(page, "msgtpl-filter-fit@example.com");
  await page.goto("/invitations");
  const trigger = page.getByRole("button", {
    name: "Filter lainnya",
    exact: true,
  });
  const popover = page.locator("[data-slot=popover-content]");
  // Measure the settled panel, not a frame of its zoom-in.
  const settled = () =>
    popover.evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished)),
    );
  for (const width of [320, 375, 412, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await trigger.click();
    await expect(
      popover.getByRole("combobox", { name: "Template pesan" }),
    ).toBeInViewport({ ratio: 1 });
    await settled();
    const box = await popover.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        sideways: el.scrollWidth > el.clientWidth,
      };
    });
    expect(box.left, `${width}px`).toBeGreaterThanOrEqual(16);
    expect(box.right, `${width}px`).toBeLessThanOrEqual(width - 16);
    expect(box.sideways, `${width}px`).toBe(false);
    // Phones get the room that is left; wider screens keep the 20rem panel.
    expect(box.width).toBe(Math.min(320, width - 32));
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
  }

  // A short phone screen scrolls the panel instead of pushing filters off screen.
  // The phone list puts the totals last, so the trigger sits higher and needs a shorter screen.
  await page.setViewportSize({ width: 320, height: 400 });
  await trigger.click();
  await settled();
  const fit = await popover.evaluate((el) => ({
    bottom: el.getBoundingClientRect().bottom,
    scrolls: el.scrollHeight > el.clientHeight,
  }));
  expect(fit.bottom).toBeLessThanOrEqual(400);
  expect(fit.scrolls).toBe(true);
  const last = popover.getByRole("combobox", { name: "Kriteria acara" });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await chooseOption(page, "Template pesan", "Teman Kantor");
  await expect(page).toHaveURL(
    new RegExp(`messageTemplate=${mockTemplateIds.friends}`),
  );
});

/** Creates a template no invitation uses, archives it, and leaves the archived tab open. */
async function archivedUnused(page: Page, name: string) {
  const row = page
    .getByTestId("message-template-row")
    .filter({ hasText: name });
  await page.goto("/settings/message-template/new");
  await page.getByLabel("Nama template").fill(name);
  await page.getByLabel("Isi pesan").fill("Halo [Nama]: [LINK UNDANGAN]");
  await page.getByRole("button", { name: "Simpan template" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: `Template ${name} dibuat.` }),
  ).toBeVisible();
  await chooseRowAction(row, "Arsipkan");
  await page
    .getByRole("alertdialog", { name: "Arsipkan template?" })
    .getByRole("button", { name: "Arsipkan template" })
    .click();
  await expect(row).toHaveCount(0);
  await page.getByRole("link", { name: /^Diarsipkan/ }).click();
  await expect(row).toHaveCount(1);
  return row;
}

for (const width of [320, 375, 1280]) {
  test(`an archived template is deleted permanently only once nothing uses it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await login(page, `msgtpl-delete-${width}@example.com`);
    await page.goto("/settings/message-template");
    const rows = page.getByTestId("message-template-row");
    const row = (name: string) => rows.filter({ hasText: name });
    const capacity = page.getByText(/template \(maksimal 200,/);
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const menuItems = async (name: string) => {
      const menu = await openRowMenu(row(name));
      const items = await menu.getByRole("menuitem").allTextContents();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
      return items;
    };

    // Active templates edit, duplicate and archive; archived ones restore or delete.
    expect(await menuItems("Keluarga Pria")).toEqual([
      "Ubah",
      "Duplikat",
      "Lihat undangan",
      "Arsipkan",
    ]);
    await page.getByRole("link", { name: /^Diarsipkan/ }).click();
    expect(await menuItems("Kerabat Lama")).toEqual([
      "Lihat undangan",
      "Pulihkan",
      "Hapus permanen",
    ]);

    // Still assigned (an archived invitation counts too): blocked, counted, with a way to see them.
    await chooseRowAction(row("Kerabat Lama"), "Hapus permanen");
    const blocked = page.getByRole("alertdialog", {
      name: "Template masih dipakai",
    });
    await expect(blocked).toContainText(
      "Masih dipakai 1 undangan, termasuk undangan yang diarsipkan.",
    );
    await expect(
      blocked.getByRole("link", { name: "Lihat undangan" }),
    ).toHaveAttribute(
      "href",
      `/invitations?messageTemplate=${mockTemplateIds.old}`,
    );
    await expect(
      blocked.getByRole("button", { name: "Hapus permanen" }),
    ).toBeDisabled();
    expect(await fits()).toBe(true);
    await blocked.getByRole("button", { name: "Batal" }).click();
    await expect(blocked).toBeHidden();
    await expect(row("Kerabat Lama")).toHaveCount(1);

    // Archived and unused: a muted, irreversible confirmation that frees the name and the slot.
    const gone = await archivedUnused(page, "Sementara");
    await expect(capacity).toHaveText(
      "4 template (maksimal 200, termasuk yang diarsipkan)",
    );
    await chooseRowAction(gone, "Hapus permanen");
    const confirm = page.getByRole("alertdialog", {
      name: "Hapus template permanen?",
    });
    await expect(confirm).toContainText(
      "Sementara akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.",
    );
    const look = await deleteDialogLook(confirm, "Hapus permanen");
    expect(look.surface).toBeGreaterThan(0.7);
    expect(look.contrast).toBeGreaterThanOrEqual(4.5);
    expect(await fits()).toBe(true);
    await confirm.getByRole("button", { name: "Hapus permanen" }).click();
    await expect(
      confirm.getByRole("button", { name: "Menghapus…" }),
    ).toBeDisabled();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Sementara dihapus permanen." }),
    ).toHaveAttribute("data-type", "success");
    await expect(confirm).toBeHidden();
    await expect(gone).toHaveCount(0);
    await expect(capacity).toHaveText(
      "3 template (maksimal 200, termasuk yang diarsipkan)",
    );
    await archivedUnused(page, "Sementara");
  });
}

test("a delete that meets a new assignment changes nothing and says why", async ({
  page,
}) => {
  await login(page, "msgtpl-delete-race@example.com");
  const row = await archivedUnused(page, "Sementara");
  await chooseRowAction(row, "Hapus permanen");
  await page
    .getByRole("alertdialog", { name: "Hapus template permanen?" })
    .getByRole("button", { name: "Hapus permanen" })
    .click();
  await expect(
    page.getByText(
      "Template ini masih dipakai undangan atau menjadi template default, jadi tidak dihapus. Daftar sudah dimuat ulang.",
    ),
  ).toBeVisible();
  await expect(row).toContainText("Dipakai 1 undangan");
  await chooseRowAction(row, "Hapus permanen");
  await expect(
    page.getByRole("alertdialog", { name: "Template masih dipakai" }),
  ).toContainText("Masih dipakai 1 undangan");
});

test("on a phone the short editor keeps the example message before Simpan", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "msgtpl-compose-phone@example.com");
  await page.goto("/settings/message-template/new");
  const body = page.getByLabel("Isi pesan");
  await expect(body).toHaveAttribute("rows", "6");
  const show = page.getByRole("button", { name: "Lihat contoh pesan" });
  const save = page.getByRole("button", { name: "Simpan template" });
  const preview = page.getByTestId("message-template-preview");
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(preview).toBeHidden();
  const top = async (button: typeof show) => (await button.boundingBox())!.y;
  expect(await top(show)).toBeLessThan(await top(save));

  // The example uses the sample guest, never real guest data.
  await body.fill("Halo [Nama]: [LINK UNDANGAN]");
  await show.click();
  await expect(preview).toHaveText(
    "Halo Bapak Budi & Ibu Sari: https://undangan.contoh/i/budi-sari",
  );
  const hide = page.getByRole("button", { name: "Sembunyikan contoh pesan" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  expect((await preview.boundingBox())!.y).toBeLessThan(await top(save));
  await hide.click();
  await expect(preview).toBeHidden();
});

test("both previews fill [BATAS RSVP] from the general deadline in Aturan RSVP", async ({
  page,
}) => {
  let initialDeadlineAt: string | null = "2027-01-01T16:59:00.000Z";
  await page.route("**/api/admin/rsvp-policy", (route) =>
    route.fulfill({
      json: {
        version: 1,
        allowLateEdits: false,
        initialDeadlineAt,
        finalEditDeadlineAt: null,
        rsvpContactPhone: null,
        activeExceptionCount: 0,
        activeExceptions: [],
      },
    }),
  );
  await login(page, "msgtpl-deadline@example.com");
  const link = "https://undangan.contoh/i/budi-sari";
  const named = async (deadline: string) => {
    await page.goto("/settings/message-template/new");
    await page
      .getByLabel("Isi pesan")
      .fill("Jawab sebelum [BATAS RSVP]. [LINK UNDANGAN]");
    await expect(page.getByTestId("message-template-preview")).toHaveText(
      `Jawab sebelum ${deadline}. ${link}`,
    );
  };
  const general = async (deadline: string) => {
    await page.goto("/settings/message-template");
    const template = page.getByRole("textbox", { name: "Pesan umum" });
    await expect(template).toBeEditable();
    await template.fill("Sebelum [batas rsvp]: [LINK UNDANGAN]");
    await expect(page.getByText(`Sebelum ${deadline}: ${link}`)).toBeVisible();
  };

  await named("1 Januari 2027 pukul 23.59 WIB");
  await general("1 Januari 2027 pukul 23.59 WIB");

  initialDeadlineAt = null;
  await named("tanpa batas waktu");
  await general("tanpa batas waktu");

  // The mock refuses this account's policy read: say where the date comes from, never invent one.
  await page.unroute("**/api/admin/rsvp-policy");
  await named("(batas RSVP umum dari Aturan RSVP)");
  await general("(batas RSVP umum dari Aturan RSVP)");
});
