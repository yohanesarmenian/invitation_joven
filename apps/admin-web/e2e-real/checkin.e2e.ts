import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";
import { chooseRowAction } from "../e2e/helpers/row-menu";
const { admin: ADMIN_ORIGIN } = runnerOrigins();
// exceljs is an API dependency only; borrow it to read the real download.
const ExcelJS = createRequire(resolve(process.cwd(), "../api/package.json"))(
  "exceljs",
) as {
  Workbook: new () => {
    xlsx: { readFile(path: string): Promise<unknown> };
    getWorksheet(name: string):
      | {
          getSheetValues(): unknown[][];
          getCell(address: string): {
            dataValidation: { formulae?: string[] };
          };
        }
      | undefined;
  };
};
let fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
test.beforeAll(async () => {
  fixture = await createWorkflowFixture();
});
test.afterAll(async () => {
  await fixture?.prisma.invitationMessageTemplate.deleteMany();
  await fixture?.cleanup();
});
async function login(
  page: Page,
  email: string,
  password = fixture.password,
  landing = email === fixture.owner.email ? "/" : "/checkin",
) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL(landing, ADMIN_ORIGIN).href);
}
test("personal message reads the current link without recording an open and detects rotation before copy", async ({
  page,
}) => {
  const household = await fixture.household("Workflow Message Household");
  await login(page, fixture.owner.email);
  await page.addInitScript(() => {
    Object.assign(window, { copiedMessages: [] });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          Reflect.get(window, "copiedMessages").push(value);
        },
      },
    });
  });
  await page.goto("/settings/message-template");
  // The household has no named template, so it uses Templat umum.
  await page
    .getByRole("textbox", { name: "Templat umum" })
    .fill("Halo [nama],\nBuka [Link Undangan] ya.");
  await page.getByRole("button", { name: "Simpan Templat umum" }).click();
  await expect(page.getByText("Templat umum disimpan.")).toBeVisible();
  await page.goto(`/invitations/${household.id}`);
  await page.getByRole("button", { name: "Siapkan pesan WhatsApp" }).click();
  const preview = page.getByLabel("Pratinjau pesan");
  await expect(preview).toContainText(`Halo ${household.name},`);
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => Reflect.get(window, "copiedMessages").length),
    )
    .toBe(1);
  const copied: string = await page.evaluate(
    () => Reflect.get(window, "copiedMessages")[0],
  );
  const { publicUrl: link } = await (
    await page.request.get(`/api/admin/invitations/${household.id}/public-url`)
  ).json();
  expect(copied).toBe(`Halo ${household.name},\nBuka ${link} ya.`);
  // A second tab keeps this page's clipboard spy for the rotation checks below.
  const list = await page.context().newPage();
  await list.goto("/invitations");
  const download = list.waitForEvent("download");
  await list.getByRole("button", { name: "Unduh daftar (Excel)" }).click();
  await list
    .getByRole("dialog", { name: "Unduh daftar pesan" })
    .getByRole("button", { name: "Unduh", exact: true })
    .click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("daftar-undangan.xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile((await file.path())!);
  await list.close();
  const sheet = book.getWorksheet("Daftar undangan")!;
  const rows = sheet.getSheetValues().map((row) => row?.slice(1));
  expect(rows[1]).toEqual([
    "Nama",
    "Pihak",
    "Templat",
    "Link undangan",
    "Pesan",
    "Nomor WhatsApp",
  ]);
  expect(rows).toContainEqual([
    household.name,
    "",
    "Templat umum",
    link,
    `Halo ${household.name},\nBuka ${link} ya.`,
    "",
  ]);
  expect(sheet.getCell("B2").dataValidation.formulae).toEqual([
    '"Pria,Wanita,Bersama"',
  ]);
  const exported = await page.request.get(
    "/api/admin/message-template/export.xlsx",
  );
  expect(exported.headers()["cache-control"]).toBe("no-store");
  const auth = await (await page.request.get("/api/admin/auth/me")).json();
  const rotation = await page.request.post(
    `/api/admin/invitations/${household.id}/regenerate-token`,
    {
      headers: {
        Origin: ADMIN_ORIGIN,
        "X-CSRF-Token": auth.csrfToken,
      },
      data: { expectedTokenVersion: 1 },
    },
  );
  expect(rotation.status()).toBe(200);
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  await expect(page.getByText(/Tautan undangan berubah/)).toBeVisible();
  await expect(preview).toHaveValue(/^Halo /);
  expect(
    await page.evaluate(() => Reflect.get(window, "copiedMessages").length),
  ).toBe(1);
  await page
    .getByRole("button", { name: "Salin pesan WhatsApp", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => Reflect.get(window, "copiedMessages").length),
    )
    .toBe(2);
  expect(
    (
      await fixture.prisma.invitation.findUniqueOrThrow({
        where: { id: household.id },
      })
    ).openCount,
  ).toBe(0);

  // The list row menu copies and sends the same filled message with the rotated link.
  const { publicUrl: rotatedLink } = await (
    await page.request.get(`/api/admin/invitations/${household.id}/public-url`)
  ).json();
  const expected = `Halo ${household.name},\nBuka ${rotatedLink} ya.`;
  await page.goto("/invitations");
  const row = page.getByRole("row").filter({ hasText: household.name });
  await chooseRowAction(row, "Salin pesan");
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "copiedMessages")))
    .toEqual([expected]);
  let sent: string | null = null;
  await page.context().route("https://wa.me/**", async (route) => {
    sent = new URL(route.request().url()).searchParams.get("text");
    await route.fulfill({ body: "Intercepted WhatsApp handoff" });
  });
  await chooseRowAction(row, "Kirim WhatsApp");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Buka WhatsApp" })
    .click();
  await expect(page.getByText("Intercepted WhatsApp handoff")).toBeVisible();
  expect(sent).toBe(expected);
});
test("real OWNER reset and disable revoke staff sessions; first sign-in enforces password change", async ({
  page,
  browser,
}) => {
  const context = await browser.newContext({
      baseURL: ADMIN_ORIGIN,
    }),
    staff = await context.newPage();
  try {
    await login(staff, fixture.staff.email);
    await login(page, fixture.owner.email);
    await page.goto("/settings/staff");
    const staffRow = page
      .getByRole("row")
      .filter({ hasText: fixture.staff.email });
    await chooseRowAction(staffRow, "Atur ulang kata sandi");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Atur ulang kata sandi", exact: true })
      .click();
    const credential = page.getByRole("region", {
      name: "Akses sementara",
    });
    await expect(credential).toBeVisible();
    const temporary = await credential.locator("code").innerText();
    expect((await context.request.get("/api/admin/auth/me")).status()).toBe(
      401,
    );
    await login(staff, fixture.staff.email, temporary, "/account/password");
    await expect(staff).toHaveURL(`${ADMIN_ORIGIN}/account/password`);
    await staff
      .getByLabel("Kata sandi saat ini", { exact: true })
      .fill(temporary);
    await staff
      .getByLabel("Kata sandi baru", { exact: true })
      .fill("synthetic changed workflow password");
    await staff
      .getByLabel("Ulangi kata sandi baru", { exact: true })
      .fill("synthetic changed workflow password");
    await staff
      .getByRole("button", { name: "Ubah kata sandi", exact: true })
      .click();
    await expect(staff).toHaveURL(`${ADMIN_ORIGIN}/checkin`);
    await chooseRowAction(staffRow, "Nonaktifkan");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Nonaktifkan akun", exact: true })
      .click();
    await expect(staffRow.getByText("Nonaktif", { exact: true })).toBeVisible();
    expect((await context.request.get("/api/admin/auth/me")).status()).toBe(
      401,
    );
    expect(
      (
        await fixture.prisma.adminUser.findUniqueOrThrow({
          where: { id: fixture.staff.id },
        })
      ).status,
    ).toBe("DISABLED");
  } finally {
    await context.close();
  }
});
