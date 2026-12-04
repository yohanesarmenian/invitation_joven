import { expect, test, type Page } from "@playwright/test";
import { messageItem } from "../tests/message-fixtures";

async function login(page: Page, email = "message-owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dasbor", exact: true }),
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
    page.getByRole("cell", { name: "Tamu anonim" }).first(),
  ).toBeVisible();
  await page.getByLabel("Visibilitas").selectOption("hidden");
  await page.getByLabel("Urutan").selectOption("asc");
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
    page.getByRole("heading", { name: "Belum ada pesan tamu" }),
  ).toBeVisible();
  await page.context().clearCookies();
  await login(page);
  await page.goto(
    "/messages?hidden=hidden&invitationId=dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  );
  await expect(
    page.getByRole("heading", { name: "Tidak ada pesan yang cocok" }),
  ).toBeVisible();
  await page.goto("/messages?hidden=maybe");
  await expect(
    page.getByRole("heading", { name: "Filter pesan tidak valid" }),
  ).toBeVisible();
  await page.goto("/messages?page=99");
  await expect(
    page.getByRole("heading", { name: "Tidak ada pesan di halaman ini" }),
  ).toBeVisible();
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
  await page.getByRole("button", { name: "Sembunyikan pesan" }).first().click();
  await page
    .getByRole("dialog", { name: "Sembunyikan pesan" })
    .getByRole("button", { name: "Sembunyikan pesan" })
    .dblclick();
  await expect(page.getByRole("table")).not.toContainText(
    "Congratulations from <script>",
  );
  expect(patches).toHaveLength(1);
  expect(JSON.parse(patches[0]!)).toEqual({ isHidden: true });
});

test("moderation becomes actionable only after a full reload hydrates", async ({ page }) => {
  await login(page, "message-hydration@example.com");
  await page.goto("/messages?hidden=hidden");
  const action = "Tampilkan kembali pesan";
  const trigger = page.getByRole("button", { name: action, exact: true }).first();
  await expect(trigger).toBeVisible();

  let release!: () => void;
  const scripts = new Promise<void>((resolve) => { release = resolve; });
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
  const dialog = page.getByRole("dialog", { name: action, exact: true });
  await expect(dialog).toBeVisible();
  const write = page.waitForResponse((response) =>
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
  await page.getByRole("button", { name: "Tampilkan kembali pesan" }).first().click();
  await page
    .getByRole("dialog", { name: "Tampilkan kembali pesan" })
    .getByRole("button", { name: "Tampilkan kembali pesan" })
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
  await page.getByRole("button", { name: "Tampilkan kembali pesan" }).first().click();
  await page
    .getByRole("dialog", { name: "Tampilkan kembali pesan" })
    .getByRole("button", { name: "Tampilkan kembali pesan" })
    .click();
  await expect(page.getByText("belum terkonfirmasi")).toBeVisible();
  await expect(page.locator(".dashboard-retry")).toHaveText(
    "Muat ulang daftar pesan",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const reload = page.getByRole("link", { name: "Muat ulang daftar pesan" });
  const row = page.getByRole("row").filter({ has: reload });
  await expect(
    row.getByRole("button", { name: "Tampilkan kembali pesan" }),
  ).toBeDisabled();
  await reload.focus();
  await expect(reload).toBeFocused();
  await reload.press("Enter");
  await expect(row).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Tampilkan kembali pesan" }).first(),
  ).toBeEnabled();
  expect(uncertainPatches).toHaveLength(1);
  await page.getByRole("button", { name: "Tampilkan kembali pesan" }).first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Tampilkan kembali pesan" })
    .click();
  await reload.click();
  await expect(
    page.getByRole("button", { name: "Tampilkan kembali pesan" }).first(),
  ).toBeEnabled();
  expect(uncertainPatches).toHaveLength(2);
});

for (const [email, title] of [
  ["message-error@example.com", "Pesan belum dapat dimuat"],
  ["message-forbidden@example.com", "Akses pesan tidak tersedia"],
  ["message-malformed@example.com", "Pesan belum dapat dimuat"],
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
      page.getByRole("heading", { name: "Pesan", exact: true }),
    ).toBeVisible();
    const bodyWidth = await page
      .locator("body")
      .evaluate((body) => body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(width + 1);
  }
});
