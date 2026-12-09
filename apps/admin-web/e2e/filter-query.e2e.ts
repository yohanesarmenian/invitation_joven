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

async function applied(page: Page, from: string) {
  await page.getByRole("button", { name: "Terapkan filter" }).click();
  await expect.poll(() => page.url()).not.toContain(from);
  const url = new URL(page.url());
  return url.pathname + url.search + url.hash;
}

test("invitation filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "list-owner@example.com");
  const from = "/invitations?side=GROOM";
  await page.goto(from);
  await chooseOption(page, "Status RSVP", "Belum menjawab");
  await chooseOption(page, "Pihak", "Semua pihak");
  await page.getByText("Filter lainnya", { exact: true }).click();
  await chooseOption(page, "Status undangan", "Aktif");
  await chooseOption(page, "Urutkan", "Nama A–Z");
  expect(await applied(page, from)).toBe(
    "/invitations?page=1&pageSize=25&sortBy=displayName&sortOrder=asc&status=ACTIVE&rsvpStatus=PENDING#invitation-results-heading",
  );
});

test("RSVP filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "rsvp-owner@example.com");
  const from = "/rsvps?side=BRIDE";
  await page.goto(from);
  await chooseOption(page, "Acara", rsvpEvents[1]!.name);
  await chooseOption(page, "Pihak", "Semua pihak");
  await chooseOption(page, "Urutkan", "Belum menjawab dahulu");
  expect(await applied(page, from)).toBe(
    `/rsvps?page=1&pageSize=25&sortBy=status&sortOrder=asc&eventId=${rsvpEvents[1]!.id}`,
  );
});

test("message filters keep the phase-1 query string", async ({ page }) => {
  await login(page, "message-owner@example.com");
  const from = "/messages?hidden=hidden";
  await page.goto(from);
  await chooseOption(page, "Status moderasi", "Semua ucapan");
  await chooseOption(page, "Urutkan", "Terlama");
  expect(await applied(page, from)).toBe(
    "/messages?page=1&pageSize=25&sortBy=createdAt&sortOrder=asc&hidden=all",
  );
});
