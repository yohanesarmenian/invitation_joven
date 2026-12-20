import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { openDetailTab } from "../e2e/helpers/detail-tab";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

type Cell = string | number | null;
type Workbook = {
  xlsx: {
    readFile(path: string): Promise<unknown>;
    writeFile(path: string): Promise<unknown>;
  };
  getWorksheet(name: string):
    | {
        addRow(values: Cell[]): unknown;
        getColumn(index: number): { values: unknown[] };
      }
    | undefined;
};
// admin-web has no exceljs; borrow the API's copy, like the template it fills.
const { Workbook } = createRequire(
  resolve(process.cwd(), "../api/package.json"),
)("exceljs") as { Workbook: new () => Workbook };

async function rsvpOf(
  fixture: Awaited<ReturnType<typeof createWorkflowFixture>>,
  invitationId: string,
) {
  return fixture.prisma.rSVP.findUniqueOrThrow({
    where: { invitationId },
    select: {
      status: true,
      submittedByAdminUserId: true,
      eventSelections: { select: { expectedAttendeeCount: true } },
      changes: { select: { action: true }, orderBy: { revision: "asc" } },
    },
  });
}

async function cateringExpected(page: Page, eventId: string) {
  const response = await page.request.get("/api/admin/reports/catering/live");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    totals: { events: { id: string; rsvpExpected: number }[] };
  };
  return body.totals.events.find((event) => event.id === eventId)?.rsvpExpected;
}

const reminderStatus = async (page: Page, invitationId: string) =>
  (
    await page.request.get(`/api/admin/invitations/${invitationId}/reminders`)
  ).status();

test("OWNER records RSVPs from detail and Excel; guest edits, reports and reminders follow", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const fixture = await createWorkflowFixture();
  const { prisma } = fixture;
  const code = randomUUID().slice(0, 8);
  const importedName = `RBA ${code} Keluarga Excel`;
  const deadline = new Date("2099-01-08T17:30:00.000Z");
  const extraIds: string[] = [];
  try {
    const manual = await fixture.household(`RBA ${code} Manual`, {
      pending: true,
      plusOne: true,
    });
    await prisma.invitation.update({
      where: { id: manual.id },
      data: { recipientPhone: "6281200000009", rsvpDeadlineAt: deadline },
    });
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(`${origins.admin}/`);
    const before = (await cateringExpected(page, fixture.event.id)) ?? 0;
    // An unanswered family still gets a reminder.
    expect(await reminderStatus(page, manual.id)).toBe(200);

    // a. OWNER fills the first answer from the invitation detail.
    await page.goto(`/invitations/${manual.id}`);
    await openDetailTab(page, "Aktivitas");
    await page.getByRole("button", { name: "Isi RSVP", exact: true }).click();
    const sheet = page.getByRole("dialog", {
      name: "Isi RSVP sebagai pemilik",
    });
    await sheet.getByRole("radio", { name: "Hadir", exact: true }).check();
    await sheet.getByRole("checkbox", { name: /Tamu diundang/ }).check();
    await sheet.getByLabel("Jumlah pendamping", { exact: true }).fill("1");
    await sheet.getByLabel("Anak tambahan", { exact: true }).fill("0");
    await sheet
      .getByRole("checkbox", { name: new RegExp(fixture.event.name) })
      .check();
    await sheet.getByLabel("Perkiraan jumlah tamu", { exact: true }).fill("2");
    await sheet
      .getByLabel("Sumber jawaban", { exact: true })
      .fill("Dikabari lewat telepon");
    await sheet.getByRole("button", { name: "Periksa perubahan" }).click();
    await page
      .getByRole("button", { name: "Simpan RSVP", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (
            await prisma.rSVP.findUnique({
              where: { invitationId: manual.id },
              select: { status: true },
            })
          )?.status,
      )
      .toBe("ACCEPTED");
    expect(await rsvpOf(fixture, manual.id)).toMatchObject({
      submittedByAdminUserId: fixture.owner.id,
      eventSelections: [{ expectedAttendeeCount: 2 }],
      changes: [{ action: "OWNER_OVERRIDE" }],
    });
    expect(await reminderStatus(page, manual.id)).toBe(409);

    // The personal message reports the recorded answer instead of asking again.
    await page.goto(`/invitations/${manual.id}`);
    await page.getByRole("button", { name: "Siapkan Pesan" }).click();
    await expect(page.getByTestId("share-recorded")).toBeVisible();
    await expect(page.locator("#personal-message")).toHaveValue(
      new RegExp(`${fixture.event.name}: 2 orang`),
    );

    // b. OWNER imports a new family with its answer through the simple template.
    await page.goto("/invitations/import");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh contoh Excel" }).click();
    const file = testInfo.outputPath("daftar-tamu-rsvp.xlsx");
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
    // A–M: name, guest, session, second session, Pendamping, Jumlah anak, Pihak,
    // template, WhatsApp, Pengundang, Kehadiran, Pasangan hadir, Anak hadir.
    book
      .getWorksheet("Daftar tamu")!
      .addRow([
        importedName,
        "Budi",
        session,
        null,
        "Ya",
        2,
        null,
        null,
        null,
        null,
        "Hadir",
        "Ya",
        2,
      ]);
    await book.xlsx.writeFile(file);
    await page.locator("#import-file").setInputFiles(file);
    const validated = page.waitForResponse((response) =>
      response.url().endsWith("/api/admin/imports/guest/validate"),
    );
    await page
      .getByRole("button", { name: "Periksa file", exact: true })
      .click();
    expect((await validated).ok()).toBe(true);
    await expect(page.getByTestId("import-rsvp")).toContainText("Hadir");
    await expect(page.getByTestId("import-rsvp")).toContainText("4 orang");
    await page.getByRole("button", { name: "Lanjut ke konfirmasi" }).click();
    await page.getByRole("button", { name: "Buat 1 undangan" }).click();
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    const imported = await prisma.invitation.findFirstOrThrow({
      where: { displayName: importedName },
      select: { id: true },
    });
    extraIds.push(imported.id);
    expect(await rsvpOf(fixture, imported.id)).toMatchObject({
      status: "ACCEPTED",
      submittedByAdminUserId: fixture.owner.id,
      eventSelections: [{ expectedAttendeeCount: 4 }],
      changes: [{ action: "EXCEL_IMPORT" }],
    });
    expect(await reminderStatus(page, imported.id)).toBe(409);

    // c. Both admin answers are listed under Dikonfirmasi Admin and counted in catering.
    await page.goto("/rsvps?status=ADMIN_CONFIRMED");
    for (const name of [manual.name, importedName])
      await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    expect(await cateringExpected(page, fixture.event.id)).toBe(before + 6);

    // d. The guest sees the recorded answer and changes 4 to 2.
    const url = (await (
      await page.request.get(`/api/admin/invitations/${imported.id}/public-url`)
    ).json()) as { publicUrl: string };
    const guestContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const guest = await guestContext.newPage();
    await guest.goto(url.publicUrl);
    await guest
      .getByRole("button", { name: "Buka undangan", exact: true })
      .click();
    await guest
      .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
      .click();
    await guest
      .getByRole("button", { name: "Ubah konfirmasi", exact: true })
      .click();
    const partner = guest.getByRole("checkbox", {
      name: "Pasangan ikut hadir",
    });
    const children = guest.getByRole("spinbutton", { name: "Anak yang ikut" });
    await expect(partner).toBeChecked();
    await expect(children).toHaveValue("2");
    const minus = guest.getByRole("button", { name: "Kurangi jumlah anak" });
    await minus.click();
    await minus.click();
    await expect(children).toHaveValue("0");
    await guest
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await rsvpOf(fixture, imported.id)).eventSelections[0]
            ?.expectedAttendeeCount,
      )
      .toBe(2);
    await guestContext.close();
    // A guest update clears the admin attribution and appends to history.
    expect(await rsvpOf(fixture, imported.id)).toMatchObject({
      status: "ACCEPTED",
      submittedByAdminUserId: null,
      changes: [{ action: "EXCEL_IMPORT" }, { action: "GUEST_UPDATE" }],
    });
    expect(await cateringExpected(page, fixture.event.id)).toBe(before + 4);
    await page.goto("/rsvps?status=ADMIN_CONFIRMED");
    await expect(
      page.getByRole("link", { name: manual.name, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: importedName, exact: true }),
    ).toHaveCount(0);
  } finally {
    await prisma.adminActivityEvent.deleteMany({
      where: { actorAdminUserId: fixture.owner.id },
    });
    await prisma.guestImportPreview.deleteMany({
      where: { createdByAdminUserId: fixture.owner.id },
    });
    await prisma.guestImportBatch.deleteMany({
      where: { committedByAdminUserId: fixture.owner.id },
    });
    await fixture.cleanup({ additionalInvitationIds: extraIds });
  }
});
