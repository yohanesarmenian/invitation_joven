import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { openDetailTab } from "../e2e/helpers/detail-tab";
import { chooseRowAction, openRowMenu } from "../e2e/helpers/row-menu";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
}

test("admin undangan works only in the invitation workspace and OWNER sees the activity", async ({
  page,
  context,
  browser,
}) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  try {
    const manager = await fixture.prisma.adminUser.update({
      where: { id: fixture.staff.id },
      data: { roles: ["INVITATION_MANAGER"] },
    });
    const household = await fixture.household(`Manager household ${code}`);

    await signIn(page, manager.email, fixture.password);
    await expect(page).toHaveURL(`${origins.admin}/invitations`);
    const nav = page.getByRole("navigation").first();
    await expect(nav.getByRole("link", { name: "Undangan" })).toBeVisible();
    for (const name of ["Dashboard", "RSVP", "Staf", "Aktivitas"])
      await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
    for (const path of [
      "/",
      "/settings/activity",
      "/settings/staff",
      "/rsvps",
    ]) {
      await page.goto(path);
      await expect(page).toHaveURL(`${origins.admin}/invitations`);
    }

    await page.goto(`/invitations?search=${code}`);
    const results = page.getByRole("region", {
      name: "Hasil pencarian undangan",
    });
    const row = results.getByRole("row").filter({ hasText: household.name });
    await expect(row).toBeVisible();
    await expect(
      results.getByRole("columnheader", { name: "RSVP" }),
    ).toHaveCount(0);
    const menu = await openRowMenu(row);
    await expect(
      menu.getByRole("menuitem", { name: "Salin tautan", exact: true }),
    ).toBeVisible();
    for (const name of ["Salin pesan", "Kirim WhatsApp", "Arsipkan"])
      await expect(
        menu.getByRole("menuitem", { name, exact: true }),
      ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await chooseRowAction(row, "Salin tautan");
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Tautan undangan disalin." }),
    ).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const shared = await page.request.get(
      `/api/admin/invitations/${household.id}/public-url`,
    );
    expect(shared.status()).toBe(200);
    expect(copied === (await shared.json()).publicUrl).toBe(true);
    expect(copied.startsWith(origins.invitation)).toBe(true);

    await page.goto(`/invitations/${household.id}`);
    await expect(page.getByRole("tab", { name: "Aktivitas" })).toHaveCount(0);
    await openDetailTab(page, "Tamu");
    await expect(page.getByText("Synthetic Guest")).toBeVisible();
    await expect(page.getByRole("button", { name: /Arsipkan/ })).toHaveCount(0);

    await page.goto(`/invitations/${household.id}/edit`);
    await page
      .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
      .click();
    const notes = page.getByLabel("Catatan internal", { exact: true });
    await expect(notes).toBeEditable();
    await notes.fill(`Manager note ${code}`);
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (
            await fixture.prisma.invitation.findUniqueOrThrow({
              where: { id: household.id },
            })
          ).notes,
      )
      .toBe(`Manager note ${code}`);

    const guestContext = await browser.newContext();
    try {
      const guest = await guestContext.newPage();
      await guest.goto(copied);
      await expect(
        guest.getByRole("button", { name: "Buka undangan", exact: true }),
      ).toBeVisible();
    } finally {
      await guestContext.close();
    }

    const ownerContext = await browser.newContext({ baseURL: origins.admin });
    try {
      const owner = await ownerContext.newPage();
      await signIn(owner, fixture.owner.email, fixture.password);
      await expect(owner).toHaveURL(`${origins.admin}/`);
      await owner.goto("/settings/activity");
      const entry = owner
        .getByRole("region", { name: "Tabel aktivitas" })
        .getByRole("row")
        .filter({
          has: owner.locator(`a[href="/invitations/${household.id}"]`),
        });
      await expect(entry).toContainText(manager.email);
      await expect(entry).toContainText("Admin undangan");
      await expect(entry).toContainText("Mengubah undangan");
      await expect(entry).toContainText("Catatan internal");
      const text = await owner.locator("main").innerText();
      expect(text.includes(household.name)).toBe(false);
      expect(text.includes(household.publicCredential)).toBe(false);
      expect(text.includes(code)).toBe(false);
    } finally {
      await ownerContext.close();
    }
  } finally {
    await fixture.cleanup();
  }
});
