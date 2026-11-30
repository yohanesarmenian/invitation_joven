import { expect, test, type Page } from "@playwright/test";

async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

test("staff feedback distinguishes confirmed success, rejection and uncertainty", async ({
  page,
}) => {
  await login(page);
  await page.goto("/settings/staff");
  const email = page.getByLabel("Staff email");
  const create = page.getByRole("button", {
    name: "Create staff account",
    exact: true,
  });
  const feedbackOperator = "feedback-operator@example.com";
  await email.fill(feedbackOperator);
  await create.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Staff created." }),
  ).toHaveClass(/action-feedback--success/);
  await page
    .getByRole("button", { name: "Dismiss temporary password" })
    .click();
  await email.fill(feedbackOperator);
  const duplicate = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/admin/staff",
  );
  await create.click();
  expect((await duplicate).status()).toBe(409);
  await expect(page.getByRole("main").getByRole("alert")).toHaveClass(
    /action-feedback--error/,
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "conflicts with the account state",
  );
  await email.fill("lost-response-feedback-operator@example.com");
  await create.click();
  await expect(
    page.getByRole("status").filter({ hasText: "outcome is unknown" }),
  ).toHaveClass(/action-feedback--warning/);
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
    .getByRole("button", { name: "Prepare personal message", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Review the wording" }),
  ).toHaveClass(/action-feedback--info/);
  const preview = page.getByLabel("Message preview");
  const wording = page.getByLabel("Message wording");
  await expect(preview).toHaveValue(/Dear /);
  await wording.fill((await wording.inputValue()) + "\nCustom wording");
  await page.getByLabel("Template language").selectOption("id");
  await expect(preview).toHaveValue(/Custom wording/);
  await page
    .getByRole("button", { name: "Replace with selected template" })
    .click();
  await expect(preview).toHaveValue(/Kepada /);
  const publicLink = (await preview.inputValue()).match(/https?:\/\/\S+$/)?.[0];
  expect(publicLink).toBeDefined();
  await wording.fill(
    (await wording.inputValue()) + "\nCatatan khusus " + publicLink,
  );
  await expect(wording).not.toHaveValue(/\/i\/[A-Za-z0-9_-]{43}/);
  await page
    .getByRole("button", { name: "Copy personal message", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Personal invitation message copied." }),
  ).toHaveClass(/action-feedback--success/);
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
  await page.getByRole("button", { name: "Copy personal message" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "The invitation details changed" }),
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
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Copy personal message" }),
  ).toBeDisabled();
  await expect(preview).toHaveValue(/Current link added after verification/);
  await expect(wording).toHaveValue(/Catatan khusus/);
  releaseLogout();
  await expect(
    page.getByRole("button", { name: "Copy personal message" }),
  ).toBeEnabled();
  await page.route("**/api/admin/invitations/*/public-url", (route) =>
    route.fulfill({ status: 503, json: { error: { code: "UNAVAILABLE" } } }),
  );
  await page
    .getByRole("button", { name: "Copy personal message", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveClass(
    /action-feedback--error/,
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Unable to read the current invitation link",
  );
  await expect(wording).toHaveValue(/Catatan khusus/);
  await expect(preview).toHaveValue(/Current link added after verification/);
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
    .getByRole("button", { name: "Prepare personal message", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Copy personal message", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Clipboard unavailable" }),
  ).toHaveClass(/action-feedback--warning/);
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
  await page.getByLabel("Template language").selectOption("id");
  await page.getByRole("button", { name: "Prepare personal message" }).click();
  const preview = page.getByLabel("Message preview");
  await expect(preview).toHaveValue(/Kepada /);
  const wording = page.getByLabel("Message wording");
  await wording.fill((await wording.inputValue()) + "\nCatatan khusus");
  const text = await preview.inputValue();
  const handoff = page.waitForRequest("https://wa.me/**");
  await page
    .getByRole("button", { name: "Open WhatsApp with message" })
    .click();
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
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Invitations", exact: true })
    .click();
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  const prepare = page.getByRole("button", {
    name: "Prepare personal message",
  });
  await expect(prepare).toBeDisabled();
  releaseLogout();
  await expect(prepare).toBeEnabled();
});
