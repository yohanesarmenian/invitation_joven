import { expect, test, type BrowserContext, type Page } from "@playwright/test";

// Local evidence only: set SESSION_SHOTS to a scratch folder to save screenshots.
const shots = process.env.SESSION_SHOTS;
async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

async function login(page: Page, email: string, home = "/") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  // A warning dialog may already cover the page, so wait on the URL, not the heading.
  await page.waitForURL((url) => url.pathname === home);
}

const covered = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const field = document.querySelector(target)!;
    const box = field.getBoundingClientRect();
    return document.elementFromPoint(box.x + 5, box.y + 5) !== field;
  }, selector);

// The browser's server check after signing in again fails until `heal` runs.
async function failSessionCheck(scope: Page | BrowserContext) {
  const handler = (route: import("@playwright/test").Route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "AUTH_UNAVAILABLE", message: "", details: null },
      }),
    });
  await scope.route("**/api/admin/auth/me", handler);
  return () => scope.unroute("**/api/admin/auth/me", handler);
}

async function signInAgain(page: Page) {
  const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
  await reauth.getByLabel("Kata sandi").fill("synthetic test password");
  await reauth.getByRole("button", { name: "Masuk", exact: true }).click();
  return reauth;
}

const UNCONFIRMED = "server belum dapat dihubungi";

const activityCount = async (page: Page) =>
  (
    (await (
      await page.request.get("/api/admin/__mock/session/activity")
    ).json()) as { count: number }
  ).count;

test("an unattended tab records no activity: reads and polling never extend the session", async ({
  page,
}) => {
  await login(page, "session-unattended@example.com");
  await page.goto("/invitations");
  await page.goto("/");
  await page.waitForTimeout(2_000);
  expect(await activityCount(page)).toBe(0);
  await page.getByRole("heading", { name: "Dashboard", exact: true }).click();
  await expect.poll(() => activityCount(page)).toBe(1);
});

test("idle warning offers to continue, and continuing records activity", async ({
  page,
}) => {
  await login(page, "session-idle-soon@example.com");
  const warning = page.getByRole("alertdialog", {
    name: "Anda akan segera keluar",
  });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("menit");
  await shot(page, "idle-warning-desktop");
  await warning.getByRole("button", { name: "Lanjutkan sesi" }).click();
  await expect(warning).toBeHidden();
  await expect.poll(() => activityCount(page)).toBe(1);
});

test("absolute warning cannot be extended, only acknowledged", async ({
  page,
}) => {
  await login(page, "session-absolute-soon@example.com");
  const warning = page.getByRole("alertdialog", {
    name: "Akses akan segera berakhir",
  });
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("12 jam");
  await expect(
    warning.getByRole("button", { name: "Lanjutkan sesi" }),
  ).toHaveCount(0);
  await shot(page, "absolute-warning-desktop");
  await warning.getByRole("button", { name: "Mengerti" }).click();
  await expect(warning).toBeHidden();
});

test("a 401 during editing asks for the password in place and keeps the draft", async ({
  page,
}) => {
  await login(page, "session-draft@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByRole("textbox", { name: "Pesan umum" });
  await expect(template).toHaveValue(/\[LINK UNDANGAN\]/);
  const draft = "Halo [nama], ini draf yang belum disimpan [link undangan]";
  await template.fill(draft);
  await page.request.post("/api/admin/__mock/session/end");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();

  const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
  await expect(reauth).toBeVisible();
  await expect(reauth).toContainText(
    "Sesi Anda telah berakhir. Masuk kembali untuk melanjutkan pekerjaan.",
  );
  await expect(reauth).toContainText("tetap ada di halaman ini");
  await expect(page).toHaveURL(/\/settings\/message-template$/);
  // The page behind stays covered until the same account signs in again.
  expect(
    await page.evaluate(() => {
      const field = document.querySelector("textarea")!;
      const box = field.getBoundingClientRect();
      return document.elementFromPoint(box.x + 5, box.y + 5) === field;
    }),
  ).toBe(false);
  await expect(reauth.getByLabel("Email")).toHaveValue(
    "session-draft@example.com",
  );
  await expect(reauth.getByLabel("Kata sandi")).toBeFocused();
  await shot(page, "reauth-desktop");

  await reauth.getByLabel("Kata sandi").fill("synthetic test password");
  await reauth.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(reauth).toBeHidden();
  await expect(template).toHaveValue(draft);
  await expect(
    page.getByRole("button", { name: "Simpan pesan umum" }),
  ).toBeEnabled();
});

test("an unattended tab past its deadline shows the sign-in dialog without any input", async ({
  page,
}) => {
  await page.clock.install();
  await login(page, "session-unattended-end@example.com");
  await page.request.post("/api/admin/__mock/session/end");
  await page.clock.fastForward("12:01:00");
  await expect(
    page.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();
});

test("signing in with another account leaves the page instead of restoring it", async ({
  page,
}) => {
  await login(page, "session-other@example.com");
  await page.goto("/settings/message-template");
  await page
    .getByRole("textbox", { name: "Pesan umum" })
    .fill("draf akun lama [link undangan]");
  await page.request.post("/api/admin/__mock/session/end");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
  // Leaving with a draft still asks first; the person confirms here.
  page.on("dialog", (dialog) => void dialog.accept());
  await reauth.getByRole("link", { name: "Masuk dengan akun lain" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email", { exact: true }).fill("staff@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/checkin$/);
  await expect(page.getByText("draf akun lama")).toHaveCount(0);
});

test("a dropped connection is not a logout and the draft stays", async ({
  page,
  context,
}) => {
  await login(page, "session-offline@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByRole("textbox", { name: "Pesan umum" });
  await template.fill("draf saat offline [link undangan]");
  await context.setOffline(true);
  const banner = page.getByRole("status").filter({
    hasText: "Koneksi internet terputus.",
  });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Perubahan Anda belum tersimpan.");
  await shot(page, "offline-desktop");
  await context.setOffline(false);
  // Coming back online rechecks the server on its own.
  await expect(banner).toBeHidden();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(template).toHaveValue("draf saat offline [link undangan]");
});

test("server errors and 403 from activity never sign the admin out", async ({
  page,
}) => {
  await page.clock.install();
  await login(page, "session-errors@example.com");
  let status = 503;
  let writes = 0;
  await page.route("**/api/admin/auth/activity", (route) => {
    writes++;
    return route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: status === 403 ? "FORBIDDEN" : "INTERNAL_ERROR",
          message: "",
          details: null,
        },
      }),
    });
  });
  const heading = page.getByRole("heading", { name: "Dashboard", exact: true });
  await heading.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Koneksi internet terputus." }),
  ).toBeVisible();
  // A failing API is not hammered once per input.
  for (let i = 0; i < 5; i++) await heading.click();
  expect(writes).toBe(1);
  status = 403;
  await page.clock.fastForward("00:11");
  await heading.click();
  await expect.poll(() => writes).toBe(2);
  await page.waitForTimeout(500);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test("two tabs share one activity write per minute", async ({
  page,
  context,
}) => {
  await login(page, "session-tabs@example.com");
  const other = await context.newPage();
  await other.goto("/");
  await expect(
    other.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  // The heading is server-rendered; wait for hydration so the guard listens.
  await other.waitForLoadState("networkidle");
  await page.getByRole("heading", { name: "Dashboard", exact: true }).click();
  await expect.poll(() => activityCount(page)).toBe(1);
  await page.waitForTimeout(500);
  for (let i = 0; i < 5; i++) {
    await other.keyboard.press("Shift");
    await page.keyboard.press("Shift");
  }
  await page.waitForTimeout(1_000);
  expect(await activityCount(page)).toBe(1);
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the warning and the sign-in dialog fit a phone", async ({ page }) => {
    await page.clock.install();
    await login(page, "session-mobile-idle-soon@example.com");
    const warning = page.getByRole("alertdialog", {
      name: "Anda akan segera keluar",
    });
    await expect(warning).toBeInViewport({ ratio: 1 });
    await shot(page, "idle-warning-mobile");
    await warning.getByRole("button", { name: "Lanjutkan sesi" }).click();
    await expect(warning).toBeHidden();
    await page.request.post("/api/admin/__mock/session/end");
    await page.clock.fastForward("12:01:00");
    const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
    await expect(reauth).toBeInViewport({ ratio: 1 });
    await shot(page, "reauth-mobile");
  });
});

test("a failed server check after signing in again keeps the page covered and the draft until it recovers", async ({
  page,
  context,
}) => {
  await login(page, "session-recheck@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByRole("textbox", { name: "Pesan umum" });
  await expect(template).toHaveValue(/\[LINK UNDANGAN\]/);
  const draft = "Halo [nama], draf saat server gangguan [link undangan]";
  await template.fill(draft);
  const puts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      request.url().endsWith("/message-template")
    )
      puts.push(request.url());
  });
  await page.request.post("/api/admin/__mock/session/end");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();

  const heal = await failSessionCheck(page);
  const reauth = await signInAgain(page);
  await expect(reauth).toContainText(UNCONFIRMED);
  await expect(reauth).toContainText("tetap ada di halaman ini");
  const retry = reauth.getByRole("button", { name: "Coba lagi" });
  await expect(retry).toBeFocused();
  expect(await covered(page, "textarea")).toBe(true);
  await shot(page, "reauth-unconfirmed-desktop");

  // Still unconfirmed while offline: the page stays covered, nothing is lost.
  await context.setOffline(true);
  await retry.click();
  await expect(reauth).toContainText(UNCONFIRMED);
  await expect(retry).toBeEnabled();
  expect(await covered(page, "textarea")).toBe(true);

  await heal();
  // Coming back online confirms the account on its own.
  await context.setOffline(false);
  await expect(reauth).toBeHidden();
  await expect(page).toHaveURL(/\/settings\/message-template$/);
  await expect(template).toHaveValue(draft);
  // The failed save was never replayed; saving again uses the new token.
  expect(puts).toHaveLength(1);
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  await expect(page.getByText("Pesan umum disimpan.")).toBeVisible();
  expect(puts).toHaveLength(2);
});

test("signing in again in another tab restores this tab only after the server confirms it", async ({
  page,
  context,
}) => {
  await login(page, "session-recheck-tabs@example.com");
  await page.goto("/settings/message-template");
  const template = page.getByRole("textbox", { name: "Pesan umum" });
  await expect(template).toHaveValue(/\[LINK UNDANGAN\]/);
  const draft = "Halo [nama], draf tab pertama [link undangan]";
  await template.fill(draft);
  const other = await context.newPage();
  await other.goto("/");
  await other.waitForLoadState("networkidle");

  await page.request.post("/api/admin/__mock/session/end");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
  await expect(reauth).toBeVisible();
  // The other tab learns of the ended access from its own next input.
  await other.getByRole("heading", { name: "Dashboard", exact: true }).click();
  await expect(
    other.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();

  const heal = await failSessionCheck(context);
  const otherReauth = await signInAgain(other);
  await expect(otherReauth).toContainText(UNCONFIRMED);
  // This tab hears about it, but the failed check keeps it covered.
  await expect(reauth).toContainText(UNCONFIRMED);
  expect(await covered(page, "textarea")).toBe(true);
  await shot(page, "reauth-unconfirmed-other-tab");

  await context.setOffline(true);
  await reauth.getByRole("button", { name: "Coba lagi" }).click();
  await expect(reauth).toContainText(UNCONFIRMED);

  await heal();
  await context.setOffline(false);
  await expect(reauth).toBeHidden();
  await expect(otherReauth).toBeHidden();
  await expect(template).toHaveValue(draft);
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  await expect(page.getByText("Pesan umum disimpan.")).toBeVisible();
});

test("another account signed in elsewhere never sees the covered draft", async ({
  page,
  context,
}) => {
  await login(page, "session-switch@example.com");
  await page.goto("/settings/message-template");
  await page
    .getByRole("textbox", { name: "Pesan umum" })
    .fill("draf akun pertama [link undangan]");
  await page.request.post("/api/admin/__mock/session/end");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();

  const other = await context.newPage();
  await login(other, "staff@example.com", "/checkin");
  // The covered tab checks the server again when the connection returns.
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/checkin$/);
  await expect(page.getByText("draf akun pertama")).toHaveCount(0);
});

test("a stale token after another account signed in leaves instead of saving as that account", async ({
  page,
  context,
}) => {
  await login(page, "session-csrf-switch@example.com");
  await page.goto("/settings/message-template");
  await page
    .getByRole("textbox", { name: "Pesan umum" })
    .fill("draf pemilik [link undangan]");
  const puts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      request.url().endsWith("/message-template")
    )
      puts.push(request.headers()["x-csrf-token"] ?? "");
  });
  // Another account signs in on this browser while this tab still holds the old token.
  await context.clearCookies();
  const other = await context.newPage();
  await login(other, "staff@example.com", "/checkin");
  await page.getByRole("button", { name: "Simpan pesan umum" }).click();
  await expect(page).toHaveURL(/\/checkin$/);
  await expect(page.getByText("draf pemilik")).toHaveCount(0);
  expect(puts).toHaveLength(1);
});

test("activity on the forced password page keeps the page and finishes the change", async ({
  page,
}) => {
  await login(page, "owner-change@example.com", "/account/password");
  const current = page.getByLabel("Kata sandi saat ini", { exact: true });
  const activity = page.waitForResponse((response) =>
    response.url().endsWith("/auth/activity"),
  );
  await current.fill("synthetic test password");
  await activity;
  // A wrongful leave runs /me and then navigates, so wait for the network to settle.
  await page.waitForLoadState("networkidle");
  await expect.poll(() => activityCount(page)).toBe(1);
  await expect(page).toHaveURL(/\/account\/password$/);
  await expect(current).toHaveValue("synthetic test password");
  await page
    .getByLabel("Kata sandi baru", { exact: true })
    .fill("synthetic changed test password");
  await page
    .getByLabel("Ulangi kata sandi baru", { exact: true })
    .fill("synthetic changed test password");
  await page
    .getByRole("button", { name: "Ubah kata sandi", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/);
  // The change is confirmed once on the page it lands on.
  await expect(page.getByText("Kata sandi diperbarui.")).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.length)).toBe(0);
});

for (const action of ["archive", "delete"] as const) {
  test(`a 401 during bulk ${action} signs in again in place and never replays the request`, async ({
    page,
  }) => {
    await login(page, `session-bulk-${action}@example.com`);
    await page.goto("/invitations");
    const path = `**/api/admin/invitations/bulk-${action}`;
    const statuses = [409, 401];
    let posts = 0;
    await page.route(path, (route) => {
      const status = statuses[posts++] ?? 500;
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: status === 401 ? "UNAUTHENTICATED" : "CONFLICT",
            message: "",
            details: null,
          },
        }),
      });
    });
    const household = action === "archive" ? "Household 01" : "Household 02";
    await page
      .getByRole("checkbox", { name: `Pilih ${household}`, exact: true })
      .check();
    const bar = page.getByRole("region", { name: "Pilihan undangan" });
    const open = bar.getByRole("button", {
      name: action === "archive" ? "Arsipkan…" : "Hapus permanen…",
    });
    const confirm = () =>
      page
        .getByRole("alertdialog")
        .getByRole("button", {
          name:
            action === "archive"
              ? "Arsipkan 1 undangan"
              : "Hapus 1 undangan permanen",
        })
        .click();
    // A conflict leaves a lasting notice on screen first.
    await open.click();
    await confirm();
    const notice = page.locator("[data-sonner-toast]");
    await expect(notice).toBeVisible();
    // It settles above the sticky bar, so trying again stays possible.
    await expect
      .poll(async () => {
        const [toast, below] = [
          await notice.boundingBox(),
          await bar.boundingBox(),
        ];
        return toast!.y + toast!.height <= below!.y;
      })
      .toBe(true);
    await open.click();
    await confirm();
    const reauth = page.getByRole("alertdialog", { name: "Masuk kembali" });
    await expect(reauth).toBeVisible();
    // Notices sit above every layer, so they are hidden behind the sign-in.
    await expect(notice).toBeHidden();
    await shot(page, `reauth-bulk-${action}`);
    await signInAgain(page);
    await expect(reauth).toBeHidden();
    await expect(page).toHaveURL(/\/invitations$/);
    await expect(notice).toBeVisible();
    await page.waitForTimeout(500);
    expect(posts).toBe(2);
  });
}
