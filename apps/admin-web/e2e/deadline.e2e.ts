import { expect, test, type Page } from "@playwright/test";
import {
  clearWibDateTime,
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "./helpers/wib-date-time";

const DEADLINE = "Batas waktu RSVP";

async function edit(page: Page, email = "list-owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page.getByRole("link", { name: "Ubah undangan", exact: true }).click();
  await expect(wibDateTimeField(page, DEADLINE).date).toBeEnabled();
}

function save(page: Page) {
  return page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
}

test("invalid or partial deadline blocks Save inline and keeps the draft", async ({
  page,
}) => {
  await edit(page);
  const writes: Array<{ rsvpDeadlineAt: string | null }> = [];
  await page.route("**/api/admin/invitations/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    writes.push(route.request().postDataJSON());
    await route.fulfill({
      status: 400,
      json: { error: { code: "VALIDATION_ERROR" } },
    });
  });
  const deadline = wibDateTimeField(page, DEADLINE);
  for (const width of [320, 375, 412, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const control of [deadline.date, deadline.time, deadline.clear]) {
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  }
  const notes = page.getByLabel("Catatan internal", { exact: true });
  await notes.fill("Keep this draft during validation");
  // A picked date still waiting for its time is not marked yet.
  await clearWibDateTime(page, DEADLINE);
  await deadline.date.click();
  await page
    .locator("[data-slot=popover-content] td:not([data-outside]) button")
    .first()
    .click();
  await expect(deadline.time).toHaveValue("");
  await expect(deadline.date).toHaveAttribute("aria-invalid", "false");
  await setWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  for (const time of ["19", "24.00", "7.3"]) {
    await deadline.time.fill(time);
    await save(page);
    await expect(deadline.date).toHaveAttribute("aria-invalid", "true");
    await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#deadline-error")).toHaveText(
      "Pilih tanggal dan isi jam dalam WIB, misalnya 19.30.",
    );
    await expect(deadline.date).toBeFocused();
    await expect(deadline.time).toHaveValue(time);
    await expect(notes).toHaveValue("Keep this draft during validation");
    await expect(page).toHaveURL(/\/edit$/);
    expect(writes).toHaveLength(0);
  }
  // A time without a date is just as incomplete.
  await clearWibDateTime(page, DEADLINE);
  await deadline.time.fill("19.30");
  await save(page);
  await expect(deadline.date).toHaveAttribute("aria-invalid", "true");
  expect(writes).toHaveLength(0);
  // Clearing both parts is a valid "no deadline".
  await clearWibDateTime(page, DEADLINE);
  await expectWibDateTime(page, DEADLINE, "");
  await save(page);
  await expect(
    page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
  ).toContainText("Perubahan ditolak.");
  await expect(deadline.date).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator("#deadline-error")).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0]?.rsvpDeadlineAt).toBeNull();
});

test("unrelated edits preserve precision and valid minute and explicit clear payloads remain distinct", async ({
  page,
}) => {
  await edit(page);
  const bodies: Array<{ rsvpDeadlineAt: string | null }> = [];
  await page.route("**/api/admin/invitations/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 409,
      json: { error: { code: "CONFLICT", message: "Synthetic conflict" } },
    });
  });
  await page
    .getByLabel("Catatan internal", { exact: true })
    .fill("Synthetic deadline review");
  await save(page);
  await expect(
    page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
  ).toContainText("Undangan ini telah diubah oleh pengguna lain.");
  expect(bodies[0]?.rsvpDeadlineAt).toBe("2026-12-25T16:59:59.000Z");
  for (const [value, expected] of [
    ["2027-06-02T00:15", "2027-06-01T17:15:00.000Z"],
    ["", null],
  ] as const) {
    if (value) await setWibDateTime(page, DEADLINE, value);
    else await clearWibDateTime(page, DEADLINE);
    const pending = page.waitForResponse(
      (response) => response.request().method() === "PATCH",
    );
    await save(page);
    await pending;
    expect(bodies.at(-1)!.rsvpDeadlineAt).toBe(expected);
    await expectWibDateTime(page, DEADLINE, value);
  }
});

test("known API failure preserves the draft and double submission sends one PATCH", async ({
  page,
}) => {
  await edit(page);
  await setWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await page
    .getByLabel("Catatan internal", { exact: true })
    .fill("Keep this draft");
  let writes = 0;
  await page.route("**/api/admin/invitations/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    writes++;
    await route.fulfill({
      status: 400,
      json: {
        error: { code: "VALIDATION_ERROR", message: "Synthetic rejection" },
      },
    });
  });
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(
    page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
  ).toContainText("Perubahan ditolak.");
  expect(writes).toBe(1);
  await expectWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await expect(
    page.getByLabel("Catatan internal", { exact: true }),
  ).toHaveValue("Keep this draft");
});

test.describe("browser outside WIB", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("picked deadline is saved and shown in WIB, untouched one keeps its seconds", async ({
    page,
  }) => {
    // The mock keeps state per login; a fresh one isolates this saved deadline.
    await edit(page, `deadline-timezone-${Date.now()}@example.com`);
    expect(
      await page.evaluate(
        () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      ),
    ).toBe("America/Los_Angeles");
    await expectWibDateTime(page, DEADLINE, "2026-12-25T23:59");

    const bodies: Array<{ rsvpDeadlineAt: string | null }> = [];
    let conflict = true;
    await page.route("**/api/admin/invitations/*", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      bodies.push(route.request().postDataJSON());
      if (!conflict) return route.continue();
      await route.fulfill({
        status: 409,
        json: { error: { code: "CONFLICT", message: "Synthetic conflict" } },
      });
    });
    await page
      .getByLabel("Catatan internal", { exact: true })
      .fill("Timezone review");
    await save(page);
    await expect(
      page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
    ).toContainText("Undangan ini telah diubah oleh pengguna lain.");
    expect(bodies[0]?.rsvpDeadlineAt).toBe("2026-12-25T16:59:59.000Z");

    // The synthetic conflict left expectedUpdatedAt untouched, so this save lands.
    conflict = false;
    const editUrl = page.url();
    await setWibDateTime(page, DEADLINE, "2027-01-09T19:30");
    await save(page);
    await expect(page).toHaveURL(/\/invitations\/[^/]+\?updated=1$/);
    expect(bodies.at(-1)?.rsvpDeadlineAt).toBe("2027-01-09T12:30:00.000Z");

    await page.goto(editUrl);
    const deadline = wibDateTimeField(page, DEADLINE);
    await expect(deadline.date).toHaveText("9 Jan 2027");
    await expect(deadline.time).toHaveValue("19.30");
  });
});
