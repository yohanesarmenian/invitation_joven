import { expect, test, type Page } from "@playwright/test";
import { chooseOption } from "./helpers/choose-option";
import { rsvpEvents } from "../tests/rsvp-fixtures";

// Review Focus 1: the filter forms must keep producing the phase-1 query strings, "all" options included.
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

// Filters apply themselves; poll until the last change has landed in the URL.
async function settlesOn(page: Page, expected: string) {
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return url.pathname + url.search + url.hash;
    })
    .toBe(expected);
}

test("invitation filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations?side=GROOM");
  await page
    .getByRole("navigation", { name: "Status RSVP" })
    .getByRole("link", { name: /^Belum menjawab/ })
    .click();
  await expect(page).toHaveURL(/rsvpStatus=PENDING/);
  await chooseOption(page, "Pihak", "Semua pihak");
  await page.getByRole("button", { name: /^Filter lainnya/ }).click();
  await chooseOption(page, "Status undangan", "Aktif");
  await page.keyboard.press("Escape");
  await chooseOption(page, "Urutkan", "Nama A–Z");
  await settlesOn(
    page,
    "/invitations?page=1&pageSize=25&sortBy=displayName&sortOrder=asc&status=ACTIVE&rsvpStatus=PENDING",
  );
});

test("RSVP filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "rsvp-owner@example.com");
  await page.goto("/rsvps?side=BRIDE");
  await chooseOption(page, "Acara", rsvpEvents[1]!.name);
  await chooseOption(page, "Pihak", "Semua pihak");
  await chooseOption(page, "Urutkan", "Belum menjawab dahulu");
  await settlesOn(
    page,
    `/rsvps?page=1&pageSize=25&sortBy=status&sortOrder=asc&eventId=${rsvpEvents[1]!.id}`,
  );
});

test("message filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "message-owner@example.com");
  await page.goto("/messages?hidden=hidden");
  await chooseOption(page, "Status moderasi", "Semua ucapan");
  await chooseOption(page, "Urutkan", "Terlama");
  await settlesOn(
    page,
    "/messages?page=1&pageSize=25&sortBy=createdAt&sortOrder=asc&hidden=all",
  );
});

// O6: one focus outline, a real search field, and filters that apply themselves.
test("the focused search field draws one outline around the whole group", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  const search = page.locator("input[name=search]");
  await expect(search).toHaveAttribute("type", "search");
  await expect(search).toHaveAttribute("autocomplete", "off");
  await expect(search).toBeEnabled();
  await search.focus();
  const group = search.locator("xpath=ancestor::*[@data-slot='input-group']");
  const outline = (locator: typeof search) =>
    locator.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(await outline(search)).toBe("none");
  expect(await outline(group)).not.toBe("none");
});

test("choosing a filter applies it without a submit click", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await chooseOption(page, "Pihak", "Mempelai Pria");
  await expect(page).toHaveURL(/[?&]side=GROOM(&|$)/);
  await expect(
    page.getByRole("button", { name: "Terapkan filter" }),
  ).toHaveCount(0);
});

test("typing a search navigates once, after the typing stops", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  const urls: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) urls.push(frame.url());
  });
  await expect(page.locator("input[name=search]")).toBeEnabled();
  await page.locator("input[name=search]").pressSequentially("sar", {
    delay: 80,
  });
  await expect(page).toHaveURL(/[?&]search=sar(&|$)/);
  await page.waitForTimeout(800);
  expect(urls.filter((url) => url.includes("search="))).toHaveLength(1);
});

test("a search still being typed is dropped when Back moves the list", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await chooseOption(page, "Pihak", "Mempelai Pria");
  await expect(page).toHaveURL(/side=GROOM/);
  const search = page.getByRole("searchbox", { name: "Cari undangan" });
  await search.fill("zz");
  await page.goBack();
  await expect(page).toHaveURL(/\/invitations$/);
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/invitations$/);
  await expect(search).toHaveValue("");
});

test("a search still being typed is dropped by Hapus filter", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  await chooseOption(page, "Pihak", "Mempelai Pria");
  await expect(page).toHaveURL(/side=GROOM/);
  const search = page.getByRole("searchbox", { name: "Cari undangan" });
  await search.fill("zz");
  await page.getByRole("link", { name: "Hapus filter" }).click();
  await expect(page).toHaveURL(/\/invitations$/);
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/invitations$/);
  await expect(search).toHaveValue("");
});
