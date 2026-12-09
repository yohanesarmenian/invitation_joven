import { expect, test, type Page } from "@playwright/test";
import { messageItem } from "../tests/message-fixtures";
import { chooseOption } from "./helpers/choose-option";
import { chooseRowAction } from "./helpers/row-menu";

async function login(page: Page, email = "message-owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Ringkasan", exact: true }),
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
    page.getByRole("cell", { name: "Tanpa nama" }).first(),
  ).toBeVisible();
  await chooseOption(page, "Status moderasi", "Hanya yang disembunyikan");
  await chooseOption(page, "Urutkan", "Terlama");
  await page.getByLabel("Per halaman").fill("2");
  await page.getByRole("button", { name: "Terapkan filter" }).click();
  await expect(page).toHaveURL(/hidden=hidden/);
  await expect(page).toHaveURL(/pageSize=2/);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "Berikutnya" }).click();
  await expect(page).toHaveURL(/page=2/);

  await page.goto(`/messages?invitationId=${messageItem.invitation.id}`);
  await expect(
    page.getByRole("heading", { name: "Sample household" }),
  ).toBeVisible();
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(3);
  await expect(page.locator("body")).not.toContainText("Message Household 04");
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
});

test("separates invitation origin, signature and moderation from publication", async ({
  page,
}) => {
  await login(page, "message-signature@example.com");
  await page.goto("/messages");
  for (const name of ["Penerima undangan", "Nama pada ucapan"])
    await expect(page.getByRole("columnheader", { name })).toBeVisible();

  const rowFor = (text: string) =>
    page.getByRole("row").filter({
      has: page.getByText(text, { exact: true }),
    });
  const legacy = rowFor(messageItem.message);
  await expect(
    legacy.getByRole("link", { name: "Sample household" }),
  ).toHaveCount(1);
  await expect(
    legacy.getByRole("cell", { name: "Nama tidak diisi" }),
  ).toBeVisible();
  await expect(rowFor("Message body 3")).toContainText("Message Guest 3");
  await expect(rowFor("Message body 5")).toContainText("Message Guest 5");
  await expect(rowFor("Message body 7")).toContainText("Tanpa nama");

  const archived = rowFor("Message body 4");
  await expect(
    archived.getByRole("link", { name: "Archived household" }),
  ).toBeVisible();
  await expect(archived).toContainText("Message Guest 4");
  for (const [row, explanation] of [
    [legacy, "Ucapan lama ini tetap privat"],
    [archived, "jika undangan asalnya aktif"],
  ] as const) {
    await row.getByRole("button", { name: "Hapus tanda sembunyi" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(explanation);
    await dialog.getByRole("button", { name: "Hapus tanda sembunyi" }).click();
    await expect(
      row.getByText("Tidak disembunyikan", { exact: true }),
    ).toBeVisible();
    await expect(
      row.getByRole("button", { name: "Sembunyikan ucapan" }),
    ).toBeEnabled();
    await expect(row).not.toContainText("Ditampilkan");
  }
  await expect(legacy).toContainText("Ucapan lama · privat");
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
  await page
    .getByRole("button", { name: "Sembunyikan ucapan" })
    .first()
    .click();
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
  await expect(page.getByText("12 ucapan dalam")).toBeVisible();
  const text = await page
    .locator("tbody tr")
    .first()
    .getByTestId("guest-message-text")
    .innerText();
  await chooseRowAction(page.locator("tbody tr").first(), "Hapus");
  const dialog = page.getByRole("alertdialog", { name: "Hapus ucapan" });
  await expect(dialog).toContainText("tidak dapat dibatalkan");
  await dialog
    .getByRole("button", { name: "Hapus ucapan permanen" })
    .dblclick();
  await expect(page).toHaveURL(/pageSize=10.*deleted=1/);
  await expect(
    page.getByRole("status").filter({ hasText: "Ucapan sudah dihapus." }),
  ).toBeVisible();
  await expect(page.getByText("11 ucapan dalam")).toBeVisible();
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

test("moderation confirm stays open while saving and then focuses the outcome", async ({
  page,
}) => {
  await login(page);
  await page.goto("/messages");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/admin\/messages\/[^/]+$/, async (route) => {
    if (route.request().method() === "PATCH") await held;
    await route.continue();
  });
  const action = "Sembunyikan ucapan";
  await page.getByRole("button", { name: action, exact: true }).first().click();
  const dialog = page.getByRole("alertdialog", { name: action, exact: true });
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Memproses…", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.locator('[data-testid="message-action-notice"]:focus'),
  ).toContainText("Ucapan disembunyikan");
});

test("moderation becomes actionable only after a full reload hydrates", async ({
  page,
}) => {
  await login(page, "message-hydration@example.com");
  await page.goto("/messages?hidden=hidden");
  const action = "Hapus tanda sembunyi";
  const trigger = page
    .getByRole("button", { name: action, exact: true })
    .first();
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
  await trigger.click();
  const dialog = page.getByRole("alertdialog", { name: action, exact: true });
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
  await page
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .first()
    .click();
  await page
    .getByRole("alertdialog", { name: "Hapus tanda sembunyi" })
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .click();
  await expect(
    page.getByText(
      "Sesi Anda sudah diperbarui. Perubahan visibilitas tidak diulang.",
    ),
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
  await page
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .first()
    .click();
  await page
    .getByRole("alertdialog", { name: "Hapus tanda sembunyi" })
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .click();
  await expect(page.getByText("belum terkonfirmasi")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Muat ulang daftar ucapan", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  const reload = page.getByRole("link", { name: "Muat ulang daftar ucapan" });
  const row = page.getByRole("row").filter({ has: reload });
  await expect(
    row.getByRole("button", { name: "Hapus tanda sembunyi" }),
  ).toBeDisabled();
  await reload.focus();
  await expect(reload).toBeFocused();
  await reload.press("Enter");
  await expect(row).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Hapus tanda sembunyi" }).first(),
  ).toBeEnabled();
  expect(uncertainPatches).toHaveLength(1);
  await page
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .first()
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Hapus tanda sembunyi" })
    .click();
  await reload.click();
  await expect(
    page.getByRole("button", { name: "Hapus tanda sembunyi" }).first(),
  ).toBeEnabled();
  expect(uncertainPatches).toHaveLength(2);
});

for (const [email, title] of [
  ["message-error@example.com", "Ucapan belum dapat dimuat"],
  ["message-forbidden@example.com", "Akses ucapan tidak tersedia"],
  ["message-malformed@example.com", "Ucapan belum dapat dimuat"],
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
  await expect(
    page.getByText("Sesi admin Anda telah berakhir. Silakan masuk kembali."),
  ).toBeVisible();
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
