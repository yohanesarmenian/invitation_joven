import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";
import { signOutFromMenu } from "../e2e/helpers/user-menu";
import { chooseOption, eventOption } from "../e2e/helpers/choose-option";
import { chooseRowAction } from "../e2e/helpers/row-menu";
import { openDetailTab } from "../e2e/helpers/detail-tab";
import {
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "../e2e/helpers/wib-date-time";
const origins = runnerOrigins();
let fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
const created: string[] = [];
test.beforeEach(async () => {
  fixture = await createWorkflowFixture();
});
test.afterEach(async () => {
  await fixture?.prisma.event.deleteMany({
    where: { id: { in: created.splice(0) } },
  });
  await fixture?.cleanup();
});
async function login(page: Page, staff = false) {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(staff ? fixture.staff.email : fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(
    new URL(staff ? "/checkin" : "/", origins.admin).href,
  );
}
const eventRow = (page: Page, name: string) =>
  page.getByRole("row").filter({
    has: page
      .getByRole("rowheader")
      .filter({ has: page.getByText(name, { exact: true }) }),
  });
// The modal editor sheet; its title is "Ubah acara" or "Buat acara".
const sheet = (page: Page) =>
  page.getByRole("dialog", { name: /^(Ubah|Buat) acara$/ });
const discard = (page: Page) =>
  page.getByRole("alertdialog", {
    name: "Buang perubahan yang belum disimpan?",
  });
async function openEvent(page: Page, name: string) {
  await chooseRowAction(eventRow(page, name), "Ubah");
  await expect(
    sheet(page).getByLabel("Nama acara", { exact: true }),
  ).toHaveValue(name);
}
async function listLoaded(page: Page) {
  await expect(
    page
      .getByRole("region", { name: "Pengaturan acara", exact: true })
      .getByRole("status"),
  ).toHaveText("Data acara telah dimuat.");
}
async function editor(page: Page) {
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  await openEvent(page, fixture.event.name);
}
const headerReload = (page: Page) =>
  page.getByRole("button", { name: "Muat ulang", exact: true });
// A blocked sheet offers its own reload; a draft asks before it is discarded.
async function reloadInSheet(page: Page) {
  await sheet(page)
    .getByRole("button", { name: "Muat ulang data acara", exact: true })
    .click();
  await discard(page).getByRole("button", { name: "Buang" }).click();
}
test("OWNER creates an event and edits linked details; guest date, countdown, calendar and venue agree with saved WIB data", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  const slug = `browser-${randomUUID()}`;
  await page.getByRole("button", { name: "Buat acara", exact: true }).click();
  await page
    .getByLabel("Nama acara", { exact: true })
    .fill("Synthetic additional event");
  await page.getByLabel("Kode acara (slug)", { exact: true }).fill(slug);
  await page.getByLabel("Acara aktif", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Simpan acara", exact: true }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Acara disimpan." })
      .last(),
  ).toBeVisible();
  const extra = await fixture.prisma.event.findUniqueOrThrow({
    where: { slug },
  });
  created.push(extra.id);
  expect(extra.isActive).toBe(false);
  expect(extra.startsAt).toBeNull();
  const household = await fixture.household("Synthetic event guest", {
    pending: true,
  });
  await expect(sheet(page)).toHaveCount(0);
  await headerReload(page).click();
  await listLoaded(page);
  await openEvent(page, fixture.event.name);
  await expect(
    page.getByLabel("Kode acara (slug)", { exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel("Acara aktif", { exact: true })).toBeEnabled();
  await setWibDateTime(page, "Mulai (WIB)", "2028-02-11T00:30");
  await setWibDateTime(page, "Selesai (WIB)", "2028-02-11T02:30");
  await page
    .getByLabel("Nama tempat (opsional)", { exact: true })
    .fill("Synthetic updated venue");
  await page
    .getByLabel("Tautan Google Maps (opsional)", { exact: true })
    .fill("https://www.google.com/maps?q=synthetic");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Acara disimpan." })
      .last(),
  ).toBeVisible();
  await expect
    .poll(async () =>
      (
        await fixture.prisma.event.findUniqueOrThrow({
          where: { id: fixture.event.id },
        })
      ).startsAt?.toISOString(),
    )
    .toBe("2028-02-10T17:30:00.000Z");
  // An earlier save's toast can still be visible; the closed sheet marks this save as finished.
  await expect(sheet(page)).toHaveCount(0);
  await page.reload();
  await listLoaded(page);
  await expect(eventRow(page, fixture.event.name)).toContainText(
    "11 Feb 2028, 00.30–02.30",
  );
  await openEvent(page, fixture.event.name);
  await expectWibDateTime(page, "Mulai (WIB)", "2028-02-11T00:30");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../../.local-daily/events-editor-mobile.png",
    fullPage: true,
  });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  try {
    const guest = await context.newPage();
    await guest.goto(
      `${process.env.PUBLIC_INVITATION_BASE_URL}/i/${household.publicCredential}`,
    );
    await guest
      .getByRole("button", { name: "Buka undangan", exact: true })
      .click();
    await guest
      .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
      .click();
    await expect(guest.locator(".invitation-opening-flow")).toHaveAttribute(
      "data-stage",
      "content",
    );
    await expect(
      guest.getByRole("heading", { name: "11 Februari 2028", exact: true }),
    ).toBeVisible();
    await expect(guest.locator(".event-schedule-time")).toHaveText(
      "00.30–02.30 WIB",
    );
    await expect(
      guest.getByText("Synthetic updated venue", { exact: true }),
    ).toBeVisible();
    await expect(
      guest.getByRole("link", { name: "Buka di Google Maps", exact: true }),
    ).toHaveAttribute("href", "https://www.google.com/maps?q=synthetic");
    const seconds = guest.locator('[data-countdown-unit="seconds"]');
    const first = await seconds.textContent();
    await expect(seconds).not.toHaveText(first!);
    const downloading = guest.waitForEvent("download");
    await guest
      .getByRole("link", { name: "Tambahkan ke kalender", exact: true })
      .click();
    const download = await downloading;
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString("utf8")).toContain(
      "DTSTART:20280210T173000Z",
    );
  } finally {
    await context.close();
  }
});
test("OWNER confirms event retirement only after the active household is archived", async ({
  page,
}) => {
  const household = await fixture.household("Synthetic retirement household", {
    pending: true,
  });
  await editor(page);
  const active = page.getByLabel("Acara aktif", { exact: true });
  const save = page.getByRole("button", {
    name: "Simpan perubahan",
    exact: true,
  });
  const deactivate = page.getByRole("alertdialog", {
    name: "Nonaktifkan acara?",
  });
  const confirmDeactivation = () =>
    deactivate
      .getByRole("button", { name: "Nonaktifkan acara", exact: true })
      .click();
  let writes = 0;
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname ===
        `/api/admin/event-management/${fixture.event.id}`
    )
      writes++;
  });
  await active.uncheck();
  await save.click();
  await expect(deactivate).toContainText("riwayatnya tetap tersedia");
  await deactivate.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(deactivate).toHaveCount(0);
  await expect(active).not.toBeChecked();
  expect(writes).toBe(0);
  const eventStatus = () =>
    fixture.prisma.event.findUniqueOrThrow({ where: { id: fixture.event.id } });
  expect((await eventStatus()).isActive).toBe(true);
  await save.click();
  await confirmDeactivation();
  await expect(
    page.getByText(
      /Tidak dapat mengubah kode acara karena acara ini sudah dipakai/,
    ),
  ).toBeVisible();
  expect((await eventStatus()).isActive).toBe(true);

  await reloadInSheet(page);
  await expect(active).toBeChecked();
  await page.goto("/invitations/" + household.id);
  await openDetailTab(page, "Pengaturan");
  const archive = page.getByRole("button", {
    name: "Arsipkan undangan",
    exact: true,
  });
  await archive.click();
  await page
    .getByRole("alertdialog", { name: "Arsipkan undangan" })
    .getByRole("button", { name: "Arsipkan undangan", exact: true })
    .click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Undangan diarsipkan." }),
  ).toBeVisible();

  await page.goto("/events?eventId=" + fixture.event.id);
  await expect(active).toBeChecked();
  await active.uncheck();
  await save.click();
  await confirmDeactivation();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Acara disimpan." })
      .last(),
  ).toBeVisible();
  await expect.poll(async () => (await eventStatus()).isActive).toBe(false);
  expect(
    await fixture.prisma.invitationEvent.count({
      where: { eventId: fixture.event.id, invitationId: household.id },
    }),
  ).toBe(1);
});

test("two OWNER editors preserve stale draft and require explicit saved-state reload", async ({
  page,
  browser,
}) => {
  await editor(page);
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await editor(second);
    await page
      .getByLabel("Nama tempat (opsional)", { exact: true })
      .fill("Editor one venue");
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Acara disimpan." })
        .last(),
    ).toBeVisible();
    await second
      .getByLabel("Nama tempat (opsional)", { exact: true })
      .fill("Preserved editor two draft");
    await second
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(sheet(second).getByRole("alert")).toContainText(
      "Data ini baru diubah di tempat lain",
    );
    await expect(
      second.getByLabel("Nama tempat (opsional)", { exact: true }),
    ).toHaveValue("Preserved editor two draft");
    await expect(
      second.getByRole("button", { name: "Simpan perubahan", exact: true }),
    ).toBeDisabled();
    await reloadInSheet(second);
    await expect(
      second.getByLabel("Nama tempat (opsional)", { exact: true }),
    ).toHaveValue("Editor one venue");
  } finally {
    await context.close();
  }
});
test("lost save response is not replayed; canonical reload recovers exactly one mutation", async ({
  page,
}) => {
  await editor(page);
  const before = await fixture.prisma.event.findUniqueOrThrow({
    where: { id: fixture.event.id },
  });
  let requests = 0;
  await page.route(
    `**/api/admin/event-management/${fixture.event.id}`,
    async (route) => {
      if (route.request().method() !== "PUT") {
        await route.continue();
        return;
      }
      requests++;
      await route.fetch();
      await route.abort("failed");
    },
  );
  await page
    .getByLabel("Nama tempat (opsional)", { exact: true })
    .fill("Saved despite response loss");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(sheet(page).getByRole("status")).toContainText(
    "Penyimpanan belum dapat dipastikan",
  );
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeDisabled();
  expect(requests).toBe(1);
  const after = await fixture.prisma.event.findUniqueOrThrow({
    where: { id: fixture.event.id },
  });
  expect(after.version).toBe(before.version + 1);
  expect(after.venueName).toBe("Saved despite response loss");
  await reloadInSheet(page);
  await expect(sheet(page).getByRole("status")).toHaveText(
    "Data acara telah dimuat.",
  );
  await expect(
    page.getByLabel("Nama tempat (opsional)", { exact: true }),
  ).toHaveValue("Saved despite response loss");
  expect(requests).toBe(1);
});
test("staff cannot open the OWNER editor or record attendance; historical attendance still locks the schedule", async ({
  page,
  browser,
}) => {
  const household = await fixture.household("Synthetic schedule lock");
  await login(page, true);
  const sessionResponse = await page.request.get("/api/admin/auth/me");
  const session = await sessionResponse.json();
  const confirm = await page.request.post("/api/admin/checkin/manual-confirm", {
    headers: {
      "X-CSRF-Token": session.csrfToken,
      Origin: process.env.ADMIN_ORIGIN!,
    },
    data: {
      invitationId: household.id,
      eventId: fixture.event.id,
      attendeeCount: 1,
    },
  });
  expect(confirm.status()).toBe(410);
  await fixture.prisma.checkinRecord.create({
    data: {
      invitationId: household.id,
      eventId: fixture.event.id,
      confirmedByAdminUserId: fixture.staff.id,
      attendeeCount: 1,
      method: "MANUAL",
    },
  });
  expect((await page.request.get("/api/admin/event-management")).status()).toBe(
    403,
  );
  await page.goto("/events");
  await expect(page).toHaveURL(/\/checkin$/);
  const context = await browser.newContext();
  try {
    const owner = await context.newPage();
    await editor(owner);
    for (const name of ["Mulai (WIB)", "Selesai (WIB)"]) {
      const field = wibDateTimeField(owner, name);
      for (const control of [field.date, field.time, field.clear])
        await expect(control).toBeDisabled();
    }
  } finally {
    await context.close();
  }
});
test("event overview uses saved readiness and round-trips between exact session workspaces", async ({
  page,
}, testInfo) => {
  const second = await fixture.prisma.event.create({
    data: {
      name: "Synthetic ceremony " + "LongWeddingSessionName".repeat(6),
      slug: `catalog-${randomUUID()}`,
      displayOrder: 2_000_000_010,
      startsAt: new Date("2028-02-10T16:30:00Z"),
      endsAt: new Date("2028-02-10T18:30:00Z"),
      address: "Synthetic address " + "LongVenueAddress".repeat(8),
      isActive: false,
    },
  });
  created.push(second.id);
  const third = await fixture.prisma.event.create({
    data: {
      name: "Third synthetic session",
      slug: `catalog-${randomUUID()}`,
      displayOrder: 2_000_000_011,
      venueName: "Another synthetic venue",
    },
  });
  created.push(third.id);
  const household = await fixture.household("Synthetic A3 confirmed household");
  await login(page);
  let assetReads = 0;
  page.on("request", (request) => {
    if (
      request.url().includes("/event-content/") &&
      request.url().includes("/assets")
    )
      assetReads++;
  });
  // The modal sheet hides the table from assistive tech, so read the table first.
  await page.goto("/events");
  const firstRow = eventRow(page, fixture.event.name);
  const secondRow = eventRow(page, second.name);
  const name = page.getByLabel("Nama acara", { exact: true });
  const navigation = page.getByRole("navigation", {
    name: "Tindakan untuk acara terpilih",
  });
  // Cells after the row header: Status, Jadwal, Undangan, Hadir, Materi.
  await expect(firstRow.getByRole("cell").nth(2)).toHaveText("1");
  await expect(firstRow.getByRole("cell").nth(3)).toHaveText("1");
  await expect(secondRow).toContainText("Nonaktif");
  await expect(secondRow).toContainText("23.30–01.30");
  await expect(eventRow(page, third.name)).toContainText(
    "Another synthetic venue",
  );
  for (const width of [320, 375, 412, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (width === 320 || width === 1280)
      await page.screenshot({
        path: testInfo.outputPath(`events-after-${width}.png`),
        fullPage: true,
      });
  }
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.setViewportSize({ width: 412, height: 900 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(412);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/events?eventId=${fixture.event.id}`);
  await expect(name).toHaveValue(fixture.event.name);
  expect(assetReads).toBe(0);
  await navigation
    .getByRole("link", {
      name: "Lihat undangan aktif untuk acara ini, termasuk tamu yang mendaftar di lokasi",
    })
    .click();
  await expect(page).toHaveURL(
    new RegExp(
      `/invitations\\?status=ACTIVE&eligibility=includes&eventId=${fixture.event.id}$`,
    ),
  );
  await expect(page.getByText(household.name, { exact: true })).toBeVisible();
  await page.goBack();
  await expect(name).toHaveValue(fixture.event.name);
  await navigation
    .getByRole("link", { name: "Lihat jawaban RSVP untuk acara ini" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/rsvps\\?eventId=${fixture.event.id}$`),
  );
  await expect(page.getByText(household.name, { exact: true })).toBeVisible();
  await page.goBack();
  await expect(name).toHaveValue(fixture.event.name);
  await page
    .getByLabel("Nama tempat (opsional)", { exact: true })
    .fill("Keep this local draft");
  await sheet(page).getByRole("button", { name: "Batal", exact: true }).click();
  await discard(page).getByRole("button", { name: "Batal" }).click();
  await navigation
    .getByRole("link", { name: "Kelola materi acara" })
    .click({ noWaitAfter: true });
  await discard(page).getByRole("button", { name: "Batal" }).click();
  await expect(
    page.getByLabel("Nama tempat (opsional)", { exact: true }),
  ).toHaveValue("Keep this local draft");
  await page.keyboard.press("Escape");
  await discard(page).getByRole("button", { name: "Buang" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await openEvent(page, second.name);
  const materialAction = navigation.getByRole("link", {
    name: "Kelola materi acara",
  });
  await materialAction.focus();
  await expect(materialAction).toBeFocused();
  await materialAction.press("Enter");
  const materialPicker = page.getByLabel("Acara", { exact: true });
  await expect(materialPicker).toHaveText(eventOption(second.name));
  await page.reload();
  await expect(materialPicker).toHaveText(eventOption(second.name));
  const back = page.getByRole("link", { name: "Kembali ke pengaturan acara" });
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).check();
  await expect(materialPicker).toBeDisabled();
  await back.click({ noWaitAfter: true });
  await discard(page).getByRole("button", { name: "Batal" }).click();
  await expect(
    page.getByLabel("Sertakan panduan parkir", { exact: true }),
  ).toBeChecked();
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).uncheck();
  await back.click();
  await expect(name).toHaveValue(second.name);
  await page.goBack();
  await expect(materialPicker).toHaveText(eventOption(second.name));
  await page.goForward();
  await expect(name).toHaveValue(second.name);
  await page.goto("/event-content?eventId=invalid");
  await expect(
    page.getByText(
      "Acara yang diminta tidak valid atau sudah tidak tersedia.",
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(materialPicker).toHaveText("Pilih acara");
  await page.goto(`/events?eventId=${randomUUID()}`);
  await expect(
    page.getByText(
      "Acara yang diminta tidak valid atau sudah tidak tersedia.",
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Nama acara", { exact: true })).toHaveCount(0);
});
test("an uncertain create stays locked and reload selects the saved slug without replay", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  await page.getByRole("button", { name: "Buat acara", exact: true }).click();
  const slug = `uncertain-create-${randomUUID()}`;
  await page
    .getByLabel("Nama acara", { exact: true })
    .fill("Synthetic uncertain create");
  await page.getByLabel("Kode acara (slug)", { exact: true }).fill(slug);
  const committed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writes = 0;
  await page.route("**/api/admin/event-management", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    writes++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    created.push((await response.json()).id);
    committed.resolve();
    await release.promise;
    await route.abort("failed");
  });
  await page.getByRole("button", { name: "Simpan acara", exact: true }).click();
  try {
    await committed.promise;
    await expect(page.getByLabel("Nama acara", { exact: true })).toBeDisabled();
    // A pending save cannot be closed away.
    await sheet(page)
      .getByRole("button", { name: "Batal", exact: true })
      .click();
    await expect(
      sheet(page).getByText("Tunggu sampai acara selesai disimpan."),
    ).toBeVisible();
    await expect(sheet(page)).toBeVisible();
  } finally {
    release.resolve();
  }
  await expect(
    page.getByText("Penyimpanan belum dapat dipastikan.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Simpan acara", exact: true }),
  ).toBeDisabled();
  const dialogs: string[] = [];
  const dismiss = (dialog: import("@playwright/test").Dialog) => {
    dialogs.push(dialog.type());
    return dialog.dismiss();
  };
  page.on("dialog", dismiss);
  // Closing discards the draft, but the uncertain state stays on the page and still blocks leaving.
  await sheet(page).getByRole("button", { name: "Batal", exact: true }).click();
  await discard(page).getByRole("button", { name: "Buang" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(
    page.getByText("Penyimpanan belum dapat dipastikan.", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: "Materi Acara", exact: true })
    .press("Enter");
  await expect(
    page.getByText(
      "Selesaikan tindakan ini atau muat ulang data acara sebelum keluar.",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(new URL("/events", origins.admin).href);
  await expect(
    page.getByRole("button", { name: "Buat acara", exact: true }),
  ).toBeDisabled();
  expect(dialogs).toEqual([]);
  page.off("dialog", dismiss);
  await headerReload(page).click();
  await expect(page.getByLabel("Nama acara", { exact: true })).toHaveValue(
    "Synthetic uncertain create",
  );
  await expect(
    page.getByLabel("Kode acara (slug)", { exact: true }),
  ).toHaveValue(slug);
  await expect(
    page.getByText("Kode acara ini sudah digunakan.", { exact: false }),
  ).toBeVisible();
  expect(writes).toBe(1);
  expect(await fixture.prisma.event.count({ where: { slug } })).toBe(1);
});

// The editor sheet is modal, so sign-out is only reachable with the sheet closed.
test("rejected sign-out keeps the Events page and successful retry ends the session", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  const before = await fixture.prisma.event.findUniqueOrThrow({
    where: { id: fixture.event.id },
  });
  let logoutRequests = 0;
  const logoutPath = "**/api/admin/auth/logout";
  await page.route(logoutPath, async (route) => {
    logoutRequests++;
    if (logoutRequests > 1) return route.continue();
    const response = await route.fetch({
      headers: {
        ...route.request().headers(),
        "x-csrf-token": "synthetic-invalid",
      },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe("CSRF_INVALID");
    await route.fulfill({ response });
  });
  await signOutFromMenu(page);
  await expect(
    page
      .getByText(/Pilih Keluar sekali lagi untuk keluar/)
      .filter({ visible: true }),
  ).toBeVisible();
  expect((await page.request.get("/api/admin/auth/me")).status()).toBe(200);
  await expect(eventRow(page, fixture.event.name)).toBeVisible();
  await openEvent(page, fixture.event.name);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await signOutFromMenu(page);
  await expect(page).toHaveURL(new URL("/login", origins.admin).href);
  expect((await page.request.get("/api/admin/auth/me")).status()).toBe(401);
  expect(logoutRequests).toBe(2);
  expect(
    await fixture.prisma.event.findUniqueOrThrow({
      where: { id: fixture.event.id },
    }),
  ).toEqual(before);
});

test("published materials visibility follows authoritative reload after another OWNER activates the Event", async ({
  page,
  browser,
}) => {
  const guest = await fixture.household("Synthetic publication household", {
    pending: true,
  });
  const parking = {
    title: "Synthetic parking",
    instructions: ["Use the marked entrance"],
    mapAssetId: null,
    mapAlt: "",
    pdfAssetId: null,
    googleMapsUrl: null,
  };
  const rundown = {
    title: "Synthetic programme",
    items: [
      { startsAt: "2027-01-02T10:00:00Z", title: "Arrival", description: "" },
    ],
  };
  const draft = {
    parking: { ...parking, title: "Unsaved to public" },
    rundown,
  };
  await fixture.prisma.eventContent.create({
    data: {
      eventId: fixture.event.id,
      draft,
      published: { parking, rundown },
      publishedAt: new Date(),
    },
  });
  const publicPath = `${origins.api}/api/public/invitations/${guest.publicCredential}/venue-content`;
  const publicRead = async () => {
    const response = await page.request.get(publicPath);
    expect(response.status()).toBe(200);
    return response.json();
  };
  expect((await publicRead()).items).toMatchObject([
    { content: { parking, rundown } },
  ]);
  await fixture.prisma.event.update({
    where: { id: fixture.event.id },
    data: { isActive: false },
  });
  expect((await publicRead()).items).toEqual([]);
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  await expect(eventRow(page, fixture.event.name)).toContainText(
    /Parkir\s*· draf/,
  );
  await openEvent(page, fixture.event.name);
  await expect(sheet(page)).toContainText(
    "Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.",
  );
  await sheet(page).getByRole("link", { name: "Kelola materi acara" }).click();
  await expect(
    page.getByText(
      "Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.",
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  const picker = page.getByLabel("Acara", { exact: true });
  // The Select trigger shows the chosen option's text.
  const selected = picker;
  await expect(selected).toHaveText(fixture.event.name + " · Nonaktif");
  const hidden = page.getByText(
    "Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.",
    { exact: false },
  );
  const available = page.getByText(
    "Tamu dengan undangan yang berlaku untuk acara ini dapat melihat materi yang sudah diterbitkan.",
    { exact: true },
  );
  const before = await fixture.prisma.eventContent.findUniqueOrThrow({
    where: { eventId: fixture.event.id },
  });
  expect(before).toMatchObject({
    draft,
    published: { parking, rundown },
    version: 1,
  });

  const otherSession = await browser.newContext();
  try {
    const other = await otherSession.newPage();
    await editor(other);
    await other.getByLabel("Acara aktif", { exact: true }).check();
    const update = other.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith("/api/admin/event-management/" + fixture.event.id) &&
        response.request().method() === "PUT",
    );
    await other
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    expect((await update).status()).toBe(200);
    // Saving closes the sheet; reopen to read the saved visibility note.
    await expect(sheet(other)).toHaveCount(0);
    await openEvent(other, fixture.event.name);
    await expect(sheet(other)).toContainText(
      "Tamu dengan undangan yang berlaku untuk acara ini dapat melihat materi",
    );
    expect((await publicRead()).items).toMatchObject([
      { content: { parking, rundown } },
    ]);
    await expect(hidden).toBeVisible();

    const reads: string[] = [];
    const documentRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/admin/event-content/"))
        reads.push(request.method());
      if (request.isNavigationRequest())
        documentRequests.push(request.method());
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const read = page.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith("/api/admin/event-content/" + fixture.event.id) &&
          response.request().method() === "GET",
      );
      await page
        .getByRole("button", { name: "Muat ulang materi", exact: true })
        .click();
      const response = await read;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({
        eventId: fixture.event.id,
        eventIsActive: true,
        version: before.version,
        draft,
        published: { parking, rundown },
      });
      await expect(
        page.getByText("Data tersimpan telah dimuat.", { exact: true }),
      ).toBeVisible();
      await expect(available).toBeVisible();
      await expect(hidden).toHaveCount(0);
      await expect(picker).toHaveText(eventOption(fixture.event.name));
      await expect(selected).toHaveText(fixture.event.name);
    }
    expect(reads).toEqual(["GET", "GET"]);
    expect(documentRequests).toEqual([]);
    expect(
      await fixture.prisma.eventContent.findUniqueOrThrow({
        where: { eventId: fixture.event.id },
      }),
    ).toEqual(before);
  } finally {
    await otherSession.close();
  }
});
test("failed or delayed material reloads preserve selection and distinguish unverified visibility", async ({
  page,
}) => {
  const second = await fixture.prisma.event.create({
    data: {
      slug: `other-materials-${randomUUID()}`,
      name: "Other synthetic event",
      displayOrder: 2_000_000_021,
    },
  });
  created.push(second.id);
  const content = {
    parking: {
      title: "Published fixture parking",
      instructions: ["Take the marked entrance"],
      mapAssetId: null,
      mapAlt: "",
      pdfAssetId: null,
      googleMapsUrl: null,
    },
    rundown: null,
  };
  await fixture.prisma.eventContent.create({
    data: {
      eventId: fixture.event.id,
      draft: content,
      published: content,
      publishedAt: new Date(),
    },
  });
  await login(page);
  await page.goto("/event-content?eventId=" + fixture.event.id);
  const picker = page.getByLabel("Acara", { exact: true });
  const reload = page.getByRole("button", {
    name: "Muat ulang materi",
    exact: true,
  });
  const available = page.getByText(
    "Tamu dengan undangan yang berlaku untuk acara ini dapat melihat materi yang sudah diterbitkan.",
    { exact: true },
  );
  const unverified = page.getByText(
    "Akses tamu ke materi belum dapat dipastikan. Muat ulang materi untuk memeriksanya.",
    { exact: true },
  );
  const title = page.getByLabel("Judul panduan parkir", { exact: true });
  await expect(available).toBeVisible();
  await title.fill("Unsaved fixture parking");
  const confirm = page.getByRole("alertdialog");
  await reload.click();
  await confirm.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(title).toHaveValue("Unsaved fixture parking");
  await expect(available).toBeVisible();

  const path = "**/api/admin/event-content/" + fixture.event.id;
  for (const failure of [
    "unavailable",
    "missing",
    "malformed",
    "different-event",
  ] as const) {
    await page.route(path, async (route) => {
      if (failure === "unavailable")
        return route.fulfill({ status: 503, json: {} });
      const response = await route.fetch();
      const data = await response.json();
      if (failure === "missing") delete data.eventIsActive;
      else if (failure === "malformed") data.eventIsActive = "false";
      else data.eventId = second.id;
      await route.fulfill({ status: response.status(), json: data });
    });
    await reload.click();
    await confirm
      .getByRole("button", { name: "Muat ulang materi", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Penyunting materi acara", exact: true })
        .getByRole("alert"),
    ).toHaveText(
      "Belum dapat memuat atau menyimpan materi acara. Muat ulang materi, lalu coba lagi.",
    );
    await expect(unverified).toBeVisible();
    await expect(available).toHaveCount(0);
    await expect(
      page.getByText(
        /Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini/,
      ),
    ).toHaveCount(0);
    await expect(picker).toHaveText(eventOption(fixture.event.name));
    await expect(title).toHaveValue("Unsaved fixture parking");
    await page.unroute(path);
  }

  const fetched = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(path, async (route) => {
    const response = await route.fetch();
    fetched.resolve();
    await release.promise;
    await route.fulfill({ response });
  });
  await reload.click();
  await confirm
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  try {
    await fetched.promise;
    await expect(picker).toBeDisabled();
    await expect(reload).toBeDisabled();
    await expect(available).toHaveCount(0);
  } finally {
    release.resolve();
  }
  await expect(available).toBeVisible();
  await expect(unverified).toHaveCount(0);
  await expect(title).toHaveValue(content.parking.title);
  await page.unroute(path);
  await chooseOption(page, "Acara", eventOption(second.name));
  await expect(
    page.getByText("Versi 0 · Belum diterbitkan", { exact: true }),
  ).toBeVisible();
  await expect(available).toHaveCount(0);
  await expect(picker).toHaveText(eventOption(second.name));

  await fixture.prisma.adminSession.updateMany({
    where: { adminUserId: fixture.owner.id },
    data: { expiresAt: new Date(0) },
  });
  const unauthorized = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/event-content/" + second.id) &&
      response.request().method() === "GET",
  );
  await reload.click();
  expect((await unauthorized).status()).toBe(401);
  await expect(page).toHaveURL(/\/login\?session=ended/);
  await expect(picker).toHaveCount(0);
});

test("unhydrated and delayed editors cannot submit or switch the requested event", async ({
  page,
}) => {
  await login(page);
  const scripts = /\/_next\/static\/[^?]+\.js(?:\?|$)/;
  const hydration = Promise.withResolvers<void>();
  const intercepted = Promise.withResolvers<void>();
  const holdScript = async (route: Route) => {
    intercepted.resolve();
    await hydration.promise;
    await route.continue();
  };
  await page.route(scripts, holdScript);
  try {
    await page.goto(`/events?eventId=${fixture.event.id}`, {
      waitUntil: "commit",
    });
    await intercepted.promise;
    await expect(
      page.getByRole("button", { name: "Buat acara", exact: true }),
    ).toBeDisabled();
    await expect(headerReload(page)).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Simpan perubahan", exact: true }),
    ).toHaveCount(0);
  } finally {
    hydration.resolve();
    await page.waitForLoadState("load");
    await page.unroute(scripts, holdScript);
  }
  await expect(page.getByLabel("Nama acara", { exact: true })).toHaveValue(
    fixture.event.name,
  );
  const responseGate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route(
    `**/api/admin/event-content/${fixture.event.id}`,
    async (route) => {
      const response = await route.fetch();
      started.resolve();
      await responseGate.promise;
      await route.fulfill({ response });
    },
  );
  await sheet(page).getByRole("link", { name: "Kelola materi acara" }).click();
  const picker = page.getByLabel("Acara", { exact: true });
  try {
    await started.promise;
    await expect(picker).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Simpan draf", exact: true }),
    ).toHaveCount(0);
  } finally {
    responseGate.resolve();
  }
  await expect(picker).toHaveText(eventOption(fixture.event.name));
  await expect(
    page.getByRole("link", { name: "Kembali ke pengaturan acara" }),
  ).toHaveAttribute("href", `/events?eventId=${fixture.event.id}`);
});

test("empty and unavailable catalogs remain distinguishable", async ({
  page,
}) => {
  await login(page);
  await page.goto("/events");
  await listLoaded(page);
  await expect(eventRow(page, fixture.event.name)).toBeVisible();
  // The first catalog read happens on the server; client reloads are interceptable.
  const catalog = "**/api/admin/event-management";
  const empty = page.getByRole("heading", { name: "Belum ada acara" });
  await page.route(catalog, (route) => route.fulfill({ json: { items: [] } }));
  await headerReload(page).click();
  await expect(empty).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buat acara", exact: true }).first(),
  ).toBeEnabled();
  await page.unroute(catalog);
  await page.route(catalog, (route) =>
    route.fulfill({ status: 503, json: {} }),
  );
  await headerReload(page).click();
  await expect(
    page.getByRole("region", { name: "Pengaturan acara" }).getByRole("alert"),
  ).toContainText("Belum dapat memuat data acara.");
  await expect(empty).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Buat acara", exact: true }),
  ).toBeDisabled();
  await page.unroute(catalog);
  await headerReload(page).click();
  await expect(eventRow(page, fixture.event.name)).toBeVisible();
});
