import { expect, test, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill("create-owner@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:3001/");
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Radix Checkbox's aria-hidden bubble input is shifted off its box on purpose; it is not a user control.
  for (const control of await page
    .locator(
      'main input:not([aria-hidden="true"]):visible, main select:visible, main button:visible',
    )
    .all()) {
    const box = await control.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(
      page.viewportSize()!.width + 1,
    );
  }
}

for (const width of [320, 375, 412, 768, 1024, 1280, 1440]) {
  test(`create stays usable and the retired route returns to Ringkasan at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    await page.goto("/invitations/new");
    // Streaming can briefly leave a hidden S:* copy of the form, which duplicates #invitee-0.
    await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
    await page.locator("#invitee-0").fill("Sample Wedding Guest");
    await page
      .getByText("Sapaan, pendamping, anak, dan batas waktu RSVP", {
        exact: true,
      })
      .click();
    const date = page.getByLabel("Tanggal batas RSVP (WIB)", { exact: true });
    const time = page.getByLabel("Jam batas RSVP (WIB)", { exact: true });
    await expect(date).toHaveAttribute("type", "date");
    await expect(time).toHaveAttribute("type", "time");
    await expect(time).toHaveAttribute("step", "60");
    await date.fill("2027-01-02");
    await time.fill("00:30");
    await expect(
      page.getByRole("region", { name: "Periksa undangan" }),
    ).toContainText("2 Jan 2027, 00.30 WIB");
    const submit = page.getByRole("button", {
      name: "Buat undangan",
      exact: true,
    });
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport();
    await noOverflow(page);

    await page.goto("/checkin");
    await expect(page).toHaveURL("http://localhost:3001/");
    await expect(page.getByLabel("Acara", { exact: true })).toHaveCount(0);
  });
}

test("deadline requires both fields, supports keyboard focus and sends exact Jakarta minute without replay", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations/new");
  await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
  await page.locator("#invitee-0").fill("Sample Deadline Guest");
  await page
    .getByText("Sapaan, pendamping, anak, dan batas waktu RSVP", {
      exact: true,
    })
    .click();
  const date = page.getByLabel("Tanggal batas RSVP (WIB)", { exact: true });
  const time = page.getByLabel("Jam batas RSVP (WIB)", { exact: true });
  let posts = 0;
  let payload: Record<string, unknown> | undefined;
  await page.route("**/api/admin/invitations", async (route) => {
    if (route.request().method() === "POST") {
      posts++;
      payload = route.request().postDataJSON();
      await route.fulfill({ status: 503, json: {} });
    } else await route.continue();
  });
  await date.fill("2027-01-02");
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(date).toBeFocused();
  await expect(page.locator("#deadline-error")).toBeVisible();
  expect(posts).toBe(0);
  await time.fill("00:30");
  await time.focus();
  await expect(time).toHaveCSS("outline-style", "solid");
  // Native time controls have separate hour/minute/period keyboard segments.
  for (let segment = 0; segment < 4; segment++) {
    await page.keyboard.press("Tab");
    if (
      await page
        .getByLabel("Catatan internal")
        .evaluate((element) => element === document.activeElement)
    )
      break;
  }
  await expect(page.getByLabel("Catatan internal")).toBeFocused();
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Periksa daftar undangan" }),
  ).toBeVisible();
  expect(payload?.rsvpDeadlineAt).toBe("2027-01-01T17:30:00.000Z");
  expect(posts).toBe(1);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toBeDisabled();
  expect(posts).toBe(1);
});

for (const zoom of [1.25, 2]) {
  test(`create and dashboard reflow under ${zoom * 100}% CSS zoom`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page);
    for (const path of ["/invitations/new", "/checkin"]) {
      await page.goto(path);
      await page.evaluate((value) => {
        document.documentElement.style.zoom = String(value);
      }, zoom);
      if (path.includes("invitations")) {
        await page
          .getByText("Sapaan, pendamping, anak, dan batas waktu RSVP", {
            exact: true,
          })
          .click();
        await page
          .getByLabel("Jam batas RSVP (WIB)", { exact: true })
          .scrollIntoViewIfNeeded();
      } else
        await expect(
          page.getByRole("heading", { name: "Ringkasan", exact: true }),
        ).toBeVisible();
      await noOverflow(page);
    }
  });
}
