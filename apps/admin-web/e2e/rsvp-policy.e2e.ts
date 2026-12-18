import { expect, test, type Page } from "@playwright/test";

const policy = {
  version: 3,
  allowLateEdits: false,
  initialDeadlineAt: null,
  finalEditDeadlineAt: null,
  activeExceptionCount: 0,
  activeExceptions: [],
  rsvpContactPhone: null,
};

async function openRsvpPolicy(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.goto("/settings/rsvp");
}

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
  await openRsvpPolicy(page);
  const save = page.getByRole("button", { name: "Simpan pengaturan RSVP" });

  await save.click();
  await expect(
    page.getByText("Halaman diperbarui. Simpan sekali lagi."),
  ).toBeVisible();
  await save.click();
  await expect(page.getByText("Data ini sudah berubah.")).toBeVisible();
  await save.click();
  await expect(
    page.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/rsvp$/);
});

test("RSVP contact phone needs consent, shows a refused number, and clears to null", async ({
  page,
}) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/api/admin/rsvp-policy", (route) => {
    const request = route.request();
    if (request.method() === "GET")
      return route.fulfill({
        json: { ...policy, rsvpContactPhone: "6281234567890" },
      });
    const body = request.postDataJSON() as Record<string, unknown>;
    bodies.push(body);
    return body.rsvpContactPhone === null
      ? route.fulfill({ json: { ...policy, version: 4 } })
      : route.fulfill({
          status: 400,
          json: {
            error: {
              code: "VALIDATION_ERROR",
              message: "Synthetic",
              details: { field: "rsvpContactPhone" },
            },
          },
        });
  });
  await openRsvpPolicy(page);
  const card = page.locator('[aria-labelledby="rsvp-policy-title"]');
  const phone = card.getByLabel("Nomor WhatsApp kontak (opsional)");
  const consent = card.getByLabel("Tampilkan nomor ini kepada tamu");
  const save = card.getByRole("button", { name: "Simpan pengaturan RSVP" });
  await expect(phone).toHaveValue("+6281234567890");
  await expect(consent).toHaveCount(0);

  // A mistyped number is flagged on the field before anything is sent.
  await phone.fill("12345");
  await save.click();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toBeFocused();
  await expect(card).toContainText(
    "Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.",
  );
  expect(bodies).toEqual([]);

  await phone.fill("081299990000");
  await save.click();
  await expect(consent).toHaveAttribute("aria-invalid", "true");
  expect(bodies).toEqual([]);

  // The API still decides: its refusal marks the same field.
  await consent.check();
  await save.click();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(card).toContainText(
    "Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.",
  );
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({
    expectedVersion: 3,
    rsvpContactPhone: "081299990000",
  });

  await phone.fill("");
  await expect(consent).toHaveCount(0);
  await save.click();
  await expect(page.getByText("Pengaturan RSVP disimpan.")).toBeVisible();
  await expect(phone).toHaveValue("");
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({
    expectedVersion: 3,
    rsvpContactPhone: null,
  });
});
