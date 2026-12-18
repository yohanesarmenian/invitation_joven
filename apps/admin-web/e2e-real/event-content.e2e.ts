import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";
import { signOutFromMenu } from "../e2e/helpers/user-menu";
import { chooseOption, eventOption } from "../e2e/helpers/choose-option";
import {
  clearWibDateTime,
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "../e2e/helpers/wib-date-time";
const origins = runnerOrigins();
let fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
test.beforeAll(async () => {
  fixture = await createWorkflowFixture();
});
test.afterAll(async () => {
  await fixture?.cleanup();
});
async function editor(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL("/", origins.admin).href);
  await page.goto("/event-content");
  await chooseOption(page, "Acara", eventOption(fixture.event.name));
  await expect(
    page
      .getByRole("region", { name: "Penyunting materi acara", exact: true })
      .getByRole("status"),
  ).toHaveText("Data tersimpan telah dimuat.");
  await expect(
    page
      .getByRole("region", { name: "Penyunting materi acara", exact: true })
      .getByRole("status"),
  ).toHaveAttribute("data-variant", "info");
}
test("real draft/upload/preview/publish/hide survives reload and controls guest media access", async ({
  page,
  browser,
}) => {
  const guest = await fixture.household("Venue content browser household");
  await editor(page);
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).check();
  await page
    .getByLabel("Judul panduan parkir", { exact: true })
    .fill("Reception parking for guests");
  await page
    .getByLabel("Petunjuk parkir (satu per baris)", { exact: true })
    .fill("Use the guest entrance.\nFollow the venue signs.");
  await page.getByLabel("Sertakan susunan acara", { exact: true }).check();
  await page
    .getByLabel("Judul susunan acara", { exact: true })
    .fill("Guest schedule");
  await page
    .getByRole("button", { name: "Tambah kegiatan", exact: true })
    .click();
  await setWibDateTime(page, "Mulai (WIB) 1", "2027-01-09T11:30");
  await page
    .getByLabel("Judul kegiatan 1", { exact: true })
    .fill("Guest arrival");
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Draf disimpan." })
      .last(),
  ).toBeVisible();
  const publicContext = await browser.newContext({
    baseURL: origins.invitation,
  });
  const publicRead = () =>
    publicContext.request.get(
      `${origins.api}/api/public/invitations/${guest.publicCredential}/venue-content`,
    );
  try {
    expect((await (await publicRead()).json()).items).toEqual([]);
    await page.reload();
    await chooseOption(page, "Acara", eventOption(fixture.event.name));
    await expect(
      page.getByLabel("Judul panduan parkir", { exact: true }),
    ).toHaveValue("Reception parking for guests");
    await page.getByLabel("Pilih file", { exact: true }).setInputFiles({
      name: "parking.png",
      mimeType: "image/png",
      buffer: readFileSync(resolve(__dirname, "fixtures/parking-map.png")),
    });
    await page
      .getByRole("button", { name: "Unggah file pendukung", exact: true })
      .click();
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "File diunggah." }),
    ).toBeVisible();
    await chooseOption(page, "Peta parkir", /^Gambar 1 /);
    await page
      .getByLabel("Deskripsi peta", { exact: true })
      .fill("Guest entrance and parking area");
    await page
      .getByRole("button", { name: "Simpan draf", exact: true })
      .click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Draf disimpan." })
        .last(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Pratinjau draf", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Pratinjau materi" }),
    ).toContainText("11.30 WIB");
    await expect(
      page.getByAltText("Guest entrance and parking area"),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    // OWNER editor with synthetic content only; no guest page, credential or QR.
    await page.screenshot({
      path: "test-results/event-materials-admin-390.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Terbitkan draf tersimpan", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "Terbitkan materi?" })
      .getByRole("button", { name: "Terbitkan materi", exact: true })
      .click();
    await expect(page.getByText(/Versi terbit tersimpan/)).toBeVisible();
    const state = await fixture.prisma.eventContent.findUniqueOrThrow({
      where: { eventId: fixture.event.id },
    });
    const published = state.published as { parking: { mapAssetId: string } };
    const mediaUrl = `/i/${guest.publicCredential}/venue-assets/${published.parking.mapAssetId}`;
    const media = await publicContext.request.get(mediaUrl);
    expect(media.status()).toBe(200);
    expect(media.headers()["content-type"]).toBe("image/png");
    expect(media.headers()["cache-control"]).toBe("no-store");
    const publicPage = await publicContext.newPage();
    await publicPage.goto(`/i/${guest.publicCredential}`);
    await publicPage
      .getByRole("button", { name: "Buka undangan", exact: true })
      .click();
    await publicPage
      .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
      .click();
    await expect(
      publicPage.locator(".invitation-opening-flow"),
    ).toHaveAttribute("data-stage", "content");
    await expect(
      publicPage.getByRole("region", { name: "Panduan Parkir", exact: true }),
    ).toContainText("Reception parking for guests");
    await expect(
      publicPage.getByAltText("Guest entrance and parking area"),
    ).toBeVisible();
    await page
      .getByLabel("Judul panduan parkir", { exact: true })
      .fill("Unpublished edit");
    await page
      .getByRole("button", { name: "Simpan draf", exact: true })
      .click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Draf disimpan." })
        .last(),
    ).toBeVisible();
    expect(
      (await (await publicRead()).json()).items[0].content.parking.title,
    ).toBe("Reception parking for guests");
    await page
      .getByRole("button", { name: "Sembunyikan materi terbit", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "Sembunyikan materi?" })
      .getByRole("button", { name: "Sembunyikan materi", exact: true })
      .click();
    await expect(page.getByText(/Belum diterbitkan/)).toBeVisible();
    expect((await (await publicRead()).json()).items).toEqual([]);
    expect((await publicContext.request.get(mediaUrl)).status()).toBe(404);
    expect(
      (
        await fixture.prisma.event.findUniqueOrThrow({
          where: { id: fixture.event.id },
        })
      ).startsAt?.toISOString(),
    ).toBe("2027-01-02T10:00:00.000Z");
  } finally {
    await publicContext.close();
  }
});
test("lost save response blocks mutation until explicit authoritative reload, without auto replay", async ({
  page,
}) => {
  await editor(page);
  const before = await fixture.prisma.eventContent.findUnique({
    where: { eventId: fixture.event.id },
  });
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).check();
  await page
    .getByLabel("Judul panduan parkir", { exact: true })
    .fill("Lost response draft");
  let saves = 0;
  await page.route(
    `**/api/admin/event-content/${fixture.event.id}`,
    async (route) => {
      if (route.request().method() === "PUT") {
        saves++;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    },
  );
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Penyunting materi acara", exact: true })
      .getByRole("status"),
  ).toContainText("Materi mungkin sudah tersimpan");
  await expect(
    page
      .getByRole("region", { name: "Penyunting materi acara", exact: true })
      .getByRole("status"),
  ).toHaveAttribute("data-variant", "warning");
  await expect(
    page.getByRole("button", { name: "Simpan draf", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Terbitkan draf tersimpan", exact: true }),
  ).toBeDisabled();
  // Simulate the bare workspace URL while keeping the same recovering editor.
  await page.evaluate(() =>
    history.replaceState(history.state, "", "/event-content"),
  );
  let unloadPrompt = false;
  const dismiss = (dialog: import("@playwright/test").Dialog) => {
    unloadPrompt = true;
    return dialog.dismiss();
  };
  page.on("dialog", dismiss);
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: "Materi Acara", exact: true })
    .press("Enter");
  await expect(
    page.getByText(
      /Selesaikan tindakan ini atau muat ulang materi sebelum meninggalkan halaman/,
    ),
  ).toBeVisible();
  expect(unloadPrompt).toBe(false);
  page.off("dialog", dismiss);
  await expect(
    page.getByLabel("Judul panduan parkir", { exact: true }),
  ).toHaveValue("Lost response draft");
  await page
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Muat ulang materi?" })
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Penyunting materi acara", exact: true })
      .getByRole("status"),
  ).toHaveText("Data tersimpan telah dimuat.");
  await expect(
    page.getByLabel("Judul panduan parkir", { exact: true }),
  ).toHaveValue("Lost response draft");
  expect(saves).toBe(1);
  expect(
    (
      await fixture.prisma.eventContent.findUniqueOrThrow({
        where: { eventId: fixture.event.id },
      })
    ).version,
  ).toBe((before?.version ?? 0) + 1);
});

test("failed sign-out preserves material drafts and selected files until the session ends", async ({
  page,
}) => {
  await editor(page);
  const before = await fixture.prisma.eventContent.findUnique({
    where: { eventId: fixture.event.id },
  });
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).check();
  const title = page.getByLabel("Judul panduan parkir", { exact: true });
  await title.fill("Synthetic unsaved parking");
  await page.getByLabel("Pilih file", { exact: true }).setInputFiles({
    name: "synthetic.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  let requests = 0;
  await page.route("**/api/admin/auth/logout", async (route) => {
    requests++;
    if (requests === 1) return route.abort("failed");
    if (requests === 2)
      return route.fulfill({
        status: 403,
        json: { error: { code: "FORBIDDEN" } },
      });
    if (requests === 4) return route.continue();
    const headers = {
      ...route.request().headers(),
      "x-csrf-token": "synthetic-invalid",
    };
    const response = await route.fetch({ headers });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe("CSRF_INVALID");
    await route.fulfill({ response });
  });
  for (const message of [
    /Keluar belum dapat dipastikan/,
    /Belum dapat keluar/,
    /Pilih Keluar sekali lagi untuk keluar/,
  ]) {
    await signOutFromMenu(page);
    // Signing out with an unsaved draft asks first (in-app, not a browser dialog).
    await page
      .getByRole("alertdialog", {
        name: "Buang perubahan yang belum disimpan?",
      })
      .getByRole("button", { name: "Buang" })
      .click();
    // The header copy of this status only shows below 768px.
    await expect(
      page.getByText(message).filter({ visible: true }),
    ).toBeVisible();
    expect((await page.request.get("/api/admin/auth/me")).status()).toBe(200);
    await expect(title).toHaveValue("Synthetic unsaved parking");
    await expect(page.getByLabel("Acara", { exact: true })).toHaveText(
      eventOption(fixture.event.name),
    );
    expect(
      await page
        .getByLabel("Pilih file", { exact: true })
        .evaluate((input: HTMLInputElement) => input.files?.[0]?.name),
    ).toBe("synthetic.pdf");
  }
  const readStarted = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  await page.route(
    `**/api/admin/event-content/${fixture.event.id}`,
    async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      readStarted.resolve();
      await releaseRead.promise;
      // The confirmed logout may cancel this obsolete document's request.
      await route.fulfill({ response }).catch(() => {});
    },
  );
  await page
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  await page
    .getByRole("alertdialog", { name: "Muat ulang materi?" })
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  try {
    await readStarted.promise;
    await expect(title).toBeDisabled();
    await signOutFromMenu(page);
    await page
      .getByRole("alertdialog", {
        name: "Buang perubahan yang belum disimpan?",
      })
      .getByRole("button", { name: "Buang" })
      .click();
    await expect(page).toHaveURL(new URL("/login", origins.admin).href);
  } finally {
    releaseRead.resolve();
  }
  await expect(title).toHaveCount(0);
  expect((await page.request.get("/api/admin/auth/me")).status()).toBe(401);
  expect(requests).toBe(4);
  expect(
    await fixture.prisma.eventContent.findUnique({
      where: { eventId: fixture.event.id },
    }),
  ).toEqual(before);
});

test("event material feedback stays informational while pending and reports rejected inputs as errors", async ({
  page,
}) => {
  await editor(page);
  const workspace = page.getByRole("region", {
    name: "Penyunting materi acara",
    exact: true,
  });
  await page.getByLabel("Sertakan panduan parkir", { exact: true }).check();
  await page
    .getByLabel("Judul panduan parkir", { exact: true })
    .fill("Pending feedback review");
  let release!: () => void, requested!: () => void;
  const held = new Promise<void>((done) => (release = done)),
    received = new Promise<void>((done) => (requested = done));
  const path = `**/api/admin/event-content/${fixture.event.id}`;
  await page.route(path, async (route) => {
    if (route.request().method() === "PUT") {
      requested();
      await held;
    }
    await route.continue();
  });
  try {
    await page
      .getByRole("button", { name: "Simpan draf", exact: true })
      .click();
    await received;
    await expect(workspace.getByRole("status")).toHaveAttribute(
      "data-variant",
      "info",
    );
    await expect(workspace.getByRole("status")).toHaveText(
      "Memperbarui materi acara…",
    );
  } finally {
    release();
  }
  await expect(
    page.locator("[data-sonner-toast]").filter({ hasText: "Draf disimpan." }),
  ).toBeVisible();
  await page.unroute(path);
  const picker = page.getByLabel("Pilih file", { exact: true });
  await picker.setInputFiles({
    name: "invalid.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic invalid file"),
  });
  // A wrong file is refused on choose, inline, and never enables the upload.
  await expect(workspace.getByRole("alert")).toHaveText(
    "Pilih file PNG, JPEG, WebP, atau PDF.",
  );
  await expect(picker).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByRole("button", { name: "Unggah file pendukung", exact: true }),
  ).toBeDisabled();
  await page.route(path, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    await route.fulfill({
      status: 400,
      json: {
        error: { code: "VALIDATION_ERROR", message: "Synthetic rejection" },
      },
    });
  });
  await page
    .getByLabel("Judul panduan parkir", { exact: true })
    .fill("Preserve rejected material draft");
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await expect(
    workspace.getByRole("alert").filter({ hasText: "Materi belum dapat" }),
  ).toHaveAttribute("data-variant", "error");
  await expect(
    page.getByLabel("Judul panduan parkir", { exact: true }),
  ).toHaveValue("Preserve rejected material draft");
  // An empty parking title is caught before any request is sent.
  await page.getByLabel("Judul panduan parkir", { exact: true }).fill(" ");
  await page.getByRole("button", { name: "Simpan draf", exact: true }).click();
  await expect(
    page.getByLabel("Judul panduan parkir", { exact: true }),
  ).toBeFocused();
  await expect(
    page.getByLabel("Judul panduan parkir", { exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  await expect(workspace).toContainText("Isi judul panduan parkir.");
});

test("Rundown date edits keep invalid input separate from empty draft times", async ({
  page,
}) => {
  const firstTime = "2027-01-02T10:00:37.456Z";
  const secondTime = "2027-01-02T12:00:19.123Z";
  const draft = {
    parking: null,
    rundown: {
      title: "Synthetic schedule",
      items: [
        { startsAt: firstTime, title: "First activity", description: "" },
        { startsAt: secondTime, title: "Second activity", description: "" },
      ],
    },
  };
  const eventId = fixture.event.id;
  await fixture.prisma.eventContent.upsert({
    where: { eventId },
    create: { eventId, draft },
    update: { draft },
  });
  const persisted = async () =>
    fixture.prisma.eventContent.findUniqueOrThrow({ where: { eventId } });
  await editor(page);
  const first = wibDateTimeField(page, "Mulai (WIB) 1");
  const second = wibDateTimeField(page, "Mulai (WIB) 2");
  await expect(first.clear).toHaveAccessibleName("Kosongkan waktu kegiatan 1");
  for (const width of [320, 375, 412, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const control of [first.date, first.time, first.clear]) {
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  }
  const save = page.getByRole("button", { name: "Simpan draf", exact: true });
  const success = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Draf disimpan." })
    .last();
  let writes = 0;
  let uploads = 0;
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      path === `/api/admin/event-content/${eventId}/assets`
    )
      uploads++;
    if (
      request.method() === "PUT" &&
      path === `/api/admin/event-content/${eventId}`
    )
      writes++;
  });

  const beforeInvalid = await persisted();
  // A time without a date is incomplete.
  await clearWibDateTime(page, "Mulai (WIB) 1");
  await first.time.fill("1");
  await page.getByLabel("Judul kegiatan 2", { exact: true }).focus();
  // Before Save only the unreadable time is marked; Save names the date too.
  await expect(first.time).toHaveAttribute("aria-invalid", "true");
  await save.click();
  await expect(first.date).toHaveAttribute("aria-invalid", "true");
  await expect(first.date).toBeFocused();
  await expect(success).toHaveCount(0);
  expect(writes).toBe(0);
  expect(await persisted()).toEqual(beforeInvalid);

  // Seconds are not a valid minute.
  await setWibDateTime(page, "Mulai (WIB) 1", "2027-01-02T17:00");
  await first.time.fill("17.00.45");
  await save.click();
  await expect(first.time).toHaveAttribute("aria-invalid", "true");
  await expect(first.time).toBeFocused();
  await expect(success).toHaveCount(0);
  expect(writes).toBe(0);
  // A date without a time is incomplete.
  await first.time.fill("");
  await save.click();
  await expect(first.time).toHaveAttribute("aria-invalid", "true");
  expect(writes).toBe(0);
  expect(await persisted()).toEqual(beforeInvalid);

  await page.getByRole("button", { name: "Muat ulang materi" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  await expectWibDateTime(page, "Mulai (WIB) 1", "2027-01-02T17:00");
  await page
    .getByLabel("Judul kegiatan 2", { exact: true })
    .fill("Renamed second activity");
  await save.click();
  await expect(success).toBeVisible();
  await expect
    .poll(async () => (await persisted()).draft)
    .toMatchObject({
      rundown: {
        items: [
          { startsAt: firstTime },
          { startsAt: secondTime, title: "Renamed second activity" },
        ],
      },
    });

  await second.time.fill("19.00.45");
  await save.click();
  await expect(second.time).toHaveAttribute("aria-invalid", "true");
  expect(writes).toBe(1);
  await clearWibDateTime(page, "Mulai (WIB) 2");
  await second.time.fill("1");
  await page.getByRole("button", { name: "Hapus kegiatan 1" }).click();
  // The invalid draft moves up with its activity.
  await expect(first.time).toHaveValue("1");
  await expect(first.date).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByLabel("Judul kegiatan 1", { exact: true }),
  ).toHaveValue("Renamed second activity");
  const beforeRemovalSave = await persisted();
  await page.getByLabel("Pilih file", { exact: true }).setInputFiles({
    name: "synthetic.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await page.getByRole("button", { name: "Unggah file pendukung" }).click();
  await expect(first.date).toHaveAttribute("aria-invalid", "true");
  await expect(first.date).toBeFocused();
  expect(uploads).toBe(0);
  await save.click();
  await expect(first.date).toBeFocused();
  expect(writes).toBe(1);
  expect(await persisted()).toEqual(beforeRemovalSave);

  await setWibDateTime(page, "Mulai (WIB) 1", "2027-01-02T19:15");
  const add = page.getByRole("button", {
    name: "Tambah kegiatan",
    exact: true,
  });
  await add.click();
  await page
    .getByLabel("Judul kegiatan 2", { exact: true })
    .fill("New optional time");
  await add.click();
  await page
    .getByLabel("Judul kegiatan 3", { exact: true })
    .fill("New scheduled activity");
  await setWibDateTime(page, "Mulai (WIB) 3", "2027-01-02T20:30");
  await save.click();
  await expect(success).toBeVisible();
  await expect
    .poll(async () => (await persisted()).draft)
    .toMatchObject({
      rundown: {
        items: [
          { startsAt: "2027-01-02T12:15:00.000Z" },
          { startsAt: "" },
          { startsAt: "2027-01-02T13:30:00.000Z" },
        ],
      },
    });
  await clearWibDateTime(page, "Mulai (WIB) 1");
  await save.click();
  await expect(success).toBeVisible();
  await expect
    .poll(async () => (await persisted()).draft)
    .toMatchObject({
      rundown: {
        items: [
          { startsAt: "" },
          { startsAt: "" },
          { startsAt: "2027-01-02T13:30:00.000Z" },
        ],
      },
    });
  expect((await persisted()).published).toEqual(beforeInvalid.published);
  await page.getByRole("button", { name: "Terbitkan draf tersimpan" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Terbitkan materi", exact: true })
    .click();
  await expect(page.getByText(/Materi belum dapat disimpan/)).toBeVisible();
  await page.getByRole("button", { name: "Muat ulang materi" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Muat ulang materi", exact: true })
    .click();
  await expect(
    page.getByText("Data tersimpan telah dimuat.", { exact: true }),
  ).toBeVisible();
  await expectWibDateTime(page, "Mulai (WIB) 1", "");
  await expectWibDateTime(page, "Mulai (WIB) 2", "");
  await expectWibDateTime(page, "Mulai (WIB) 3", "2027-01-02T20:30");
  expect(writes).toBe(3);
});
