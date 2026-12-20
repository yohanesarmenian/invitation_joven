import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { interceptWhatsApp } from "../e2e/helpers/whatsapp";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();
// Review screenshots only when asked for; CI never sets this.
const screensDir = process.env.DISTRIBUTION_SCREENS_DIR;
const desktop = { width: 1280, height: 800 };
const phones = [
  { width: 375, height: 812 },
  { width: 412, height: 915 },
];

type Cell = string | number | null;
type Sheet = {
  addRow(values: Cell[]): unknown;
  getColumn(index: number): { values: unknown[] };
};
type Workbook = {
  xlsx: {
    readFile(path: string): Promise<unknown>;
    writeFile(path: string): Promise<unknown>;
  };
  getWorksheet(name: string): Sheet | undefined;
};
// admin-web has no exceljs; borrow the API's copy, like the template it fills.
const { Workbook } = createRequire(
  resolve(process.cwd(), "../api/package.json"),
)("exceljs") as { Workbook: new () => Workbook };

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
}

/** Staff made in the UI sign in with the one-time password and must replace it first. */
async function staffPage(browser: Browser, email: string, temporary: string) {
  const context = await browser.newContext({
    baseURL: origins.admin,
    viewport: desktop,
  });
  const page = await context.newPage();
  await signIn(page, email, temporary);
  await expect(page).toHaveURL(`${origins.admin}/account/password`);
  const changed = "synthetic changed distribution password";
  await page.getByLabel("Kata sandi saat ini", { exact: true }).fill(temporary);
  await page.getByLabel("Kata sandi baru", { exact: true }).fill(changed);
  await page
    .getByLabel("Ulangi kata sandi baru", { exact: true })
    .fill(changed);
  await page
    .getByRole("button", { name: "Ubah kata sandi", exact: true })
    .click();
  return page;
}

async function shot(page: Page, name: string, sizes = phones.slice(0, 1)) {
  if (!screensDir) return;
  for (const size of [desktop, ...sizes]) {
    await page.setViewportSize(size);
    // Breakpoint paddings and fonts animate; let them settle before the capture.
    await page.waitForTimeout(400);
    await page.screenshot({
      path: resolve(screensDir, `${name}-${size.width}.png`),
      fullPage: size === desktop,
    });
    // A full-page capture paints sticky bars mid-page, so phones also get what the screen shows.
    if (size !== desktop)
      await page.screenshot({
        path: resolve(screensDir, `${name}-${size.width}-full.png`),
        fullPage: true,
      });
  }
  await page.setViewportSize(desktop);
}

const card = (page: Page) =>
  page.locator('[aria-labelledby="queue-card-title"]');
const cardTitle = (page: Page) => page.locator("#queue-card-title");
const mainNav = (page: Page) =>
  page.getByRole("navigation", { name: "Navigasi utama" });

test("OWNER confirms an RSVP reminder separately and sees its history after the deadline", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const { prisma } = fixture;
  try {
    const target = await fixture.household("Synthetic RSVP Follow Up", {
      pending: true,
    });
    await prisma.invitation.update({
      where: { id: target.id },
      data: {
        recipientPhone: "6281234567890",
        rsvpDeadlineAt: new Date("2099-01-08T17:30:00.000Z"),
      },
    });
    const links = await interceptWhatsApp(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, fixture.owner.email, fixture.password);
    await expect(page).toHaveURL(`${origins.admin}/`);
    await page.goto("/invitations?status=ACTIVE&rsvpStatus=PENDING");
    await page
      .getByRole("button", { name: "Aksi untuk " + target.name })
      .click();
    await page.getByRole("menuitem", { name: /Kirim pengingat/ }).click();
    const dialog = page.getByRole("dialog", { name: "Kirim pengingat RSVP" });
    await expect(dialog.getByTestId("reminder-message")).toHaveValue(
      /9 Januari 2099 pukul 00.30 WIB/,
    );
    await dialog
      .getByRole("button", { name: "Buka WhatsApp", exact: true })
      .click();
    await expect.poll(() => links.length).toBe(1);
    expect(links[0]!.searchParams.get("phone")).toBe("6281234567890");
    const where = { invitationId: target.id };
    expect(await prisma.invitationReminder.count({ where })).toBe(0);
    await dialog
      .getByRole("button", { name: "Tandai pengingat terkirim" })
      .click();
    await expect(
      dialog.getByTestId("reminder-history").locator("li"),
    ).toHaveCount(1);
    expect(await prisma.invitationReminder.count({ where })).toBe(1);
    expect(await prisma.invitationDistribution.count({ where })).toBe(0);
    await prisma.invitation.update({
      where: { id: target.id },
      data: { rsvpDeadlineAt: new Date("2000-01-01T00:00:00.000Z") },
    });
    await page.goto("/invitations/" + target.id + "#invitation-activity");
    const activity = page.getByRole("tabpanel", { name: "Aktivitas" });
    const history = activity.getByText("Pengingat ditandai terkirim", {
      exact: true,
    });
    await expect(history).toBeVisible();
    await expect(history.locator("..").getByRole("listitem")).toHaveCount(1);
  } finally {
    await fixture.cleanup();
  }
});

test("OWNER imports numbers, assigns a sender, and the sender's WhatsApp handoff stays pending until confirmed", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  await page.setViewportSize(desktop);
  const fixture = await createWorkflowFixture();
  const { prisma } = fixture;
  const code = randomUUID().slice(0, 8);
  const [ayu, bima, citra] = ["Ayu", "Bima", "Citra"].map(
    (name) => `WA ${code} ${name}`,
  ) as [string, string, string];
  // Synthetic numbers: one typed with +62, one a numeric cell Excel stripped the 0 from.
  const ayuDigits = "6281200000001",
    bimaDigits = "6281200000002";
  const senderEmail = `wa-sender-${code}@example.com`,
    comboEmail = `wa-combo-${code}@example.com`;
  const contexts: Page[] = [];
  try {
    await signIn(page, fixture.owner.email, fixture.password);
    await expect(page).toHaveURL(`${origins.admin}/`);

    // a. Excel import through the simple template, with the phone column filled.
    await page.goto("/invitations/import");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh contoh Excel" }).click();
    const file = testInfo.outputPath("daftar-tamu.xlsx");
    await (await download).saveAs(file);
    const book = new Workbook();
    await book.xlsx.readFile(file);
    const session = book
      .getWorksheet("Pilihan sesi")!
      .getColumn(1)
      .values.find(
        (label) =>
          typeof label === "string" && label.startsWith(fixture.event.name),
      ) as string;
    expect(session).toBeTruthy();
    const list = book.getWorksheet("Daftar tamu")!;
    const empty = [null, null, null, null, null];
    list.addRow([ayu, "Ayu", session, ...empty, "+62 812-0000-0001"]);
    list.addRow([bima, "Bima", session, ...empty, 81200000002, "Ibu"]);
    list.addRow([citra, "Citra", session]);
    await book.xlsx.writeFile(file);

    await page.locator("#import-file").setInputFiles(file);
    const validated = page.waitForResponse((response) =>
      response.url().endsWith("/api/admin/imports/guest/validate"),
    );
    await page
      .getByRole("button", { name: "Periksa file", exact: true })
      .click();
    const preview = (await (await validated).json()) as {
      rows: { rowNumber: number; warnings: { code: string }[] }[];
    };
    expect(
      preview.rows.map((row) => [
        row.rowNumber,
        row.warnings.map((warning) => warning.code),
      ]),
    ).toEqual([
      [2, []],
      [3, ["RECIPIENT_PHONE_REFORMATTED"]],
      [4, []],
    ]);
    const bimaRow = page.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: bima, exact: true }),
    });
    await expect(bimaRow).toContainText("Pengundang · Ibu");
    await expect(bimaRow).toContainText("+" + bimaDigits);
    await expect(bimaRow).toContainText("Excel menghapus angka 0 di depan");
    await bimaRow
      .getByLabel("Saya sudah memeriksa peringatan pada baris 3")
      .check();
    await bimaRow.getByLabel("Sertakan undangan · baris 3").check();
    const committed = page.waitForRequest((request) =>
      request.url().endsWith("/api/admin/imports/guest/commit"),
    );
    await page.getByRole("button", { name: "Lanjut ke konfirmasi" }).click();
    await page.getByRole("button", { name: "Buat 3 undangan" }).click();
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    expect((await committed).postDataJSON()).toMatchObject({
      acknowledgedWarningRowNumbers: [3],
      includeRowNumbers: [2, 3, 4],
    });
    const imported = await prisma.invitation.findMany({
      where: { displayName: { startsWith: `WA ${code}` } },
      orderBy: { displayName: "asc" },
      select: {
        id: true,
        displayName: true,
        recipientPhone: true,
        inviter: true,
      },
    });
    expect(imported.find((row) => row.displayName === bima)?.inviter).toBe(
      "MOTHER",
    );
    expect(
      imported.map(({ displayName, recipientPhone }) => [
        displayName,
        recipientPhone,
      ]),
    ).toEqual([
      [ayu, ayuDigits],
      [bima, bimaDigits],
      [citra, null],
    ]);
    const ids = Object.fromEntries(
      imported.map((row) => [row.displayName, row.id]),
    );
    const distribution = (name: string) =>
      prisma.invitationDistribution.findUnique({
        where: { invitationId: ids[name]! },
      });

    // b. Staff accounts through the role form: manager and sender, then sender only.
    await page.goto("/settings/staff");
    const temporary: Record<string, string> = {};
    for (const [email, roles] of [
      [comboEmail, ["Admin undangan", "Pengirim undangan"]],
      [senderEmail, ["Pengirim undangan"]],
    ] as const) {
      await page
        .getByRole("button", { name: "Tambah staf", exact: true })
        .click();
      const sheet = page.getByRole("dialog", { name: "Tambah staf" });
      await sheet.getByLabel("Email staf").fill(email);
      for (const role of ["Admin undangan", "Pengirim undangan"])
        await sheet
          .getByRole("checkbox", { name: role, exact: true })
          .setChecked((roles as readonly string[]).includes(role));
      if (roles.length === 2) await shot(page, "staf-role-form");
      await sheet
        .getByRole("button", { name: "Buat akun staf", exact: true })
        .click();
      const credential = page.getByRole("region", { name: "Akses sementara" });
      await expect(credential).toContainText(email);
      temporary[email] = await credential.locator("code").innerText();
      await page
        .getByRole("button", { name: "Tutup kata sandi sementara" })
        .click();
    }
    const accounts = await prisma.adminUser.findMany({
      where: { email: { in: [senderEmail, comboEmail] } },
      select: { id: true, email: true, roles: true },
    });
    const sender = accounts.find((a) => a.email === senderEmail)!;
    expect(sender.roles).toEqual(["INVITATION_SENDER"]);
    expect(accounts.find((a) => a.email === comboEmail)!.roles).toEqual([
      "INVITATION_MANAGER",
      "INVITATION_SENDER",
    ]);

    // c. OWNER assigns the imported rows to the sender-only account.
    await page.goto(`/pengiriman?search=${code}`);
    const table = page.getByRole("region", { name: "Tabel pengiriman" });
    await expect(table.getByRole("rowheader")).toHaveCount(3);
    await table
      .getByRole("checkbox", { name: "Pilih semua di halaman ini" })
      .check();
    await page.getByRole("button", { name: "Tetapkan pengirim…" }).click();
    const dialog = page.getByRole("dialog", { name: "Tetapkan pengirim" });
    await dialog.getByLabel(senderEmail, { exact: true }).check();
    await shot(page, "pengiriman-assign-dialog");
    await dialog
      .getByRole("button", { name: "Tetapkan ke 3 undangan" })
      .click();
    await expect(
      page.getByText("Pengirim ditetapkan untuk 3 undangan."),
    ).toBeVisible();
    for (const name of [ayu, bima, citra])
      expect(await distribution(name)).toMatchObject({
        assigneeAdminUserId: sender.id,
        status: "PENDING",
      });

    // d. The sender lands on Pengiriman and hands the first message to WhatsApp.
    const senderPage = await staffPage(
      browser,
      senderEmail,
      temporary[senderEmail]!,
    );
    contexts.push(senderPage);
    const opened = await interceptWhatsApp(senderPage);
    await expect(senderPage).toHaveURL(`${origins.admin}/pengiriman`);
    await expect(
      senderPage.getByRole("group", { name: "Undangan saya" }),
    ).toContainText("3");

    // g. Sender-only navigation: Pengiriman and nothing of the owner or manager.
    const senderNav = mainNav(senderPage);
    await expect(
      senderNav.getByRole("link", { name: "Pengiriman", exact: true }),
    ).toBeVisible();
    for (const name of ["Undangan", "Dashboard", "RSVP", "Staf", "Aktivitas"])
      await expect(
        senderNav.getByRole("link", { name, exact: true }),
      ).toHaveCount(0);
    for (const path of ["/", "/invitations", "/settings/staff"]) {
      await senderPage.goto(path);
      await expect(senderPage).toHaveURL(`${origins.admin}/pengiriman`);
    }

    await senderPage
      .getByRole("link", { name: "Buka antrean", exact: true })
      .click();
    await expect(
      senderPage.getByRole("heading", { name: "Antrean Pengiriman", level: 1 }),
    ).toBeVisible();
    await expect(cardTitle(senderPage)).toHaveText(ayu);
    await expect(senderPage.getByTestId("queue-phone")).toHaveText(
      "+" + ayuDigits,
    );
    const message = await senderPage.getByTestId("queue-message").innerText();
    expect(message).toContain(origins.invitation);
    await shot(senderPage, "antrean-kartu-nomor", phones);

    await senderPage
      .getByRole("button", { name: "Buka WhatsApp", exact: true })
      .click();
    await expect.poll(() => opened.length).toBe(1);
    expect(opened[0]!.href).toMatch(/^whatsapp:\/\/send\?/);
    expect(opened[0]!.searchParams.get("phone")).toBe(ayuDigits);
    expect(opened[0]!.searchParams.get("text")).toBe(message);
    await expect(senderPage).toHaveURL(`${origins.admin}/pengiriman/antrean`);

    // e. Opening WhatsApp records nothing: after a reload the card asks, the row stays PENDING.
    await senderPage.reload();
    await expect(cardTitle(senderPage)).toHaveText(ayu);
    await expect(card(senderPage).getByText("Perlu dicek")).toBeVisible();
    expect(await distribution(ayu)).toMatchObject({
      status: "PENDING",
      openedByAdminUserId: sender.id,
      sentAt: null,
    });
    await shot(senderPage, "antrean-perlu-dicek", phones);

    // f. Only the explicit confirmation marks it sent; the same press opens the next card's WhatsApp.
    await senderPage
      .getByRole("button", {
        name: "Tandai terkirim & buka berikutnya",
        exact: true,
      })
      .click();
    await expect(
      senderPage.getByText(`${ayu} ditandai terkirim.`),
    ).toBeVisible();
    await expect(cardTitle(senderPage)).toHaveText(bima);
    await expect(senderPage.getByTestId("queue-phone")).toHaveText(
      "+" + bimaDigits,
    );
    await expect.poll(() => opened.length).toBe(2);
    expect(opened[1]!.searchParams.get("phone")).toBe(bimaDigits);
    expect(opened[1]!.searchParams.get("text")).toBe(
      await senderPage.getByTestId("queue-message").innerText(),
    );
    expect(await distribution(ayu)).toMatchObject({
      status: "SENT",
      sentByAdminUserId: sender.id,
    });
    expect(await distribution(bima)).toMatchObject({
      status: "PENDING",
      openedByAdminUserId: sender.id,
      sentAt: null,
    });
    // Defer and skip wait in a secondary menu.
    await senderPage
      .getByRole("button", { name: "Tunda atau lewati", exact: true })
      .click();
    await senderPage
      .getByRole("menuitem", { name: "Tunda di sesi ini", exact: true })
      .click();
    await expect(
      senderPage.getByText(`${bima} ditunda sampai tab ini ditutup.`),
    ).toBeVisible();
    await expect(cardTitle(senderPage)).toHaveText(citra);
    await expect(senderPage.getByTestId("queue-phone")).toHaveText(
      "Tanpa nomor",
    );
    await shot(senderPage, "antrean-tanpa-nomor", phones);
    expect(opened).toHaveLength(2);

    // g. Manager and sender: the invitation workspace plus Pengiriman.
    const comboPage = await staffPage(
      browser,
      comboEmail,
      temporary[comboEmail]!,
    );
    contexts.push(comboPage);
    await expect(comboPage).toHaveURL(`${origins.admin}/invitations`);
    const comboNav = mainNav(comboPage);
    for (const name of ["Undangan", "Pengiriman"])
      await expect(
        comboNav.getByRole("link", { name, exact: true }),
      ).toBeVisible();
    for (const name of ["Dashboard", "RSVP", "Staf", "Aktivitas"])
      await expect(
        comboNav.getByRole("link", { name, exact: true }),
      ).toHaveCount(0);
    await comboNav
      .getByRole("link", { name: "Pengiriman", exact: true })
      .click();
    await expect(comboPage).toHaveURL(`${origins.admin}/pengiriman`);
    await expect(
      comboPage.getByText("Belum ada undangan untuk Anda"),
    ).toBeVisible();
    await comboPage.goto("/settings/staff");
    await expect(comboPage).toHaveURL(`${origins.admin}/invitations`);

    // The OWNER sees the confirmed send, and only that one.
    await page.goto(`/pengiriman?search=${code}`);
    const status = (name: string) =>
      table
        .getByRole("row")
        .filter({ hasText: name })
        .locator("[data-distribution-status]");
    await expect(status(ayu)).toHaveAttribute(
      "data-distribution-status",
      "SENT",
    );
    for (const name of [bima, citra])
      await expect(status(name)).not.toHaveAttribute(
        "data-distribution-status",
        "SENT",
      );
    await shot(page, "pengiriman-owner");
  } finally {
    for (const other of contexts) await other.context().close();
    const staff = await prisma.adminUser.findMany({
      where: { email: { in: [senderEmail, comboEmail] } },
      select: { id: true },
    });
    const staffIds = staff.map(({ id }) => id);
    const people = [fixture.owner.id, ...staffIds];
    const invitationIds = (
      await prisma.invitation.findMany({
        where: { displayName: { startsWith: `WA ${code}` } },
        select: { id: true },
      })
    ).map(({ id }) => id);
    await prisma.adminActivityEvent.deleteMany({
      where: {
        OR: [
          { actorAdminUserId: { in: people } },
          { targetAdminUserId: { in: people } },
        ],
      },
    });
    await prisma.invitee.deleteMany({
      where: { invitationId: { in: invitationIds } },
    });
    await prisma.invitationEvent.deleteMany({
      where: { invitationId: { in: invitationIds } },
    });
    // Distribution rows cascade with their invitation.
    await prisma.invitation.deleteMany({
      where: { id: { in: invitationIds } },
    });
    await prisma.guestImportPreview.deleteMany({
      where: { createdByAdminUserId: fixture.owner.id },
    });
    await prisma.guestImportBatch.deleteMany({
      where: { committedByAdminUserId: fixture.owner.id },
    });
    await prisma.adminSession.deleteMany({
      where: { adminUserId: { in: staffIds } },
    });
    await prisma.adminUser.deleteMany({ where: { id: { in: staffIds } } });
    await fixture.cleanup();
  }
});
