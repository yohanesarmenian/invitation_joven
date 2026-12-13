import { expect, test, type Page } from "@playwright/test";

const invitationPath = "/i/" + "A".repeat(43);
const musicPath = "/i/" + "M".repeat(43);

function setInvitationHidden(page: Page, hidden: boolean) {
  return page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test.use({ viewport: { width: 390, height: 844 } });

test("opening keeps the original photo-backed hero and reveals depth only on scroll", async ({
  page,
}) => {
  await page.goto(invitationPath);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  const hero = page.locator(".invitation-hero");
  const photo = hero.locator(".invitation-hero-media > img");
  const foreground = hero.locator(".invitation-hero-foreground");
  const frame = hero.locator(".invitation-hero-media");
  await expect(hero.getByRole("link")).toHaveCount(0);
  await expect(page.locator(".invitation-sticky-rsvp")).toBeHidden();
  const heroBox = (await hero.boundingBox())!;
  const frameBox = (await frame.boundingBox())!;
  expect(frameBox).toEqual(heroBox);
  await expect(hero.locator(".invitation-hero-title > span").first()).toHaveCSS(
    "display",
    "block",
  );
  await expect(hero.locator(".invitation-hero-copy")).toHaveCSS(
    "background-image",
    "none",
  );
  await expect(foreground).toHaveCSS("opacity", "0");
  await expect
    .poll(() =>
      photo.evaluate(
        (node) => new DOMMatrix(getComputedStyle(node).transform).a,
      ),
    )
    .toBe(1);
  const scroll = 300;
  await page.evaluate((y) => window.scrollTo(0, y), scroll);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll);
  await expect
    .poll(() =>
      photo.evaluate(
        (node) => new DOMMatrix(getComputedStyle(node).transform).a,
      ),
    )
    .toBeGreaterThan(1.04);
  await expect
    .poll(() =>
      foreground.evaluate((node) => Number(getComputedStyle(node).opacity)),
    )
    .toBeGreaterThan(0);
  await page.locator(".couple-media-slot").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".couple-media-slot img").first()).toHaveCSS(
    "animation-name",
    "romantic-portrait-camera",
  );
  const stickyRsvp = page
    .locator(".invitation-sticky-rsvp")
    .getByRole("link", { name: "Konfirmasi kehadiran" });
  await expect(stickyRsvp).toBeInViewport();
  await stickyRsvp.click();
  await expect(page.locator("#rsvp-title")).toBeFocused();
});

test("reduced motion leaves the hero static with a one-click opening", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(invitationPath);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await page.evaluate(() => scrollTo(0, 380));
  await expect(page.locator(".invitation-hero-media > img")).toHaveCSS(
    "transform",
    "none",
  );
  await expect(page.locator(".invitation-hero-foreground")).toHaveCSS(
    "transform",
    "none",
  );
  await expect(page.locator(".invitation-hero-foreground")).toHaveCSS(
    "opacity",
    "0",
  );
  await expect(page.locator(".couple-media-slot img").first()).toHaveCSS(
    "animation-name",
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
    await page.goto(musicPath);
    const open = page.getByRole("button", { name: "Buka undangan" });
    await expect(open).toBeEnabled();
    expect(requests).toHaveLength(0);

    await open.click();
    await page.getByRole("button", { name: "Putar musik" }).click();
    const pause = page.getByRole("button", { name: "Matikan musik" });
    await expect(pause).toBeVisible();
    await expect(pause).toHaveCSS("width", "44px");
    await expect(pause).toHaveCSS("height", "44px");
    await expect
      .poll(() =>
        page
          .locator("audio")
          .evaluate((audio) =>
            audio instanceof HTMLAudioElement ? audio.currentTime : 0,
          ),
      )
      .toBeGreaterThan(0);
    await pause.focus();
    await pause.press("Enter");
    await expect(
      page.getByRole("button", { name: "Nyalakan musik" }),
    ).toBeVisible();
    await expect(page.locator("audio")).toHaveJSProperty("paused", true);

    // External resume (lock-screen / headset media controls) must sync the icon.
    await page
      .locator("audio")
      .evaluate((audio) => (audio as HTMLAudioElement).play());
    await expect(
      page.getByRole("button", { name: "Matikan musik" }),
    ).toBeVisible();
  });

  test("opens from the framed photo into the full hero when motion is enabled", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(invitationPath);
    await page.getByRole("button", { name: "Buka undangan" }).click();
    const flow = page.locator(".invitation-opening-flow");
    await expect(flow).toHaveAttribute("data-motion", "full");
    await expect(flow).toHaveAttribute("data-stage", "opening");
    await expect(page.locator(".invitation-hero")).toHaveCSS(
      "background-color",
      "rgb(20, 39, 55)",
    );
    await expect(page.locator(".invitation-hero-media > img")).toHaveCSS(
      "animation-name",
      "invitation-hero-unveil",
    );
    await expect(flow).toHaveAttribute("data-stage", "content");
  });

  test("pauses when the invitation is hidden and resumes only previously playing music", async ({
    page,
  }) => {
    await page.goto(musicPath);
    await page.getByRole("button", { name: "Buka undangan" }).click();
    await page.getByRole("button", { name: "Putar musik" }).click();
    const audio = page.locator("audio");
    const currentTime = () =>
      audio.evaluate((node) =>
        node instanceof HTMLAudioElement ? node.currentTime : 0,
      );
    const pause = page.getByRole("button", { name: "Matikan musik" });
    const play = page.getByRole("button", { name: "Nyalakan musik" });
    await expect(pause).toBeVisible();
    await expect.poll(currentTime).toBeGreaterThan(0);
    await setInvitationHidden(page, true);
    await expect(audio).toHaveJSProperty("paused", true);
    const pausedAt = await currentTime();
    expect(pausedAt).toBeGreaterThan(0);
    await setInvitationHidden(page, false);
    await expect(pause).toBeVisible();
    await expect.poll(currentTime).toBeGreaterThan(pausedAt);

    await pause.click();
    await expect(play).toBeVisible();
    await setInvitationHidden(page, true);
    await setInvitationHidden(page, false);
    await expect(audio).toHaveJSProperty("paused", true);
    await expect(play).toBeVisible();
  });

  test("does not restart music that was still waiting for its first audio data", async ({
    page,
  }) => {
    let releaseTrack!: () => void;
    const trackReady = new Promise<void>((resolve) => {
      releaseTrack = resolve;
    });
    await page.route("**/music/default", async (route) => {
      await trackReady;
      await route.continue();
    });
    try {
      await page.goto(musicPath);
      const audio = page.locator("audio");
      await audio.evaluate((node) => {
        if (!(node instanceof HTMLAudioElement))
          throw new Error("Missing audio");
        const play = node.play.bind(node);
        let attempts = 0;
        node.play = () => {
          const attempt = ++attempts;
          node.dataset.playAttempts = String(attempt);
          const playback = play();
          function markFirstAttemptSettled() {
            if (attempt === 1) node.dataset.firstPlaySettled = "true";
          }
          void playback.then(markFirstAttemptSettled, markFirstAttemptSettled);
          return playback;
        };
      });
      const requested = page.waitForRequest("**/music/default");
      await page.getByRole("button", { name: "Buka undangan" }).click();
      await page.getByRole("button", { name: "Putar musik" }).click();
      await requested;
      await expect(audio).toHaveJSProperty("paused", false);
      await expect(audio).toHaveJSProperty("currentTime", 0);
      await setInvitationHidden(page, true);
      await expect(audio).toHaveAttribute("data-first-play-settled", "true");
      await setInvitationHidden(page, false);
      expect(await audio.getAttribute("data-play-attempts")).toBe("1");
      await expect(audio).toHaveJSProperty("paused", true);

      releaseTrack();
      await page.getByRole("button", { name: "Nyalakan musik" }).click();
      await expect(
        page.getByRole("button", { name: "Matikan musik" }),
      ).toBeVisible();
    } finally {
      releaseTrack();
    }
  });

  test("keeps the invitation usable when playback is rejected", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () =>
        Promise.reject(new DOMException("Playback blocked", "NotAllowedError"));
    });
    await page.goto(musicPath);
    await page.getByRole("button", { name: "Buka undangan" }).click();
    await page.getByRole("button", { name: "Putar musik" }).click();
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
    await page.goto(musicPath);
    await page.getByRole("button", { name: "Buka undangan" }).click();
    await page.getByRole("button", { name: "Putar musik" }).click();
    const retry = page.getByRole("button", { name: "Nyalakan musik" });
    await expect(retry).toBeVisible();
    await expect(page.locator("audio")).toHaveJSProperty("paused", true);
    await retry.click();
    await expect(
      page.getByRole("button", { name: "Matikan musik" }),
    ).toBeVisible();
  });
});
