import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const helperPath = resolve(__dirname, "live-import-db.cjs");
const commitPath = "**/api/admin/imports/guest/commit";
const runId = `live${Date.now().toString(36)}`;

type Setup = {
  adminOrigin: string;
  ceremonySlug: string;
  database: {
    database: string;
    host: string;
    port: string;
  };
  duplicateName: string;
  email: string;
  inactiveSlug: string;
  password: string;
  receptionSlug: string;
  runId: string;
  sessionCookie: string;
};
type Snapshot = {
  counts: Record<string, number>;
  imports: Array<{
    batchId: string | null;
    committedBatchId: string | null;
    createdInvitationCount: number | null;
    createdInviteeCount: number | null;
    hasCommitFingerprint: boolean;
    previewId: string;
    previewStatus: string;
    sourceFormat: string | null;
    warningCount: number | null;
  }>;
  scopedInvitations: Array<{
    allowPlusOne: boolean;
    displayName: string;
    events: Array<{ isActive: boolean; slug: string }>;
    greetingName: string | null;
    hasPublicTokenHash: boolean;
    invitees: Array<{
      displayOrder: number;
      fullName: string;
      label: string | null;
    }>;
    maxAdditionalChildren: number;
    notes: string | null;
    rsvpCount: number;
    rsvpDeadlineAt: string | null;
    status: string;
  }>;
};

let fixture: Setup;

function helper<T>(...args: string[]): T {
  return JSON.parse(
    execFileSync(process.execPath, [helperPath, ...args], {
      encoding: "utf8",
    }),
  ) as T;
}

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csvRow(values: Array<string | number | boolean | null>): string {
  return values.map(csvCell).join(",");
}

function invitees(prefix: string, ...more: string[]): string {
  return JSON.stringify([
    { fullName: `${prefix} Adult`, label: "Primary" },
    ...more.map((fullName) => ({ fullName, label: null })),
  ]);
}

function csvFixture(setup: Setup): Buffer {
  const header = [
    "displayName",
    "greetingName",
    "allowPlusOne",
    "maxAdditionalChildren",
    "rsvpDeadlineLocal",
    "notes",
    "invitees",
    `event:${setup.ceremonySlug}`,
    `event:${setup.receptionSlug}`,
    `event:${setup.inactiveSlug}`,
  ];
  return Buffer.from(
    [
      csvRow(header),
      csvRow([
        `Phase9E ${setup.runId} CSV Household`,
        "CSV Guests",
        true,
        2,
        "2027-01-16 18:30",
        "CSV synthetic note",
        invitees(`Phase9E ${setup.runId} CSV`),
        true,
        true,
        null,
      ]),
      csvRow([
        setup.duplicateName,
        "Duplicate Guests",
        false,
        0,
        null,
        "Duplicate warning row",
        invitees(`Phase9E ${setup.runId} Duplicate`),
        true,
        false,
        null,
      ]),
      csvRow([
        `Phase9E ${setup.runId} Inactive Event`,
        "Inactive Guests",
        false,
        0,
        null,
        "Should remain preview-only",
        invitees(`Phase9E ${setup.runId} Inactive`),
        false,
        false,
        true,
      ]),
      csvRow([
        `Phase9E ${setup.runId} Two Names`,
        null,
        false,
        0,
        null,
        null,
        invitees(`Phase9E ${setup.runId} Two`, "Second Name"),
        true,
        false,
        null,
      ]),
    ].join("\r\n") + "\r\n",
    "utf8",
  );
}

function delta(after: Snapshot, before: Snapshot, key: string): number {
  return after.counts[key]! - before.counts[key]!;
}

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

async function openImport(page: Page) {
  await login(page);
  await page.goto("/invitations/import");
  await expect(
    page.getByRole("heading", { name: "Impor Undangan", exact: true }),
  ).toBeVisible();
}

async function confirmImport(page: Page) {
  await page.getByRole("button", { name: "Periksa impor" }).click();
  await page
    .getByRole("button", { name: "Impor undangan", exact: true })
    .click();
}

test.describe.serial("real guest import integration", () => {
  test.beforeAll(() => {
    fixture = helper<Setup>("setup", runId);
  });

  test.afterAll(() => {
    if (fixture) helper<{ cleaned: true }>("cleanup", fixture.runId);
  });

  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (error) => {
      throw error;
    });
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !message.text().startsWith("Failed to load resource:")
      ) {
        throw new Error(`Unexpected browser console error: ${message.text()}`);
      }
    });
  });

  test("CSV import uses real API, PostgreSQL, exact recovery, and commit body integrity", async ({
    page,
  }) => {
    await page.goto("/invitations/import");
    await expect(page).toHaveURL(/\/login(?:\?(?:session=ended|next=\S+))?$/);

    await openImport(page);
    const databasesBefore = await page.evaluate(async () =>
      (await indexedDB.databases()).map((db) => db.name),
    );
    await page.getByText("Format CSV dan XLSX lama", { exact: true }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Unduh contoh CSV" }).click();
    const template = await download;
    const templateText = await readFile((await template.path())!, "utf8");
    expect(templateText.trim().split(/\r?\n/)).toHaveLength(1);
    expect(templateText).toContain(`event:${fixture.ceremonySlug}`);
    expect(templateText).toContain(`event:${fixture.receptionSlug}`);
    expect(templateText).not.toContain(`event:${fixture.inactiveSlug}`);

    const beforeValidate = helper<Snapshot>("snapshot", fixture.runId);
    const validateRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/admin/imports/guest/validate"),
    );
    const validateResponse = page.waitForResponse((response) =>
      response.url().endsWith("/api/admin/imports/guest/validate"),
    );
    await page.locator('input[type="file"]').setInputFiles({
      buffer: csvFixture(fixture),
      mimeType: "text/csv",
      name: "phase9e-live.csv",
    });
    await page
      .getByRole("button", { name: "Periksa file", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toBeVisible();
    const uploadRequest = await validateRequest;
    const uploadHeaders = await uploadRequest.allHeaders();
    expect(uploadRequest.method()).toBe("POST");
    expect(uploadHeaders["content-type"]).toMatch(
      /^multipart\/form-data; boundary=/,
    );
    expect(uploadHeaders["x-csrf-token"]).toBeTruthy();
    expect(uploadHeaders.cookie).toContain("admin_session=");
    expect((await validateResponse).status()).toBe(201);

    await expect(
      page.getByText("Batas waktu RSVP (WIB)").first(),
    ).toBeVisible();
    await expect(
      page.locator('time[datetime="2027-01-16T11:30:00.000Z"]').first(),
    ).toBeVisible();
    await expect(
      page.getByText(`${fixture.ceremonySlug}, ${fixture.receptionSlug}`),
    ).toBeVisible();
    await expect(page.getByText("POSSIBLE_DUPLICATE")).toBeVisible();
    await expect(page.getByText("INACTIVE_EVENT")).toBeVisible();
    await expect(
      page.getByLabel("Pilih baris 4", { exact: true }),
    ).toBeDisabled();
    // One name per invitation: a second invitee is a row error, never imported.
    await expect(
      page.getByText(/Exactly one invitee is required/).first(),
    ).toBeVisible();
    await expect(
      page.getByLabel("Pilih baris 5", { exact: true }),
    ).toBeDisabled();
    await page
      .getByLabel("Saya sudah memeriksa peringatan pada baris 3")
      .check();
    await page.getByLabel("Pilih baris 3", { exact: true }).check();

    const afterValidate = helper<Snapshot>("snapshot", fixture.runId);
    expect(delta(afterValidate, beforeValidate, "guestImportPreviews")).toBe(1);
    expect(delta(afterValidate, beforeValidate, "guestImportBatches")).toBe(0);
    expect(delta(afterValidate, beforeValidate, "invitations")).toBe(0);
    expect(delta(afterValidate, beforeValidate, "invitees")).toBe(0);
    expect(delta(afterValidate, beforeValidate, "rsvps")).toBe(0);

    const commitBodies: string[] = [];
    let realReceipt: unknown = null;
    await page.route(commitPath, async (route) => {
      commitBodies.push(route.request().postData() ?? "");
      if (commitBodies.length === 1) {
        const realResponse = await route.fetch();
        expect(realResponse.status()).toBe(200);
        realReceipt = await realResponse.json();
        await route.fulfill({
          body: "{}",
          contentType: "application/json",
          status: 500,
        });
        return;
      }
      await route.continue();
    });

    await confirmImport(page);
    await expect(
      page.getByRole("heading", { name: "Hasil impor belum terkonfirmasi" }),
    ).toBeVisible();
    expect(commitBodies).toHaveLength(1);
    expect(JSON.parse(commitBodies[0]!)).toEqual({
      acknowledgedWarningRowNumbers: [3],
      includeRowNumbers: [2, 3],
      previewId: expect.stringMatching(
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      ),
    });
    expect(Object.keys(JSON.parse(commitBodies[0]!) as object).sort()).toEqual([
      "acknowledgedWarningRowNumbers",
      "includeRowNumbers",
      "previewId",
    ]);

    const afterSuppressedCommit = helper<Snapshot>("snapshot", fixture.runId);
    expect(
      delta(afterSuppressedCommit, afterValidate, "guestImportBatches"),
    ).toBe(1);
    expect(delta(afterSuppressedCommit, afterValidate, "invitations")).toBe(2);
    expect(delta(afterSuppressedCommit, afterValidate, "invitees")).toBe(2);
    expect(
      delta(afterSuppressedCommit, afterValidate, "invitationEvents"),
    ).toBe(3);
    expect(delta(afterSuppressedCommit, afterValidate, "rsvps")).toBe(0);
    expect(afterSuppressedCommit.imports.at(-1)).toMatchObject({
      createdInvitationCount: 2,
      createdInviteeCount: 2,
      hasCommitFingerprint: true,
      previewStatus: "COMMITTED",
      sourceFormat: "CSV",
      warningCount: 1,
    });

    await page.getByRole("button", { name: "Periksa hasil impor" }).click();
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    expect(commitBodies).toHaveLength(2);
    expect(commitBodies[1]).toBe(commitBodies[0]);
    const afterRecovery = helper<Snapshot>("snapshot", fixture.runId);
    expect(afterRecovery.counts).toEqual(afterSuppressedCommit.counts);
    expect(afterRecovery.imports).toEqual(afterSuppressedCommit.imports);
    // The recovered receipt shows the committed batch's counts (no batch ID on screen).
    const batch = (
      realReceipt as {
        importBatch: {
          createdInvitationCount: number;
          createdInviteeCount: number;
        };
      }
    ).importBatch;
    const receiptValue = (term: string) =>
      page.locator("dt", { hasText: term }).locator("+ dd");
    await expect(receiptValue("Undangan dibuat")).toHaveText(
      String(batch.createdInvitationCount),
    );
    await expect(receiptValue("Tamu ditambahkan")).toHaveText(
      String(batch.createdInviteeCount),
    );

    const csvHousehold = afterRecovery.scopedInvitations.find(
      (invitation) =>
        invitation.displayName === `Phase9E ${fixture.runId} CSV Household`,
    );
    expect(csvHousehold).toMatchObject({
      allowPlusOne: true,
      greetingName: "CSV Guests",
      hasPublicTokenHash: true,
      maxAdditionalChildren: 2,
      notes: "CSV synthetic note",
      rsvpCount: 0,
      rsvpDeadlineAt: "2027-01-16T11:30:00.000Z",
      status: "ACTIVE",
    });
    expect(
      csvHousehold?.invitees.map((invitee) => invitee.displayOrder),
    ).toEqual([0]);
    expect(csvHousehold?.events.map((event) => event.slug)).toEqual([
      fixture.ceremonySlug,
      fixture.receptionSlug,
    ]);
    expect(
      afterRecovery.scopedInvitations.filter(
        (invitation) => invitation.displayName === fixture.duplicateName,
      ),
    ).toHaveLength(2);

    const storageText = await page.evaluate(() =>
      JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      }),
    );
    expect(storageText).not.toContain(fixture.runId);
    expect(
      await page.evaluate(async () =>
        (await indexedDB.databases()).map((db) => db.name),
      ),
    ).toEqual(databasesBefore);
  });

  test("XLSX import round trip reaches the same live backend contract", async ({
    page,
  }, testInfo) => {
    const xlsxPath = testInfo.outputPath("phase9e-live.xlsx");
    helper<{ outputPath: string }>("xlsx", fixture.runId, xlsxPath);
    await openImport(page);
    const before = helper<Snapshot>("snapshot", fixture.runId);
    const validateRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/admin/imports/guest/validate"),
    );
    await page.locator('input[type="file"]').setInputFiles(xlsxPath);
    await page
      .getByRole("button", { name: "Periksa file", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toBeVisible();
    const uploadHeaders = await (await validateRequest).allHeaders();
    expect(uploadHeaders["content-type"]).toMatch(
      /^multipart\/form-data; boundary=/,
    );
    await expect(page.getByText("XLSX Guests")).toBeVisible();
    await expect(
      page.getByText(fixture.receptionSlug, { exact: true }),
    ).toBeVisible();

    const commitRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/admin/imports/guest/commit"),
    );
    await confirmImport(page);
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    const commitBody = JSON.parse((await commitRequest).postData() ?? "{}");
    expect(commitBody).toEqual({
      acknowledgedWarningRowNumbers: [],
      includeRowNumbers: [2],
      previewId: expect.stringMatching(
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      ),
    });

    const after = helper<Snapshot>("snapshot", fixture.runId);
    expect(delta(after, before, "guestImportPreviews")).toBe(1);
    expect(delta(after, before, "guestImportBatches")).toBe(1);
    expect(delta(after, before, "invitations")).toBe(1);
    expect(delta(after, before, "invitees")).toBe(1);
    expect(delta(after, before, "invitationEvents")).toBe(1);
    expect(delta(after, before, "rsvps")).toBe(0);
    const xlsxHousehold = after.scopedInvitations.find(
      (invitation) =>
        invitation.displayName === `Phase9E ${fixture.runId} XLSX Household`,
    );
    expect(xlsxHousehold).toMatchObject({
      allowPlusOne: false,
      greetingName: "XLSX Guests",
      hasPublicTokenHash: true,
      maxAdditionalChildren: 1,
      rsvpCount: 0,
      rsvpDeadlineAt: "2027-01-16T11:30:00.000Z",
      status: "ACTIVE",
    });
    expect(xlsxHousehold?.events.map((event) => event.slug)).toEqual([
      fixture.receptionSlug,
    ]);
  });

  for (const format of ["xlsx", "csv"] as const) {
    test(
      "simple " +
        format +
        " preserves households, sessions and global deadlines",
      async ({ page }, testInfo) => {
        await page.setViewportSize({
          width: format === "xlsx" ? 390 : 1280,
          height: 844,
        });
        await openImport(page);
        // The CSV download sits with the legacy formats.
        if (format === "csv")
          await page
            .getByText("Format CSV dan XLSX lama", { exact: true })
            .click();
        const download = page.waitForEvent("download");
        await page
          .getByRole("button", {
            name:
              format === "xlsx" ? "Unduh contoh Excel" : "Unduh CSV sederhana",
          })
          .click();
        const file = testInfo.outputPath("daftar-tamu." + format);
        await (await download).saveAs(file);
        const prefix = "Phase9E " + fixture.runId;
        const family = prefix + " Bima " + format,
          solo = prefix + " Rina " + format,
          rejected = prefix + " Dewi " + format;
        if (format === "xlsx") {
          helper("fill-template", fixture.runId, file);
          await page.locator("#import-file").setInputFiles(file);
        } else {
          const header = await readFile(file, "utf8");
          const rows = [
            [
              family,
              "Bima & Sari",
              prefix + " Ceremony",
              prefix + " Reception",
            ],
            [solo, "Rina", prefix + " Reception"],
            [rejected, "Dewi", prefix + " Reception"],
            ["", "Joko"],
          ];
          await page.locator("#import-file").setInputFiles({
            name: "tamu.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(header + rows.map(csvRow).join("\r\n")),
          });
        }
        const before = helper<Snapshot>("snapshot", fixture.runId);
        await page
          .getByRole("button", { name: "Periksa file", exact: true })
          .click();
        await expect(
          page.getByText("2 undangan · 2 tamu dipilih."),
        ).toBeVisible();
        // A name row under an invitation is a second name: rejected, not merged.
        // xlsx titles the rejected card "Baris 4" and csv by name, so match its error.
        await expect(
          page
            .getByRole("listitem")
            .filter({
              hasText: "Baris tamu 5: Satu undangan hanya memuat satu nama.",
            })
            .getByRole("heading", { name: "Kesalahan" }),
        ).toBeVisible();
        const card = page.getByRole("listitem").filter({
          has: page.getByRole("heading", {
            name: family,
            exact: true,
          }),
        });
        await expect(card.getByText(/Bima & Sari/)).toBeVisible();
        await expect(card.getByText(/Ceremony dan .*Reception/)).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await page.screenshot({
          path: testInfo.outputPath("simple-preview-" + format + ".png"),
          fullPage: true,
        });
        await page
          .getByRole("button", { name: "Lanjut ke konfirmasi" })
          .click();
        await page.getByRole("button", { name: "Buat 2 undangan" }).click();
        await expect(
          page.getByRole("heading", { name: "Impor selesai" }),
        ).toBeVisible();
        const after = helper<Snapshot>("snapshot", fixture.runId);
        expect(delta(after, before, "invitations")).toBe(2);
        expect(delta(after, before, "invitees")).toBe(2);
        for (const [name, guests, sessions] of [
          [
            family,
            ["Bima & Sari"],
            [fixture.ceremonySlug, fixture.receptionSlug],
          ],
          [solo, ["Rina"], [fixture.receptionSlug]],
        ] as const) {
          const saved = after.scopedInvitations.find(
            (item) => item.displayName === name,
          );
          expect(saved?.rsvpDeadlineAt).toBeNull();
          expect(saved?.invitees.map((g) => g.fullName)).toEqual(guests);
          expect(saved?.events.map((v) => v.slug).sort()).toEqual(
            [...sessions].sort(),
          );
        }
      },
    );
  }

  test("Excel download, linked guests and named sessions round-trip through the real preview", async ({
    page,
  }, testInfo) => {
    await openImport(page);
    const pendingDownload = page.waitForEvent("download");
    await page.getByText("Format CSV dan XLSX lama", { exact: true }).click();
    await page.getByRole("button", { name: "Unduh contoh Excel lama" }).click();
    const downloaded = await pendingDownload;
    expect(downloaded.suggestedFilename()).toBe("guest-import-template.xlsx");
    const path = testInfo.outputPath("guests.xlsx");
    await downloaded.saveAs(path);
    helper("fill-template", fixture.runId, path);

    const before = helper<Snapshot>("snapshot", fixture.runId);
    await page.locator("#import-file").setInputFiles(path);
    await page.getByRole("button", { name: "Periksa file" }).click();
    await expect(
      page.getByRole("heading", { name: "Pratinjau undangan" }),
    ).toBeVisible();
    const row = page.getByRole("listitem").filter({
      has: page.getByRole("heading", {
        name: /Baris di lembar Invitations 2.*Excel Household/,
      }),
    });
    await expect(row.getByText("VALID", { exact: true })).toBeVisible();
    await expect(row.getByText(/Ceremony, .*Reception/)).toBeVisible();
    await row.getByText(/Tamu \(1\)/).click();
    await expect(row.getByText("Excel Adult", { exact: true })).toBeVisible();
    // A second Guests row for one household is a row error, never a second name.
    const rejected = page.getByRole("listitem").filter({
      has: page.getByRole("heading", {
        name: "Baris di lembar Invitations 3",
        exact: true,
      }),
    });
    await expect(rejected).toContainText(
      "Guests row 4: each invitation has one name.",
    );
    await expect(
      rejected.getByRole("checkbox", { name: "Pilih baris 3" }),
    ).toBeDisabled();
    const preview = helper<Snapshot>("snapshot", fixture.runId);
    expect(delta(preview, before, "invitations")).toBe(0);
    expect(delta(preview, before, "invitees")).toBe(0);

    await row.getByRole("checkbox", { name: "Pilih baris 2" }).check();
    await confirmImport(page);
    await expect(
      page.getByRole("heading", { name: "Impor selesai" }),
    ).toBeVisible();
    const committed = helper<Snapshot>("snapshot", fixture.runId);
    expect(delta(committed, before, "guestImportBatches")).toBe(1);
    expect(delta(committed, before, "invitations")).toBe(1);
    expect(delta(committed, before, "rsvps")).toBe(0);
    const household = committed.scopedInvitations.find((entry) =>
      entry.displayName.endsWith("Excel Household"),
    );
    expect(household?.invitees.map(({ fullName }) => fullName)).toEqual([
      "Excel Adult",
    ]);
    expect(household?.events.map(({ slug }) => slug)).toEqual(
      expect.arrayContaining([fixture.ceremonySlug, fixture.receptionSlug]),
    );
    expect(household?.events).toHaveLength(2);
    expect(household?.rsvpDeadlineAt).toBe("2027-01-16T11:30:00.000Z");
  });
});
