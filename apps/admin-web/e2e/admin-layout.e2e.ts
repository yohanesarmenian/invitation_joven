import { openDetailTab } from "./helpers/detail-tab";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { rowMenuTrigger } from "./helpers/row-menu";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function login(page: Page, email = "create-owner@example.com") {
  await signIn(page, email);
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
}

test("mobile navigation waits for hydration and returns keyboard focus on Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 900 });
  await login(page);

  let releaseScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => {
    releaseScripts = resolve;
  });
  await page.route("**/_next/static/**", async (route) => {
    if (route.request().resourceType() === "script") await scriptsReady;
    await route.continue();
  });

  const toggle = page.locator("button[aria-controls='primary-navigation']");
  const navigation = page.getByRole("navigation", {
    name: "Navigasi utama",
  });
  try {
    await page.reload({ waitUntil: "commit" });
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeDisabled();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(navigation).toBeHidden();
  } finally {
    releaseScripts();
  }

  await expect(toggle).toBeEnabled();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const dashboard = navigation.getByRole("link", {
    name: "Dashboard",
    exact: true,
  });
  await expect(dashboard).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(dashboard).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(navigation).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

// Visible invitation columns besides selection, and the name cell's minimum, per width.
const contentColumns = (width: number) =>
  width >= 1280 ? 6 : width >= 768 ? 4 : 2;
const identityMin = (width: number) =>
  width < 375 ? 80 : width < 768 ? 100 : 150;

for (const width of [320, 375, 412, 768, 1280]) {
  test(`admin workspace keeps primary tasks and guest identity usable at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    if (width < 1024) {
      expect(
        (await page.getByRole("banner").boundingBox())!.height,
      ).toBeLessThanOrEqual(64);
      await expect(
        page.getByRole("complementary", { name: "Ruang kerja admin" }),
      ).toHaveCount(0);
      const toggle = page.getByRole("button", { name: "Buka/tutup menu" });
      await toggle.click();
      for (const label of [
        "Dashboard",
        "Undangan",
        "RSVP",
        "Ucapan",
        "Laporan",
        "Acara",
        "Aturan RSVP",
        "Materi Acara",
        "Musik",
        "Template Pesan",
        "Staf",
      ]) {
        await expect(
          page
            .getByRole("navigation", { name: "Navigasi utama" })
            .getByRole("link", { name: label, exact: true }),
        ).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(toggle).toBeFocused();
    }
    await page
      .getByRole("link", { name: "Buat undangan", exact: true })
      .click();
    await expect(page.locator("#invitee-0")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Hapus tamu 1", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Nama undangan", { exact: true }),
    ).toBeHidden();
    await page.locator("#invitee-0").fill("Sample Editorial Guest");
    await expect(page.getByRole("region", { name: "Ringkasan" })).toContainText(
      "Sample Editorial Guest",
    );
    await page
      .getByRole("button", { name: "Buat undangan", exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByRole("button", { name: "Buat undangan", exact: true }),
    ).toBeInViewport();
    await page.goto("/invitations");
    await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(25);
    // From 412 the sort shares the side-filter row; below that the 16px phone controls
    // cannot fit three across, so the sort takes its own full-width row.
    const top = async (name: string) =>
      (await page.getByRole("combobox", { name }).boundingBox())?.y;
    // A missing box gives NaN, never 0.
    if (width >= 412)
      await expect
        .poll(
          async () =>
            ((await top("Urutkan")) ?? NaN) - ((await top("Pihak")) ?? NaN),
        )
        .toBe(0);
    const row = page.getByRole("row").filter({
      has: page.getByRole("link", { name: "Household 01", exact: true }),
    });
    const identity = row.getByRole("rowheader");
    // Streamed rows sit in a hidden S:* div first and get swapped; poll until the revealed copy measures.
    await expect
      .poll(async () => (await identity.boundingBox())?.width ?? 0)
      // At 320 the RSVP badge sets its column's minimum; the name wraps, never scrolls.
      .toBeGreaterThan(identityMin(width));
    // Narrow screens drop secondary columns instead of scrolling; the row menu stays.
    const table = page.getByRole("region", { name: "Tabel undangan" });
    await expect(table).toHaveAttribute("tabindex", "0");
    expect(
      await table.evaluate(
        (region) => region.scrollWidth <= region.clientWidth,
      ),
    ).toBe(true);
    await expect(rowMenuTrigger(row)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    // The first pick restricts subsequent selections to the same status.
    await expect(row.getByRole("checkbox")).toBeEnabled();
    await expect(row.getByRole("cell").filter({ visible: true })).toHaveCount(
      1 + contentColumns(width),
    );
    // Selecting a row keeps the same layout: the name stays readable and nothing scrolls.
    const archived = page.getByRole("row").filter({
      has: page.getByRole("link", { name: "Household 02", exact: true }),
    });
    const selectAll = page.getByRole("checkbox", {
      name: /^Pilih semua undangan .* di halaman ini$/,
    });
    await archived
      .getByRole("checkbox", { name: "Pilih Household 02" })
      .check();
    await expect(row.getByRole("checkbox")).toBeDisabled();
    await expect(selectAll).toHaveAttribute("data-state", "indeterminate");
    await expect(
      page.getByRole("region", { name: "Pilihan undangan" }),
    ).toContainText("1 dipilih");
    expect(
      (await archived.getByRole("rowheader").boundingBox())!.width,
    ).toBeGreaterThan(identityMin(width));
    expect(
      await table.evaluate(
        (region) => region.scrollWidth <= region.clientWidth,
      ),
    ).toBe(true);
    await expect(rowMenuTrigger(archived)).toBeVisible();
    await archived
      .getByRole("checkbox", { name: "Pilih Household 02" })
      .uncheck();
    await expect(selectAll).toHaveAttribute("data-state", "unchecked");
    await expect(
      page.getByRole("region", { name: "Pilihan undangan" }),
    ).toHaveCount(0);
    const detailLink = row.getByRole("link", {
      name: "Household 01",
      exact: true,
    });
    await detailLink.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(detailLink).toBeFocused();
    await expect(detailLink).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Household 01",
        exact: true,
      }),
    ).toBeVisible();
  });
}

test("destructive action labels remain legible on hover", async ({ page }) => {
  await login(page);
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await openDetailTab(page, "Pengaturan");
  const button = page.getByRole("button", {
    name: "Ganti tautan undangan",
    exact: true,
  });
  await button.hover();
  // Resolve the token through a probe so the assertion follows the theme, not a hard-coded colour.
  const destructive = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--destructive)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(button).toHaveCSS("color", destructive);

  // Review Focus 4: a destructive confirmation must not look like the plum primary action.
  await button.click();
  const confirm = page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Ganti tautan undangan", exact: true });
  await expect(confirm).toHaveAttribute("data-variant", "destructive");
  const primary = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--primary)";
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  const confirmBackground = await confirm.evaluate(
    (node) => getComputedStyle(node).backgroundColor,
  );
  expect(confirmBackground).not.toBe(primary);
  expect(confirmBackground).not.toBe("rgba(0, 0, 0, 0)");
});

test("text enlargement preserves optional fields, errors and keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await login(page);
  await page.goto("/invitations/new");
  // The form streams in after load; until React reveals it a hidden copy doubles every text match.
  await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.getByText("Nama di undangan dan pesan", { exact: true }).click();
  await page
    .getByLabel("Nama undangan", { exact: true })
    .fill("Sample household with a deliberately long display name");
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(page.locator("#invitee-0")).toBeFocused();
  await expect(page.locator("#invitee-0")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.locator("#invitee-0").fill("Sample Guest");
  await page
    .getByText("Pendamping dan anak", {
      exact: true,
    })
    .click();
  await page.getByLabel("Perkiraan jumlah anak", { exact: true }).fill("-1");
  await page
    .getByText("Pendamping dan anak", {
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(page.locator("#additionalChildren")).toBeFocused();
  await expect(page.locator("#children-error")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

// A native legend straddles the fieldset's top border; each FieldLegend must render inside its FieldSet box.
async function expectLegendsInside(page: Page) {
  await expect(
    page.locator('[data-slot="field-set"]:visible').first(),
  ).toBeVisible();
  const legends = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-slot="field-set"] > [data-slot="field-legend"]',
      ),
    ]
      .filter((legend) => legend.getBoundingClientRect().height > 1)
      .map((legend) => ({
        text: legend.textContent,
        inside:
          legend.getBoundingClientRect().top >=
          legend.parentElement!.getBoundingClientRect().top - 0.5,
      })),
  );
  expect(legends.length, page.url()).toBeGreaterThan(0);
  expect(
    legends.filter(({ inside }) => !inside).map(({ text }) => text),
    page.url(),
  ).toEqual([]);
}

test("form legends sit inside their bordered boxes", async ({ page }) => {
  await login(page, "list-owner@example.com");
  await page.goto(
    "/event-content?eventId=11111111-1111-4111-8111-111111111111",
  );
  await expectLegendsInside(page);
  // Some invitation form legends are screen-reader only; they must still name each group.
  await page.goto("/invitations/new");
  for (const name of ["Acara", "Data tamu", "Pengaturan undangan opsional"])
    await expect(page.getByRole("group", { name, exact: true })).toBeVisible();
});

for (const width of [320, 375, 412, 768, 1280]) {
  test(`owner can select active invitations for archiving at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, "list-owner@example.com");
    await page.goto("/invitations?status=ACTIVE");
    const table = page.getByRole("region", { name: "Tabel undangan" });
    await expect(table.locator("tbody tr")).toHaveCount(14);
    await expect(table.getByRole("checkbox")).toHaveCount(15);
    await table
      .getByRole("checkbox", { name: "Pilih semua di halaman ini" })
      .check();
    const bar = page.getByRole("region", { name: "Pilihan undangan" });
    await expect(bar).toContainText("14 dipilih");
    await expect(bar.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
    await bar.getByRole("button", { name: "Arsipkan…" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Arsipkan 14 undangan?",
    });
    await expect(dialog.getByRole("button", { name: "Batal" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(bar).toContainText("14 dipilih");
    const row = table.getByRole("row").filter({
      has: page.getByRole("link", { name: "Household 01", exact: true }),
    });
    await expect(row.getByRole("cell").filter({ visible: true })).toHaveCount(
      1 + contentColumns(width),
    );
    await expect
      .poll(
        async () =>
          (await row.getByRole("rowheader").boundingBox())?.width ?? 0,
      )
      .toBeGreaterThan(identityMin(width));
    expect(
      await table.evaluate(
        (region) => region.scrollWidth <= region.clientWidth,
      ),
    ).toBe(true);
    await expect(rowMenuTrigger(row)).toBeVisible();
  });
}

test("invitation table keeps its action column in view beside the sidebar at 1280px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page, "list-owner@example.com");
  await page.goto("/invitations");
  const table = page.locator('[data-slot="table-container"]').last();
  await expect(table.getByRole("columnheader", { name: "Aksi" })).toBeVisible();
  const { client, scroll } = await table.evaluate((node) => ({
    client: node.clientWidth,
    scroll: node.scrollWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
  // Linux renders the same text ~20px wider than Windows, so the table needs room to spare.
  const minContent = await table.evaluate((node) => {
    const table = node.querySelector("table")!;
    table.style.width = "min-content";
    const width = table.offsetWidth;
    table.style.width = "";
    return width;
  });
  expect(minContent).toBeLessThanOrEqual(client - 24);
});

test("RSVP override legends sit inside their bordered boxes", async ({
  page,
}) => {
  await login(page, "rsvp-owner@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await page.getByRole("button", { name: "Ubah RSVP" }).click();
  await expectLegendsInside(page);
});

const sweepRoutes = [
  "/",
  "/invitations",
  "/invitations/new",
  "/invitations/import",
  "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
  "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit",
  "/pengiriman",
  "/pengiriman/antrean",
  "/rsvps",
  "/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
  "/messages",
  "/reports",
  "/events",
  "/event-content",
  "/event-content?eventId=11111111-1111-4111-8111-111111111111",
  "/settings/music",
  "/settings/rsvp",
  "/settings/message-template",
  "/settings/staff",
  "/settings/activity",
  "/account/password",
];

// The long- prefix makes the mock render a 60-character household name; the email itself is 50 characters.
const longEmail = "long-names-owner-with-a-longer-mailbox@example.com";

for (const width of [320, 375, 412, 768, 1280]) {
  test(`every protected route fits ${width}px and has no serious axe violations`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    await login(page, longEmail);
    for (const route of sweepRoutes) {
      // Not networkidle: the music settings page keeps its audio request open.
      await page.goto(route);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
      // Date fields stay dimmed until hydration; axe would read that faded text as low contrast.
      await expect(
        page.locator('[data-slot="field"][data-disabled]'),
      ).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${route} overflows at ${width}px`,
      ).toBe(true);
      await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
      const violations = await page.evaluate(async () => {
        const { violations } = await (
          window as unknown as {
            axe: {
              run: (context: Document) => Promise<{
                violations: {
                  id: string;
                  impact: string | null;
                  nodes: { target: string[] }[];
                }[];
              }>;
            };
          }
        ).axe.run(document);
        return violations
          .filter(({ impact }) => impact === "serious" || impact === "critical")
          .map(
            ({ id, nodes }) =>
              `${id}: ${nodes.map(({ target }) => target.join(" ")).join(", ")}`,
          );
      });
      expect(violations, `${route} at ${width}px`).toEqual([]);
    }
  });
}

test("detail tabs fit 320px with room for wider Linux fonts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page);
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Bagian detail undangan" });
  await expect(tabs).toBeVisible();
  // Measured straight after a resize: the phone sizes must apply at once, not animate in.
  await page.setViewportSize({ width: 320, height: 900 });
  // Linux renders the labels a few px wider than Windows, so keep spare room inside the column.
  // Phones stretch the tablist to the column, so measure what its labels need.
  const { width, column } = await tabs.evaluate((node: HTMLElement) => {
    node.style.width = "min-content";
    const width = node.offsetWidth;
    node.style.width = "";
    return { width, column: node.parentElement!.clientWidth };
  });
  expect(width).toBeLessThanOrEqual(column - 16);
});

// Every role lands on screens that read as one product: a Title Case h1, the breadcrumb on shell pages, no error.
const roleViews: { email?: string; routes: string[] }[] = [
  { routes: ["/login"] },
  // Its own email keeps this sweep's mock state apart; the reports-server prefix unlocks report data.
  { email: "reports-server-route-sweep@example.com", routes: sweepRoutes },
  { email: "staff@example.com", routes: ["/checkin"] },
  { email: "guest-manager@example.com", routes: ["/reception"] },
  {
    email: "sender@example.com",
    routes: ["/pengiriman", "/pengiriman/antrean"],
  },
  {
    email: "manager-sender@example.com",
    routes: ["/invitations", "/pengiriman"],
  },
  {
    email: "invitation-manager@example.com",
    routes: [
      "/invitations",
      "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
    ],
  },
];
// Pages outside the admin shell carry no breadcrumb.
const shellless = ["/login", "/checkin", "/reception", "/account/password"];
// Indonesian joining words stay lowercase inside a title.
const joiners = new Set(["dan", "di", "ke", "dari", "untuk", "atau", "&"]);

for (const width of [320, 1280]) {
  test(`every role sees a titled, located, error-free page at ${width}px`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    for (const { email, routes } of roleViews) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
      });
      const page = await context.newPage();
      if (email) await signIn(page, email);
      for (const route of routes) {
        const at = `${email ?? "anonymous"} ${route} at ${width}px`;
        await page.goto(route);
        await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(
          0,
        );
        const heading = page.getByRole("heading", { level: 1 });
        await expect(heading, at).toHaveCount(1);
        const title = (await heading.innerText()).trim();
        expect(
          title
            .split(/\s+/)
            .filter((word, index) => !(index > 0 && joiners.has(word)))
            .filter((word) => /^\p{Ll}/u.test(word)),
          `${at} h1 "${title}"`,
        ).toEqual([]);
        const breadcrumb = page.getByRole("navigation", {
          name: "Lokasi halaman",
        });
        // Dashboard's lone crumb would only repeat its h1.
        if (shellless.includes(route) || route === "/")
          await expect(breadcrumb, at).toHaveCount(0);
        else await expect(breadcrumb, at).toBeVisible();
        await expect(
          page.locator('[data-slot="alert"][data-variant="error"]:visible'),
          at,
        ).toHaveCount(0);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${at} overflows`,
        ).toBe(true);
      }
      await context.close();
    }
  });
}

for (const width of [375, 1280]) {
  test(`activity reads as actor, action, time and target at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    await page.goto("/settings/activity");
    const rows = page
      .getByRole("region", { name: "Tabel aktivitas" })
      .locator("tbody tr");
    const row = (action: string) => rows.filter({ hasText: action });
    // Phones keep rows one height and open the rest in a sheet.
    const details = async (target: Locator) => {
      if (width >= 768) return target;
      await target.getByRole("button", { name: /^Rincian/ }).click();
      return page.getByRole("dialog", { name: "Rincian aktivitas" });
    };
    await expect(
      row("Menghapus 3 ucapan")
        .getByText("Ucapan tamu", { exact: true })
        .filter({ visible: true }),
    ).toHaveCount(1);
    // The visible target leads with words; the ID stays one click away.
    const archived = row("Mengarsipkan undangan");
    await expect(archived).not.toContainText(
      "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
    );
    await archived
      .getByRole("button", { name: "ID undangan" })
      .filter({ visible: true })
      .click();
    await expect(page.getByRole("dialog", { name: "ID undangan" })).toHaveText(
      "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
    );
    await page.keyboard.press("Escape");
    await expect(
      archived
        .getByRole("link", { name: "Buka undangan" })
        .filter({ visible: true }),
    ).toHaveAttribute(
      "href",
      "/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
    );
    await expect(
      (await details(archived))
        .getByText("Admin undangan")
        .filter({ visible: true }),
    ).toBeVisible();
    if (width < 768) await page.keyboard.press("Escape");
    await expect(archived.getByRole("time")).toHaveText(
      "9 Des 2026, 15.45 WIB",
    );
    await expect(
      row("Menghapus undangan")
        .getByText("Undangan sudah dihapus")
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(row("Mengimpor undangan")).toContainText(
      "22 undangan, 51 tamu",
    );
    // Changed fields read as Indonesian words, never API field names.
    const edited = row("Mengubah template pesan");
    await expect(edited).toContainText("Isi pesan, nama template, pihak");
    await expect(edited).not.toContainText("body");
    await expect(
      edited
        .getByRole("link", { name: "Keluarga Pria" })
        .filter({ visible: true }),
    ).toHaveAttribute(
      "href",
      "/settings/message-template/dddddddd-dddd-4ddd-8ddd-000000000001",
    );
    await expect(row("Mengubah undangan")).toContainText(
      "Nama undangan, batas waktu RSVP",
    );
    // A permanently deleted template keeps its final name, marked, without a dead link.
    for (const action of [
      "Menghapus template pesan",
      "Mengarsipkan template",
    ]) {
      const gone = row(action);
      await expect(gone).toContainText("Kerabat Lama (dihapus)");
      await expect(gone.getByRole("link")).toHaveCount(0);
    }
    // Staff access changes name the account and the role sets, never enum names.
    const granted = row("Menjadikan pemilik");
    await expect(
      granted
        .getByText("promoted-manager@example.com")
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      (await details(granted))
        .getByText("Admin undangan, Pengirim undangan → Pemilik")
        .filter({ visible: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
