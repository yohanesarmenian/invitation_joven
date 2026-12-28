import { expect, test, type Page } from "@playwright/test";
import { rsvpDetail } from "../tests/rsvp-fixtures";
import { openDetailTab } from "./helpers/detail-tab";

const unanswered = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const ordinaryHadir = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000005";

async function login(page: Page, email: string) {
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

for (const width of [1280, 375]) {
  test(`OWNER records Hadir without guest RSVP at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const puts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        /\/api\/admin\/invitations\/[^/]+\/rsvp$/.test(request.url())
      )
        puts.push(request.postData() ?? "");
    });
    await login(page, `tanpa-rsvp-${width}@example.com`);
    const badge = page.locator("[data-guest-rsvp-off]");

    await page.goto(ordinaryHadir);
    await expect(
      page.locator("[data-rsvp-status=ACCEPTED]").first(),
    ).toBeVisible();
    await expect(badge).toHaveCount(0);

    await page.goto(unanswered);
    await expect(badge).toHaveCount(0);
    await openDetailTab(page, "Aktivitas");
    await page.getByRole("button", { name: "Isi RSVP", exact: true }).click();
    const sheet = page.getByRole("dialog", {
      name: "Isi RSVP sebagai pemilik",
    });
    const guestFormOff = sheet.getByRole("checkbox", {
      name: "Tanpa RSVP dari tamu",
    });
    await expect(guestFormOff).not.toBeChecked();
    await sheet
      .getByRole("radio", { name: "Tidak hadir", exact: true })
      .check();
    await expect(guestFormOff).toHaveCount(0);
    await sheet.getByRole("radio", { name: "Hadir", exact: true }).check();
    await guestFormOff.check();
    await sheet.getByRole("checkbox", { name: /Tamu diundang/ }).check();
    await sheet.getByLabel("Jumlah pendamping", { exact: true }).fill("1");
    await sheet.getByLabel("Anak tambahan", { exact: true }).fill("0");
    await sheet.getByRole("checkbox", { name: /Reception/ }).check();
    await sheet
      .getByLabel("Perkiraan jumlah tamu", { exact: true })
      .first()
      .fill("2");
    await sheet
      .getByLabel("Sumber jawaban", { exact: true })
      .fill("Dikabari lewat telepon");
    await sheet.getByRole("button", { name: "Periksa perubahan" }).click();
    await expect(
      page.getByText("Tamu tidak akan melihat formulir RSVP."),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Simpan RSVP", exact: true })
      .click();

    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "RSVP disimpan." }),
    ).toBeVisible();
    expect(puts).toHaveLength(1);
    expect(JSON.parse(puts[0]!)).toMatchObject({
      status: "ACCEPTED",
      guestSelfServiceDisabled: true,
    });
    await expect(badge).toHaveCount(2);
    await expect(badge.first()).toBeVisible();
    await expect(badge.first()).toHaveText("Tanpa RSVP dari tamu");
    await page.reload();
    await expect(badge.first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.goto(`/rsvps/${rsvpDetail.rsvp.id}`);
    await expect(badge).toBeVisible();
    await page
      .locator("[data-slot=page-header-actions]")
      .getByRole("button", { name: "Ubah RSVP" })
      .click();
    const edit = page.getByRole("dialog", {
      name: "Ubah RSVP sebagai pemilik",
    });
    const editOff = edit.getByRole("checkbox", {
      name: "Tanpa RSVP dari tamu",
    });
    await expect(editOff).toBeChecked();
    await editOff.uncheck();
    await edit
      .getByLabel("Alasan perubahan")
      .fill("Tamu ingin mengisi sendiri");
    await edit.getByRole("button", { name: "Periksa perubahan" }).click();
    await expect(
      page.getByText("Formulir RSVP tamu dibuka kembali."),
    ).toBeVisible();
    await page
      .getByRole("alertdialog", { name: "Ubah RSVP" })
      .getByRole("button", { name: "Ubah RSVP" })
      .click();
    await expect(badge).toHaveCount(0);
    expect(puts).toHaveLength(2);
    expect(JSON.parse(puts[1]!)).toMatchObject({
      status: "ACCEPTED",
      guestSelfServiceDisabled: false,
    });
  });
}
