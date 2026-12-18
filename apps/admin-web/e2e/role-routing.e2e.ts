import { expect, test, type Page, type Response } from "@playwright/test";
import { signOutFromMenu } from "./helpers/user-menu";

const password = "synthetic test password";
const replacementPassword = "replacement test password";
const ownerOnlyMarkers = [
  "Invitation management and reporting",
  "Admin undangan pernikahan",
  "Undangan aktif",
  "Household 01",
  "RSVP Household 01",
  "Message Household 01",
  "Impor undangan",
  "Ubah RSVP sebagai pemilik",
];
const ownerApiPaths = [
  "/api/admin/dashboard",
  "/api/admin/invitations",
  "/api/admin/rsvps",
  "/api/admin/messages",
  "/api/admin/imports",
];
let pageErrors: string[] = [];
let consoleErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(pageErrors).toEqual([]);
  expect(
    consoleErrors.filter(
      (message) => !message.startsWith("Failed to load resource:"),
    ),
  ).toEqual([]);
  const storage = await page.evaluate(() => [
    localStorage.length,
    sessionStorage.length,
  ]);
  expect(storage).toEqual([0, 0]);
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL("http://localhost:3001/login");
}

async function gotoAllowingRedirectAbort(page: Page, path: string) {
  await page.goto(path).catch((error: unknown) => {
    if (!String(error).includes("ERR_ABORTED")) throw error;
  });
}

async function captureRouteBodies(
  page: Page,
  path: string,
  action: () => Promise<unknown>,
) {
  const bodies: string[] = [];
  const pending: Promise<void>[] = [];
  const listener = (response: Response) => {
    const url = new URL(response.url());
    if (url.origin !== "http://localhost:3001" || url.pathname !== path) return;
    if (
      response.request().resourceType() !== "document" &&
      !url.searchParams.has("_rsc")
    )
      return;
    pending.push(
      response
        .text()
        .then((body) => {
          bodies.push(body);
        })
        .catch(() => undefined),
    );
  };
  page.on("response", listener);
  try {
    await action();
    await Promise.all(pending);
  } finally {
    page.off("response", listener);
  }
  return bodies;
}

async function expectCheckinHoldingRoute(
  page: Page,
  email = "staff@example.com",
) {
  await expect(page).toHaveURL("http://localhost:3001/checkin");
  await expect(
    page.getByRole("heading", {
      name: "Belum Punya Akses",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("Acara", { exact: true })).toHaveCount(0);
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.locator("video, canvas, input[type='file']")).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("navigation", { name: "Navigasi utama" }),
  ).toHaveCount(0);
  const account = page.getByRole("navigation", { name: "Akun staf" });
  await expect(account.getByRole("link")).toHaveCount(1);
  await expect(
    account.getByRole("link", { name: "Ubah kata sandi", exact: true }),
  ).toHaveAttribute("href", "/account/password");
  await expect(
    account.getByRole("button", { name: "Keluar", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Admin undangan pernikahan")).toHaveCount(0);
  for (const marker of ownerOnlyMarkers)
    await expect(page.getByText(marker, { exact: false })).toHaveCount(0);
}

test("OWNER login routes to dashboard and existing OWNER navigation remains functional", async ({
  page,
}) => {
  await signIn(page, "owner@example.com");
  await expect(page).toHaveURL("http://localhost:3001/");
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  await nav.getByRole("link", { name: "Undangan", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/invitations");
  await expect(
    page.getByRole("heading", {
      name: "Undangan",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Household 01");
  await nav.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/");
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});

test("CHECKIN_STAFF login routes only to the holding route without OWNER data", async ({
  page,
}) => {
  await signIn(page, "staff@example.com");
  await expectCheckinHoldingRoute(page);
});

test("sender-only accounts work in Pengiriman and never reach owner or manager screens", async ({
  page,
}) => {
  const adminRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      [...ownerApiPaths, "/api/admin/distribution/summary"].some((ownerPath) =>
        path.startsWith(ownerPath),
      ) ||
      path === "/api/admin/distribution"
    )
      adminRequests.push(path);
  });
  await signIn(page, "sender@example.com");
  await expect(page).toHaveURL("http://localhost:3001/pengiriman");
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  await expect(nav.getByRole("link")).toHaveText(["Pengiriman"]);
  await expect(
    page.getByRole("group", { name: "Undangan saya" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tetapkan pengirim…" }),
  ).toHaveCount(0);
  for (const path of [
    "/",
    "/invitations",
    "/invitations/new",
    "/settings/staff",
    "/rsvps",
    "/checkin",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL("http://localhost:3001/pengiriman");
  }
  for (const marker of ownerOnlyMarkers)
    await expect(page.getByText(marker, { exact: false })).toHaveCount(0);
  expect(adminRequests).toEqual([]);
});

test("an invitation manager who also sends invitations gets the manager workspace", async ({
  page,
}) => {
  await signIn(page, "manager-sender@example.com");
  await expect(page).toHaveURL("http://localhost:3001/invitations");
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  await expect(nav.getByRole("link")).toHaveText(["Undangan", "Pengiriman"]);
  for (const path of ["/", "/settings/staff", "/checkin"]) {
    await page.goto(path);
    await expect(page).toHaveURL("http://localhost:3001/invitations");
  }
  // Pengiriman shows only their own share, never the owner's assignment list.
  await nav.getByRole("link", { name: "Pengiriman", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/pengiriman");
  await expect(
    page.getByRole("group", { name: "Undangan saya" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Tabel pengiriman" }),
  ).toHaveCount(0);
});

test("an invitation manager without the sender role never sees Pengiriman", async ({
  page,
}) => {
  await signIn(page, "invitation-manager@example.com");
  await expect(page).toHaveURL("http://localhost:3001/invitations");
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  await expect(nav.getByRole("link")).toHaveText(["Undangan"]);
  for (const path of ["/pengiriman", "/pengiriman/antrean"]) {
    await page.goto(path);
    await expect(page).toHaveURL("http://localhost:3001/invitations");
  }
});

test("forced password-change sessions cannot bypass the password route", async ({
  page,
}) => {
  await signIn(page, "staff-change@example.com");
  await expect(page).toHaveURL("http://localhost:3001/account/password");
  await expect(
    page.getByRole("heading", { name: "Ubah Kata Sandi", exact: true }),
  ).toBeVisible();

  await expect(
    page.getByRole("link", { name: "Batal", exact: true }),
  ).toHaveCount(0);
  // A forced change says why the user is here.
  await expect(
    page.getByText("Buat kata sandi baru sebelum melanjutkan.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Keluar" })).toBeVisible();
  for (const path of ["/", "/checkin", "/invitations"]) {
    await page.goto(path);
    await expect(page).toHaveURL("http://localhost:3001/account/password");
    await expect(
      page.getByRole("heading", { name: "Ubah Kata Sandi", exact: true }),
    ).toBeVisible();
  }

  await page.getByLabel("Kata sandi saat ini", { exact: true }).fill(password);
  await page
    .getByLabel("Kata sandi baru", { exact: true })
    .fill(replacementPassword);
  await page
    .getByLabel("Ulangi kata sandi baru", { exact: true })
    .fill(replacementPassword);
  await page
    .getByRole("button", { name: "Ubah kata sandi", exact: true })
    .click();
  await expectCheckinHoldingRoute(page, "staff-change@example.com");
});

test("password change catches a reused or mistyped new password before sending", async ({
  page,
}) => {
  await signIn(page, "owner@example.com");
  await page.goto("/account/password");
  let posts = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/admin/auth/change-password")) posts++;
  });
  const current = page.getByLabel("Kata sandi saat ini", { exact: true });
  const next = page.getByLabel("Kata sandi baru", { exact: true });
  const confirm = page.getByLabel("Ulangi kata sandi baru", { exact: true });
  const submit = page.getByRole("button", {
    name: "Ubah kata sandi",
    exact: true,
  });

  // Each error sits under its field, marks it invalid and takes focus.
  await submit.click();
  await expect(current).toBeFocused();
  await expect(current).toHaveAttribute("aria-invalid", "true");
  await expect(current).toHaveAccessibleDescription(
    "Masukkan kata sandi saat ini.",
  );
  await expect(next).toHaveAccessibleDescription(
    "Gunakan 15–128 karakter, termasuk spasi. Gunakan 15–128 karakter.",
  );
  await current.fill(password);
  await next.fill(password);
  await confirm.fill(password);
  await submit.click();
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByRole("alert").filter({ hasText: "berbeda" }),
  ).toHaveText("Pilih kata sandi yang berbeda dari kata sandi saat ini.");
  await expect(current).toHaveAttribute("aria-invalid", "false");
  await next.fill(replacementPassword);
  await confirm.fill(replacementPassword + "x");
  await submit.click();
  await expect(confirm).toBeFocused();
  await expect(
    page.getByRole("alert").filter({ hasText: "tidak sama" }),
  ).toHaveText("Kata sandi tidak sama dengan kata sandi baru.");
  expect(posts).toBe(0);

  await expect(next).toHaveAttribute("type", "password");
  await page.getByLabel("Tampilkan kata sandi", { exact: true }).check();
  for (const field of [current, next, confirm])
    await expect(field).toHaveAttribute("type", "text");
});

test("direct OWNER-route navigation by CHECKIN_STAFF never fetches or renders OWNER data", async ({
  page,
}) => {
  const ownerApiRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (ownerApiPaths.some((ownerPath) => path.startsWith(ownerPath)))
      ownerApiRequests.push(request.url());
  });

  await signIn(page, "staff@example.com");
  await expectCheckinHoldingRoute(page);

  for (const path of [
    "/",
    "/invitations",
    "/rsvps",
    "/messages",
    "/reports",
    "/event-content",
    "/settings/staff",
  ]) {
    const bodies = await captureRouteBodies(page, path, () => page.goto(path));
    await expectCheckinHoldingRoute(page);
    const renderedText = await page.locator("body").innerText();
    for (const marker of ownerOnlyMarkers) {
      expect(renderedText).not.toContain(marker);
      expect(bodies.join("\n")).not.toContain(marker);
    }
  }
  expect(ownerApiRequests).toEqual([]);
});

test("role redirects settle without loops for OWNER, staff, and forced-change sessions", async ({
  page,
}) => {
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });

  await signIn(page, "owner@example.com");
  navigations = 0;
  await gotoAllowingRedirectAbort(page, "/checkin");
  await expect(page).toHaveURL("http://localhost:3001/");
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true, level: 1 }),
  ).toBeVisible();
  expect(navigations).toBeLessThanOrEqual(3);

  await signOutFromMenu(page);
  await expect(page).toHaveURL("http://localhost:3001/login");
  await expect(
    page.getByRole("heading", { name: "Masuk", exact: true }),
  ).toBeVisible();
  await signIn(page, "staff@example.com");
  navigations = 0;
  await page.reload();
  await expectCheckinHoldingRoute(page);
  expect(navigations).toBeLessThanOrEqual(3);

  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/login");
  await expect(
    page.getByRole("heading", { name: "Masuk", exact: true }),
  ).toBeVisible();
  await signIn(page, "owner-change@example.com");
  navigations = 0;
  await page.reload();
  await expect(page).toHaveURL("http://localhost:3001/account/password");
  await expect(
    page.getByRole("heading", { name: "Ubah Kata Sandi", exact: true }),
  ).toBeVisible();
  expect(navigations).toBeLessThanOrEqual(3);
});

test("voluntary password changes retain a route back and private page titles follow history", async ({
  page,
}) => {
  await signIn(page, "owner@example.com");
  await expect(page).toHaveTitle("Dashboard · HeyJo");
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/account/password");
    await expect(page).toHaveTitle("Ubah Kata Sandi · HeyJo");
    await expect(
      page.getByLabel("Kata sandi baru", { exact: true }),
    ).toHaveAccessibleDescription("Gunakan 15–128 karakter, termasuk spasi.");
    await expect(
      page.getByText("Buat kata sandi baru sebelum melanjutkan.", {
        exact: false,
      }),
    ).toHaveCount(0);
    const back = page.getByRole("link", { name: "Batal", exact: true });
    await back.focus();
    await back.press("Enter");
    await expect(page).toHaveTitle("Dashboard · HeyJo");
    await page.goBack();
    await page.reload();
    await expect(page).toHaveTitle("Ubah Kata Sandi · HeyJo");
  }
});
