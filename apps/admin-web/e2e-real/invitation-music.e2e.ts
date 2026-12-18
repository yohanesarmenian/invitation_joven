import { expect, test } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

test("OWNER can preview, publish and disable uploaded music without reloading the API", async ({
  page,
  browser,
}) => {
  const fixture = await createWorkflowFixture();
  const original = await fixture.prisma.invitationMusic.findUniqueOrThrow({
    where: { id: 1 },
  });
  const { id, ...originalSettings } = original;
  const guestContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  try {
    const guest = await fixture.household("Music QA household");
    const guestPage = await guestContext.newPage();
    const guestUrl = new URL(`/i/${guest.publicCredential}`, origins.invitation)
      .href;
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(new URL("/", origins.admin).href);
    await page.getByRole("link", { name: "Musik", exact: true }).click();
    await page.setViewportSize({ width: 320, height: 844 });
    await expect(
      page.getByRole("heading", { name: "Musik Undangan" }),
    ).toBeVisible();
    // The track, file, volume and preview apply only while music is on.
    const play = page.getByRole("button", { name: "Putar pratinjau" });
    await page
      .getByRole("checkbox", { name: "Aktifkan musik undangan" })
      .check();
    await play.click();
    await page.getByRole("button", { name: "Jeda pratinjau" }).click();
    await expect(play).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    // MPEG-1 Layer III silence frames, used only in the disposable test database.
    const frame = Buffer.alloc(417);
    frame.set([0xff, 0xfb, 0x90, 0x64]);
    const bytes = Buffer.concat(Array.from({ length: 64 }, () => frame));
    await page.getByLabel("Unggah MP3").setInputFiles({
      name: "synthetic.mp3",
      mimeType: "audio/mpeg",
      buffer: bytes,
    });
    await expect(page.getByLabel("Pilihan musik")).toHaveText("MP3 sendiri");
    await play.click();
    await page.getByRole("button", { name: "Jeda pratinjau" }).click();
    const volume = page.getByRole("slider", { name: "Volume awal" });
    await volume.press("Home");
    await volume.press("ArrowRight");
    await volume.press("ArrowRight");
    await expect(volume).toHaveAttribute("aria-valuetext", "2%");
    const save = page.getByRole("button", { name: "Simpan pengaturan" });
    await save.click();
    const saved = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Pengaturan musik disimpan." });
    await expect(saved).toHaveCount(1);
    await page.reload();
    await expect(volume).toHaveAttribute("aria-valuetext", "2%");
    await play.click();
    await page.getByRole("button", { name: "Jeda pratinjau" }).click();

    const media: string[] = [];
    guestPage.on("request", (request) => {
      if (new URL(request.url()).pathname.includes("/music/"))
        media.push(request.url());
    });
    await guestPage.goto(guestUrl);
    const open = guestPage.getByRole("button", { name: "Buka undangan" });
    await expect(open).toBeEnabled();
    expect(media).toHaveLength(0);
    await open.click();
    await guestPage
      .getByRole("button", { name: "Putar musik", exact: true })
      .click();
    await expect(
      guestPage.getByRole("button", { name: "Matikan musik" }),
    ).toBeVisible();
    expect(media.length).toBeGreaterThan(0);
    const partial = await guestPage.request.get(media[0]!, {
      headers: { Range: "bytes=0-1" },
    });
    expect(partial.status()).toBe(206);
    expect(await partial.body()).toEqual(bytes.subarray(0, 2));

    await page
      .getByRole("checkbox", { name: "Aktifkan musik undangan" })
      .uncheck();
    await save.click();
    await expect(saved).toHaveCount(1);
    expect((await guestPage.request.get(media[0]!)).status()).toBe(404);
    await guestPage.reload();
    await open.click();
    await expect(guestPage.locator("audio")).toHaveCount(0);
    await expect(
      guestPage.getByRole("heading", {
        name: "Konfirmasi Kehadiran & Informasi Makanan",
      }),
    ).toBeVisible();
  } finally {
    await guestContext.close();
    await fixture.prisma.invitationMusic.update({
      where: { id },
      data: originalSettings,
    });
    await fixture.cleanup();
  }
});
