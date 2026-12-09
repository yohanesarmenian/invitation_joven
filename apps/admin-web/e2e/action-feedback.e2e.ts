import { expect, test, type Page } from "@playwright/test";
import { signOutFromMenu } from "./helpers/user-menu";
import { chooseOption } from "./helpers/choose-option";

async function login(page: Page, email = "owner@example.com") {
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

test("staff feedback distinguishes confirmed success, rejection and uncertainty", async ({
  page,
}) => {
  await login(page);
  await page.goto("/settings/staff");
  const email = page.getByLabel("Email staf");
  const create = page.getByRole("button", {
    name: "Buat akun staf",
    exact: true,
  });
  const feedbackOperator = "feedback-operator@example.com";
  await email.fill(feedbackOperator);
  await create.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Akun staf dibuat." }),
  ).toHaveAttribute("data-variant", "success");
  await page
    .getByRole("button", { name: "Tutup kata sandi sementara" })
    .click();
  await email.fill(feedbackOperator);
  const duplicate = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/admin/staff",
  );
  await create.click();
  expect((await duplicate).status()).toBe(409);
  await expect(page.getByRole("main").getByRole("alert")).toHaveAttribute(
    "data-variant",
    "error",
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "bertentangan dengan data akun",
  );
  await email.fill("lost-response-feedback-operator@example.com");
  await create.click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Hasil perubahan belum terkonfirmasi" }),
  ).toHaveAttribute("data-variant", "warning");
});

test("personal message feedback announces preview, successful copy and read failure", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://localhost:3001",
  });
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page
    .getByRole("button", { name: "Siapkan pesan WhatsApp", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Periksa isi pesan" }),
  ).toHaveAttribute("data-variant", "info");
  const preview = page.getByLabel("Pratinjau pesan");
  const wording = page.getByLabel("Isi pesan");
  await expect(preview).toHaveValue(/Kepada /);
  await wording.fill((await wording.inputValue()) + "\nCustom wording");
  await chooseOption(page, "Bahasa pesan", "English");
  await expect(preview).toHaveValue(/Custom wording/);
  await page.getByRole("button", { name: "Gunakan templat ini" }).click();
  await expect(preview).toHaveValue(/Dear /);
  const publicLink = (await preview.inputValue()).match(/https?:\/\/\S+$/)?.[0];
  expect(publicLink).toBeDefined();
  await wording.fill(
    (await wording.inputValue()) + "\nCatatan khusus " + publicLink,
  );
  await expect(wording).not.toHaveValue(/\/i\/[A-Za-z0-9_-]{43}/);
  await page
    .getByRole("button", { name: "Salin pesan pribadi", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Pesan undangan pribadi disalin." }),
  ).toHaveAttribute("data-variant", "success");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Catatan khusus");
  await page.route("**/api/admin/events", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    await route.fulfill({
      response,
      json: {
        ...data,
        events: data.events.map((event: object) => ({
          ...event,
          venueName: "Updated venue QA",
        })),
      },
    });
  });
  await page.getByRole("button", { name: "Salin pesan pribadi" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Detail undangan berubah" }),
  ).toBeVisible();
  await expect(preview).toHaveValue(/Updated venue QA/);
  await expect(wording).toHaveValue(/Catatan khusus/);

  let releaseLogout = () => {};
  const heldLogout = new Promise<void>((resolve) => {
    releaseLogout = resolve;
  });
  await page.route("**/api/admin/auth/logout", async (route) => {
    await heldLogout;
    await route.fulfill({
      status: 503,
      json: { error: { code: "UNAVAILABLE" } },
    });
  });
  await signOutFromMenu(page);
  await expect(
    page.getByRole("button", { name: "Salin pesan pribadi" }),
  ).toBeDisabled();
  await expect(preview).toHaveValue(
    /Tautan terbaru ditambahkan setelah verifikasi/,
  );
  await expect(wording).toHaveValue(/Catatan khusus/);
  releaseLogout();
  await expect(
    page.getByRole("button", { name: "Salin pesan pribadi" }),
  ).toBeEnabled();
  await page.route("**/api/admin/invitations/*/public-url", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "UNAVAILABLE" } } }),
  );
  await page
    .getByRole("button", { name: "Salin pesan pribadi", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveAttribute(
    "data-variant",
    "error",
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Tautan atau detail undangan belum dapat dimuat",
  );
  await expect(wording).toHaveValue(/Catatan khusus/);
  await expect(preview).toHaveValue(
    /Tautan terbaru ditambahkan setelah verifikasi/,
  );
});

test("personal message clipboard fallback uses a nonfatal warning", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("Synthetic clipboard failure");
        },
      },
    });
  });
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page
    .getByRole("button", { name: "Siapkan pesan WhatsApp", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Salin pesan pribadi", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Papan klip tidak tersedia" }),
  ).toHaveAttribute("data-variant", "warning");
});

test("WhatsApp receives the edited preview only after explicit handoff", async ({
  page,
}) => {
  await page.route("https://wa.me/**", (route) =>
    route.fulfill({ body: "Synthetic WhatsApp destination" }),
  );
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await chooseOption(page, "Bahasa pesan", "Bahasa Indonesia");
  await page.getByRole("button", { name: "Siapkan pesan WhatsApp" }).click();
  const preview = page.getByLabel("Pratinjau pesan");
  await expect(preview).toHaveValue(/Kepada /);
  const wording = page.getByLabel("Isi pesan");
  await wording.fill((await wording.inputValue()) + "\nCatatan khusus");
  const text = await preview.inputValue();
  const handoff = page.waitForRequest("https://wa.me/**");
  await page.getByRole("button", { name: "Buka WhatsApp" }).click();
  const url = new URL((await handoff).url());
  expect(url.searchParams.get("text")).toBe(text);
});

test("a sharing composer mounted during sign-out stays locked", async ({
  page,
}) => {
  let releaseLogout = () => {};
  const heldLogout = new Promise<void>((resolve) => {
    releaseLogout = resolve;
  });
  await page.route("**/api/admin/auth/logout", async (route) => {
    await heldLogout;
    await route.fulfill({
      status: 503,
      json: { error: { code: "UNAVAILABLE" } },
    });
  });
  await login(page, "list-owner@example.com");
  await signOutFromMenu(page);
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: "Undangan", exact: true })
    .click();
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  const prepare = page.getByRole("button", {
    name: "Siapkan pesan WhatsApp",
  });
  await expect(prepare).toBeDisabled();
  releaseLogout();
  await expect(prepare).toBeEnabled();
});

for (const width of [360, 1440]) {
  test(
    "detail sharing at " + width + "px",
    async ({ page, context }, testInfo) => {
      await page.setViewportSize({ width, height: 850 });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await login(page, "list-owner@example.com");
      await page.goto("/invitations");
      await page
        .getByRole("link", { name: "Household 01", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Household 01", exact: true }),
      ).toBeVisible();
      const sharing = page.getByRole("region", { name: "Bagikan undangan" });
      const prepare = sharing.getByRole("button", {
        name: "Siapkan pesan WhatsApp",
      });
      await expect(prepare).toBeEnabled();
      const preview = sharing.getByLabel("Pratinjau pesan");
      await expect(preview).toHaveCount(0);

      const publicReads: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/admin/")) {
          publicReads.push(new URL(request.url()).pathname);
        }
      });

      const copy = sharing.getByRole("button", {
        name: "Salin tautan",
        exact: true,
      });
      await copy.press("Enter");
      // Review Focus 3: the toast is announced politely and does not steal focus.
      await expect(
        page.locator('section[aria-live="polite"] [data-sonner-toast]'),
      ).toContainText("Tautan undangan disalin.");
      await expect(copy).toBeFocused();
      const copiedLink = await page.evaluate(() =>
        navigator.clipboard.readText(),
      );
      expect(new URL(copiedLink).pathname).toMatch(/^\/i\/[A-Za-z0-9_-]{43}$/);
      expect(publicReads).toEqual([expect.stringMatching(/\/public-url$/)]);
      await expect(preview).toHaveCount(0);

      await chooseOption(sharing, "Bahasa pesan", "English");
      await prepare.press("Enter");
      await expect(preview).toHaveValue(/Dear /);
      await expect(sharing.getByLabel("Isi pesan")).toBeFocused();
      await expect(
        sharing.getByRole("button", { name: "Buka WhatsApp", exact: true }),
      ).toBeVisible();
      expect(
        await sharing.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (process.env.ADMIN_DETAIL_SCREENSHOTS === "1") {
        await sharing.screenshot({
          path: testInfo.outputPath("bagikan-" + width + ".png"),
          caret: "initial",
        });
      }
      await sharing.getByRole("button", { name: "Tutup pratinjau" }).click();
      await expect(preview).toHaveCount(0);
      await expect(prepare).toBeFocused();
    },
  );
}
