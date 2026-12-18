import { expect, test, type Page } from "@playwright/test";

// Audit F16/F17/F18/O5: one primary action per screen, a named detail
// header with tabs, and Laporan rendered from server data.
async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}
// Button renders data-variant only when a variant is passed; none means default.
const primaries = (page: Page) =>
  page.locator(
    "main [data-slot=button]:not([data-variant]):visible, main [data-slot=button][data-variant=default]:visible",
  );
const tallHeaders = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main thead th")]
      .filter((th) => (th as HTMLElement).offsetParent)
      .map((th) => th.getBoundingClientRect().height)
      .filter((height) => height > 40),
  );

test("detail header carries the name, the actions and tabs", async ({
  page,
}) => {
  await login(page);
  // The mock seeds detail records when the list is read.
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Household 01",
  );
  const header = page.locator("main header").first();
  // One "…" holds Ubah, Arsipkan and Hapus; sharing stays in the Bagikan card.
  await expect(header.getByRole("link", { name: "Ubah" })).toHaveCount(0);
  await expect(
    header.getByRole("button", { name: "Aksi untuk Household 01" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Kembali ke/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Ringkasan" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(primaries(page)).toHaveCount(1);
  await expect(
    page.getByText("Pilih kontak saat WhatsApp terbuka.", { exact: true }),
  ).toBeVisible();
  for (const tab of ["Tamu", "Aktivitas", "Pengaturan"]) {
    await page.getByRole("tab", { name: tab }).click();
    expect(await primaries(page).count()).toBeLessThanOrEqual(1);
  }
  await page.goto(
    "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001#eligible-events-title",
  );
  await expect(page.getByRole("tab", { name: "Tamu" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator("#eligible-events-title")).toBeFocused();
});

test("Impor has one primary step once a file is chosen, and a dropzone", async ({
  page,
}) => {
  await login(page, "import-owner@example.com");
  await page.goto("/invitations/import");
  await expect(
    page.getByRole("button", { name: "Periksa file" }),
  ).toBeVisible();
  // Before a file is chosen nothing is primary; "Pilih file" is outline.
  await expect(primaries(page)).toHaveCount(0);
  const dropzone = page.locator("[data-dropzone]");
  const input = dropzone.locator("input[type=file]");
  await expect(input).toHaveCount(1);
  // The native control is visually hidden but keeps its label and keyboard reach.
  expect((await input.boundingBox())?.width).toBeLessThanOrEqual(1);
  await expect(page.getByLabel("File CSV/XLSX")).toHaveAttribute(
    "id",
    "import-file",
  );
  await expect(dropzone.getByText("Pilih file", { exact: true })).toBeVisible();
  await expect(dropzone.getByText("Belum ada file dipilih")).toBeVisible();
  await input.setInputFiles({
    name: "tamu.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("a,b\n"),
  });
  await expect(dropzone.getByText("tamu.csv")).toBeVisible();
  // With a file chosen, checking it becomes the one primary step.
  await expect(primaries(page)).toHaveCount(1);
  await expect(primaries(page)).toHaveText("Periksa file");
  await input.focus();
  await expect(input).toBeFocused();
});

test("Laporan paints from server data in two tabs", async ({ page }) => {
  await login(page, "reports-server@example.com");
  const reads: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/admin\/(reports|rsvp-policy)/.test(request.url()))
      reads.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/reports");
  await expect(page.getByRole("tab", { name: "Katering" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("rowheader", { name: "Sakramen Pernikahan" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await tallHeaders(page)).toEqual([]);
  expect(await primaries(page).count()).toBeLessThanOrEqual(1);
  // Check-in is retired: no check-in columns or wording on either tab.
  await expect(
    page.getByRole("columnheader", { name: /Check-in|Sebagian|Langsung/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText(/check-in/i).filter({ visible: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "RSVP" }).click();
  // The deadline settings moved to Aturan RSVP; the tab keeps the plain title.
  await expect(
    page.getByRole("heading", { level: 1, name: "Laporan", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Batas waktu RSVP" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("rowheader", { name: "Keluarga Bapak Hendra Wijaya" }),
  ).toBeVisible();
  expect(await tallHeaders(page)).toEqual([]);
  expect(await primaries(page).count()).toBeLessThanOrEqual(1);
  await expect(
    page.getByText(/check-in/i).filter({ visible: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Jenis laporan")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const scrollRegions = page.locator(
    '[role="tabpanel"][data-state="active"] [data-slot="table-container"][tabindex="0"]',
  );
  await expect(scrollRegions.first()).toBeVisible();
  for (const region of await scrollRegions.all()) {
    await expect(region).toHaveAccessibleName(/.+/);
    await expect(region).toHaveAccessibleDescription(/Geser/);
    expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
      true,
    );
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(scrollRegions).toHaveCount(0);
  await page.getByRole("tab", { name: "Katering" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Laporan", exact: true }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(reads).toEqual([]);
});
