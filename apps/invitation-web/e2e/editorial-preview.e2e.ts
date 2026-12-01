import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

for (const width of [320, 390, 430, 1440]) {
  test(`invitation is readable through the RSVP and gallery at ${width}px`, async ({
    page,
  }) => {
    const folder =
      process.env.HEYJO_PREVIEW_DIR &&
      join(process.env.HEYJO_PREVIEW_DIR, String(width));
    if (folder) await mkdir(folder, { recursive: true });
    async function capture(name: string) {
      if (folder)
        await page.screenshot({
          path: join(folder, name),
          style: "nextjs-portal { display: none !important; }",
          animations: "disabled",
        });
    }
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/i/" + "A".repeat(43));
    const open = page.getByRole("button", { name: "Buka Undangan" });
    await expect(open).toBeEnabled();
    await capture("01-envelope.png");
    await open.click();
    await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
      "data-stage",
      "content",
    );
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(
      page.locator(".invitation-hero").getByRole("link"),
    ).toHaveCount(0);
    const hero = await page.locator(".invitation-hero").boundingBox();
    const photo = await page.locator(".invitation-hero-media").boundingBox();
    expect(photo).toEqual(hero);
    await capture("02-hero.png");
    const schedule = page.getByRole("heading", {
      name: "Rangkaian Acara",
      exact: true,
    });
    await schedule.evaluate((element) =>
      element.scrollIntoView({ block: "start" }),
    );
    await expect(
      page.getByRole("heading", { name: "09 Januari 2027", exact: true }),
    ).toBeVisible();
    await capture("03-schedule.png");
    await page
      .locator(".invitation-sticky-rsvp")
      .getByRole("link", { name: "Konfirmasi Kehadiran" })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Konfirmasi Kehadiran & Informasi Makanan",
        exact: true,
      }),
    ).toBeFocused();
    await expect(
      page.getByText(
        "Mohon konfirmasi kehadiran Anda agar kami dapat mengatur persiapan tempat dan hidangan dengan baik.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByText("Mohon konfirmasi sebelum 25 Desember 2026", {
        exact: true,
      }),
    ).toBeVisible();
    await capture("04-rsvp.png");
    await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
    await page.getByRole("radio", { name: "Kedua sesi" }).check();
    await page.getByRole("radio", { name: "Saya hadir sendiri" }).check();
    await expect(
      page.getByRole("heading", { name: "Kebutuhan & Preferensi Makanan" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", {
        name: "Kebutuhan dan preferensi makanan (opsional)",
      }),
    ).toHaveAccessibleDescription(
      /Seluruh makanan yang disajikan pada resepsi kami 100% halal\. Mohon informasikan jika Anda atau keluarga memiliki alergi atau kebutuhan makanan khusus\./,
    );
    await expect(
      page.getByRole("group", { name: "Pilih nama tamu yang diundang" }),
    ).toHaveCount(0);
    const summary = page.getByRole("region", { name: "Ringkasan kehadiran" });
    await expect(summary).toContainText("1 orang per sesi");
    await expect(
      summary
        .getByRole("list", { name: "Sesi yang dipilih" })
        .getByRole("listitem"),
    ).toHaveText(["Holy Matrimony Test", "Reception Test"]);
    await expect(
      summary
        .getByRole("list", { name: "Tamu yang hadir" })
        .getByRole("listitem"),
    ).toHaveText(["Test Guest"]);
    await expect(summary.locator("+ button")).toHaveText("Kirim RSVP");
    await summary.scrollIntoViewIfNeeded();
    await capture("05-rsvp-summary.png");
    await page
      .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
      .check();
    await expect(page.getByRole("radio", { name: "Kedua sesi" })).toHaveCount(
      0,
    );
    await expect(summary).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Our Photos" }),
    ).toHaveAttribute("lang", "en");
    const firstPhoto = page.getByRole("button", {
      name: "Lihat foto pranikah 1",
    });
    await firstPhoto.click();
    const gallery = page.getByRole("dialog", {
      name: "Penampil foto pranikah",
    });
    await expect(gallery).toBeVisible();
    expect(
      await gallery.evaluate(
        (dialog) => dialog.scrollHeight - dialog.clientHeight,
      ),
    ).toBeLessThanOrEqual(2);
    const controls = await gallery
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getBoundingClientRect().toJSON()),
      );
    expect(controls).toHaveLength(3);
    for (const [index, button] of controls.entries()) {
      expect(button.top).toBe(controls[0]!.top);
      if (index > 0)
        expect(button.left).toBeGreaterThan(controls[index - 1]!.right);
    }
    await capture("06-gallery.png");
    await gallery.getByRole("button", { name: "Foto Berikutnya" }).click();
    await expect(gallery.getByText("Foto 2 dari 4")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(firstPhoto).toBeFocused();
    await expect(
      page.getByRole("heading", { name: "Ucapan untuk Jo & Venta" }),
    ).toBeVisible();
    const credit = page.locator(".invitation-footer .closing-credit");
    await expect(credit).toBeVisible();
    await expect(credit).toContainText(
      "Handcrafted with love by Angelina & Yohanes",
    );
    await expect(credit).toContainText("100% human made, no AI.");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  });
}
