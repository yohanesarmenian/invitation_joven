import { expect, test, type Page } from "@playwright/test";
import { messageItem } from "../tests/message-fixtures";
import { chooseOption } from "./helpers/choose-option";
import {
  chooseRowAction,
  openRowMenu,
  rowMenuTrigger,
} from "./helpers/row-menu";
import { deleteDialogLook } from "./helpers/delete-dialog";
import { LONG_WISH } from "./mock-messages";

async function login(page: Page, email = "message-owner@example.com") {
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

test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser error");
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    ) {
      throw new Error("Unexpected browser console error");
    }
  });
});

test("message list filters, pagination, scoped context and safe text rendering", async ({
  page,
}) => {
  await login(page);
  await page.goto("/messages");
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(12);
  await expect(
    page.getByText("Congratulations from <script>window.__xss = true</script>"),
  ).toBeVisible();
  await expect(page.locator("script", { hasText: "window.__xss" })).toHaveCount(
    0,
  );
  await expect(page.locator("body")).not.toContainText("tokenHash");
  await expect(
    page.getByText("Tanpa nama", { exact: true }).first(),
  ).toBeVisible();
  await chooseOption(page, "Status moderasi", "Tersembunyi");
  await chooseOption(page, "Urutkan", "Terlama");
  await chooseOption(page, "Per halaman", "10 / halaman");
  await expect(page).toHaveURL(/hidden=hidden/);
  await expect(page).toHaveURL(/page=1&pageSize=10/);
  // The picker offers 10+; a smaller URL size gives this flow a second page.
  await page.goto(page.url().replace("pageSize=10", "pageSize=2"));
  await expect(page).toHaveURL(/pageSize=2/);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "Halaman berikutnya" }).click();
  await expect(page).toHaveURL(/page=2/);

  await page.goto(`/messages?invitationId=${messageItem.invitation.id}`);
  await expect(page.getByText("Khusus undangan")).toContainText(
    "Sample household",
  );
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("body")).not.toContainText("Message Household 04");
});

test("Ucapan search covers every page and keeps the term in the URL", async ({
  page,
}) => {
  await login(page);
  // Newest first, 5 per page: "Archived household" sits on page 2.
  await page.goto("/messages?pageSize=5&page=3");
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(2);
  const search = page.getByLabel("Cari ucapan", { exact: true });
  await search.fill("archived");
  await expect(page).toHaveURL(/page=1&pageSize=5.*search=archived/);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Archived household");
  await expect(page.getByText("1–1 dari 1 ucapan")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("di halaman ini");
  // The search combines with the moderation filter and the invitation scope.
  await search.fill("message");
  await expect(page.getByText("1–5 dari 11 ucapan")).toBeVisible();
  await chooseOption(page, "Status moderasi", "Tersembunyi");
  await expect(page.getByText("1–3 dari 3 ucapan")).toBeVisible();
  await page.goto(
    `/messages?invitationId=${messageItem.invitation.id}&search=body+2`,
  );
  await expect(rows).toHaveCount(1);
  await page.goto("/messages");
  await expect(rows).toHaveCount(12);
  // The signature and the message text are searched too.
  await search.fill("Message Guest 5");
  await expect(page).toHaveURL(/search=Message\+Guest\+5/);
  await expect(rows).toHaveCount(1);
  await search.fill("body 7");
  await expect(page).toHaveURL(/search=body\+7/);
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(search).toHaveValue("body 7");
  await search.fill("zzz");
  await expect(
    page.getByRole("heading", { name: "Tidak ada ucapan yang cocok" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Navigasi halaman ucapan" }),
  ).toHaveCount(0);
  // Too long a term says why instead of silently keeping the old results.
  await search.fill("x".repeat(101));
  await expect(page.locator("#message-search-error")).toHaveText(
    "Gunakan maksimal 100 karakter untuk pencarian.",
  );
  await expect(search).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("link", { name: "Hapus filter" }).first().click();
  await expect(page).toHaveURL(/\/messages$/);
  await expect(rows).toHaveCount(12);
});

test("message empty, no matches, beyond last and invalid URL are distinct", async ({
  page,
}) => {
  await login(page, "message-empty@example.com");
  await page.goto("/messages");
  await expect(
    page.getByRole("heading", { name: "Belum ada ucapan" }),
  ).toBeVisible();
  await page.context().clearCookies();
  await login(page);
  await page.goto(
    "/messages?hidden=hidden&invitationId=dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  );
  await expect(
    page.getByRole("heading", { name: "Tidak ada ucapan yang cocok" }),
  ).toBeVisible();
  await page.goto("/messages?hidden=maybe");
  await expect(
    page.getByRole("heading", { name: "Filter ucapan tidak valid" }),
  ).toBeVisible();
  await page.goto("/messages?page=99");
  await expect(
    page.getByRole("heading", { name: "Tidak ada ucapan di halaman ini" }),
  ).toBeVisible();
  // Past the last page is still past the last page while searching.
  await page.goto("/messages?page=99&search=Message");
  await expect(
    page.getByRole("heading", { name: "Tidak ada ucapan di halaman ini" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Halaman pertama" }).click();
  await expect(page).toHaveURL(/page=1&.*search=Message/);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(11);
});

test("separates invitation origin, signature and moderation from publication", async ({
  page,
}) => {
  await login(page, "message-signature@example.com");
  await page.goto("/messages");
  // Moderasi carries an info tip, so its accessible name only starts with the word.
  for (const name of [/^Undangan$/, /^Ucapan$/, /^Moderasi /])
    await expect(page.getByRole("columnheader", { name })).toBeVisible();

  const rowFor = (text: string) =>
    page.getByRole("row").filter({
      has: page.getByText(text, { exact: true }),
    });
  const legacy = rowFor(messageItem.message);
  await expect(
    legacy.getByRole("link", { name: "Sample household" }),
  ).toHaveCount(1);
  await expect(legacy.getByText("Tanpa nama", { exact: true })).toBeVisible();
  await expect(rowFor("Message body 3")).toContainText("Message Guest 3");
  await expect(rowFor("Message body 5")).toContainText("Message Guest 5");
  await expect(rowFor("Message body 7")).toContainText("Tanpa nama");

  const archived = rowFor("Message body 4");
  await expect(
    archived.getByRole("link", { name: "Archived household" }),
  ).toBeVisible();
  await expect(archived).toContainText("Message Guest 4");
  for (const [row, explanation] of [
    [legacy, "Ucapan lama ini tidak masuk galeri"],
    [archived, "jika undangan asalnya aktif"],
  ] as const) {
    await chooseRowAction(row, "Tampilkan");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(explanation);
    await dialog.getByRole("button", { name: "Tampilkan ucapan" }).click();
    await expect(
      row.getByText("Tampil", { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    const menu = await openRowMenu(row);
    await expect(
      menu.getByRole("menuitem", { name: "Sembunyikan", exact: true }),
    ).toBeEnabled();
    await page.keyboard.press("Escape");
    // Moderation state only: the row never claims the message is published.
    await expect(row).not.toContainText("Ditampilkan");
  }
  await expect(legacy).toContainText("Ucapan lama, tidak masuk galeri");
  // Phones hide the Moderasi column; every row still states its moderation.
  await page.setViewportSize({ width: 375, height: 800 });
  for (const text of ["Tampil", "Ucapan lama, tidak masuk galeri"])
    await expect(
      legacy.getByText(text, { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
  await expect(
    hiddenRow(page)
      .getByText("Tersembunyi", { exact: true })
      .filter({ visible: true }),
  ).toHaveCount(1);
});

test("message moderation hides once with exact payload and authoritative refresh", async ({
  page,
}) => {
  const patches: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      /\/api\/admin\/messages\/[^/]+$/.test(request.url())
    )
      patches.push(request.postData() ?? "");
  });
  await login(page);
  await page.goto("/messages?hidden=visible&pageSize=10");
  await chooseRowAction(page.locator("tbody tr").first(), "Sembunyikan");
  await page
    .getByRole("alertdialog", { name: "Sembunyikan ucapan" })
    .getByRole("button", { name: "Sembunyikan ucapan" })
    .dblclick();
  await expect(page.getByRole("table")).not.toContainText(
    "Congratulations from <script>",
  );
  expect(patches).toHaveLength(1);
  expect(JSON.parse(patches[0]!)).toEqual({ isHidden: true });
});

test("permanent message delete confirms once and reloads with a notice", async ({
  page,
}) => {
  const deletes: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "DELETE" &&
      /\/api\/admin\/messages\/[^/]+$/.test(request.url())
    )
      deletes.push(request.url());
  });
  await login(page, "message-delete@example.com");
  await page.goto("/messages?pageSize=10");
  await expect(page.getByText("1–10 dari 12 ucapan")).toBeVisible();
  const text = await page
    .locator("tbody tr")
    .first()
    .getByTestId("guest-message-text")
    .innerText();
  // Earlier typing leaves the browser in keyboard mode; a pointer open still shows no ring on Batal.
  await page.keyboard.press("Tab");
  await chooseRowAction(page.locator("tbody tr").first(), "Hapus");
  const dialog = page.getByRole("alertdialog", { name: "Hapus ucapan" });
  await expect(dialog).toContainText("tidak dapat dibatalkan");
  const pointer = await deleteDialogLook(dialog, "Hapus ucapan permanen");
  expect(pointer.ring).toEqual({ visible: true, width: 0 });
  expect(pointer.contrast).toBeGreaterThanOrEqual(4.5);
  // Tabbing round the dialog brings back the thin ring.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(
    (await deleteDialogLook(dialog, "Hapus ucapan permanen")).ring,
  ).toEqual({ visible: true, width: 2 });
  await dialog
    .getByRole("button", { name: "Hapus ucapan permanen" })
    .dblclick();
  await expect(page).toHaveURL(/pageSize=10.*deleted=1/);
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Ucapan dihapus." }),
  ).toBeVisible();
  await expect(page.getByText("1–10 dari 11 ucapan")).toBeVisible();
  await expect(page.getByRole("table")).not.toContainText(text);
  expect(deletes).toHaveLength(1);
});

test("deleting the only row on the last page returns to the previous page", async ({
  page,
}) => {
  await login(page, "message-delete-last@example.com");
  await page.goto("/messages?page=2&pageSize=11");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await chooseRowAction(page.locator("tbody tr").first(), "Hapus");
  await page
    .getByRole("alertdialog", { name: "Hapus ucapan" })
    .getByRole("button", { name: "Hapus ucapan permanen" })
    .click();
  await expect(page).toHaveURL(/page=1&.*deleted=1/);
  await expect(page.locator("tbody tr")).toHaveCount(11);
});

test("bulk delete removes the selected Ucapan once and keeps the filters", async ({
  page,
}) => {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/admin/messages/bulk-delete"))
      posts.push(request.postData() ?? "");
  });
  await login(page, "message-bulk@example.com");
  await page.goto("/messages?page=2&pageSize=10");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  const selectAll = page.getByRole("checkbox", {
    name: "Pilih semua di halaman ini",
  });
  await page.locator("tbody tr").first().getByRole("checkbox").check();
  await expect(selectAll).toHaveAttribute("data-state", "indeterminate");
  await selectAll.click();
  await expect(selectAll).toBeChecked();
  const bar = page.getByRole("region", { name: "Pilihan ucapan" });
  await expect(bar).toContainText("2 dipilih");
  const openButton = bar.getByRole("button", { name: "Hapus permanen…" });
  await openButton.click();
  const dialog = page.getByRole("alertdialog", {
    name: "Hapus 2 ucapan permanen?",
  });
  // A pointer open focuses Batal without a ring; the confirm is a light red surface with readable text.
  const pointer = await deleteDialogLook(dialog, "Hapus 2 ucapan permanen");
  expect(pointer.ring).toEqual({ visible: false, width: 0 });
  expect(pointer.surface).toBeGreaterThan(0.7);
  expect(pointer.contrast).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(openButton).toBeFocused();
  // A keyboard open shows a thin ring on Batal.
  await page.keyboard.press("Enter");
  const keyboard = await deleteDialogLook(dialog, "Hapus 2 ucapan permanen");
  expect(keyboard.ring).toEqual({ visible: true, width: 2 });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(posts).toHaveLength(0);

  // A stale page deletes nothing and says so.
  await page.route("**/api/admin/messages/bulk-delete", (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: "NOT_FOUND", message: "x", details: null } },
    }),
  );
  await bar.getByRole("button", { name: "Hapus permanen…" }).click();
  await dialog.getByRole("button", { name: "Hapus 2 ucapan permanen" }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Tidak ada ucapan yang dihapus." }),
  ).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.unroute("**/api/admin/messages/bulk-delete");
  posts.length = 0;

  await bar.getByRole("button", { name: "Hapus permanen…" }).click();
  await dialog
    .getByRole("button", { name: "Hapus 2 ucapan permanen" })
    .dblclick();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "2 ucapan dihapus." }),
  ).toBeVisible();
  // The emptied last page falls back to the previous one with its page size.
  await expect(page).toHaveURL(/page=1&.*pageSize=10|pageSize=10.*page=1/);
  await expect(page.getByText("1–10 dari 10 ucapan")).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0]!).ids).toHaveLength(2);
});

test("hidden and visible Ucapan are both selectable and a new page or filter clears the selection", async ({
  page,
}) => {
  await login(page);
  await page.goto("/messages?pageSize=10");
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(10);
  await expect(rows.filter({ has: page.getByRole("checkbox") })).toHaveCount(
    10,
  );
  const bar = page.getByRole("region", { name: "Pilihan ucapan" });
  await hiddenRow(page).getByRole("checkbox").check();
  await rows
    .filter({ hasNotText: "Tersembunyi" })
    .first()
    .getByRole("checkbox")
    .check();
  await expect(bar).toContainText("2 dipilih");
  await expect(
    page.getByRole("checkbox", { name: "Pilih semua di halaman ini" }),
  ).toHaveAttribute("data-state", "indeterminate");

  // Coming back to page 1 shows the same rows, now unselected.
  await page.getByRole("link", { name: "Berikutnya" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(rows).toHaveCount(2);
  await expect(bar).toHaveCount(0);
  await page.getByRole("link", { name: "Sebelumnya" }).click();
  await expect(page).toHaveURL(/page=1/);
  await expect(rows).toHaveCount(10);
  await expect(bar).toHaveCount(0);
  await expect(hiddenRow(page).getByRole("checkbox")).not.toBeChecked();

  // The selected hidden Ucapan stays listed under the Tersembunyi filter, unselected.
  await hiddenRow(page).getByRole("checkbox").check();
  await expect(bar).toContainText("1 dipilih");
  await chooseOption(page, "Status moderasi", "Tersembunyi");
  await expect(page).toHaveURL(/hidden=hidden/);
  await expect(bar).toHaveCount(0);
  await expect(hiddenRow(page).getByRole("checkbox")).not.toBeChecked();
});

const hiddenRow = (page: Page) =>
  page.locator("tbody tr").filter({ hasText: "Tersembunyi" }).first();

test("moderation confirm stays open while saving and then reports the outcome", async ({
  page,
}) => {
  await login(page);
  await page.goto("/messages?hidden=visible");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/admin\/messages\/[^/]+$/, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  const action = "Sembunyikan ucapan";
  await chooseRowAction(page.locator("tbody tr").first(), "Sembunyikan");
  const dialog = page.getByRole("alertdialog", {
    name: `${action}?`,
    exact: true,
  });
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Menyembunyikan…", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toHaveCount(0);
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Ucapan disembunyikan." }),
  ).toBeVisible();
});

test("moderation becomes actionable only after a full reload hydrates", async ({
  page,
}) => {
  await login(page, "message-hydration@example.com");
  await page.goto("/messages?hidden=hidden");
  const action = "Tampilkan ucapan";
  const row = page.locator("tbody tr").first();
  const trigger = rowMenuTrigger(row);
  await expect(trigger).toBeVisible();

  let release!: () => void;
  const scripts = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_next/static/**", async (route) => {
    if (route.request().resourceType() === "script") await scripts;
    await route.continue();
  });
  try {
    await page.reload({ waitUntil: "commit" });
    await expect(trigger).toBeVisible();
    expect(await trigger.isDisabled()).toBe(true);
  } finally {
    release();
  }

  await expect(trigger).toBeEnabled();
  await chooseRowAction(row, "Tampilkan");
  const dialog = page.getByRole("alertdialog", {
    name: `${action}?`,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const write = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.startsWith("/api/admin/messages/"),
  );
  await dialog.getByRole("button", { name: action, exact: true }).click();
  const response = await write;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toEqual({ isHidden: false });
});

test("message moderation CSRF refresh and uncertain outcomes do not replay", async ({
  page,
}) => {
  const confirmShow = () =>
    page
      .getByRole("alertdialog", { name: "Tampilkan ucapan" })
      .getByRole("button", { name: "Tampilkan ucapan" })
      .click();
  const csrfPatches: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      /\/api\/admin\/messages\/[^/]+$/.test(request.url())
    )
      csrfPatches.push(request.postData() ?? "");
  });
  await login(page, "message-csrf@example.com");
  await page.goto("/messages");
  await chooseRowAction(hiddenRow(page), "Tampilkan");
  await confirmShow();
  await expect(
    page.getByText("Halaman diperbarui. Perubahan visibilitas belum disimpan"),
  ).toBeVisible();
  expect(csrfPatches).toHaveLength(1);

  const uncertainPatches: string[] = [];
  page.removeAllListeners("request");
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      /\/api\/admin\/messages\/[^/]+$/.test(request.url())
    )
      uncertainPatches.push(request.postData() ?? "");
  });
  await page.context().clearCookies();
  await login(page, "message-uncertain@example.com");
  await page.goto("/messages");
  const text = await hiddenRow(page)
    .getByTestId("guest-message-text")
    .innerText();
  const row = page
    .locator("tbody tr")
    .filter({ has: page.getByText(text, { exact: true }) });
  await chooseRowAction(row, "Tampilkan");
  await confirmShow();
  await expect(page.getByText("belum terkonfirmasi")).toBeVisible();
  const reload = page
    .locator("[data-sonner-toast]")
    .getByRole("button", { name: "Muat ulang daftar ucapan", exact: true });
  await expect(reload).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  // Focus returns to the row menu after the dialog closes; opening it earlier gets dismissed by that.
  await expect(rowMenuTrigger(row)).toBeFocused();
  // The outcome is unknown, so the row cannot be changed again until a reload.
  const menu = await openRowMenu(row);
  await expect(
    menu.getByRole("menuitem", { name: "Tampilkan", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await reload.focus();
  await expect(reload).toBeFocused();
  await reload.press("Enter");
  await expect(reload).toHaveCount(0);
  await expect(rowMenuTrigger(hiddenRow(page))).toBeEnabled();
  expect(uncertainPatches).toHaveLength(1);
  await chooseRowAction(hiddenRow(page), "Tampilkan");
  await confirmShow();
  await reload.click();
  await expect(reload).toHaveCount(0);
  await expect(rowMenuTrigger(hiddenRow(page))).toBeEnabled();
  expect(uncertainPatches).toHaveLength(2);
});

for (const [email, title] of [
  ["message-error@example.com", "Belum dapat memuat ucapan"],
  ["message-forbidden@example.com", "Akses tidak tersedia"],
  ["message-malformed@example.com", "Belum dapat memuat ucapan"],
])
  test(`bounded message read failure ${email}`, async ({ page }) => {
    await login(page, email);
    await page.goto("/messages");
    await expect(
      page.getByRole("heading", { name: title!, exact: true }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Private diagnostic");
  });

test("message 401 reads use generic session-ended route", async ({ page }) => {
  await login(page, "message-ended@example.com");
  await page.goto("/messages");
  await expect(page).toHaveURL(/\/login\?session=ended$/);
  await expect(page.getByText("Anda perlu masuk lagi.")).toBeVisible();
});

test("message list fits all required widths", async ({ page }) => {
  await login(page);
  for (const width of [320, 375, 412, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/messages");
    await expect(
      page.getByRole("heading", { name: "Ucapan", exact: true }),
    ).toBeVisible();
    const bodyWidth = await page
      .locator("body")
      .evaluate((body) => body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(width + 1);
  }
});

test("a clamped wish expands in its row and every moderation dialog quotes it whole", async ({
  page,
}) => {
  await login(page, "message-wish@example.com");
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/messages");
    const longRow = page
      .locator("tbody tr")
      .filter({ hasText: "Selamat menempuh hidup baru" });
    const text = longRow.getByTestId("guest-message-text");
    const more = longRow.getByRole("button", { name: "Selengkapnya" });
    await expect(more).toHaveText("Selengkapnya ▾");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    expect(
      await text.evaluate((el) => el.scrollHeight > el.clientHeight + 1),
    ).toBe(true);
    // Short wishes fit their clamp, so they get no toggle.
    const shortRow = page
      .locator("tbody tr")
      .filter({ hasText: "Message body 3" });
    await expect(shortRow.getByTestId("guest-message-text")).toBeVisible();
    await expect(
      shortRow.getByRole("button", { name: "Selengkapnya" }),
    ).toHaveCount(0);
    await more.click();
    const less = longRow.getByRole("button", { name: "Tutup" });
    await expect(less).toHaveText("Tutup ▴");
    await expect(less).toHaveAttribute("aria-expanded", "true");
    // Expanded keeps the guest's own line breaks.
    expect(await text.innerText()).toBe(LONG_WISH);
    await less.click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
  }

  const longRow = page
    .locator("tbody tr")
    .filter({ hasText: "Selamat menempuh hidup baru" });
  for (const [action, name] of [
    ["Sembunyikan", "Sembunyikan ucapan?"],
    ["Hapus", "Hapus ucapan permanen?"],
  ] as const) {
    await chooseRowAction(longRow, action);
    const dialog = page.getByRole("alertdialog", { name });
    const quote = dialog.locator("blockquote");
    expect(await quote.innerText()).toBe(LONG_WISH);
    await expect(dialog.locator("figcaption")).toContainText(
      "Message Guest 11 · Message Household 11",
    );
    // Too long for the dialog: it scrolls and takes keyboard focus to do so.
    expect(
      await quote.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBe(true);
    await expect(quote).toHaveAttribute("tabindex", "0");
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toHaveCount(0);
  }
  // A short wish fits, so its quote adds no tab stop.
  await chooseRowAction(
    page.locator("tbody tr").filter({ hasText: "Message body 3" }),
    "Hapus",
  );
  const dialog = page.getByRole("alertdialog", {
    name: "Hapus ucapan permanen?",
  });
  await expect(dialog.locator("blockquote")).toHaveText("Message body 3");
  await expect(dialog.locator("blockquote")).not.toHaveAttribute("tabindex");
});
