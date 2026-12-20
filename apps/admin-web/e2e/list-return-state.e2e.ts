import { expect, test, type Page } from "@playwright/test";
import { openDetailTab } from "./helpers/detail-tab";
import { chooseRowAction } from "./helpers/row-menu";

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

const here = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const crumbs = (page: Page) =>
  page.getByRole("navigation", { name: "Lokasi halaman" });
const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Navigasi utama" });

// Canonical list URLs (what each list's own href builder writes): a search or filter on page 2 of each list.
// Pengiriman pages by 100, so the mock seeds 105 "Household" rows for return-* logins.
const journeys = [
  {
    label: "Undangan",
    email: "return-invitations@example.com",
    list: "/invitations?page=2&pageSize=10&sortBy=displayName&sortOrder=asc&status=ACTIVE&search=Household",
    detail: "/invitations/",
    opened: "Household 23",
    fallback: { label: "Undangan", href: "/invitations" },
  },
  {
    label: "RSVP",
    email: "return-rsvps@example.com",
    list: "/rsvps?page=2&pageSize=5&sortBy=status&sortOrder=asc&search=Household+0",
    detail: "/rsvps/",
    opened: "Ringkasan RSVP",
    fallback: { label: "RSVP", href: "/rsvps" },
  },
  {
    label: "Ucapan",
    email: "return-messages@example.com",
    list: "/messages?page=2&pageSize=5&sortBy=createdAt&sortOrder=asc&hidden=visible",
    detail: "/invitations/",
    opened: "Household 09",
    fallback: { label: "Undangan", href: "/invitations" },
  },
  {
    label: "Pengiriman",
    email: "return-distribution@example.com",
    list: "/pengiriman?page=2&search=Household&status=PENDING",
    detail: "/invitations/",
    opened: "Household 01",
    fallback: { label: "Undangan", href: "/invitations" },
  },
];

// Row links that open a detail (Pengiriman shows a sender overview table first).
const rowLinks = (page: Page, detail: string) =>
  page.getByRole("rowheader").locator(`a[href^="${detail}"]`);

async function openFirstRow(page: Page, detail: string) {
  await rowLinks(page, detail).first().click();
  await expect
    .poll(() => new URL(page.url()).pathname)
    .toMatch(new RegExp(`^${detail}[^/]+$`));
  return new URL(page.url()).pathname;
}

for (const journey of journeys) {
  test(`${journey.label}: breadcrumb, sidebar and Back return to the same list state`, async ({
    page,
  }) => {
    await login(page, journey.email);
    await page.goto(journey.list);
    const rows = rowLinks(page, journey.detail);
    await expect(rows.first()).toBeVisible();
    const shown = await rows.allTextContents();
    // Page 2 of the search or filter: page 1 has no previous-page link.
    await expect(
      page.getByRole("link", { name: "Halaman sebelumnya", exact: true }),
    ).toBeVisible();
    const sameList = async () => {
      await expect.poll(() => here(page)).toBe(journey.list);
      await expect(rows).toHaveText(shown);
    };
    // The row opens a loaded detail, not a not-found or retry state.
    const detailShown = () =>
      expect(
        page.getByRole("heading", { name: journey.opened, exact: true }),
      ).toBeVisible();
    const openRow = async () => {
      const path = await openFirstRow(page, journey.detail);
      await detailShown();
      return path;
    };

    const detailPath = await openRow();
    await crumbs(page)
      .getByRole("link", { name: journey.label, exact: true })
      .click();
    await sameList();

    await openRow();
    const link = sidebar(page).getByRole("link", {
      name: journey.label,
      exact: true,
    });
    await expect(link).toHaveAttribute("aria-current", "page");
    await link.click();
    await sameList();

    await openRow();
    await page.goBack();
    await sameList();

    // Entering the detail directly keeps the plain section fallback.
    await page.goto(detailPath);
    await detailShown();
    await expect(
      crumbs(page).getByRole("link", {
        name: journey.fallback.label,
        exact: true,
      }),
    ).toHaveAttribute("href", journey.fallback.href);
    await expect(
      sidebar(page).getByRole("link", { name: journey.label, exact: true }),
    ).toHaveAttribute("href", journey.list.split("?")[0]!);
  });
}

test("the return target survives edit, cancel and save on the invitation detail", async ({
  page,
}) => {
  const { list, detail } = journeys[0]!;
  await login(page, "return-edit@example.com");
  await page.goto(list);
  const detailPath = await openFirstRow(page, detail);

  await chooseRowAction(page.getByRole("main"), "Ubah");
  await expect
    .poll(() => new URL(page.url()).pathname)
    .toBe(`${detailPath}/edit`);
  await page.getByRole("link", { name: "Batal", exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe(detailPath);
  await crumbs(page)
    .getByRole("link", { name: "Undangan", exact: true })
    .click();
  await expect.poll(() => here(page)).toBe(list);

  await openFirstRow(page, detail);
  await chooseRowAction(page.getByRole("main"), "Ubah");
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await page
    .getByLabel("Catatan internal", { exact: true })
    .fill("Synthetic return note");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page).toHaveURL(/[?&]updated=1/);
  await crumbs(page)
    .getByRole("link", { name: "Undangan", exact: true })
    .click();
  await expect.poll(() => here(page)).toBe(list);
});

test("the invitee reload link on the detail keeps the return target", async ({
  page,
}) => {
  const { list, detail } = journeys[0]!;
  await login(page, "return-reload@example.com");
  await page.goto(list);
  const detailPath = await openFirstRow(page, detail);
  await openDetailTab(page, "Tamu");
  const reload = `${detailPath}?tab=tamu&back=${encodeURIComponent(list)}`;
  const link = page
    .getByRole("link", { name: "Muat ulang detail terbaru" })
    .first();
  await expect(link).toHaveAttribute("href", reload);
  await link.click();
  await expect.poll(() => here(page)).toBe(reload);
  await crumbs(page)
    .getByRole("link", { name: "Undangan", exact: true })
    .click();
  await expect.poll(() => here(page)).toBe(list);
});

test("explicit clear still drops the restored filters", async ({ page }) => {
  await login(page, "return-clear@example.com");
  for (const { list, detail, label } of [journeys[0]!, journeys[3]!]) {
    await page.goto(list);
    await openFirstRow(page, detail);
    await sidebar(page).getByRole("link", { name: label, exact: true }).click();
    await expect.poll(() => here(page)).toBe(list);
    await page.getByRole("link", { name: "Hapus filter" }).click();
    await expect.poll(() => here(page)).toBe(list.split("?")[0]);
  }
});

test("a return target that is not a supported list is ignored", async ({
  page,
}) => {
  await login(page, "return-hostile@example.com");
  const detail = "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
  for (const back of [
    "https://evil.example/invitations",
    "//evil.example/invitations",
    "/rsvps?page=2",
    "/invitations?unknown=1",
    "/settings/staff",
  ]) {
    await page.goto(`${detail}?back=${encodeURIComponent(back)}`);
    await expect(
      crumbs(page).getByRole("link", { name: "Undangan", exact: true }),
    ).toHaveAttribute("href", "/invitations");
  }
});
