import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { chooseOption } from "../e2e/helpers/choose-option";
import { chooseRowAction } from "../e2e/helpers/row-menu";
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
    await expect(results).toContainText("6 undangan sesuai pencarian");
    const overview = page.getByRole("region", {
      name: "Ringkasan undangan aktif",
    });
    const overviewBefore = await overview.innerText();
    await expect(row(legacy.name)).toContainText(
      "Undangan lama ini mencakup lebih dari dua acara",
    );
    await expect(
      row(zero.name).getByRole("link", { name: "Periksa acara" }),
    ).toHaveAttribute("href", `/invitations/${zero.id}#eligible-events-title`);
    await expect(
      row(archived.name).getByRole("button", { name: "Salin tautan" }),
    ).toHaveCount(0);
    expect(privateReads).toEqual([]);
    expect((await page.content()).includes(first.publicCredential)).toBe(false);

    for (const width of [320, 375, 412, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await expect(
        row(last.name).getByRole("button", { name: "Salin tautan" }),
      ).toBeVisible();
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

    const history = row(pair.name).getByText("Riwayat dan batas waktu", {
      exact: true,
    });
    await history.focus();
    await history.press("Enter");
    await expect(
      row(pair.name).getByText("Batas waktu RSVP", { exact: true }),
    ).toBeVisible();
    await history.press("Enter");

    await page.getByText("Filter lainnya", { exact: true }).click();
    await chooseOption(page, "Kriteria acara", "Hanya acara terpilih");
    await chooseOption(page, "Acara", "Ceremony at North Hall");
    await chooseOption(page, "Acara kedua (opsional)", otherEvent.name);
    await chooseOption(page, "Riwayat pembukaan", "Sudah dibuka");
    await page.getByRole("button", { name: "Terapkan filter" }).click();
    await expect(results).toContainText("1 undangan sesuai pencarian");
    await expect(results.getByRole("link", { name: pair.name })).toBeVisible();
    await expect(page.locator("#invitation-results-heading")).toBeFocused();
    await expect(overview).toHaveText(overviewBefore, { useInnerText: true });
    await page.reload();
    await expect(page.locator('select[name="secondEventId"]')).toHaveValue(
      otherEvent.id,
    );

    await results.getByRole("link", { name: pair.name }).click();
    await page
      .getByRole("navigation", { name: "Bagian detail undangan" })
      .getByRole("link", { name: "Aktivitas dan RSVP" })
      .click();
    await expect(page.locator("#invitation-activity")).toBeFocused();
    await expect(
      page.getByText("Kehadiran sesuai RSVP tersimpan"),
    ).toBeVisible();
    const events = page.getByRole("group", {
      name: "Pilihan acara baru",
    });
    await events.getByRole("checkbox", { name: otherEvent.name }).uncheck();
    await page
      .getByRole("navigation", { name: "Bagian detail undangan" })
      .getByRole("link", { name: "Tamu dan acara" })
      .click();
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
    await row(first.name).getByRole("button", { name: "Salin tautan" }).click();
    await expect(page.locator("[data-sonner-toast]")).toContainText(
      "Tautan undangan disalin.",
    );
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
    await chooseRowAction(row(first.name), "Siapkan WhatsApp");
    await expect(row(first.name).getByRole("alert")).toContainText(
      "sudah diarsipkan",
    );
    await expect(
      row(first.name).getByRole("button", { name: "Buka WhatsApp" }),
    ).toHaveCount(0);

    await fixture.prisma.adminSession.deleteMany({
      where: { adminUserId: fixture.owner.id },
    });
    await row(pair.name).getByRole("button", { name: "Salin tautan" }).click();
    await expect(page).toHaveURL(/\/login\?session=ended$/);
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

    // Radix Select keeps a hidden native select in the form: assert submitted values there.
    const match = page.locator('select[name="eligibility"]');
    const first = page.locator('select[name="eventId"]');
    const second = page.locator('select[name="secondEventId"]');
    const choose = (label: string, option: string) =>
      chooseOption(page, label, option);
    const eventAName = fixture.event.name;
    const apply = page.getByRole("button", {
      name: "Terapkan filter",
    });
    const form = page.getByRole("form", {
      name: "Cari dan filter undangan",
    });
    const searchField = form.getByLabel("Cari undangan");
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
      await expect(apply).toBeEnabled();
      await expect(match).toHaveValue(mode);
      if (selected.length) {
        await expect(first).toHaveValue(selected[0]!);
        await expect(second).toHaveValue(selected[1] ?? "");
      } else {
        await expect(first).toHaveCount(0);
        await expect(second).toHaveCount(0);
      }
      const query = new URL(page.url()).searchParams;
      expect(query.get("eligibility") ?? "").toBe(mode);
      expect(query.get("page") ?? "1").toBe(pageNumber);
      expect(query.get("eventId") ?? "").toBe(selected[0] ?? "");
      expect(query.get("secondEventId") ?? "").toBe(selected[1] ?? "");
      await expect(results).toContainText(`${total} undangan sesuai pencarian`);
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
    await expect(apply).toBeEnabled();
    await page.getByText("Filter lainnya", { exact: true }).click();
    await choose("Kriteria acara", "Hanya acara terpilih");
    await expect(match).toHaveValue("exact");
    await choose("Acara", eventAName);
    await expect(results).toContainText("4 undangan sesuai pencarian");
    await searchField.press("Enter");
    await delayedRequest.promise;
    await expect(
      form.getByRole("button", { name: /Memuat|Menerapkan filter/ }),
    ).toBeDisabled();
    for (const control of await form.locator("input, select").all()) {
      await expect(control).toBeDisabled();
    }
    await expect(form.locator("input, select")).toHaveCount(9);
    await expect(form.getByRole("status")).toContainText(
      "Filter sedang diterapkan",
    );
    const reset = form.getByRole("link", { name: "Atur ulang semua" });
    await expect(reset).toBeDisabled();
    expect(await reset.getAttribute("href")).toBeNull();
    await searchField.evaluate((input) => input.focus());
    await page.keyboard.type("Search that must not be accepted");
    await page
      .getByRole("combobox", { name: "Kriteria acara", exact: true })
      .evaluate((trigger) => trigger.focus());
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await reset.dispatchEvent("click");
    await form.evaluate((element: HTMLFormElement) => element.requestSubmit());
    await expect(searchField).toHaveValue(search);
    await expect(match).toHaveValue("exact");
    await expect(first).toHaveValue(eventA);
    await expect(second).toHaveValue("");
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
    for (const control of await form.locator("input, select").all()) {
      await expect(control).toBeEnabled();
    }
    await expect(page.locator("#invitation-results-heading")).toBeFocused();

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
      await apply.click();
      await cancelledRequest.promise;
      await expect(searchField).toBeDisabled();
      await page.goBack();
      await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    } finally {
      releaseCancelled.resolve();
    }
    await cancelledResponseFinished.promise;
    await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    await page.goForward();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });

    // Discard an unsent draft on history navigation and recover the applied controls.
    await choose("Kriteria acara", "Tidak ada acara yang dapat dihadiri");
    await page.getByLabel("Cari undangan").fill("Unsaved filter");
    await page.goBack();
    await expectApplied({ mode: "", rows: [a, ab, abc, zero] });
    await page.goForward();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });
    await expect(page.getByLabel("Cari undangan")).toHaveValue(search);
    const direct = page.url();
    await page.goto(direct.replace(/#.*$/, ""));
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });
    await page.reload();
    await expectApplied({ mode: "exact", selected: [eventA], rows: [a] });

    await choose("Acara kedua (opsional)", "Filter session B");
    const pairedRequests: URL[] = [];
    const recordPairedSubmission = (request: { url(): string }) => {
      const url = new URL(request.url());
      if (isExactNavigation(url)) pairedRequests.push(url);
    };
    page.on("request", recordPairedSubmission);
    await apply.evaluate((button: HTMLButtonElement) => {
      const filterForm = button.form!;
      filterForm.requestSubmit(button);
      filterForm.requestSubmit(button);
    });
    await expectApplied({
      mode: "exact",
      selected: [eventA, eventB],
      rows: [ab],
    });
    page.off("request", recordPairedSubmission);
    expect(pairedRequests).toHaveLength(1);
    await choose("Kriteria acara", "Lebih dari dua acara");
    await expect(second).toHaveCount(0);
    await apply.click();
    await expectApplied({ mode: "legacy", rows: [abc] });
    await choose("Kriteria acara", "Tidak ada acara yang dapat dihadiri");
    await apply.click();
    await expectApplied({ mode: "none", rows: [zero] });

    await choose("Kriteria acara", "Mencakup acara terpilih");
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    await choose("Acara", eventAName);
    await choose("Status undangan", "Aktif");
    await choose("Status RSVP", "Belum menjawab");
    await choose("Riwayat pembukaan", "Belum dibuka");
    await choose("Urutkan", "Nama Z–A");
    await apply.click();
    await expect(page).toHaveURL(/eligibility=includes/);
    await page.getByLabel("Per halaman").fill("1");
    await page.getByRole("button", { name: "Tampilkan", exact: true }).click();
    await expect(page).toHaveURL(/pageSize=1(?:&|$)/);
    await expectApplied({
      mode: "includes",
      selected: [eventA],
      rows: [ab],
      total: 2,
    });
    await page.getByRole("link", { name: "Berikutnya", exact: true }).click();
    await expectApplied({
      mode: "includes",
      selected: [eventA],
      rows: [a],
      total: 2,
      pageNumber: "2",
    });
    await expect(page.locator('select[name="status"]')).toHaveValue("ACTIVE");
    await expect(page.locator('select[name="rsvpStatus"]')).toHaveValue(
      "PENDING",
    );
    await expect(page.locator('select[name="opening"]')).toHaveValue(
      "unopened",
    );
    await expect(
      page.getByRole("combobox", { name: "Urutkan", exact: true }),
    ).toHaveText("Nama Z–A");
    await expect(page.getByLabel("Per halaman")).toHaveValue("1");
    await page.getByRole("link", { name: "Atur ulang semua" }).click();
    await expect(page).toHaveURL(`${origins.admin}/invitations`);
    await expect(match).toHaveValue("");
    await expect(first).toHaveCount(0);
    await expect(page.getByLabel("Cari undangan")).toHaveValue("");
    await page.getByText("Filter lainnya", { exact: true }).click();
    await choose("Kriteria acara", "Lebih dari dua acara");
    await page.getByLabel("Cari undangan").fill("Reset this draft");
    await page.getByRole("link", { name: "Atur ulang semua" }).click();
    await expect(match).toHaveValue("");
    await expect(page.getByLabel("Cari undangan")).toHaveValue("");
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
  context,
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
      chooseRowAction(row(name), "Siapkan WhatsApp");
    const handoff = (name: string) =>
      row(name).getByRole("button", { name: "Buka WhatsApp" });
    const session = await (await page.request.get("/api/admin/auth/me")).json();
    const headers = {
      Origin: origins.admin,
      "X-CSRF-Token": session.csrfToken,
    };
    const lifecyclePath = (id: string, action: string) =>
      `/api/admin/invitations/${id}/${action}`;
    let validUrl = "";
    let handoffs = 0;
    await context.route("https://wa.me/**", async (route) => {
      handoffs += 1;
      expect(validUrl.length > 0).toBe(true);
      const message = new URL(route.request().url()).searchParams.get("text");
      expect(message?.endsWith(validUrl)).toBe(true);
      expect(route.request().headers().referer).toBeUndefined();
      await route.fulfill({ body: "Intercepted WhatsApp handoff" });
    });
    await prepare(archiving.name);
    await expect(handoff(archiving.name)).toBeVisible();
    const archived = await page.request.post(
      lifecyclePath(archiving.id, "archive"),
      {
        headers,
        data: {},
      },
    );
    expect(archived.status()).toBe(200);
    await handoff(archiving.name).click();
    await expect(row(archiving.name).getByRole("alert")).toContainText(
      "sudah diarsipkan",
    );
    await expect(handoff(archiving.name)).toHaveCount(0);
    expect(handoffs).toBe(0);

    await prepare(rotating.name);
    await expect(handoff(rotating.name)).toBeVisible();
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
      await handoff(rotating.name).click();
      await expect(
        row(rotating.name).getByText(/Konfirmasikan lagi/),
      ).toBeVisible();
      await expect(handoff(rotating.name)).toBeEnabled();
      expect(handoffs).toBe(0);
    }
    await handoff(rotating.name).click();
    await expect(page.getByText("Intercepted WhatsApp handoff")).toBeVisible();
    expect(handoffs).toBe(1);
    await page.goBack();
    await expect(handoff(rotating.name)).toHaveCount(0);
    await prepare(rotating.name);
    await expect(handoff(rotating.name)).toBeVisible();
    await fixture.prisma.adminSession.deleteMany({
      where: { adminUserId: fixture.owner.id },
    });
    await handoff(rotating.name).click();
    await expect(page).toHaveURL(/\/login\?session=ended$/);
    expect(handoffs).toBe(1);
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
      name: "Acara yang dapat dihadiri",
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
      await row.getByRole("link", { name: "Periksa acara" }).click();
      if (width === 375) {
        await requested.promise;
        await expect(eligibility).toHaveCount(0);
        release.resolve();
      }
      await expect(page).toHaveURL(
        `${origins.admin}${path}#eligible-events-title`,
      );
      await expectReached(eligibility);
      await page.goBack();
      await chooseRowAction(row, "Pesan WhatsApp");
      await expect(page).toHaveURL(`${origins.admin}${path}#sharing`);
      await expectReached(sharing);
    }
    await page.goBack();
    await page.goForward();
    await expectReached(sharing);
    await page.reload();
    await expectReached(sharing);

    await page.goto(path + "?direct=1#eligible-events-title");
    await expectReached(eligibility);
    const sections = page.getByRole("navigation", {
      name: "Bagian detail undangan",
    });
    await sections.getByRole("link", { name: "Aktivitas dan RSVP" }).click();
    await expect(page.locator("#invitation-activity")).toBeFocused();
    await page.getByRole("button", { name: "Ubah", exact: true }).click();
    const draft = page.getByLabel("Nama lengkap (wajib)");
    await draft.fill("Unsaved guest name");
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue("Unsaved guest name");

    await page.goto(path + "?direct=2#unrecognized-section");
    await expect(
      page.getByRole("heading", { level: 1, name: household.name }),
    ).toBeInViewport();
    await expect(eligibility).not.toBeFocused();
    await expect(sharing).not.toBeFocused();
  } finally {
    release.resolve();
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
      page.getByRole("listitem").filter({
        has: page.getByRole("heading", { name, exact: true }),
      });
    await eventCard(event.name)
      .getByRole("button", { name: "Hapus acara" })
      .click();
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
