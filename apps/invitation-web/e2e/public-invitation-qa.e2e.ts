import { MOCK_API_ORIGIN } from "./harness";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

// Test-only credentials. Kept as local literals (not imported from the mock) so
// importing this file never starts the mock's HTTP listener inside a worker.
const TEST_PUBLIC_CREDENTIAL = "A".repeat(43);
const TEST_UNAVAILABLE_CREDENTIAL = "B".repeat(43);
const TEST_MALFORMED_CREDENTIAL = "C".repeat(43);
const TEST_MUSIC_CREDENTIAL = "M".repeat(43);

const MOCK_API_BASE_URL = MOCK_API_ORIGIN;

// The invitation must not insert an intermediate entry when opened from a message.
test("Back returns directly to the source of a valid shared invitation", async ({
  page,
  baseURL,
}) => {
  const source = "https://messages.example.test/chat";
  const url = new URL(SUCCESS_PATH, baseURL!).href;
  await page.route(source, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<a href="' + url + '">Buka tautan pernikahan</a>',
    }),
  );
  await page.goto(source);
  await page.getByRole("link", { name: "Buka tautan pernikahan" }).click();
  await advanceToContent(page);
  await expect(page).toHaveURL(url);
  await page.goBack();
  await expect(page).toHaveURL(source);
  await expect(
    page.getByRole("link", { name: "Buka tautan pernikahan" }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(url);
  await expect(
    page.getByRole("heading", { name: "Undangan tidak tersedia" }),
  ).toHaveCount(0);
  await expect(page.locator(".invitation-opening-flow")).toBeVisible();
});

const SUCCESS_PATH = `/i/${TEST_PUBLIC_CREDENTIAL}`;
const UNAVAILABLE_PATH = `/i/${TEST_UNAVAILABLE_CREDENTIAL}`;
const MALFORMED_PATH = `/i/${TEST_MALFORMED_CREDENTIAL}`;
const MUSIC_PATH = `/i/${TEST_MUSIC_CREDENTIAL}`;

// Current owner contract: full-viewport canvas, centered readable sections.
// See docs/UI-UX-SPEC.md, Responsive Strategy, and FIGMA-FIDELITY.md.
const CONTENT_MAX_WIDTHS = [
  [".invitation-header", 900],
  [".couple-section", 1040],
  [".wedding-date-section", 800],
  [".events-section", 1040],
  [".dress-code-section", 640],
  [".rsvp-information-section", 780],
  [".guest-message-section", 720],
  [".event-countdown", 620],
  [".gallery-mosaic", 1200],
  [".quote-section", 900],
] as const;
// Sub-pixel / rounding tolerance. Geometry is asserted loosely on purpose.
const TOLERANCE = 2;

const VIEWPORTS = [
  { width: 320, height: 800 },
  { width: 375, height: 800 },
  { width: 412, height: 800 },
  { width: 480, height: 800 },
  { width: 768, height: 900 },
  { width: 1280, height: 900 },
];

// Representative visible elements, including the overflow-clipped surface and
// the closing section. `.public-invitation-surface` sets `overflow-x: hidden`,
// so document scrollWidth alone would not catch inner clipping.
const REPRESENTATIVE_SELECTORS = [
  ".public-invitation-page",
  ".public-invitation-surface",
  ".event-card",
  ".map-link",
  ".invitation-footer",
];

async function resetMockRequestCount(
  request: APIRequestContext,
): Promise<void> {
  const response = await request.post(`${MOCK_API_BASE_URL}/__reset`);
  expect(response.status()).toBe(204);
}

async function readMockRequestCount(
  request: APIRequestContext,
): Promise<number> {
  const response = await request.get(`${MOCK_API_BASE_URL}/__count`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { count: number }).count;
}

async function advanceToContent(
  page: Page,
  musicChoice?: "Lanjut tanpa musik",
): Promise<void> {
  await page.getByRole("button", { name: "Buka undangan" }).click();
  if (musicChoice)
    await page.getByRole("button", { name: musicChoice }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await expect(page.getByRole("heading", { name: "Test Guest" })).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await resetMockRequestCount(request);
});

for (const viewport of VIEWPORTS) {
  test(`stays within the ${viewport.width}px viewport with no horizontal overflow`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto(SUCCESS_PATH);
    await advanceToContent(page);

    const documentOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(documentOverflow.scrollWidth).toBeLessThanOrEqual(
      documentOverflow.innerWidth + 1,
    );

    for (const selector of REPRESENTATIVE_SELECTORS) {
      const elements = page.locator(selector);
      const count = await elements.count();
      expect(count, `${selector} should be present`).toBeGreaterThan(0);

      for (let index = 0; index < count; index += 1) {
        const box = await elements.nth(index).boundingBox();
        expect(box, `${selector}[${index}] should have a box`).not.toBeNull();
        expect(
          box!.x,
          `${selector}[${index}] starts left of the viewport`,
        ).toBeGreaterThanOrEqual(-TOLERANCE);
        expect(
          box!.x + box!.width,
          `${selector}[${index}] extends past the viewport`,
        ).toBeLessThanOrEqual(viewport.width + TOLERANCE);
      }
    }

    for (const selector of [
      ".invitation-opening-flow",
      ".public-invitation-surface",
    ]) {
      const frameBox = await page.locator(selector).boundingBox();
      expect(frameBox, `${selector} should have a box`).not.toBeNull();
      expect(
        Math.abs(frameBox!.width - viewport.width),
        `${selector} should fill the viewport`,
      ).toBeLessThanOrEqual(TOLERANCE);
      expect(
        Math.abs(frameBox!.x + frameBox!.width / 2 - viewport.width / 2),
        `${selector} should stay horizontally centered`,
      ).toBeLessThanOrEqual(TOLERANCE);
    }

    if (viewport.width >= 700) {
      for (const [selector, maxWidth] of CONTENT_MAX_WIDTHS) {
        const section = page.locator(selector);
        await expect(section).toHaveCount(1);
        const box = await section.boundingBox();
        expect(box, `${selector} should have a box`).not.toBeNull();
        expect(
          box!.width,
          `${selector} should retain its readable width`,
        ).toBeLessThanOrEqual(Math.min(viewport.width, maxWidth) + TOLERANCE);
        expect(
          Math.abs(box!.x + box!.width / 2 - viewport.width / 2),
          `${selector} should stay horizontally centered`,
        ).toBeLessThanOrEqual(TOLERANCE);
      }
    }

    // Synthetic guest data with the current reviewed presentation assets.
    await page.screenshot({
      path: testInfo.outputPath(`invitation-${viewport.width}.png`),
      fullPage: true,
    });
  });
}

for (const key of ["Enter", "Space"]) {
  test(`the opening control is a real button and ${key} alone completes the flow`, async ({
    page,
  }) => {
    await page.goto(SUCCESS_PATH);

    const openButton = page.getByRole("button", { name: "Buka undangan" });
    const content = page.locator(".invitation-opening-content");

    await expect(openButton).toBeVisible();
    await expect(openButton).toBeEnabled();
    expect(await openButton.evaluate((element) => element.tagName)).toBe(
      "BUTTON",
    );

    let reachedOpenButton = false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await page.keyboard.press("Tab");

      if (
        await openButton.evaluate(
          (element) => element === document.activeElement,
        )
      ) {
        reachedOpenButton = true;
        break;
      }
    }
    expect(reachedOpenButton, "Tab should reach the Buka undangan button").toBe(
      true,
    );

    await page.keyboard.press(key);

    await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
      "data-stage",
      "content",
    );
    await expect(
      page.getByRole("heading", { name: "Test Guest" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        content.evaluate((element) => element === document.activeElement),
      )
      .toBe(true);
  });
}

test("reduced motion reaches focused content with one activation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(SUCCESS_PATH);

  await page.getByRole("button", { name: "Buka undangan" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await expect(page.locator(".invitation-opening-content")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Test Guest" })).toBeVisible();
  await expect(page.getByText("Test Church")).toBeVisible();
  await expect(page.getByText("Test Ballroom")).toBeVisible();
});

test("floating RSVP waits for scrolling and moves keyboard focus only on activation", async ({
  page,
}) => {
  await page.goto(SUCCESS_PATH);
  const content = page.locator(".invitation-opening-content");
  const rsvp = page.getByRole("link", { name: "Konfirmasi kehadiran" });
  const heading = page.getByRole("heading", {
    name: "Konfirmasi Kehadiran & Informasi Makanan",
  });

  await expect(content).toHaveAttribute("inert", "");
  await expect(page.locator(".invitation-hero").getByRole("link")).toHaveCount(
    0,
  );
  await expect(content).not.toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await advanceToContent(page);
  await expect(content).toBeFocused();
  await expect(heading).not.toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(rsvp).toBeHidden();
  await expect(page.locator(".invitation-hero").getByRole("link")).toHaveCount(
    0,
  );
  await page
    .locator("#couple-title")
    .evaluate((element) => element.scrollIntoView());

  await expect(rsvp).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(rsvp).toBeFocused();
  await expect(rsvp).toHaveCSS("outline-style", "solid");
  await expect(heading).not.toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(heading).toHaveCSS("outline-style", "solid");
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toBeVisible();
});

test.describe("touch RSVP navigation", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("floating RSVP fits narrow mobile and jumps instantly with reduced motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(MUSIC_PATH);
    await advanceToContent(page, "Lanjut tanpa musik");
    await page
      .locator("#couple-title")
      .evaluate((element) => element.scrollIntoView());
    const rsvp = page.getByRole("link", { name: "Konfirmasi kehadiran" });
    const heading = page.getByRole("heading", {
      name: "Konfirmasi Kehadiran & Informasi Makanan",
    });
    await expect(rsvp).toBeInViewport({ ratio: 1 });
    expect((await rsvp.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => {
      // Record the position in the same event, before any animated scroll.
      document.addEventListener(
        "click",
        () => {
          const heading = document.getElementById("rsvp-title")!;
          heading.dataset.topAfterClick = String(
            heading.getBoundingClientRect().top,
          );
        },
        { once: true },
      );
    });
    await rsvp.tap();
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(heading).toHaveCSS("outline-style", "solid");
    const top = Number(await heading.getAttribute("data-top-after-click"));
    const music = await page.locator(".invitation-music-toggle").boundingBox();
    expect(top).toBeGreaterThan((music?.y ?? 0) + (music?.height ?? 0));
    expect(top).toBeLessThanOrEqual(69);
  });

  test("backward keyboard focus is never hidden under the music control", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(MUSIC_PATH);
    await advanceToContent(page, "Lanjut tanpa musik");
    const music = (await page
      .locator(".invitation-music-toggle")
      .boundingBox())!;
    await page.evaluate(() => {
      const tabbable = [
        ...document.querySelectorAll<HTMLElement>("a[href], button, input"),
      ].filter((element) => element.checkVisibility());
      tabbable.at(-1)!.focus();
    });
    for (let step = 0; step < 15; step += 1) {
      await page.keyboard.press("Shift+Tab");
      const focused = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        if (element === document.body) return null;
        if (element.closest(".invitation-music-toggle")) return null;
        const { top, left, right } = element.getBoundingClientRect();
        return { top, left, right, label: element.outerHTML.slice(0, 80) };
      });
      if (
        !focused ||
        focused.right <= music.x ||
        focused.left >= music.x + music.width
      )
        continue;
      expect(focused.top, focused.label).toBeGreaterThanOrEqual(
        music.y + music.height,
      );
    }
  });
});

test("unavailable invitation renders the generic not-found UI without leaking details", async ({
  page,
  request,
}) => {
  const navigation = await page.goto(UNAVAILABLE_PATH);

  await expect(
    page.getByRole("heading", { name: "Undangan tidak tersedia" }),
  ).toBeVisible();
  await expect(
    page.getByText("Silakan periksa kembali tautan undangan Anda."),
  ).toBeVisible();

  expect(navigation?.status()).toBe(404);
  expect(await readMockRequestCount(request)).toBe(1);

  const visibleText = await page.locator("body").innerText();
  for (const secret of [
    TEST_UNAVAILABLE_CREDENTIAL,
    "INVITATION_NOT_AVAILABLE",
    "archived",
    "expired",
    "Test Household",
    "Holy Matrimony Test",
    "Reception Test",
    "Test Church",
    "Test Ballroom",
  ]) {
    expect(visibleText).not.toContain(secret);
  }
});

test("Coba lagi on the error page fetches the invitation again from the server", async ({
  page,
  request,
}) => {
  const outage = (failing: boolean) =>
    request.post(`${MOCK_API_BASE_URL}/__invitation-failure`, {
      data: { failing },
    });
  expect((await outage(true)).ok()).toBe(true);
  await page.goto(SUCCESS_PATH);
  await expect(
    page.getByRole("heading", { name: "Undangan belum bisa dimuat" }),
  ).toBeVisible();
  const failedReads = await readMockRequestCount(request);

  expect((await outage(false)).ok()).toBe(true);
  await page.getByRole("button", { name: "Coba lagi" }).click();

  await expect(
    page.getByRole("button", { name: "Buka undangan" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Undangan belum bisa dimuat" }),
  ).toHaveCount(0);
  expect(await readMockRequestCount(request)).toBeGreaterThan(failedReads);
});

test("malformed 200 reaches the error boundary and never becomes not-found", async ({
  page,
  request,
}) => {
  await page.goto(MALFORMED_PATH);

  await expect(
    page.getByRole("heading", { name: "Undangan belum bisa dimuat" }),
  ).toBeVisible();
  await expect(
    page.getByText("Silakan coba lagi sebentar lagi."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Undangan tidak tersedia" }),
  ).toBeHidden();

  expect(await readMockRequestCount(request)).toBe(1);

  const visibleText = await page.locator("body").innerText();
  for (const secret of [
    TEST_MALFORMED_CREDENTIAL,
    "not-an-array",
    "INVITATION_NOT_AVAILABLE",
    "Test Household",
    "Test Church",
  ]) {
    expect(visibleText).not.toContain(secret);
  }
});
