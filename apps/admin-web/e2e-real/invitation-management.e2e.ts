import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { chooseOption } from "../e2e/helpers/choose-option";
import { openDetailTab } from "../e2e/helpers/detail-tab";
import { interceptWhatsApp } from "../e2e/helpers/whatsapp";
import {
  chooseRowAction,
  openRowMenu,
  rowMenuTrigger,
} from "../e2e/helpers/row-menu";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

async function signIn(
  page: Page,
  fixture: Awaited<ReturnType<typeof createWorkflowFixture>>,
) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(`${origins.admin}/`);
}

test("OWNER invitation workspace filters saved sessions and shares only the current authorized link", async ({
  page,
  context,
}, testInfo) => {
  const fixture = await createWorkflowFixture();
  const code = randomUUID().slice(0, 8);
  const extraEventIds: string[] = [];
  try {
    const createEvent = async (name: string) => {
      const event = await fixture.prisma.event.create({
        data: {
          displayOrder: fixture.event.displayOrder + extraEventIds.length + 1,
          name,
          slug: `management-${randomUUID()}`,
        },
      });
      extraEventIds.push(event.id);
      return event;
    };
    await fixture.prisma.event.update({
      where: { id: fixture.event.id },
      data: { name: "Ceremony at North Hall" },
    });
    const otherEvent = await createEvent(
      "Additional wedding session " + "longname".repeat(15),
    );
    const third = await createEvent("Third session");
    const first = await fixture.household(`A Eligible household ${code}`, {
      pending: true,
    });
    const pair = await fixture.household(`B Pair household ${code}`);
    const legacy = await fixture.household(`C Legacy household ${code}`, {
      pending: true,
    });
    const archived = await fixture.household(`D Archived household ${code}`, {
      pending: true,
    });
    const zero = await fixture.household(`E Zero sessions ${code}`, {
      pending: true,
    });
    const last = await fixture.household(
      `Z ${"LongHousehold".repeat(12)} ${code}`,
      { pending: true },
    );
    await fixture.prisma.invitationEvent.createMany({
      data: [
        { invitationId: pair.id, eventId: otherEvent.id },
        { invitationId: legacy.id, eventId: otherEvent.id },
        { invitationId: legacy.id, eventId: third.id },
      ],
    });
    await fixture.prisma.invitationEvent.deleteMany({
      where: { invitationId: zero.id },
    });
    await fixture.prisma.invitation.update({
      where: { id: archived.id },
      data: {
        status: "ARCHIVED",
        archivedAt: new Date(),
      },
    });
    await fixture.prisma.invitation.update({
      where: { id: pair.id },
      data: {
        openCount: 1,
        lastOpenedAt: new Date(),
      },
    });
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(`${origins.admin}/`);

    const privateReads: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/public-url")) privateReads.push(path);
    });
    const baseQuery = `/invitations?search=${code}&sortBy=displayName&sortOrder=asc`;
    await page.goto(baseQuery);
    const results = page.getByRole("region", {
      name: "Hasil pencarian undangan",
    });
    const row = (name: string) =>
      results.getByRole("row").filter({ hasText: name });
    await expect(results).toContainText("1–6 dari 6 undangan");
    const overview = page.getByRole("group", {
      name: "Ringkasan undangan aktif",
    });
    const overviewBefore = await overview.innerText();
    await expect(row(legacy.name)).toContainText(
      "Undangan lama ini mencakup lebih dari dua acara",
    );
    await expect(
      (await openRowMenu(row(zero.name))).getByRole("menuitem", {
        name: "Periksa acara",
      }),
    ).toHaveAttribute(
      "href",
      // The detail link carries this list view (search and sort) as its way back.
      `/invitations/${zero.id}?back=${encodeURIComponent(
        `/invitations?page=1&pageSize=25&sortBy=displayName&sortOrder=asc&search=${code}`,
      )}#eligible-events-title`,
    );
    await page.keyboard.press("Escape");
    // Archived rows keep the same menu with sharing disabled.
    await expect(
      (await openRowMenu(row(archived.name))).getByRole("menuitem", {
        name: "Salin tautan",
      }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    expect(privateReads).toEqual([]);
    expect((await page.content()).includes(first.publicCredential)).toBe(false);

    for (const width of [320, 375, 412, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await expect(rowMenuTrigger(row(last.name))).toBeVisible();
      if (width >= 1280) {
        const bounds = await row(pair.name)
          .getByTestId("invitation-eligibility")
          .boundingBox();
        expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(150);
      }
      if (process.env.UX02_A2_SCREENSHOTS === "1") {
        await page.screenshot({
          path: testInfo.outputPath(`invitation-list-${width}.png`),
          fullPage: true,
        });
      }
    }
    await page.setViewportSize({ width: 768, height: 900 });
    const largeText = await page.addStyleTag({
      content: "html { font-size: 200% !important; }",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await largeText.evaluate((element) =>
      element.parentNode?.removeChild(element),
    );

    await page.getByRole("button", { name: /^Filter lainnya/ }).click();
    await chooseOption(page, "Kriteria acara", "Hanya acara terpilih");
    await chooseOption(page, "Acara", "Ceremony at North Hall");
    await chooseOption(page, "Acara kedua (opsional)", otherEvent.name);
    await chooseOption(page, "Riwayat pembukaan", "Sudah dibuka");
    await expect(page).toHaveURL(/opening=opened/);
    await expect(results).toContainText("1–1 dari 1 undangan");
    await expect(results.getByRole("link", { name: pair.name })).toBeVisible();
    await expect(overview).toHaveText(overviewBefore, { useInnerText: true });
    await page.reload();
    await page.getByRole("button", { name: /^Filter lainnya/ }).click();
    await expect(
      page.getByRole("combobox", { name: "Acara kedua (opsional)" }),
    ).toHaveText(otherEvent.name);
    await page.keyboard.press("Escape");

    await results.getByRole("link", { name: pair.name }).click();
    await openDetailTab(page, "Aktivitas");
    await expect(
      page.getByText("Kehadiran sesuai RSVP tersimpan"),
    ).toBeVisible();
    const events = page.getByRole("group", {
      name: "Pilihan acara baru",
    });
    await openDetailTab(page, "Tamu");
    await events.getByRole("checkbox", { name: otherEvent.name }).uncheck();
    // Unsaved choices survive a tab switch.
    await openDetailTab(page, "Aktivitas");
    await openDetailTab(page, "Tamu");
    await expect(
      events.getByRole("checkbox", { name: otherEvent.name }),
    ).not.toBeChecked();
    expect(
      await fixture.prisma.invitationEvent.count({
        where: { invitationId: pair.id },
      }),
    ).toBe(2);
    if (process.env.UX02_A2_SCREENSHOTS === "1") {
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({
          path: testInfo.outputPath(`invitation-detail-${width}.png`),
          fullPage: true,
        });
      }
    }

    await page.goto(baseQuery);
    const session = await (await page.request.get("/api/admin/auth/me")).json();
    const headers = {
      Origin: origins.admin,
      "X-CSRF-Token": session.csrfToken,
    };
    const rotate = await page.request.post(
      `/api/admin/invitations/${first.id}/regenerate-token`,
      {
        headers,
        data: { expectedTokenVersion: 1 },
      },
    );
    expect(rotate.status()).toBe(200);
    const currentUrl: string = (await rotate.json()).publicUrl;
    expect(currentUrl.endsWith(first.publicCredential)).toBe(false);

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await chooseRowAction(row(first.name), "Salin tautan");
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Tautan undangan disalin." }),
    ).toBeVisible();
    expect(
      (await page.evaluate(() => navigator.clipboard.readText())) ===
        currentUrl,
    ).toBe(true);
    expect(privateReads).toEqual([
      `/api/admin/invitations/${first.id}/public-url`,
    ]);
    expect(
      await page.evaluate(
        (link) =>
          !Object.values(sessionStorage).some((value) =>
            value.includes(link),
          ) &&
          !Object.values(localStorage).some((value) => value.includes(link)),
        currentUrl,
      ),
    ).toBe(true);

    const archive = await page.request.post(
      `/api/admin/invitations/${first.id}/archive`,
      {
        headers,
        data: {},
      },
    );
    expect(archive.status()).toBe(200);
    await chooseRowAction(row(first.name), "Kirim WhatsApp");
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "sudah diarsipkan" }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await fixture.prisma.adminSession.deleteMany({
      where: { adminUserId: fixture.owner.id },
    });
    await chooseRowAction(row(pair.name), "Salin tautan");
    // A 401 from a row action signs in again in place; the page is covered, not left.
    await expect(
      page.getByRole("alertdialog", { name: "Masuk kembali" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/invitations(\?|$)/);
  } finally {
    await fixture.prisma.invitationEvent.deleteMany({
      where: { eventId: { in: extraEventIds } },
    });
    await fixture.prisma.event.deleteMany({
      where: { id: { in: extraEventIds } },
    });
    await fixture.cleanup();
  }
});

test("applied eligibility controls follow the real query through delayed navigation and history", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const extraEvents: string[] = [];
  const delayedRequest = Promise.withResolvers<void>();
  const resumeRequest = Promise.withResolvers<void>();
  try {
    async function addEvent(name: string, displayOrder: number) {
      const event = await fixture.prisma.event.create({
        data: { name, slug: randomUUID(), displayOrder },
      });
      extraEvents.push(event.id);
      return event.id;
    }
    const eventA = fixture.event.id;
    const eventB = await addEvent("Filter session B", 20);
    const eventC = await addEvent("Filter session C", 21);
    const search = "Filter " + randomUUID().slice(0, 8);
    const a = await fixture.household(search + " A", { pending: true });
    const ab = await fixture.household(search + " AB", { pending: true });
    const abc = await fixture.household(search + " ABC", { pending: true });
    const zero = await fixture.household(search + " Zero", { pending: true });
    await fixture.prisma.invitationEvent.createMany({
      data: [
        { invitationId: ab.id, eventId: eventB },
        { invitationId: abc.id, eventId: eventB },
        { invitationId: abc.id, eventId: eventC },
      ],
    });
    await fixture.prisma.invitationEvent.deleteMany({
      where: { invitationId: zero.id },
    });
    await fixture.prisma.invitation.update({
      where: { id: abc.id },
      data: {
        openCount: 1,
        firstOpenedAt: new Date(),
        lastOpenedAt: new Date(),
      },
    });
    await signIn(page, fixture);
    const list = new URLSearchParams({
      search,
      sortBy: "displayName",
      sortOrder: "asc",
    });
    await page.goto(`/invitations?${list}`);

    // Filters apply themselves; the extra ones live in a popover, so open it before reading them.
    const filterButton = page.getByRole("button", { name: /^Filter lainnya/ });
    const match = page.getByRole("combobox", {
      name: "Kriteria acara",
      exact: true,
    });
    const first = page.getByRole("combobox", { name: "Acara", exact: true });
    const second = page.getByRole("combobox", {
      name: "Acara kedua (opsional)",
      exact: true,
    });
    async function more() {
      // A popover closing from an outside click stays visible while it animates out.
      if ((await filterButton.getAttribute("aria-expanded")) !== "true")
        await filterButton.click();
      await expect(match).toBeVisible();
    }
    const choose = (label: string, option: string) =>
      chooseOption(page, label, option);
    const eventAName = fixture.event.name;
    const eventNames: Record<string, string> = {
      [eventA]: eventAName,
      [eventB]: "Filter session B",
      [eventC]: "Filter session C",
    };
    const modeLabels: Record<string, string> = {
      "": "Semua pilihan acara",
      includes: "Mencakup acara terpilih",
      exact: "Hanya acara terpilih",
      none: "Tidak ada acara yang dapat dihadiri",
      legacy: "Lebih dari dua acara",
    };
    const form = page.getByRole("form", {
      name: "Cari dan filter undangan",
    });
    const searchField = form.getByLabel("Cari undangan");
    const resetLink = form.getByRole("link", { name: "Hapus filter" });
    const results = page.getByRole("region", {
      name: "Hasil pencarian undangan",
    });
    async function expectApplied({
      mode,
      selected = [],
      rows,
      total = rows.length,
      pageNumber = "1",
    }: {
      mode: string;
      selected?: string[];
      rows: { id: string; name: string }[];
      total?: number;
      pageNumber?: string;
    }) {
      await expect(page).toHaveURL(
        (url) =>
          (url.searchParams.get("eligibility") ?? "") === mode &&
          (url.searchParams.get("page") ?? "1") === pageNumber &&
          (url.searchParams.get("eventId") ?? "") === (selected[0] ?? "") &&
          (url.searchParams.get("secondEventId") ?? "") === (selected[1] ?? ""),
      );
      await expect(form).not.toHaveAttribute("data-list-pending");
      await more();
      await expect(match).toHaveText(modeLabels[mode]!);
      if (selected.length) {
        await expect(first).toHaveText(eventNames[selected[0]!]!);
        await expect(second).toHaveText(
          selected[1] ? eventNames[selected[1]]! : "Satu acara saja",
        );
      } else {
        await expect(first).toHaveCount(0);
        await expect(second).toHaveCount(0);
      }
      const query = new URL(page.url()).searchParams;
      expect(query.get("eligibility") ?? "").toBe(mode);
      expect(query.get("page") ?? "1").toBe(pageNumber);
      expect(query.get("eventId") ?? "").toBe(selected[0] ?? "");
      expect(query.get("secondEventId") ?? "").toBe(selected[1] ?? "");
      await expect(
        page.getByRole("navigation", { name: "Navigasi halaman undangan" }),
      ).toContainText(`${total} undangan`);
      await expect(results.getByTestId("invitation-name")).toHaveText(
        rows.map(({ name }) => name),
      );
      const authoritative = await page.request.get(
        `/api/admin/invitations?${query}`,
      );
      expect(authoritative.status()).toBe(200);
      const body = await authoritative.json();
      expect(body.page.totalItems).toBe(total);
      expect(body.items.map(({ id }: { id: string }) => id)).toEqual(
        rows.map(({ id }) => id),
      );
    }

    const isExactNavigation = (url: URL) =>
      url.pathname === "/invitations" &&
      url.searchParams.get("eligibility") === "exact";
    const submittedQueries: URLSearchParams[] = [];
    const recordSubmission = (request: { url(): string }) => {
      const url = new URL(request.url());
      if (isExactNavigation(url)) submittedQueries.push(url.searchParams);
    };
    page.on("request", recordSubmission);
    await page.route(
      isExactNavigation,
      async (route) => {
        const response = await route.fetch();
        delayedRequest.resolve();
        await resumeRequest.promise;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await more();
    await choose("Kriteria acara", "Hanya acara terpilih");
    // The criterion waits for its event; nothing is sent until then.
    await expect(match).toHaveText("Hanya acara terpilih");
    await expect(first).toHaveText("Pilih acara");
    expect(submittedQueries).toHaveLength(0);
    await choose("Acara", eventAName);
    await delayedRequest.promise;
    // While the list loads, the toolbar already shows the choice and stays usable.
    await expect(form).toHaveAttribute("data-list-pending", "true");
    await expect(form.getByRole("status")).toHaveText("Memuat undangan…");
    await expect(first).toHaveText(eventAName);
    await expect(searchField).toBeEnabled();
    await expect(searchField).toHaveValue(search);
    await expect(page).toHaveURL(`${origins.admin}/invitations?${list}`);
    expect(
      submittedQueries.map((query) => [
        query.get("search"),
        query.get("eventId"),
        query.get("secondEventId"),
      ]),
    ).toEqual([[search, eventA, null]]);
    resumeRequest.resolve();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });
    page.off("request", recordSubmission);
    await expect(form.getByRole("status")).toHaveText("");

    const cancelledRequest = Promise.withResolvers<void>();
    const releaseCancelled = Promise.withResolvers<void>();
    const cancelledResponseFinished = Promise.withResolvers<void>();
    await page.route(
      (url) =>
        url.pathname === "/invitations" &&
        url.searchParams.get("eligibility") === "legacy",
      async (route) => {
        const response = await route.fetch();
        cancelledRequest.resolve();
        await releaseCancelled.promise;
        try {
          await route.fulfill({ response });
        } catch {
          // Back can abort the held browser request.
        } finally {
          cancelledResponseFinished.resolve();
        }
      },
      { times: 1 },
    );
    try {
      await choose("Kriteria acara", "Lebih dari dua acara");
      await cancelledRequest.promise;
      await expect(form).toHaveAttribute("data-list-pending", "true");
      await page.goBack();
      await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    } finally {
      releaseCancelled.resolve();
    }
    await cancelledResponseFinished.promise;
    await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    await page.goForward();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });

    // A search still waiting for its pause is dropped when history moves the list.
    await searchField.fill("Unsaved filter");
    await page.goBack();
    await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    await page.waitForTimeout(600);
    await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    await page.goForward();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });
    await expect(searchField).toHaveValue(search);
    const direct = page.url();
    await page.goto(direct.replace(/#.*$/, ""));
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });
    await page.reload();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });

    const pairedRequests: URL[] = [];
    const recordPairedSubmission = (request: { url(): string }) => {
      const url = new URL(request.url());
      if (isExactNavigation(url)) pairedRequests.push(url);
    };
    page.on("request", recordPairedSubmission);
    await choose("Acara kedua (opsional)", "Filter session B");
    await expectApplied({
      mode: "exact",
      selected: [eventA, eventB],
      rows: [ab],
    });
    page.off("request", recordPairedSubmission);
    expect(pairedRequests).toHaveLength(1);
    await choose("Kriteria acara", "Lebih dari dua acara");
    await expectApplied({ mode: "legacy", rows: [abc] });
    await choose("Kriteria acara", "Tidak ada acara yang dapat dihadiri");
    await expectApplied({ mode: "none", rows: [zero] });

    await choose("Kriteria acara", "Mencakup acara terpilih");
    await expect(first).toHaveText("Pilih acara");
    await expect(second).toHaveText("Satu acara saja");
    await choose("Acara", eventAName);
    await expect(page).toHaveURL(/eligibility=includes/);
    await choose("Status undangan", "Aktif");
    await expect(page).toHaveURL(/status=ACTIVE/);
    await choose("Riwayat pembukaan", "Belum dibuka");
    await expect(page).toHaveURL(/opening=unopened/);
    await page.keyboard.press("Escape");
    const rsvpTabs = page.getByRole("navigation", { name: "Status RSVP" });
    await rsvpTabs.getByRole("link", { name: /^Belum menjawab/ }).click();
    await expect(page).toHaveURL(/rsvpStatus=PENDING/);
    await choose("Urutkan", "Nama Z–A");
    await expect(page).toHaveURL(/sortOrder=desc/);
    await choose("Per halaman", "10 / halaman");
    await expect(page).toHaveURL(/page=1&pageSize=10/);
    // The picker offers 10+; one row per page needs the URL, which the picker then shows.
    await page.goto(page.url().replace("pageSize=10", "pageSize=1"));
    await expect(page).toHaveURL(/pageSize=1(?:&|$)/);
    await expectApplied({
      mode: "includes",
      selected: [eventA],
      rows: [ab],
      total: 2,
    });
    await page
      .getByRole("link", { name: "Halaman berikutnya", exact: true })
      .click();
    await expectApplied({
      mode: "includes",
      selected: [eventA],
      rows: [a],
      total: 2,
      pageNumber: "2",
    });
    await expect(
      page.getByRole("combobox", { name: "Status undangan", exact: true }),
    ).toHaveText("Aktif");
    await expect(
      page.getByRole("combobox", { name: "Riwayat pembukaan", exact: true }),
    ).toHaveText("Belum dibuka");
    await page.keyboard.press("Escape");
    await expect(
      rsvpTabs.getByRole("link", { name: /^Belum menjawab/ }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByRole("combobox", { name: "Urutkan", exact: true }),
    ).toHaveText("Nama Z–A");
    await expect(
      page.getByRole("combobox", { name: "Per halaman", exact: true }),
    ).toHaveText("1 / halaman");
    await resetLink.click();
    await expect(page).toHaveURL(`${origins.admin}/invitations`);
    await expect(searchField).toHaveValue("");
    await more();
    await expect(match).toHaveText(modeLabels[""]!);
    await expect(first).toHaveCount(0);
    await choose("Kriteria acara", "Lebih dari dua acara");
    await expect(page).toHaveURL(/eligibility=legacy/);
    // A search typed just before the reset does not come back after it.
    await searchField.fill("Reset this draft");
    await resetLink.click();
    await expect(page).toHaveURL(`${origins.admin}/invitations`);
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(`${origins.admin}/invitations`);
    await expect(searchField).toHaveValue("");
    await more();
    await expect(match).toHaveText(modeLabels[""]!);
  } finally {
    resumeRequest.resolve();
    await fixture.prisma.invitationEvent.deleteMany({
      where: { eventId: { in: extraEvents } },
    });
    await fixture.prisma.event.deleteMany({
      where: { id: { in: extraEvents } },
    });
    await fixture.cleanup();
  }
});

test("WhatsApp handoff rechecks real rotation, archive and session expiry", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  try {
    const rotating = await fixture.household("Handoff rotation", {
      pending: true,
    });
    const archiving = await fixture.household("Handoff archive", {
      pending: true,
    });
    // Same-tab handoff must also work when popups are unavailable.
    await page.addInitScript(() => {
      window.open = () => {
        throw new Error("Popup unavailable");
      };
    });
    await signIn(page, fixture);
    await page.goto("/invitations");
    const row = (name: string) =>
      page.getByRole("row").filter({ hasText: name });
    const prepare = (name: string) =>
      chooseRowAction(row(name), "Kirim WhatsApp");
    // The prepared link opens in a dialog, one at a time.
    const handoff = () =>
      page.getByRole("dialog").getByRole("button", { name: "Buka WhatsApp" });
    const session = await (await page.request.get("/api/admin/auth/me")).json();
    const headers = {
      Origin: origins.admin,
      "X-CSRF-Token": session.csrfToken,
    };
    const lifecyclePath = (id: string, action: string) =>
      `/api/admin/invitations/${id}/${action}`;
    let validUrl = "";
    const opened = await interceptWhatsApp(page);
    await prepare(archiving.name);
    await expect(handoff()).toBeVisible();
    const archived = await page.request.post(
      lifecyclePath(archiving.id, "archive"),
      {
        headers,
        data: {},
      },
    );
    expect(archived.status()).toBe(200);
    await handoff().click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "sudah diarsipkan" }),
    ).toBeVisible();
    await expect(handoff()).toHaveCount(0);
    expect(opened).toHaveLength(0);

    await prepare(rotating.name);
    await expect(handoff()).toBeVisible();
    let credential = rotating.publicCredential;
    for (const version of [1, 2]) {
      const rotated = await page.request.post(
        lifecyclePath(rotating.id, "regenerate-token"),
        { headers, data: { expectedTokenVersion: version } },
      );
      expect(rotated.status()).toBe(200);
      validUrl = (await rotated.json()).publicUrl;
      const obsolete = await page.request.get(
        `${origins.api}/api/public/invitations/${credential}`,
      );
      expect(obsolete.status()).toBe(404);
      credential = new URL(validUrl).pathname.split("/").at(-1)!;
      await handoff().click();
      await expect(
        page.getByRole("dialog").getByText(/Tautan undangan berubah/),
      ).toBeVisible();
      await expect(handoff()).toBeEnabled();
      expect(opened).toHaveLength(0);
    }
    await handoff().click();
    await expect.poll(() => opened.length).toBe(1);
    expect(opened[0]!.searchParams.get("text")?.includes(validUrl)).toBe(true);
    // The app opens over the tab; the dialog stays for the confirmation until closed.
    await page.keyboard.press("Escape");
    await expect(handoff()).toHaveCount(0);
    await prepare(rotating.name);
    await expect(handoff()).toBeVisible();
    await fixture.prisma.adminSession.deleteMany({
      where: { adminUserId: fixture.owner.id },
    });
    await handoff().click();
    // A 401 from a row action signs in again in place; the page is covered, not left.
    await expect(
      page.getByRole("alertdialog", { name: "Masuk kembali" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/invitations(\?|$)/);
    expect(opened).toHaveLength(1);
  } finally {
    await fixture.cleanup();
  }
});

test("streamed invitation detail reaches the current fragment without remounting editors", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const household = await fixture.household("Detail fragment fixture", {
      pending: true,
    });
    await fixture.prisma.invitationEvent.deleteMany({
      where: { invitationId: household.id },
    });
    await signIn(page, fixture);
    const path = `/invitations/${household.id}`;
    const row = page.getByRole("row").filter({
      has: page.getByRole("link", { name: household.name, exact: true }),
    });
    const eligibility = page.getByRole("heading", {
      name: "Acara dalam undangan ini",
      exact: true,
    });
    const sharing = page.getByRole("heading", {
      name: "Bagikan undangan",
      exact: true,
    });
    async function expectReached(heading: typeof eligibility) {
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();
      expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(70);
    }
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/invitations");
      if (width === 375) {
        await page.route(
          (url) => url.pathname === path,
          async (route) => {
            const response = await route.fetch();
            requested.resolve();
            await release.promise;
            await route.fulfill({ response });
          },
          { times: 1 },
        );
      }
      await chooseRowAction(row, "Periksa acara");
      if (width === 375) {
        await requested.promise;
        await expect(eligibility).toHaveCount(0);
        release.resolve();
      }
      await expect(page).toHaveURL(
        `${origins.admin}${path}?back=${encodeURIComponent(
          "/invitations?page=1&pageSize=25&sortBy=createdAt&sortOrder=desc",
        )}#eligible-events-title`,
      );
      await expectReached(eligibility);
    }
    // The list menu no longer links to #sharing; the fragment is still a valid deep link.
    await page.goto("/invitations");
    await page.goto(path + "#sharing");
    await expectReached(sharing);
    await page.goBack();
    await page.goForward();
    await expectReached(sharing);
    await page.reload();
    await expectReached(sharing);

    await page.goto(path + "?direct=1#eligible-events-title");
    await expectReached(eligibility);
    await openDetailTab(page, "Aktivitas");
    await openDetailTab(page, "Tamu");
    await chooseRowAction(
      page.locator("[data-invitation-detail] tbody tr").first(),
      "Ubah",
    );
    const draft = page.getByLabel("Nama lengkap", { exact: true });
    await draft.fill("Unsaved guest name");
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue("Unsaved guest name");

    await page.goto(path + "?direct=2#unrecognized-section");
    await expect(
      page.getByRole("heading", { level: 1, name: household.name }),
    ).toBeInViewport();
    // An unknown fragment stays on the first tab and focuses nothing.
    await expect(
      page.getByRole("tab", { name: "Ringkasan", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#eligible-events-title:focus")).toHaveCount(0);
    await expect(sharing).not.toBeFocused();
  } finally {
    release.resolve();
    await fixture.cleanup();
  }
});

test("Ucapan search reaches messages beyond the loaded page", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  try {
    const tag = randomUUID().slice(0, 8);
    const household = await fixture.household(`Keluarga Cari ${tag}`);
    const at = (minute: number) => new Date(Date.UTC(2020, 0, 1, 0, minute));
    // Dated 2020 so they are the oldest rows: last pages under the default order.
    await fixture.prisma.guestMessage.createMany({
      data: [
        { message: `Doa ${tag} dari jauh`, createdAt: at(0) },
        { message: "Selamat", authorName: `Bibi ${tag}`, createdAt: at(1) },
        ...Array.from({ length: 11 }, (_, index) => ({
          message: `Ucapan pengisi ${index}`,
          isHidden: index === 0,
          createdAt: at(index + 2),
        })),
      ].map((row) => ({ ...row, invitationId: household.id })),
    });
    await signIn(page, fixture);
    await page.goto("/messages?pageSize=10");
    const rows = page.getByRole("table").locator("tbody tr");
    await expect(rows).toHaveCount(10);
    await expect(page.locator("body")).not.toContainText(`Doa ${tag}`);
    const search = page.getByLabel("Cari ucapan", { exact: true });
    // Message text, case-insensitive.
    await search.fill(`DOA ${tag}`);
    await expect(page.getByText("1–1 dari 1 ucapan")).toBeVisible();
    await expect(rows).toContainText(`Doa ${tag} dari jauh`);
    // Signature.
    await search.fill(`bibi ${tag}`);
    await expect(rows).toContainText(`Bibi ${tag}`);
    await expect(rows).toHaveCount(1);
    // Invitation name: all 13 match, so paging follows the filtered set.
    await search.fill(household.name);
    await expect(page.getByText("1–10 dari 13 ucapan")).toBeVisible();
    await page.getByRole("link", { name: "Halaman berikutnya" }).click();
    await expect(page.getByText("11–13 dari 13 ucapan")).toBeVisible();
    await expect(rows).toHaveCount(3);
    await chooseOption(page, "Status moderasi", "Tersembunyi");
    await expect(page.getByText("1–1 dari 1 ucapan")).toBeVisible();
    await expect(rows).toContainText("Ucapan pengisi 0");
    await search.fill(`tidak-ada-${tag}`);
    await expect(
      page.getByRole("heading", { name: "Tidak ada ucapan yang cocok" }),
    ).toBeVisible();
  } finally {
    await fixture.cleanup();
  }
});

test("OWNER can permanently delete linked records with a confirmation", async ({
  page,
}) => {
  const fixture = await createWorkflowFixture();
  const eventIds: string[] = [];
  const invitationId = randomUUID();
  try {
    const event = await fixture.prisma.event.create({
      data: {
        name: "Synthetic session to delete",
        slug: "delete-" + randomUUID(),
        displayOrder: fixture.event.displayOrder + 1,
      },
    });
    eventIds.push(event.id);
    await fixture.prisma.invitation.create({
      data: {
        id: invitationId,
        displayName: "Synthetic household to delete",
        publicTokenHash: randomUUID(),
        firstOpenedAt: new Date(),
        openCount: 1,
        invitationEvents: { create: { eventId: fixture.event.id } },
        invitees: {
          create: {
            fullName: "Synthetic adult",
            category: "ADULT",
            displayOrder: 0,
          },
        },
        guestMessages: { create: { message: "Synthetic wish" } },
      },
    });
    await signIn(page, fixture);
    await page.goto("/invitations/" + invitationId);
    await openDetailTab(page, "Pengaturan");
    const deleteInvitation = page.getByRole("button", {
      name: "Hapus undangan",
      exact: true,
    });
    await deleteInvitation.click();
    const invitationDialog = page.getByRole("alertdialog", {
      name: "Hapus undangan",
    });
    await expect(invitationDialog).toContainText(
      "Synthetic household to delete",
    );
    await expect(invitationDialog).toContainText("RSVP, ucapan");
    await expect(
      invitationDialog.getByRole("button", { name: "Batal" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(invitationDialog).toHaveCount(0);
    await expect(deleteInvitation).toBeFocused();
    expect(
      await fixture.prisma.invitation.count({ where: { id: invitationId } }),
    ).toBe(1);
    await deleteInvitation.click();
    await invitationDialog
      .getByRole("button", { name: "Hapus undangan permanen" })
      .click();
    await expect(page).toHaveURL(/\/invitations\?deleted=1$/);
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Undangan dihapus." }),
    ).toBeVisible();
    expect(
      await fixture.prisma.invitee.count({ where: { invitationId } }),
    ).toBe(0);
    expect(
      await fixture.prisma.guestMessage.count({ where: { invitationId } }),
    ).toBe(0);

    const retained = await fixture.household("Synthetic retained household", {
      pending: true,
    });
    await fixture.prisma.invitationEvent.create({
      data: { invitationId: retained.id, eventId: event.id },
    });
    await page.goto("/events");
    const eventCard = (name: string) =>
      page.getByRole("row").filter({
        has: page.getByRole("rowheader").getByText(name, { exact: true }),
      });
    await chooseRowAction(eventCard(event.name), "Hapus");
    const eventDialog = page.getByRole("alertdialog", { name: "Hapus acara" });
    await expect(eventDialog).toContainText(event.name);
    await expect(eventDialog).toContainText(
      "Undangan dan acara lain tetap ada.",
    );
    await fixture.prisma.eventContent.create({
      data: { eventId: event.id, draft: {} },
    });
    await eventDialog
      .getByRole("button", { name: "Hapus acara permanen" })
      .click();
    await expect(eventCard(event.name)).toHaveCount(0);
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: "Acara dihapus." }),
    ).toBeVisible();
    await expect(eventCard(fixture.event.name)).toBeVisible();
    expect(
      await fixture.prisma.eventContent.count({ where: { eventId: event.id } }),
    ).toBe(0);
    expect(
      await fixture.prisma.invitationEvent.count({
        where: { invitationId: retained.id, eventId: fixture.event.id },
      }),
    ).toBe(1);
  } finally {
    await fixture.cleanup({
      additionalInvitationIds: [invitationId],
      additionalEventIds: eventIds,
    });
  }
});
