import { expect, test, type Page } from "@playwright/test";
import {
  clearWibDateTime,
  expectWibDateTime,
  pickWibDate,
  pickWibTime,
  setWibDateTime,
  wibClockDial,
  wibDateTimeField,
  wibDialPoint,
} from "./helpers/wib-date-time";
import { chooseRowAction } from "./helpers/row-menu";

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
  // The owner's Ubah sits in the detail header's "…" menu.
  await chooseRowAction(page.locator("main header").first(), "Ubah");
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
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
    for (const control of [
      deadline.date,
      deadline.time,
      deadline.picker,
      deadline.clear,
    ]) {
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
  await expect(deadline.time).toHaveAttribute("aria-invalid", "false");
  await setWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  for (const time of ["19", "24.00", "7.3"]) {
    await deadline.time.fill(time);
    await save(page);
    // Only the unreadable time is marked and explained.
    await expect(deadline.date).toHaveAttribute("aria-invalid", "false");
    await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#deadline-error")).toHaveText(
      "Jam tidak dikenali. Isi antara 00.00 dan 23.59, misalnya 19.30.",
    );
    await expect(deadline.time).toBeFocused();
    await expect(deadline.time).toHaveValue(time);
    await expect(notes).toHaveValue("Keep this draft during validation");
    await expect(page).toHaveURL(/\/edit\?back=[^&#]+$/);
    expect(writes).toHaveLength(0);
  }
  // A time without a date is just as incomplete.
  await clearWibDateTime(page, DEADLINE);
  await deadline.time.fill("19.30");
  await save(page);
  await expect(deadline.date).toHaveAttribute("aria-invalid", "true");
  await expect(deadline.time).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator("#deadline-error")).toHaveText("Pilih tanggal.");
  await expect(deadline.date).toBeFocused();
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

test("picked date and picked or typed time save that WIB minute and drop a fixed error", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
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
  const deadline = wibDateTimeField(page, DEADLINE);
  const error = page.locator("#deadline-error");
  async function saved(expected: string | null) {
    const pending = page.waitForResponse(
      (response) => response.request().method() === "PATCH",
    );
    await save(page);
    await pending;
    expect(bodies.at(-1)!.rsvpDeadlineAt).toBe(expected);
    // The conflict notice takes focus a frame after the response; reopening the picker before then loses it.
    await expect(page.locator(":focus")).toContainText(
      "Undangan ini telah diubah oleh pengguna lain.",
    );
  }
  // The owner's flow: a date first, then Save before any time.
  await clearWibDateTime(page, DEADLINE);
  await pickWibDate(page, DEADLINE, "2027-06-01");
  await expect(deadline.time).toHaveValue("");
  await expect(deadline.time).toHaveAttribute("placeholder", "--.--");
  await save(page);
  await expect(error).toHaveText("Pilih atau ketik jam, misalnya 19.30.");
  await expect(deadline.date).toHaveAttribute("aria-invalid", "false");
  await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
  await expect(deadline.time).toBeFocused();
  expect(bodies).toHaveLength(0);
  const banner = page.getByText("Periksa kolom yang ditandai.", {
    exact: true,
  });
  await expect(banner).toBeVisible();

  // Pointer: an hour, then a minute that is no preset.
  await pickWibTime(page, DEADLINE, "19:47");
  await expect(deadline.time).toHaveValue("19.47");
  await expect(error).toHaveCount(0);
  // The only marked field is fixed, so the form-level banner goes too, before any Save.
  await expect(banner).toHaveCount(0);
  await expect(deadline.time).toHaveAttribute("aria-invalid", "false");
  await expect(deadline.date).toHaveText("1 Jun 2027");
  await saved("2027-06-01T12:47:00.000Z");

  // Keyboard only, from the time box: Tab, open, arrows, Enter per face.
  await clearWibDateTime(page, DEADLINE);
  await pickWibDate(page, DEADLINE, "2027-06-01");
  await deadline.time.focus();
  await page.keyboard.press("Tab");
  await expect(deadline.picker).toBeFocused();
  expect(
    await deadline.picker.evaluate((el) => getComputedStyle(el).outlineStyle),
  ).not.toBe("none");
  await page.keyboard.press("Enter");
  const { panel: clock, dial } = wibClockDial(page);
  async function turn(face: string, keys: string[], shown: string) {
    await expect(dial).toBeFocused();
    await expect(dial).toHaveAccessibleName(face);
    for (const key of keys) await page.keyboard.press(key);
    await expect(dial).toHaveAttribute("aria-valuetext", `${face} ${shown}`);
    await page.keyboard.press("Enter");
  }
  expect(await dial.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe(
    "solid",
  );
  // An empty time starts unpicked; the first arrow lands on 00.
  await expect(dial).toHaveAttribute("aria-valuetext", "Jam belum dipilih");
  await turn("Jam", ["ArrowDown", "ArrowDown"], "23");
  await turn("Menit", ["ArrowLeft", "ArrowLeft"], "59");
  await expect(clock).toHaveCount(0);
  await expect(deadline.picker).toBeFocused();
  await expect(deadline.time).toHaveValue("23.59");
  await saved("2027-06-01T16:59:00.000Z");
  // Reopened on 23.59: one step up wraps each face to 00.
  await deadline.picker.focus();
  await page.keyboard.press("Enter");
  // The readout shows the time it opened on.
  for (const part of ["Jam 23", "Menit 59"])
    await expect(clock.getByRole("button", { name: part })).toBeVisible();
  await turn("Jam", ["ArrowUp"], "00");
  await turn("Menit", ["ArrowRight"], "00");
  await expect(deadline.picker).toBeFocused();
  await expect(deadline.time).toHaveValue("00.00");
  await saved("2027-05-31T17:00:00.000Z");
  // Escape leaves the time as it was, even after a turned hour.
  await deadline.picker.focus();
  await page.keyboard.press("Enter");
  await turn("Jam", ["ArrowUp", "ArrowUp"], "02");
  await page.keyboard.press("Escape");
  await expect(clock).toHaveCount(0);
  await expect(deadline.time).toHaveValue("00.00");

  // Pointer: day edges on the inner ring, and back from minutes to hours.
  await pickWibTime(page, DEADLINE, "23:59");
  await saved("2027-06-01T16:59:00.000Z");
  await pickWibTime(page, DEADLINE, "00:00");
  await saved("2027-05-31T17:00:00.000Z");
  await deadline.picker.click();
  const nineteen = await wibDialPoint(dial, "Jam", 19);
  await page.mouse.click(nineteen.x, nineteen.y);
  await expect(dial).toHaveAccessibleName("Menit");
  await expect(clock.getByRole("button", { name: "Menit 00" })).toBeVisible();
  await clock.getByRole("button", { name: "Jam 19", exact: true }).click();
  await expect(dial).toHaveAccessibleName("Jam");
  await expect(dial).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(clock).toHaveCount(0);
  await expect(deadline.time).toHaveValue("00.00");

  // Typing: a half-typed time is not judged until it is left.
  await deadline.time.fill("25.99");
  await expect(deadline.time).toHaveAttribute("aria-invalid", "false");
  await deadline.time.blur();
  await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
  await expect(error).toHaveCount(0);
  await save(page);
  await expect(error).toHaveText(
    "Jam tidak dikenali. Isi antara 00.00 dan 23.59, misalnya 19.30.",
  );
  // After Save the explanation holds while unfinished and goes once readable.
  await deadline.time.fill("19");
  await expect(error).toBeVisible();
  await deadline.time.pressSequentially("30");
  await expect(error).toHaveCount(0);
  await expect(deadline.time).toHaveAttribute("aria-invalid", "false");
  for (const [typed, shown, expected] of [
    ["1930", "19.30", "2027-06-01T12:30:00.000Z"],
    ["19:31", "19.31", "2027-06-01T12:31:00.000Z"],
    [" 19.32 ", "19.32", "2027-06-01T12:32:00.000Z"],
  ] as const) {
    await deadline.time.fill(typed);
    await deadline.time.blur();
    await expect(deadline.time).toHaveValue(shown);
    await expect(error).toHaveCount(0);
    await saved(expected);
  }
  await deadline.time.fill("");
  await deadline.time.focus();
  // A pasted time, then Enter submits the form.
  await page.keyboard.insertText(" 07:05 ");
  const pasted = page.waitForResponse(
    (response) => response.request().method() === "PATCH",
  );
  await page.keyboard.press("Enter");
  await pasted;
  await expect(error).toHaveCount(0);
  expect(bodies.at(-1)!.rsvpDeadlineAt).toBe("2027-06-01T00:05:00.000Z");

  // Clear keeps "follow the general deadline".
  await clearWibDateTime(page, DEADLINE);
  await expectWibDateTime(page, DEADLINE, "");
  await saved(null);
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
    await expect(page).toHaveURL(
      /\/invitations\/[^/?]+\?updated=1&back=[^&#]+$/,
    );
    expect(bodies.at(-1)?.rsvpDeadlineAt).toBe("2027-01-09T12:30:00.000Z");

    await page.goto(editUrl);
    await page
      .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
      .click();
    const deadline = wibDateTimeField(page, DEADLINE);
    await expect(deadline.date).toHaveText("9 Jan 2027");
    await expect(deadline.time).toHaveValue("19.30");
  });
});
