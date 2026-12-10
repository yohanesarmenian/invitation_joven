import { expect, test } from "@playwright/test";

const policy = {
  version: 3,
  allowLateEdits: false,
  initialDeadlineAt: null,
  finalEditDeadlineAt: null,
  activeExceptionCount: 0,
  activeExceptions: [],
};

test("RSVP policy save explains CSRF, conflict, and ended-session rejections", async ({
  page,
}) => {
  const replies = [
    { status: 403, code: "CSRF_INVALID" },
    { status: 409, code: "CONFLICT" },
    { status: 401, code: "UNAUTHENTICATED" },
  ];
  await page.route("**/api/admin/rsvp-policy", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: policy });
    const { status, code } = replies.shift()!;
    return route.fulfill({
      status,
      json: { error: { code, message: "Synthetic", details: null } },
    });
  });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.goto("/reports");
  await page.getByRole("tab", { name: "RSVP", exact: true }).click();
  const save = page.getByRole("button", { name: "Simpan pengaturan RSVP" });

  await save.click();
  await expect(
    page.getByText("Halaman diperbarui. Simpan sekali lagi."),
  ).toBeVisible();
  await save.click();
  await expect(
    page.getByText("Data ini baru diubah di tempat lain."),
  ).toBeVisible();
  // The mock session is still valid, so login bounces onward; assert the redirect itself.
  const ended = page.waitForRequest(/\/login\?session=ended/);
  await save.click();
  await ended;
});
