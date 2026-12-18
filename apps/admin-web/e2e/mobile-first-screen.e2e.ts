import { expect, test, type Locator, type Page } from "@playwright/test";

// Phones lead with the work: search, the first rows and the main action fit the first screen.
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}
// Streaming can leave a hidden copy for a moment; measure the visible one once it settles.
async function box(target: Locator) {
  const locator = target.filter({ visible: true }).first();
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.boundingBox()).not.toBeNull();
  return (await locator.boundingBox())!;
}
const bottom = async (locator: Locator) => {
  const { y, height } = await box(locator);
  return y + height;
};

for (const width of [390, 320]) {
  test(`invitations: search and the first row fit ${width}x844`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await login(page, "list-owner@example.com");
    await page.goto("/invitations");
    const search = page.getByLabel("Cari undangan", { exact: true });
    const first = page
      .getByRole("region", { name: "Tabel undangan" })
      .locator("tbody tr")
      .first();
    expect(await bottom(search)).toBeLessThanOrEqual(844);
    expect(await bottom(first)).toBeLessThanOrEqual(844);
    // The totals still exist, after the list, titled as global counts.
    const totals = page.getByRole("group", {
      name: "Ringkasan undangan aktif",
    });
    expect((await box(totals)).y).toBeGreaterThan((await box(first)).y);
    await expect(
      page.getByRole("heading", { name: "Undangan aktif", exact: true }),
    ).toBeVisible();
    // Buat undangan and the File menu share one row, primary first.
    const create = page.getByRole("link", { name: "Buat undangan" });
    const file = page.getByRole("button", { name: "File", exact: true });
    expect((await box(create)).y).toBe((await box(file)).y);
    expect((await box(create)).x).toBeLessThan((await box(file)).x);
    if (width !== 390) return;
    // The four RSVP tabs form a 2 × 2 grid: no tab sits alone on a row.
    const tabs = page
      .getByRole("navigation", { name: "Status RSVP" })
      .getByRole("link");
    const tops = await tabs.evaluateAll((links) =>
      links.map((link) => Math.round(link.getBoundingClientRect().top)),
    );
    expect(tops[0]).toBe(tops[1]);
    expect(tops[2]).toBe(tops[3]);
    expect(tops[2]).toBeGreaterThan(tops[0]!);
    const name = first.getByTestId("invitation-name");
    expect((await box(name)).y).toBeLessThanOrEqual(400);
  });

  test(`import: the Excel actions fit ${width}x844`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await login(page, "import-owner@example.com");
    await page.goto("/invitations/import");
    const pick = page
      .locator("[data-dropzone]")
      .getByText("Pilih file", { exact: true })
      .filter({ visible: true });
    const sample = page.getByRole("button", { name: "Unduh contoh Excel" });
    expect(await bottom(pick)).toBeLessThanOrEqual(844);
    expect(await bottom(sample)).toBeLessThanOrEqual(844);
    await expect(pick).toHaveAttribute("data-variant", "secondary");
    await expect(sample).toHaveAttribute("data-variant", "secondary");
  });
}

test("pengiriman: search comes before the first row on the first screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "owner-pengiriman@example.com");
  await page.goto("/pengiriman");
  const search = page.getByLabel("Cari nama undangan", { exact: true });
  const first = page
    .getByRole("region", { name: "Tabel pengiriman" })
    .locator("tbody tr")
    .first();
  expect(await bottom(search)).toBeLessThanOrEqual(844);
  expect((await box(search)).y).toBeLessThan((await box(first)).y);
});

test("staff: the account list comes before the role help", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "owner@example.com");
  await page.goto("/settings/staff");
  const list = page.getByRole("heading", { name: "Daftar akun" });
  const help = page.getByRole("button", { name: "Tentang peran dan akses" });
  expect((await box(list)).y).toBeLessThan((await box(help)).y);
  await help.click();
  await expect(
    page.getByText("Pemilik utama dilindungi.", { exact: false }),
  ).toBeVisible();
});

test("desktop keeps the totals above the lists at 1440", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  const totals = page.getByRole("group", { name: "Ringkasan undangan aktif" });
  const search = page.getByLabel("Cari undangan", { exact: true });
  expect((await box(totals)).y).toBeLessThan((await box(search)).y);
});
