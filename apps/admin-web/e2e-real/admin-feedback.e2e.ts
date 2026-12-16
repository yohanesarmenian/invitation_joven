import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { chooseRowAction } from "../e2e/helpers/row-menu";
import {
  clearWibDateTime,
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "../e2e/helpers/wib-date-time";
import { runnerOrigins } from "./origins";
const origins = runnerOrigins();
async function openEvent(page: Page, name: string) {
  await chooseRowAction(
    page.getByRole("row").filter({
      has: page.getByRole("rowheader").getByText(name, { exact: true }),
    }),
    "Ubah",
  );
  await expect(page.getByLabel("Nama acara", { exact: true })).toHaveValue(
    name,
  );
}
let fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
test.beforeAll(async () => {
  fixture = await createWorkflowFixture();
  await fixture.prisma.event.update({
    where: { id: fixture.event.id },
    data: {
      startsAt: new Date("2027-01-02T10:00:37.456Z"),
      endsAt: new Date("2027-01-02T12:00:19.123Z"),
    },
  });
});
test.afterAll(async () => {
  await fixture?.cleanup();
});
for (const width of [320, 375, 412, 768, 1280, 1440])
  test(`Event minute editing and confirmed save feedback remain usable at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(new URL("/", origins.admin).href);
    await page.goto("/events");
    await openEvent(page, fixture.event.name);
    const end = wibDateTimeField(page, "Selesai (WIB)");
    await expectWibDateTime(page, "Mulai (WIB)", "2027-01-02T17:00");
    await page
      .getByLabel("Nama tempat (opsional)", { exact: true })
      .fill(`Local minute review ${width}`);
    let writes = 0;
    page.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        new URL(request.url()).pathname.startsWith(
          "/api/admin/event-management/",
        )
      )
        writes++;
    });
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Acara disimpan." })
        .last(),
    ).toBeVisible();
    expect(writes).toBe(1);
    const row = await fixture.prisma.event.findUniqueOrThrow({
      where: { id: fixture.event.id },
    });
    expect(row.startsAt?.toISOString()).toBe("2027-01-02T10:00:37.456Z");
    expect(row.endsAt?.toISOString()).toBe("2027-01-02T12:00:19.123Z");
    await page.reload();
    await openEvent(page, fixture.event.name);
    await expectWibDateTime(page, "Mulai (WIB)", "2027-01-02T17:00");
    await setWibDateTime(page, "Selesai (WIB)", "2027-01-02T16:00");
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(
      page.getByText("Waktu selesai harus setelah waktu mulai dalam WIB.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(end.date).toHaveAttribute("aria-invalid", "true");
    expect(
      (
        await fixture.prisma.event.findUniqueOrThrow({
          where: { id: fixture.event.id },
        })
      ).endsAt?.toISOString(),
    ).toBe("2027-01-02T12:00:19.123Z");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("dialog", { name: "Ubah acara" })
      .screenshot({ path: info.outputPath(`event-feedback-${width}.png`) });
  });
test("changed event time saves the selected minute and a rejected server write preserves the draft with error feedback", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL("/", origins.admin).href);
  await page.goto("/events");
  await openEvent(page, fixture.event.name);
  await setWibDateTime(page, "Selesai (WIB)", "2027-01-02T20:15");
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
      ).endsAt?.toISOString(),
    )
    .toBe("2027-01-02T13:15:00.000Z");
  await page.getByRole("button", { name: "Buat acara", exact: true }).click();
  await page
    .getByLabel("Nama acara", { exact: true })
    .fill("Conflicting review event");
  await page
    .getByLabel("Kode acara (slug)", { exact: true })
    .fill(fixture.event.slug);
  await page.getByRole("button", { name: "Simpan acara", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Buat acara" }).getByRole("alert"),
  ).toContainText("Kode acara atau urutan tampilan sudah digunakan.");
  await expect(page.getByLabel("Nama acara", { exact: true })).toHaveValue(
    "Conflicting review event",
  );
  expect(
    await fixture.prisma.event.count({
      where: { name: "Conflicting review event" },
    }),
  ).toBe(0);
});
test("six viewport navigation uses the real invitation and hides retired attendance", async ({
  page,
  browser,
}, info) => {
  const household = await fixture.household(
    "Responsive local review household",
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL("/", origins.admin).href);
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    for (const width of [320, 375, 412, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/invitations/new", "/invitations/import"]) {
        await page.goto(path);
        // A streamed copy can sit in a hidden React segment for a moment.
        await expect(
          page.locator("#invitee-0, #import-file").filter({ visible: true }),
        ).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: info.outputPath(`${path.split("/").at(-1)}-${width}.png`),
          fullPage: true,
        });
      }
      await page.goto("/reception");
      await expect(page).toHaveURL(new URL("/", origins.admin).href);
      await expect(
        page.getByRole("link", { name: "Guest reception" }),
      ).toHaveCount(0);
      await guest.setViewportSize({ width, height: 900 });
      await guest.goto(`${origins.invitation}/i/${household.publicCredential}`);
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
        guest.getByRole("heading", {
          name: "Terima Kasih!",
          exact: true,
        }),
      ).toBeVisible();
      expect(
        await guest.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(
        guest.getByText(
          "Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di lokasi acara.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(guest.locator(".guest-checkin-pass")).toHaveCount(0);
      await guest.screenshot({
        path: info.outputPath(`public-${width}.png`),
        fullPage: true,
      });
    }
    expect(
      await fixture.prisma.checkinRecord.count({
        where: { invitationId: household.id },
      }),
    ).toBe(0);
  } finally {
    await guestContext.close();
  }
});

test("Event edits distinguish invalid native dates from deliberate clears", async ({
  page,
}) => {
  const startTime = "2027-01-02T10:00:37.456Z";
  const endTime = "2027-01-02T12:00:19.123Z";
  const event = await fixture.prisma.event.create({
    data: {
      name: "Time integrity review",
      slug: `time-integrity-${fixture.event.id}`,
      displayOrder: 2000000000,
      isActive: false,
      startsAt: new Date(startTime),
      endsAt: new Date(endTime),
    },
  });
  try {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(new URL("/", origins.admin).href);
    await page.goto("/events");
    await openEvent(page, event.name);
    const start = wibDateTimeField(page, "Mulai (WIB)");
    const end = wibDateTimeField(page, "Selesai (WIB)");
    const save = page.getByRole("button", {
      name: "Simpan perubahan",
      exact: true,
    });
    const success = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Acara disimpan." })
      .last();
    const persisted = () =>
      fixture.prisma.event.findUniqueOrThrow({ where: { id: event.id } });
    let writes = 0;
    page.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        new URL(request.url()).pathname ===
          `/api/admin/event-management/${event.id}`
      )
        writes++;
    });
    await page.getByLabel("Nama tempat").fill("Keep this venue edit");
    await start.time.fill("17.0");
    await start.time.blur();
    await expect(start.time).toHaveAttribute("aria-invalid", "true");
    await expect(start.date).toHaveAttribute("aria-invalid", "false");
    await save.click();
    expect(writes).toBe(0);
    await setWibDateTime(page, "Mulai (WIB)", "2027-01-02T17:15");
    await end.time.fill("19.00.45");
    await end.time.blur();
    await expect(end.time).toHaveAttribute("aria-invalid", "true");
    await save.click();
    expect(writes).toBe(0);
    // A date without a time is incomplete too, named on Save.
    await end.time.fill("");
    await end.time.blur();
    await save.click();
    await expect(end.time).toHaveAttribute("aria-invalid", "true");
    await expect(end.time).toBeFocused();
    await expect(success).toHaveCount(0);
    await expect(page.getByLabel("Nama tempat")).toHaveValue(
      "Keep this venue edit",
    );
    expect(writes).toBe(0);
    await expect.poll(persisted).toMatchObject({
      startsAt: new Date(startTime),
      endsAt: new Date(endTime),
    });

    await setWibDateTime(page, "Selesai (WIB)", "2027-01-02T20:15");
    await save.click();
    await expect(success).toBeVisible();
    await expect.poll(persisted).toMatchObject({
      startsAt: new Date("2027-01-02T10:15:00.000Z"),
      endsAt: new Date("2027-01-02T13:15:00.000Z"),
      venueName: "Keep this venue edit",
    });
    // Saving closes the sheet.
    await openEvent(page, event.name);
    await setWibDateTime(page, "Mulai (WIB)", "2027-01-02T18:30");
    await clearWibDateTime(page, "Selesai (WIB)");
    // The modal sheet hides the header reload; discarding and reopening shows the saved values.
    await page.getByRole("button", { name: "Batal", exact: true }).click();
    await page
      .getByRole("alertdialog", {
        name: "Buang perubahan yang belum disimpan?",
      })
      .getByRole("button", { name: "Buang" })
      .click();
    await openEvent(page, event.name);
    await expectWibDateTime(page, "Mulai (WIB)", "2027-01-02T17:15");
    await expectWibDateTime(page, "Selesai (WIB)", "2027-01-02T20:15");
    await expect(save).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Buat acara", exact: true }).click();
    await expectWibDateTime(page, "Mulai (WIB)", "");
    await expectWibDateTime(page, "Selesai (WIB)", "");
    await page.keyboard.press("Escape");
    await openEvent(page, event.name);
    await expectWibDateTime(page, "Mulai (WIB)", "2027-01-02T17:15");
    await expectWibDateTime(page, "Selesai (WIB)", "2027-01-02T20:15");
    expect(writes).toBe(1);
    await clearWibDateTime(page, "Mulai (WIB)");
    await save.click();
    await expect(
      page.getByText("Isi waktu mulai atau kosongkan waktu selesai."),
    ).toBeVisible();
    expect(writes).toBe(1);
    await clearWibDateTime(page, "Selesai (WIB)");
    await expect(start.date).toHaveAttribute("aria-invalid", "false");
    await expect(
      page.getByText("Isi waktu mulai atau kosongkan waktu selesai."),
    ).toHaveCount(0);
    await save.click();
    await expect(success).toBeVisible();
    await expect
      .poll(persisted)
      .toMatchObject({ startsAt: null, endsAt: null });
    expect(writes).toBe(2);
  } finally {
    await fixture.prisma.event.delete({ where: { id: event.id } });
  }
});
test("Event creation shows confirmed success and a pending save stays disabled until the real database lock is released", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL("/", origins.admin).href);
  await page.goto("/events");
  await page.getByRole("button", { name: "Buat acara", exact: true }).click();
  await page
    .getByLabel("Nama acara", { exact: true })
    .fill("Local feedback creation");
  await page
    .getByLabel("Kode acara (slug)", { exact: true })
    .fill(`local-feedback-${fixture.event.id}`);
  await setWibDateTime(page, "Mulai (WIB)", "2027-06-14T16:52");
  await page.getByRole("button", { name: "Simpan acara", exact: true }).click();
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Acara disimpan." })
      .last(),
  ).toBeVisible();
  const created = await fixture.prisma.event.findUniqueOrThrow({
    where: { slug: `local-feedback-${fixture.event.id}` },
  });
  try {
    expect(created.startsAt?.toISOString()).toBe("2027-06-14T09:52:00.000Z");
    await page.reload();
    await openEvent(page, created.name);
    await expectWibDateTime(page, "Mulai (WIB)", "2027-06-14T16:52");
    await page
      .getByLabel("Nama tempat (opsional)", { exact: true })
      .fill("Confirmed after database commit");
    await expect(
      page.getByText("Perubahan acara belum disimpan.", { exact: true }),
    ).toBeVisible();
    let release = () => {};
    let locked = () => {};
    const waitForRelease = new Promise<void>((done) => (release = done)),
      waitForLock = new Promise<void>((done) => (locked = done));
    const transaction = fixture.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM events WHERE id=${created.id}::uuid FOR UPDATE`;
        locked();
        await waitForRelease;
      },
      { timeout: 20000 },
    );
    await waitForLock;
    try {
      await page
        .getByRole("button", { name: "Simpan perubahan", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Menyimpan…", exact: true }),
      ).toBeDisabled();
      await expect(
        page
          .locator("[data-sonner-toast]")
          .filter({ hasText: "Acara disimpan." })
          .last(),
      ).toHaveCount(0);
      await expect(
        page.getByRole("status").filter({ hasText: "Menyimpan acara…" }),
      ).toBeVisible();
    } finally {
      release();
      await transaction;
    }
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Acara disimpan." })
        .last(),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          (
            await fixture.prisma.event.findUniqueOrThrow({
              where: { id: created.id },
            })
          ).venueName,
      )
      .toBe("Confirmed after database commit");
  } finally {
    await fixture.prisma.event.delete({ where: { id: created.id } });
  }
});
