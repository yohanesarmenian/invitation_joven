import { expect, test } from "@playwright/test";

const invitationPath = "/i/" + "A".repeat(43);

test.use({ viewport: { width: 390, height: 844 } });

test("hero layers move at different speeds without moving the RSVP control", async ({
  page,
}) => {
  await page.goto(invitationPath);
  await page.getByRole("button", { name: "Buka Undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  const hero = page.locator(".invitation-hero");
  const photo = hero.locator(".invitation-hero-media > img");
  const foreground = hero.locator(".invitation-hero-foreground");
  const action = hero.getByRole("link");
  const scroll = 380;
  const controlTop = (await action.boundingBox())!.y;

  await page.evaluate((y) => scrollTo(0, y), scroll);
  await expect
    .poll(() => photo.evaluate((node) => getComputedStyle(node).translate))
    .not.toMatch(/^(none|0px( 0px)?)$/);
  const photoOffset = await photo.evaluate(
    (node) => getComputedStyle(node).translate,
  );
  const flowerOffset = await foreground.evaluate(
    (node) => getComputedStyle(node).translate,
  );
  expect(flowerOffset).not.toMatch(/^(none|0px( 0px)?)$/);
  expect(
    Number.parseFloat(photoOffset.split(" ").at(-1) ?? ""),
  ).toBeGreaterThan(85);
  expect(Number.parseFloat(flowerOffset.split(" ").at(-1) ?? "")).toBeLessThan(
    -65,
  );
  expect((await action.boundingBox())!.y).toBeCloseTo(controlTop - scroll, 0);
});

test("reduced motion leaves the hero static with a one-click opening", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(invitationPath);
  await page.getByRole("button", { name: "Buka Undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await page.evaluate(() => scrollTo(0, 380));
  await expect(page.locator(".invitation-hero-media > img")).toHaveCSS(
    "translate",
    "none",
  );
  await expect(page.locator(".invitation-hero-foreground")).toHaveCSS(
    "translate",
    "none",
  );
});

test.describe("invitation soundtrack", () => {
  test("does not load music before opening and lets the guest pause it", async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/music/default")) requests.push("audio");
    });
    await page.goto(invitationPath);
    const open = page.getByRole("button", { name: "Buka Undangan" });
    await expect(open).toBeEnabled();
    expect(requests).toHaveLength(0);

    await open.click();
    const pause = page.getByRole("button", { name: "Matikan musik" });
    await expect(pause).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator("audio")
          .evaluate((audio) =>
            audio instanceof HTMLAudioElement ? audio.currentTime : 0,
          ),
      )
      .toBeGreaterThan(0);
    await pause.click();
    await expect(
      page.getByRole("button", { name: "Nyalakan musik" }),
    ).toBeVisible();
    await expect(page.locator("audio")).toHaveJSProperty("paused", true);
  });

  test("opens from the framed photo into the full hero when motion is enabled", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(invitationPath);
    await page.getByRole("button", { name: "Buka Undangan" }).click();
    const flow = page.locator(".invitation-opening-flow");
    await expect(flow).toHaveAttribute("data-motion", "full");
    await expect(flow).toHaveAttribute("data-stage", "opening");
    await expect(page.locator(".invitation-hero-media > img")).toHaveCSS(
      "animation-name",
      "invitation-hero-unveil",
    );
    await expect(flow).toHaveAttribute("data-stage", "content");
  });

  test("keeps the invitation usable when playback is rejected", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException("Playback blocked", "NotAllowedError"));
    });
    await page.goto(invitationPath);
    await page.getByRole("button", { name: "Buka Undangan" }).click();
    await expect(
      page.getByRole("button", { name: "Nyalakan musik" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Jo & Venta", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator(".invitation-opening-content")).toBeFocused();
  });

  test("an audio context rejected on opening leaves a working manual retry", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume;
      let first = true;
      AudioContext.prototype.resume = function () {
        if (!first) return resume.call(this);
        first = false;
        return Promise.reject(
          new DOMException("Audio blocked", "NotAllowedError"),
        );
      };
    });
    await page.goto(invitationPath);
    await page.getByRole("button", { name: "Buka Undangan" }).click();
    const retry = page.getByRole("button", { name: "Nyalakan musik" });
    await expect(retry).toBeVisible();
    await expect(page.locator("audio")).toHaveJSProperty("paused", true);
    await retry.click();
    await expect(
      page.getByRole("button", { name: "Matikan musik" }),
    ).toBeVisible();
  });
});
