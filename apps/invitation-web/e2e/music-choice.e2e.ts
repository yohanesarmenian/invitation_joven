import { expect, test, type Page } from "@playwright/test";

// Local literals: importing the mock module would start its HTTP listener.
const musicPath = "/i/" + "M".repeat(43);
const silentPath = "/i/" + "S".repeat(43);
const noMusicPath = "/i/" + "A".repeat(43);

const viewports = [
  { name: "desktop", viewport: { width: 1280, height: 800 }, hasTouch: false },
  {
    name: "narrow mobile",
    viewport: { width: 320, height: 640 },
    hasTouch: true,
  },
];

function trackRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/music/default")) requests.push(request.url());
  });
  return requests;
}

const stage = (page: Page) => page.locator(".invitation-opening-flow");
const choice = (page: Page) =>
  page.getByRole("dialog", { name: "Undangan ini dilengkapi musik" });
const audioPaused = (page: Page) =>
  page.locator("audio").evaluate((node) => (node as HTMLAudioElement).paused);

for (const { name, viewport, hasTouch } of viewports) {
  test.describe(`music choice on ${name}`, () => {
    test.use({ viewport, hasTouch });

    async function press(page: Page, label: string) {
      const button = page.getByRole("button", { name: label });
      if (hasTouch) await button.tap();
      else await button.click();
    }

    test("asks before playing and starts music from the play choice", async ({
      page,
    }) => {
      const requests = trackRequests(page);
      await page.goto(musicPath);
      await expect(
        page.getByRole("button", { name: "Buka undangan" }),
      ).toBeEnabled();
      const historyLength = await page.evaluate(() => history.length);

      await press(page, "Buka undangan");
      const dialog = choice(page);
      await expect(dialog).toBeVisible();
      await expect(stage(page)).toHaveAttribute("data-stage", "closed");
      expect(requests).toHaveLength(0);
      expect(await audioPaused(page)).toBe(true);

      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      for (const label of ["Putar musik", "Lanjut tanpa musik"]) {
        const button = dialog.getByRole("button", { name: label });
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }

      await press(page, "Putar musik");
      await expect(dialog).toBeHidden();
      await expect(stage(page)).toHaveAttribute("data-stage", "content");
      const pause = page.getByRole("button", { name: "Matikan musik" });
      await expect(pause).toBeVisible();
      await expect.poll(() => audioPaused(page)).toBe(false);
      expect(await page.evaluate(() => history.length)).toBe(historyLength);

      await pause.click();
      await expect(
        page.getByRole("button", { name: "Nyalakan musik" }),
      ).toBeVisible();
      expect(await audioPaused(page)).toBe(true);
      await page.getByRole("button", { name: "Nyalakan musik" }).click();
      await expect(pause).toBeVisible();
    });

    test("continues without music and keeps the toggle for later", async ({
      page,
    }) => {
      const requests = trackRequests(page);
      await page.goto(musicPath);
      await press(page, "Buka undangan");
      await press(page, "Lanjut tanpa musik");
      await expect(choice(page)).toBeHidden();
      await expect(stage(page)).toHaveAttribute("data-stage", "content");
      const play = page.getByRole("button", { name: "Nyalakan musik" });
      await expect(play).toBeVisible();
      expect(requests).toHaveLength(0);
      expect(await audioPaused(page)).toBe(true);

      await play.click();
      await expect(
        page.getByRole("button", { name: "Matikan musik" }),
      ).toBeVisible();
      await expect.poll(() => audioPaused(page)).toBe(false);
    });

    test("opens the invitation when playback is blocked", async ({ page }) => {
      await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = () =>
          Promise.reject(
            new DOMException("Playback blocked", "NotAllowedError"),
          );
      });
      await page.goto(musicPath);
      await press(page, "Buka undangan");
      await press(page, "Putar musik");
      await expect(choice(page)).toBeHidden();
      await expect(stage(page)).toHaveAttribute("data-stage", "content");
      await expect(
        page.getByRole("button", { name: "Nyalakan musik" }),
      ).toBeVisible();
      await expect(page.locator(".invitation-opening-content")).toBeFocused();
    });

    for (const [kind, path] of [
      ["missing", noMusicPath],
      ["silent", silentPath],
    ] as const) {
      test(`opens directly when the soundtrack is ${kind}`, async ({
        page,
      }) => {
        const requests = trackRequests(page);
        await page.goto(path);
        await press(page, "Buka undangan");
        await expect(stage(page)).toHaveAttribute("data-stage", "content");
        await expect(choice(page)).toHaveCount(0);
        await expect(page.locator(".invitation-music-toggle")).toHaveCount(0);
        expect(requests).toHaveLength(0);
      });
    }
  });
}

test("keyboard: Escape returns focus to the envelope, then a choice opens", async ({
  page,
}) => {
  await page.goto(musicPath);
  const open = page.getByRole("button", { name: "Buka undangan" });
  await expect(open).toBeEnabled();
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = choice(page);
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Putar musik" }),
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await expect(stage(page)).toHaveAttribute("data-stage", "closed");
  expect(await audioPaused(page)).toBe(true);

  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Lanjut tanpa musik" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(stage(page)).toHaveAttribute("data-stage", "content");
  await expect(
    page.getByRole("button", { name: "Nyalakan musik" }),
  ).toBeVisible();
});

test("Back returns to the message source after choosing music", async ({
  page,
  baseURL,
}) => {
  const source = "https://messages.example.test/chat";
  const url = new URL(musicPath, baseURL!).href;
  await page.route(source, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<a href="' + url + '">Buka tautan pernikahan</a>',
    }),
  );
  await page.goto(source);
  await page.getByRole("link", { name: "Buka tautan pernikahan" }).click();
  const historyLength = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await page.getByRole("button", { name: "Putar musik" }).click();
  await expect(stage(page)).toHaveAttribute("data-stage", "content");
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await expect(page).toHaveURL(url);

  await page.goBack();
  await expect(page).toHaveURL(source);
  await expect(
    page.getByRole("link", { name: "Buka tautan pernikahan" }),
  ).toBeVisible();
});
