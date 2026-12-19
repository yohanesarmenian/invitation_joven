import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";

async function login(page: Page, email = "owner@example.com") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(heading(page, "Dashboard")).toBeVisible();
}
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });
const sidebarLink = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name, exact: true });

// The mock API has no event editor endpoints; one event is enough for both editors.
const eventId = "cccccccc-cccc-4ccc-8ccc-000000000001";
async function stubEventEditors(page: Pick<BrowserContext, "route">) {
  await page.route(/\/api\/admin\/event-management$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            items: [
              {
                id: eventId,
                slug: "resepsi",
                name: "Resepsi",
                description: null,
                venueName: null,
                address: null,
                googleMapsUrl: null,
                startsAt: null,
                endsAt: null,
                displayOrder: 0,
                version: 1,
                isActive: true,
                rsvpRequired: true,
                usage: { invitations: 0, rsvps: 0, checkins: 0 },
                overview: {
                  activeEligibleHouseholds: 0,
                  acceptedHouseholds: 0,
                  confirmedPeople: 0,
                  parking: "missing",
                  rundown: "missing",
                },
              },
            ],
          },
        })
      : route.fallback(),
  );
  await page.route(/\/api\/admin\/event-content\/[^/]+$/, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            eventId: route.request().url().split("/").at(-1),
            eventName: "Resepsi",
            eventIsActive: true,
            version: 1,
            publishedAt: null,
            assets: [],
            draft: { parking: null, rundown: null },
            published: { parking: null, rundown: null },
          },
        })
      : route.fallback(),
  );
}
async function dirtyEventForm(page: Page) {
  await sidebarLink(page, "Acara").click();
  await expect(heading(page, "Acara")).toBeVisible();
  await chooseRowAction(
    page.getByRole("row").filter({
      has: page.getByRole("rowheader").filter({ hasText: "Resepsi" }),
    }),
    "Ubah",
  );
  await page.getByLabel("Nama acara").fill("Resepsi keluarga");
}
const eventSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Ubah acara" });
const discardDialog = (page: Page) =>
  page.getByRole("alertdialog", {
    name: "Buang perubahan yang belum disimpan?",
  });

test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser page error");
  });
});

test("a slow sidebar navigation shows a skeleton before the page arrives", async ({
  page,
}) => {
  await login(page, "list-slow-navigation@example.com");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: 50_000,
    uploadThroughput: 50_000,
  });
  await sidebarLink(page, "Undangan").click();
  await expect(page.locator("main [data-slot=skeleton]").first()).toBeVisible();
  await expect(heading(page, "Dashboard")).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  // Dev-mode payloads are large; lift the throttle once the skeleton is proven.
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await expect(heading(page, "Undangan")).toBeVisible();
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(25);
  await expect(page.locator("main [data-slot=skeleton]")).toHaveCount(0);
});

test("sidebar moves between the dashboard and event editors without a document load", async ({
  page,
}) => {
  await stubEventEditors(page);
  await login(page);
  // The dev server may reload a route it compiles for the first time; compile them up front.
  for (const path of ["/events", "/event-content", "/"]) await page.goto(path);
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  for (const name of ["Acara", "Materi Acara", "Dashboard"]) {
    await sidebarLink(page, name).click();
    await expect(heading(page, name)).toBeVisible();
  }
  expect(documents).toEqual([]);
});

test("a dirty event form asks before any in-app exit; a clean one never does", async ({
  page,
}) => {
  await stubEventEditors(page);
  await login(page);
  // Clean editor: no prompt.
  await sidebarLink(page, "Acara").click();
  await expect(heading(page, "Acara")).toBeVisible();
  await sidebarLink(page, "Undangan").click();
  await expect(heading(page, "Undangan")).toBeVisible();
  await expect(discardDialog(page)).toHaveCount(0);

  // The sheet is modal, so closing it is the in-app exit; it asks first.
  await dirtyEventForm(page);
  await eventSheet(page)
    .getByRole("button", { name: "Batal", exact: true })
    .click();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Batal" }).click();
  await expect(discardDialog(page)).toHaveCount(0);
  await expect(page.getByLabel("Nama acara")).toHaveValue("Resepsi keluarga");
  await page.keyboard.press("Escape");
  await discardDialog(page).getByRole("button", { name: "Buang" }).click();
  await expect(eventSheet(page)).toHaveCount(0);
  await sidebarLink(page, "Undangan").click();
  await expect(heading(page, "Undangan")).toBeVisible();
  await expect(discardDialog(page)).toHaveCount(0);

  await dirtyEventForm(page);
  await page.goBack();
  await expect(discardDialog(page)).toBeVisible();
  await discardDialog(page).getByRole("button", { name: "Batal" }).click();
  await expect(page).toHaveURL(/\/events/);
  await expect(page.getByLabel("Nama acara")).toHaveValue("Resepsi keluarga");
  await page.goBack();
  await discardDialog(page).getByRole("button", { name: "Buang" }).click();
  await expect(heading(page, "Undangan")).toBeVisible();

  // Tab close and refresh keep the browser's own prompt.
  await dirtyEventForm(page);
  const prompt = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  expect((await prompt).type()).toBe("beforeunload");
});

test("Buang after Back still discards when the tab opened straight on Acara", async ({
  page,
  context,
}) => {
  await login(page);
  await stubEventEditors(context);
  // A link opened in a new tab has no page under Acara, only the guard's own entry.
  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    page.evaluate(() => window.open("/events", "_blank")),
  ]);
  await chooseRowAction(
    tab.getByRole("row").filter({
      has: tab.getByRole("rowheader").filter({ hasText: "Resepsi" }),
    }),
    "Ubah",
  );
  await tab.getByLabel("Nama acara").fill("Resepsi keluarga");
  await tab.goBack();
  await discardDialog(tab).getByRole("button", { name: "Buang" }).click();
  await expect
    .poll(() =>
      tab
        .getByLabel("Nama acara")
        .inputValue({ timeout: 500 })
        .catch(() => "gone"),
    )
    .not.toBe("Resepsi keluarga");
  await expect(heading(tab, "Acara")).toBeVisible();
});

test("the invitation list skeleton holds the table's place", async ({
  page,
}) => {
  await login(page, "list-slow-shift@example.com");
  await sidebarLink(page, "Undangan").click();
  // The skeleton leaves as soon as the table lands, so see it visible and measure it in one step.
  const visibleSkeletonTop = await page.waitForFunction(
    () =>
      [...document.querySelectorAll("main [data-slot=table-skeleton]")]
        .find((skeleton) => skeleton.checkVisibility())
        ?.getBoundingClientRect().y,
  );
  const before = (await visibleSkeletonTop.jsonValue())!;
  const table = page.locator("main table");
  await expect(table).toBeVisible();
  await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
  const after = (await table.boundingBox())!.y;
  expect(Math.abs(after - before)).toBeLessThanOrEqual(8);
});
