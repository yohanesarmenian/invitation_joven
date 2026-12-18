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

test("Rincian per undangan filters by answer and shows people per event", async ({
  page,
}) => {
  await login(page, "reports-server-rincian@example.com");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/reports?tab=rsvp");
  const tabs = page.getByRole("navigation", {
    name: "Saring rincian menurut jawaban RSVP",
  });
  // Counts sum the per-side summary; Hadir is the default.
  await expect(tabs.getByRole("link")).toHaveText([
    "Hadir2",
    "Belum menjawab2",
    "Tidak hadir1",
    "Semua5",
  ]);
  await expect(tabs.getByRole("link", { name: /^Hadir/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const table = page.getByRole("table", { name: "Satu baris per undangan" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Undangan",
    "RSVP",
    "Sakramen Pernikahan",
    "Resepsi Pernikahan",
    "Catatan makanan",
  ]);
  const hendra = table
    .getByRole("row")
    .filter({ hasText: "Keluarga Bapak Hendra Wijaya" });
  await expect(hendra.getByRole("cell")).toHaveText([
    "Hadir",
    "4",
    "3",
    /^Vegetarian/,
  ]);
  await expect(hendra.getByRole("rowheader")).toContainText(
    "2 dewasa · 2 anak",
  );
  await expect(
    hendra.getByRole("link", { name: "Keluarga Bapak Hendra Wijaya" }),
  ).toHaveAttribute("href", "/rsvps/cccccccc-cccc-4ccc-8ccc-000000000001");
  // Not invited to, or not attending, the first event: a dash, not a zero.
  const sari = table.getByRole("row").filter({ hasText: "Ibu Sari Lestari" });
  await expect(sari.getByRole("cell").nth(1)).toHaveText("—");
  await expect(sari.getByRole("rowheader")).toContainText("1 dewasa");
  await expect(sari.getByRole("rowheader")).not.toContainText("anak");
  // Only a note the clamp cuts off gets the toggle.
  await expect(sari.getByRole("button", { name: "Selengkapnya" })).toHaveCount(
    0,
  );
  const more = hendra.getByRole("button", { name: "Selengkapnya" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toHaveText("Selengkapnya ▾");
  await more.click();
  const less = hendra.getByRole("button", { name: "Tutup" });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await expect(less).toHaveText("Tutup ▴");
  await expect(hendra).toContainText("membawa kereta bayi.");
  await less.click();
  await expect(more).toHaveAttribute("aria-expanded", "false");

  await tabs.getByRole("link", { name: /^Semua/ }).click();
  await expect(table.getByRole("row")).toHaveCount(6);
  // No RSVP row yet: the name opens the invitation instead.
  await expect(
    table.getByRole("link", { name: "Keluarga Tono" }),
  ).toHaveAttribute(
    "href",
    "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000004",
  );
  const pending = table.getByRole("row").filter({ hasText: "Bapak Yusuf" });
  await expect(pending.getByRole("rowheader")).not.toContainText("dewasa");
  await expect(pending.getByRole("cell").nth(1)).toHaveText("—");
  await tabs.getByRole("link", { name: /^Tidak hadir/ }).click();
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table).toContainText("Keluarga Rudi");

  // One event chosen: one people column.
  await tabs.getByRole("link", { name: /^Hadir/ }).click();
  await page.getByRole("combobox", { name: "Acara", exact: true }).click();
  await page.getByRole("option", { name: "Resepsi Pernikahan" }).click();
  await expect(table.getByRole("columnheader")).toHaveText([
    "Undangan",
    "RSVP",
    "Resepsi Pernikahan",
    "Catatan makanan",
  ]);
});
