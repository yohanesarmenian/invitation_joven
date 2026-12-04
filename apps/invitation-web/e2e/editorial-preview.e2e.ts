import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

for (const width of [320, 390, 430, 768, 1024, 1440]) {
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
      name: "Momen Istimewa",
      exact: true,
    });
    await schedule.evaluate((element) =>
      element.scrollIntoView({ block: "start" }),
    );
    const dates = page
      .getByRole("region", { name: "Momen Istimewa", exact: true })
      .locator(".event-schedule-time + p strong");
    await expect(dates).toHaveText(["09 Januari 2027", "09 Januari 2027"]);
    for (const date of await dates.all()) {
      await expect(date).toHaveCSS("font-weight", "700");
    }
    await expect(
      page.getByRole("heading", { name: "09 Januari 2027", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Sabtu", { exact: true })).toHaveCSS(
      "font-size",
      /^(?:2\d)(?:\.\d+)?px$/,
    );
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
    const album = page.locator(".gallery-mosaic");
    const frames = album.getByRole("button");
    await expect(frames).toHaveCount(6);
    await expect(frames.first()).toHaveCSS("border-top-width", "0px");
    await expect(frames.first()).toHaveCSS("padding-top", "0px");
    const bounds = await frames.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().toJSON()),
    );
    const albumBounds = (await album.boundingBox())!;
    expect(albumBounds.width).toBeLessThanOrEqual(896);
    for (const [index, frame] of bounds.entries()) {
      await expect(frames.nth(index).locator("img")).toHaveAttribute(
        "src",
        new RegExp(`pic-0${index + 1}-[a-f0-9]{16}\\.webp`),
      );
      const previous = bounds[index - 1];
      expect(frame.width).toBeGreaterThanOrEqual(44);
      expect(frame.height).toBeGreaterThanOrEqual(44);
      if (index % 2 === 1) {
        expect(frame.top).toBe(previous.top);
        expect(frame.height).toBeCloseTo(previous.height, 0);
        const gap = frame.left - previous.right;
        expect(gap).toBeGreaterThanOrEqual(8);
        expect(gap).toBeLessThanOrEqual(10);
        expect(frame.right).toBeCloseTo(albumBounds.x + albumBounds.width, 0);
      } else {
        expect(frame.left).toBeCloseTo(albumBounds.x, 0);
        if (previous) {
          const gap = frame.top - previous.bottom;
          expect(gap).toBeGreaterThanOrEqual(8);
          expect(gap).toBeLessThanOrEqual(10);
        }
      }
    }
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
    await page.keyboard.press("ArrowLeft");
    await expect(gallery.getByText("Foto 6 dari 6")).toBeVisible();
    await expect(gallery.getByRole("img")).toHaveAttribute("src", /pic-06-/);
    await gallery.getByRole("button", { name: "Foto Berikutnya" }).click();
    await expect(gallery.getByText("Foto 1 dari 6")).toBeVisible();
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
