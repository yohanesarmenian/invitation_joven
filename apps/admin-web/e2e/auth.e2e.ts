import { expect, test, type Page } from "@playwright/test";
import { openUserMenu, signOutFromMenu } from "./helpers/user-menu";

const password = "synthetic test password 💐";
const ended = "Anda perlu masuk lagi.";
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
test.afterEach(() => {
  expect(pageErrors).toEqual([]);
  // Chromium reports expected rejected/aborted HTTP requests; application errors
  // and hydration warnings must still fail every flow, including failure UX.
  expect(
    consoleErrors.filter(
      (message) => !message.startsWith("Failed to load resource:"),
    ),
  ).toEqual([]);
  expect(consoleErrors.some((message) => message.includes(password))).toBe(
    false,
  );
});
async function fill(page: Page, email = "owner@example.com", value = password) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(value);
}
async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await fill(page, email);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test("Admin sends browser protections on login, redirects and private pages", async ({
  page,
  request,
}) => {
  for (const [path, status] of [
    ["/login", 200],
    ["/reports", 307],
  ] as const) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(status);
    expect(response.headers()).toMatchObject({
      "strict-transport-security": "max-age=31536000",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy": expect.stringContaining(
        "frame-ancestors 'none'",
      ),
    });
  }
  await login(page);
  const reports = await page.goto("/reports");
  expect(reports?.status()).toBe(200);
  expect(reports?.headers()["x-frame-options"]).toBe("DENY");
  await expect(
    page.getByRole("heading", { name: "Laporan", exact: true }),
  ).toBeVisible();
});

test("sign-in uses the values present in the form when the browser fills them without input events", async ({
  page,
}) => {
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await page
    .getByLabel("Email", { exact: true })
    .evaluate((input: HTMLInputElement) => {
      input.value = "owner@example.com";
    });
  await page
    .getByLabel("Kata sandi", { exact: true })
    .evaluate((input: HTMLInputElement, value) => {
      input.value = value;
    }, password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});

test("same-origin login, HttpOnly session, refresh, login redirect, logout and denied revisit", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  const messages: string[] = [];
  const errors: string[] = [];
  const privateValues: string[] = [password];
  page.on("request", (request) => {
    if (request.url().includes("/api/")) requests.push(request.url());
  });
  page.on("console", (message) => messages.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/admin/auth/login", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    privateValues.push(body.csrfToken);
    expect("sessionToken" in body).toBe(false);
    await route.fulfill({ response });
  });
  await login(page, "  OWNER@Example.COM  ");
  await expect(
    page.getByText("owner@example.com", { exact: false }),
  ).toBeVisible();
  expect(page.url()).toBe("http://localhost:3001/");
  const cookie = (await context.cookies()).find(
    (item) => item.name === "admin_session",
  );
  expect(!!cookie).toBe(true);
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Strict");
  expect(cookie?.path).toBe("/");
  expect(cookie?.secure).toBe(false);
  if (cookie) privateValues.push(cookie.value);
  expect(
    await page.evaluate(() => document.cookie.includes("admin_session")),
  ).toBe(false);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.goto("/login");
  await expect(page).toHaveURL("http://localhost:3001/");
  await signOutFromMenu(page);
  await expect(page).toHaveURL("http://localhost:3001/login");
  expect(
    (await context.cookies()).some((item) => item.name === "admin_session"),
  ).toBe(false);
  await page.goto("/");
  // Signed out on purpose: no cookie, so no "session ended" notice.
  await expect(page).toHaveURL("http://localhost:3001/login");
  await expect(
    page.getByRole("heading", { name: "Masuk", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(ended)).toHaveCount(0);
  expect(requests.length).toBeGreaterThanOrEqual(2);
  expect(
    requests.every((url) =>
      url.startsWith("http://localhost:3001/api/admin/auth/"),
    ),
  ).toBe(true);
  expect(
    privateValues.some((value) =>
      messages.some((message) => message.includes(value)),
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
  expect(messages.filter((message) => /error/i.test(message))).toEqual([]);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});

test("direct unauthenticated response contains no protected shell or content", async ({
  request,
  page,
}) => {
  const response = await request.get("/", { maxRedirects: 0 });
  const html = await response.text();
  expect([307, 308]).toContain(response.status());
  // Dev RSC debug metadata can name DashboardPage; no rendered/payload content.
  expect(html.includes("Invitation management and reporting")).toBe(false);
  expect(html.includes("<h1>Dashboard</h1>")).toBe(false);
  expect(html.includes("Keluar")).toBe(false);
  await page.goto("/");
  // Nobody signed in yet, so the page greets them instead of saying they must sign in again.
  await expect(page).toHaveURL("http://localhost:3001/login");
  await expect(page.getByText(ended)).toHaveCount(0);
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toHaveCount(0);
});

test("a signed-out deep link returns to the asked page after sign-in", async ({
  page,
}) => {
  await page.goto("/reports?tab=catering");
  await expect(page).toHaveURL(
    "http://localhost:3001/login?next=%2Freports%3Ftab%3Dcatering",
  );
  await expect(page.getByText(ended)).toHaveCount(0);
  await fill(page);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/reports?tab=catering");
  await expect(
    page.getByRole("heading", { name: "Laporan", exact: true }),
  ).toBeVisible();
});

for (const next of ["https://example.com/", "//example.com/", "/\\example.com"])
  test(`sign-in ignores an off-site return address ${next}`, async ({
    page,
  }) => {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await fill(page);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL("http://localhost:3001/");
  });

test("local validation makes no API request, focuses errors, handles code points and spaces", async ({
  page,
}) => {
  let count = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/login")) count++;
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  await expect(page.getByText("Masukkan kata sandi Anda.")).toBeVisible();
  for (const email of ["bad", "x".repeat(249) + "@x.com"]) {
    await fill(page, email);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(
      page.getByText("Masukkan email dengan format nama@domain.com."),
    ).toBeVisible();
  }
  for (const [value, problem] of [
    ["x".repeat(14), "pendek"],
    ["x".repeat(129), "panjang"],
    ["💐".repeat(14), "pendek"],
    ["💐".repeat(129), "panjang"],
  ] as const) {
    await fill(page, "owner@example.com", value);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByLabel("Kata sandi", { exact: true })).toBeFocused();
    // Sign-in checks a password that exists; the creation rule belongs to /account/password.
    await expect(
      page.getByRole("alert").filter({
        hasText: `Kata sandi terlalu ${problem}. Periksa lagi kata sandi Anda.`,
      }),
    ).toBeVisible();
  }
  expect(count).toBe(0);
  await fill(page, "owner@example.com", " ".repeat(15));
  const posted = page.waitForRequest((request) =>
    request.url().endsWith("/auth/login"),
  );
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  expect((await posted).postDataJSON().password === " ".repeat(15)).toBe(true);
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});

for (const value of [
  "x".repeat(15),
  "x".repeat(128),
  "💐".repeat(15),
  "💐".repeat(128),
]) {
  test(`accepts password boundary ${[...value].length} ${value.startsWith("x") ? "ASCII" : "Unicode"}`, async ({
    page,
  }) => {
    await page.goto("/login");
    await fill(page, "owner@example.com", value);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard", exact: true }),
    ).toBeVisible();
  });
}

for (const [email, message] of [
  ["unknown@example.com", "Email atau kata sandi salah."],
  ["disabled@example.com", "Email atau kata sandi salah."],
  ["wrong@example.com", "Email atau kata sandi salah."],
  ["throttled@example.com", "Terlalu banyak percobaan masuk. Coba lagi nanti."],
  ["validation@example.com", "Periksa email dan kata sandi, lalu coba lagi."],
  ["unexpected@example.com", "Belum dapat masuk. Coba lagi."],
] as const) {
  test(`safe login response ${email.split("@")[0]}`, async ({ page }) => {
    let count = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/auth/login")) count++;
    });
    await page.goto("/login");
    await fill(page, email);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(message!);
    await expect(
      page.getByRole("button", { name: "Masuk", exact: true }),
    ).toBeEnabled();
    expect(count).toBe(1);
    expect(
      (await page.locator("body").innerText()).includes(
        "Private backend diagnostic",
      ),
    ).toBe(false);
  });
}

test("pending login synchronously blocks duplicate form submits", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  await page.route("**/api/admin/auth/login", async (route) => {
    count++;
    await held;
    await route.continue();
  });
  await page.goto("/login");
  await fill(page);
  await page.locator("form").evaluate((form) => {
    (form as HTMLFormElement).requestSubmit();
    (form as HTMLFormElement).requestSubmit();
  });
  await expect(
    page.getByRole("button", { name: "Sedang masuk…" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Kata sandi", { exact: true })).toBeDisabled();
  expect(count).toBe(1);
  release();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});

test("logout pending guard sends one request with CSRF", async ({ page }) => {
  await login(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  await page.route("**/api/admin/auth/logout", async (route) => {
    count++;
    expect(!!route.request().headers()["x-csrf-token"]).toBe(true);
    await held;
    await route.continue();
  });
  const menu = await openUserMenu(page);
  await menu
    .getByRole("menuitem", { name: "Keluar", exact: true })
    .evaluate((item: HTMLElement) => {
      item.click();
      item.click();
    });
  await expect(
    page
      .getByRole("complementary", { name: "Ruang kerja admin" })
      .getByRole("status"),
  ).toHaveText("Sedang keluar…");
  await expect.poll(() => count).toBe(1);
  release();
  await expect(page).toHaveURL("http://localhost:3001/login");
});

test("logout CSRF recovery reads once and waits for explicit retry", async ({
  page,
}) => {
  await login(page, "csrf@example.com");
  const methods: string[] = [];
  page.on("request", (request) => {
    // Menu clicks are genuine input, so the session guard's activity write is not part of this flow.
    const url = request.url();
    if (url.includes("/api/admin/auth/") && !url.includes("/auth/activity"))
      methods.push(request.method());
  });
  await signOutFromMenu(page);
  await expect(
    page
      .getByRole("complementary", { name: "Ruang kerja admin" })
      .getByRole("status"),
  ).toContainText("Pilih Keluar sekali lagi");
  expect(methods).toEqual(["POST", "GET"]);
  await signOutFromMenu(page);
  await expect(page).toHaveURL("http://localhost:3001/login");
  expect(methods).toEqual(["POST", "GET", "POST"]);
});

test("logout 401 shows generic session-ended notice and empty password", async ({
  page,
}) => {
  await login(page, "ended@example.com");
  await signOutFromMenu(page);
  await expect(page.getByText(ended)).toBeVisible();
  await expect(page.getByLabel("Kata sandi", { exact: true })).toHaveValue("");
  expect(page.url()).toBe("http://localhost:3001/login?session=ended");
});
test("forbidden logout stays in shell with authorization error", async ({
  page,
}) => {
  await login(page, "forbidden@example.com");
  await signOutFromMenu(page);
  await expect(
    page
      .getByRole("complementary", { name: "Ruang kerja admin" })
      .getByRole("status"),
  ).toHaveText(
    "Belum dapat keluar. Tutup browser ini untuk mengakhiri akses, atau coba lagi.",
  );
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
});
test("malformed me never renders protected shell", async ({ page }) => {
  await page.goto("/login");
  await fill(page, "malformed@example.com");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Akses tidak tersedia" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Keluar", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Menu akun/ })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toHaveCount(0);
});
test("lost cookie on protected refresh ends session", async ({
  page,
  context,
}) => {
  await login(page);
  await context.clearCookies();
  await page.reload();
  // Without a cookie the app cannot tell a lost session from a first visit; the page is kept.
  await expect(page).toHaveURL("http://localhost:3001/login");
  await expect(
    page.getByRole("heading", { name: "Masuk", exact: true }),
  ).toBeVisible();
});

test("network login failure is safe and never retries automatically", async ({
  page,
}) => {
  let count = 0;
  await page.route("**/api/admin/auth/login", async (route) => {
    count++;
    await route.abort("connectionfailed");
  });
  await page.goto("/login");
  await fill(page);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText(
    "Belum dapat masuk. Coba lagi.",
  );
  expect(count).toBe(1);
});
test("failed CSRF recovery requires reload without another logout POST", async ({
  page,
}) => {
  await login(page, "csrf@example.com");
  let count = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/auth/logout")) count++;
  });
  await page.route("**/api/admin/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
  );
  await signOutFromMenu(page);
  await expect(
    page.getByRole("button", { name: "Muat ulang halaman" }),
  ).toBeVisible();
  const menu = await openUserMenu(page);
  await expect(
    menu.getByRole("menuitem", { name: "Keluar", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");
  expect(count).toBe(1);
});
test("network logout failure keeps shell and requires an explicit retry", async ({
  page,
}) => {
  await login(page);
  let count = 0;
  await page.route("**/api/admin/auth/logout", async (route) => {
    count++;
    await route.abort("connectionfailed");
  });
  await signOutFromMenu(page);
  await expect(
    page
      .getByRole("complementary", { name: "Ruang kerja admin" })
      .getByRole("status"),
  ).toHaveText("Keluar belum dapat dipastikan. Pilih Keluar sekali lagi.");
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  expect(count).toBe(1);
});

test("mobile logout failure stays visible after the menu closes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page);
  await page.route("**/api/admin/auth/logout", (route) =>
    route.abort("connectionfailed"),
  );
  const toggle = page.locator("button[aria-controls='primary-navigation']");
  await toggle.click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await menu.getByRole("button", { name: /^Menu akun/ }).click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Keluar", exact: true })
    .click();
  await expect(
    menu
      .getByRole("status")
      .filter({ hasText: "Keluar belum dapat dipastikan" }),
  ).toBeVisible();
  // The menu is a modal sheet: close it from inside, then the header keeps the failure.
  await menu.getByRole("button", { name: "Tutup menu" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  // The failure sits under the header row, never squeezed beside the breadcrumb.
  const failure = page
    .getByRole("status")
    .filter({ hasText: "Keluar belum dapat dipastikan" });
  await expect(failure).toBeVisible();
  await expect(page.getByRole("banner").getByRole("status")).toHaveCount(0);
});

for (const width of [320, 375, 412, 768, 1280]) {
  test(`responsive keyboard login, error and shell at ${width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    await noOverflow(page);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText("Masukkan alamat email Anda.")).toBeVisible();
    await noOverflow(page);
    await fill(page);
    await page.getByLabel("Kata sandi", { exact: true }).press("Enter");
    await expect(
      page.getByRole("heading", { name: "Dashboard", exact: true }),
    ).toBeVisible();
    await noOverflow(page);
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Langsung ke konten" }),
    ).toBeFocused();
    await page.screenshot({
      path: testInfo.outputPath(`shell-${width}.png`),
      fullPage: true,
      caret: "initial",
    });
    if (width <= 760)
      // Sign-out lives inside the mobile menu so a header mis-tap cannot end the session.
      await expect(
        page.getByRole("button", { name: /^Menu akun/ }),
      ).toBeHidden();
    await signOutFromMenu(page);
    await expect(
      page.getByRole("heading", { name: "Masuk", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`login-${width}.png`),
      fullPage: true,
      caret: "initial",
    });
  });
}
