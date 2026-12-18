import { checkConfirmationKeyboard } from "./confirmation-keyboard";
import { expect, test, type Page } from "@playwright/test";
import { interceptWhatsApp } from "./helpers/whatsapp";
import { chooseOption } from "./helpers/choose-option";
import {
  pickWibDate,
  pickWibTime,
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "./helpers/wib-date-time";
import {
  chooseRowAction,
  openRowMenu,
  rowMenuTrigger,
} from "./helpers/row-menu";
import { openDetailTab } from "./helpers/detail-tab";
import { events } from "../tests/invitation-fixtures";
async function login(page: Page, email = "list-owner@example.com") {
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
async function form(page: Page, email = "create-owner@example.com") {
  await login(page, email);
  await page.goto("/invitations/new");
  await page.getByText("Nama di undangan dan pesan", { exact: true }).click();
  await expect(page.getByLabel("Nama undangan", { exact: true })).toBeVisible();
  await page
    .getByLabel("Nama undangan", { exact: true })
    .fill("  New sample household  ");
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Sample guest");
  await expect(
    page.getByRole("region", { name: "Acara pernikahan" }),
  ).toContainText("disertakan secara otomatis");
  for (const group of ["Pendamping dan anak", "Batas RSVP dan catatan"])
    await page.getByText(group, { exact: true }).click();
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", () => {
    throw new Error("Unexpected browser error");
  });
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    ) {
      throw new Error("Unexpected browser console error");
    }
  });
});
test("list fields, URL search/filter/sort/page state, refresh and back", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(25);
  await expect(
    page.getByRole("rowheader", {
      name: "Household 01 Mempelai Pria · Greeting 1",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Diarsipkan");
  await expect(
    page.getByRole("table").getByText("Hadir", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Tidak hadir");
  const search = page.getByLabel("Cari undangan", { exact: true });
  await search.fill("  Household  ");
  await search.press("Enter");
  await expect(page).toHaveURL(/search=Household/);
  await page.getByRole("button", { name: /^Filter lainnya/ }).click();
  await chooseOption(page, "Status undangan", "Aktif");
  await expect(page).toHaveURL(/status=ACTIVE/);
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Status RSVP" })
    .getByRole("link", { name: /^Belum menjawab/ })
    .click();
  await expect(page).toHaveURL(/rsvpStatus=PENDING/);
  await chooseOption(page, "Urutkan", "Nama A–Z");
  await expect(page).toHaveURL(/sortBy=displayName/);
  await chooseOption(page, "Per halaman", "10 / halaman");
  await expect(page).toHaveURL(/page=1&pageSize=10/);
  // Two filtered rows per page give this flow a page 2; a URL size stays selectable.
  await page.goto(page.url().replace("pageSize=10", "pageSize=2"));
  await expect(
    page.getByRole("combobox", { name: "Per halaman", exact: true }),
  ).toHaveText("2 / halaman");
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(2);
  await page
    .getByRole("link", { name: "Halaman berikutnya", exact: true })
    .click();
  await expect(page).toHaveURL(/page=2/);
  expect(new URL(page.url()).searchParams.get("status")).toBe("ACTIVE");
  expect(new URL(page.url()).searchParams.get("rsvpStatus")).toBe("PENDING");
  await page.reload();
  await expect(page.getByLabel("Cari undangan", { exact: true })).toHaveValue(
    "Household",
  );
  await page.goBack();
  await expect(page).toHaveURL(/page=1/);
  await page.getByRole("link", { name: "Hapus filter" }).click();
  await expect(page).toHaveURL(/\/invitations$/);
  await expect(search).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Filter lainnya", exact: true }),
  ).toBeVisible();
});
test("sharing keeps delayed responses on their invitation and uses an honest clipboard fallback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("Test clipboard unavailable");
        },
      },
    });
  });
  const opened = await interceptWhatsApp(page);
  await login(page, "sharing-owner@example.com");
  await page.goto("/invitations");
  const results = page.getByRole("region", {
    name: "Hasil pencarian undangan",
  });
  const first = results.getByRole("row").filter({ hasText: "Household 01" });
  const second = results.getByRole("row").filter({ hasText: "Household 03" });
  const firstId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
  const secondId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
  const firstLink = `http://localhost:3000/i/${"a".repeat(43)}`;
  const secondLink = `http://localhost:3000/i/mock-${secondId}-1`;
  const wrongOriginLink = `https://untrusted.example.invalid/i/${"c".repeat(43)}`;
  const calls: string[] = [];
  let releaseFirst: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.route("**/api/admin/invitations/*/public-url", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[4]!;
    calls.push(id);
    // Let the mock API serve the same current link for preview and WhatsApp handoff.
    if (id === secondId) return route.continue();
    if (id === firstId) await held;
    await route.fulfill({
      status: 200,
      json: {
        publicTokenVersion: 1,
        publicUrl: id === firstId ? firstLink : wrongOriginLink,
      },
    });
  });
  const toasts = page.locator("[data-sonner-toast]");
  const dialog = page.getByRole("dialog");
  try {
    await expect(rowMenuTrigger(first)).toBeEnabled();
    expect(calls).toEqual([]);
    await chooseRowAction(first, "Salin tautan");
    await expect(toasts).toContainText("Memuat tautan undangan…");
    await expect(
      (await openRowMenu(first)).getByRole("menuitem", {
        name: "Kirim WhatsApp",
      }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect.poll(() => calls).toEqual([firstId]);
    await chooseRowAction(second, "Salin tautan");
    await expect(
      toasts.filter({ hasText: "Tautan lain sedang disalin" }),
    ).toBeVisible();
    expect(calls).toEqual([firstId]);
    releaseFirst();
    // The delayed result opens on its own invitation: the first link, never the second.
    await expect(dialog).toContainText("Papan klip tidak tersedia");
    await expect(dialog.getByLabel("Tautan undangan")).toHaveValue(firstLink);
    await expect(
      toasts.filter({ hasText: "Tautan undangan disalin." }),
    ).toHaveCount(0);
    await expect(toasts.filter({ hasText: "Memuat tautan" })).toHaveCount(0);
    expect(page.url().includes("/i/")).toBe(false);
    expect(
      await page.evaluate(
        () =>
          ![
            ...Object.values(localStorage),
            ...Object.values(sessionStorage),
          ].some((value) => value.includes("localhost:3000/i/")),
      ),
    ).toBe(true);
    await dialog.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const third = results.getByRole("row").filter({ hasText: "Household 05" });
    await chooseRowAction(third, "Kirim WhatsApp");
    await expect(
      toasts.filter({ hasText: "belum dapat diverifikasi" }),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect((await page.content()).includes(wrongOriginLink)).toBe(false);

    await chooseRowAction(second, "Kirim WhatsApp");
    await expect(dialog).toContainText("Periksa penerima");
    await dialog.getByRole("button", { name: "Buka WhatsApp" }).click();
    await expect.poll(() => opened.length).toBe(1);
    expect(opened[0]!.searchParams.get("text")?.endsWith(secondLink)).toBe(
      true,
    );
    expect(calls).toEqual([
      firstId,
      "aaaaaaaa-aaaa-4aaa-8aaa-000000000005",
      secondId,
      secondId,
    ]);
  } finally {
    releaseFirst();
  }
});

test("WhatsApp freshness rejects unexpected responses without opening an external page", async ({
  page,
}) => {
  await login(page, "sharing-check-owner@example.com");
  await page.goto("/invitations");
  const row = page.getByRole("row").filter({ hasText: "Household 01" });
  const prepare = () => chooseRowAction(row, "Kirim WhatsApp");
  const handoff = page
    .getByRole("dialog")
    .getByRole("button", { name: "Buka WhatsApp" });
  const valid = `http://localhost:3000/i/${"a".repeat(43)}`;
  const endpoint = "**/api/admin/invitations/*/public-url";
  const opened = await interceptWhatsApp(page);
  const failures = [
    { status: 403, message: "tidak memiliki akses" },
    { status: 404, message: "tidak ditemukan" },
    {
      status: 200,
      publicUrl: "https://untrusted.example.invalid" + new URL(valid).pathname,
      message: "belum dapat diverifikasi",
    },
    {
      status: 200,
      publicUrl: valid + "?unexpected=1",
      message: "belum dapat diverifikasi",
    },
    { status: 500, message: "belum dapat diverifikasi" },
    { status: null, message: "belum dapat diverifikasi" },
  ];
  for (const failure of failures) {
    await page.route(
      endpoint,
      (route) =>
        route.fulfill({ json: { publicTokenVersion: 1, publicUrl: valid } }),
      { times: 1 },
    );
    await prepare();
    await expect(handoff).toBeEnabled();
    await page.route(
      endpoint,
      (route) =>
        failure.status === null
          ? route.abort("timedout")
          : route.fulfill({
              status: failure.status,
              json: { publicTokenVersion: 1, publicUrl: failure.publicUrl },
            }),
      { times: 1 },
    );
    await handoff.click();
    await expect(
      page.locator("[data-sonner-toast]").filter({ hasText: failure.message }),
    ).not.toHaveCount(0);
    await expect(handoff).toHaveCount(0);
    expect(opened).toHaveLength(0);
  }
});

test("pending WhatsApp validation runs once and cancels on navigation or dismissal", async ({
  page,
}) => {
  await login(page, "sharing-navigation-owner@example.com");
  await page.goto("/invitations");
  const first = page.getByRole("row").filter({ hasText: "Household 01" });
  const dialog = page.getByRole("dialog");
  const open = dialog.getByRole("button", { name: "Buka WhatsApp" });
  const firstLink = `http://localhost:3000/i/${"a".repeat(43)}`;
  const endpoint = "**/api/admin/invitations/*/public-url";
  let delayed: (() => Promise<void>) | undefined;
  let currentCalls = 0;
  const opened = await interceptWhatsApp(page);
  await page.route(endpoint, async (route) => {
    currentCalls += 1;
    await delayed?.();
    await route
      .fulfill({
        json: { publicTokenVersion: 1, publicUrl: firstLink },
      })
      .catch(() => undefined);
  });
  for (const exit of ["navigate", "dismiss"]) {
    await chooseRowAction(first, "Kirim WhatsApp");
    await expect(open).toBeEnabled();
    const received = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    delayed = () => {
      received.resolve();
      return release.promise;
    };
    const before = currentCalls;
    try {
      await open.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await received.promise;
      await expect(open).toHaveAttribute("aria-disabled", "true");
      expect(currentCalls - before).toBe(1);
      if (exit === "navigate") {
        await page.goBack();
        await expect(
          page.getByRole("heading", { name: "Dashboard", exact: true }),
        ).toBeVisible();
      } else {
        // Escape closes the dialog and must cancel the pending check, not hand off later.
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      }
    } finally {
      release.resolve();
      delayed = undefined;
    }
    await page.waitForTimeout(500);
    expect(opened).toHaveLength(0);
    if (exit === "navigate") {
      await page.goForward();
      await expect(dialog).toHaveCount(0);
      await expect(rowMenuTrigger(first)).toBeEnabled();
    }
  }
});

test("eligibility form rejects duplicate event selections and restores URL state on back", async ({
  page,
}) => {
  await login(page, "filter-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("button", { name: /^Filter lainnya/ }).click();
  await chooseOption(page, "Kriteria acara", "Hanya acara terpilih");
  // The criterion waits for its event; the URL cannot hold it alone.
  await expect(page).not.toHaveURL(/eligibility=/);
  await chooseOption(page, "Acara", events[0]!.name);
  await expect(page).toHaveURL(/eligibility=exact/);
  const second = page.getByRole("combobox", { name: "Acara kedua (opsional)" });
  await chooseOption(page, "Acara kedua (opsional)", events[0]!.name);
  const error = page
    .getByRole("alert")
    .filter({ hasText: "Pilih acara yang berbeda" });
  await expect(error).toBeVisible();
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect(page).not.toHaveURL(/secondEventId=/);
  await chooseOption(page, "Acara kedua (opsional)", events[1]!.name);
  await expect(page).toHaveURL(/secondEventId=/);
  await expect(error).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Hasil pencarian undangan" }),
  ).toContainText("1–6 dari 6 undangan");
  await page.goBack();
  await expect(second).toHaveText("Satu acara saja");
  await page.goForward();
  await expect(second).toHaveText(events[1]!.name);
});

test("Buat undangan leads; import and download share a keyboard File menu", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  const actions = page.locator("[data-slot=page-header-actions]");
  await expect(actions.locator(":scope > *")).toHaveText([
    "Buat undangan",
    "File",
  ]);
  const file = actions.getByRole("button", { name: "File", exact: true });
  await expect(file).toBeEnabled();
  await file.focus();
  await expect(file).toBeFocused();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Impor undangan",
    "Unduh daftar (Excel)",
  ]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(file).toBeFocused();
  await file.press("Enter");
  await menu
    .getByRole("menuitem", { name: "Unduh daftar (Excel)", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Unduh daftar pesan" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(file).toBeFocused();
  // Switching to the pointer after cancellation must also reopen the menu.
  await file.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(file).toBeFocused();
  await page.keyboard.press("Enter");
  const importItem = menu.getByRole("menuitem", {
    name: "Impor undangan",
    exact: true,
  });
  await expect(importItem).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/invitations\/import$/);
});

test("empty, no matches, beyond last and invalid URL are distinct", async ({
  page,
}) => {
  await login(page, "list-empty@example.com");
  await page.goto("/invitations");
  await expect(
    page.getByRole("heading", { name: "Belum ada undangan" }),
  ).toBeVisible();
  // An empty list has no footer: nothing to count or page through.
  await expect(
    page.getByRole("navigation", { name: "Navigasi halaman undangan" }),
  ).toHaveCount(0);
  await page.goto("/invitations?search=absent");
  await expect(
    page.getByRole("heading", { name: "Tidak ada undangan yang cocok" }),
  ).toBeVisible();
  // Only the empty result offers it, so there is one way to clear.
  await expect(page.getByRole("link", { name: "Hapus filter" })).toHaveCount(1);
  await page.getByRole("link", { name: "Hapus filter" }).click();
  await expect(
    page.getByRole("heading", { name: "Belum ada undangan" }),
  ).toBeVisible();
  await page.goto("/invitations?status=invalid");
  await expect(
    page.getByRole("heading", { name: "Pencarian atau filter tidak valid" }),
  ).toBeVisible();
});
test("valid beyond-final page preserves truthful totals and recovery", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations?page=99");
  await expect(
    page.getByRole("heading", { name: "Tidak ada undangan di halaman ini" }),
  ).toBeVisible();
  await expect(page.getByText("hanya berisi 27 undangan")).toBeVisible();
  await page
    .getByRole("link", { name: "Halaman pertama", exact: true })
    .click();
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(25);
});
for (const [email, title] of [
  ["list-error@example.com", "Belum dapat memuat undangan"],
  ["list-forbidden@example.com", "Akses tidak tersedia"],
  ["list-malformed@example.com", "Belum dapat memuat undangan"],
])
  test(`bounded list/event failure ${email}`, async ({ page }) => {
    await login(page, email);
    for (const path of ["/invitations", "/invitations/new"]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: title!, exact: true }),
      ).toBeVisible();
      await expect(page.locator("body")).not.toContainText(
        "Private diagnostic",
      );
    }
  });
test("401 reads use generic session-ended route", async ({ page }) => {
  await login(page, "list-ended@example.com");
  await page.goto("/invitations");
  await expect(page).toHaveURL(/\/login\?session=ended$/);
  await expect(page.getByText("Anda perlu masuk lagi.")).toBeVisible();
});
test("no active events blocks creation", async ({ page }) => {
  await login(page, "no-events@example.com");
  await page.goto("/invitations/new");
  await expect(
    page.getByRole("heading", { name: "Acara pernikahan tidak tersedia" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Coba lagi" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Kelola acara" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toHaveCount(0);
});

test("an inactive wedding session blocks creation", async ({ page }) => {
  await login(page, "single-inactive@example.com");
  await page.goto("/invitations/new");
  await expect(
    page.getByRole("heading", { name: "Acara pernikahan tidak tersedia" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Belum ada acara aktif.");
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toHaveCount(0);
});

test("multiple active sessions require explicit selection before create", async ({
  page,
}) => {
  await login(page, "session-selection-owner@example.com");
  await page.goto("/invitations/new");
  const sessions = page.getByRole("group", { name: "Acara", exact: true });
  const reception = sessions.getByRole("checkbox", { name: "Reception" });
  const ceremony = sessions.getByRole("checkbox", { name: "Ceremony" });
  await expect(reception).not.toBeChecked();
  await expect(ceremony).not.toBeChecked();
  await expect(sessions.getByRole("checkbox")).toHaveCount(2);
  await page
    .getByLabel("Nama lengkap", { exact: true })
    .fill("Synthetic guest");
  const create = page.getByRole("button", {
    name: "Buat undangan",
    exact: true,
  });
  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/admin/invitations"
    )
      posts++;
  });
  await create.click();
  await expect(sessions).toContainText("Pilih setidaknya satu acara aktif.");
  expect(posts).toBe(0);

  await reception.check();
  await ceremony.check();
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      new URL(candidate.url()).pathname === "/api/admin/invitations",
  );
  await create.click();
  const created = await response;
  expect(created.status()).toBe(201);
  expect(created.request().postDataJSON()).toMatchObject({
    eventIds: [events[0]!.id, events[1]!.id],
  });
  await expect(
    page.getByRole("heading", { name: "Undangan berhasil dibuat" }),
  ).toBeVisible();
  expect(posts).toBe(1);
});

test("create form payload is unchanged by Checkbox migration", async ({
  page,
}) => {
  await login(page, "payload-owner@example.com");
  await page.goto("/invitations/new");
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Payload guest");
  await page
    .getByText("Pendamping dan anak", {
      exact: true,
    })
    .click();
  await page.getByLabel("Izinkan satu pendamping").check();
  const sessions = page.getByRole("group", { name: "Acara", exact: true });
  await sessions.getByRole("checkbox", { name: "Ceremony" }).check();
  await sessions.getByRole("checkbox", { name: "Reception" }).check();
  const request = page.waitForRequest(
    (candidate) =>
      candidate.method() === "POST" &&
      new URL(candidate.url()).pathname === "/api/admin/invitations",
  );
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  // Recorded from the pre-migration native checkbox markup.
  expect((await request).postDataJSON()).toEqual({
    displayName: "Payload guest",
    greetingName: null,
    allowPlusOne: true,
    maxAdditionalChildren: 0,
    rsvpDeadlineAt: null,
    notes: null,
    side: null,
    eventIds: [
      "22222222-2222-4222-8222-222222222222",
      "11111111-1111-4111-8111-111111111111",
    ],
    invitees: [{ fullName: "Payload guest", category: "ADULT", label: null }],
  });
});

test("create deadline: a picked date waits for a dial-picked time, saves that WIB minute and reopens on it", async ({
  page,
}) => {
  // Its own owner: the mock keeps created invitations per login email.
  await form(page, "create-deadline@example.com");
  const name = "Batas waktu RSVP (WIB)";
  const deadline = wibDateTimeField(page, name);
  const error = page.locator("#deadline-error");
  const bodies: Array<{ rsvpDeadlineAt: string | null }> = [];
  await page.route("**/api/admin/invitations", async (route) => {
    if (route.request().method() === "POST")
      bodies.push(route.request().postDataJSON());
    await route.continue();
  });
  await pickWibDate(page, name, "2027-06-01");
  await expect(deadline.time).toHaveValue("");
  await expect(deadline.time).toHaveAttribute("placeholder", "--.--");
  const create = page.getByRole("button", {
    name: "Buat undangan",
    exact: true,
  });
  await create.click();
  await expect(error).toHaveText("Pilih atau ketik jam, misalnya 19.30.");
  await expect(deadline.date).toHaveAttribute("aria-invalid", "false");
  await expect(deadline.time).toBeFocused();
  expect(bodies).toHaveLength(0);

  await pickWibTime(page, name, "19:47");
  await expect(deadline.time).toHaveValue("19.47");
  await expect(error).toHaveCount(0);
  await expect(deadline.date).toHaveText("1 Jun 2027");
  await create.click();
  await expect(
    page.getByRole("heading", {
      name: "Undangan berhasil dibuat",
      exact: true,
    }),
  ).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]!.rsvpDeadlineAt).toBe("2027-06-01T12:47:00.000Z");

  await page
    .getByRole("link", { name: "Kembali ke undangan", exact: true })
    .last()
    .click();
  await page
    .getByRole("link", { name: "New sample household", exact: true })
    .click();
  await chooseRowAction(page.locator("main header").first(), "Ubah");
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, "Batas waktu RSVP", "2027-06-01T19:47");
});

test("unavailable session storage blocks create before any POST", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "invitation-create-pending")
        throw new DOMException(
          "Synthetic unavailable storage",
          "QuotaExceededError",
        );
      original.call(this, key, value);
    };
  });
  await form(page);
  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/admin/invitations"
    )
      posts++;
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("form", { name: "Buat undangan" }).getByRole("alert"),
  ).toContainText("penyimpanan browser dimatikan");
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toBeDisabled();
  expect(posts).toBe(0);
});

test("invalid optional settings reopen and focus their accessible error without POST", async ({
  page,
}) => {
  await form(page);
  await page.getByLabel("Jumlah anak", { exact: true }).fill("-1");
  await page
    .getByText("Pendamping dan anak", {
      exact: true,
    })
    .click();
  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/admin/invitations"
    )
      posts++;
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(page.getByLabel("Jumlah anak", { exact: true })).toBeFocused();
  await expect(page.locator("#children-error")).toBeVisible();
  await expect(page.locator("#additionalChildren")).toHaveAttribute(
    "aria-describedby",
    "children-error",
  );
  expect(posts).toBe(0);
});

test("loading announces list and event reads without fake rows or an incomplete form", async ({
  page,
}) => {
  await login(page, "list-slow@example.com");
  await page.goto("/invitations", { waitUntil: "commit" });
  // The streamed page shell carries its own skeleton in a hidden swap div for a moment.
  await expect(
    page
      .getByText("Memuat undangan…", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(25);
  await page.goto("/invitations/new", { waitUntil: "commit" });
  await expect(
    page.getByText("Memuat acara pernikahan…", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Buat undangan", exact: true }),
  ).toBeVisible();
});
test("create exact body, event order, duplicate names, double-submit and fresh success list", async ({
  page,
}) => {
  await form(page, "create-success@example.com");
  await expect(page.getByLabel("Reception", { exact: true })).toHaveCount(0);
  await page.getByLabel("Sapaan", { exact: true }).fill("  Dear guests ");
  await page.getByLabel("Jumlah anak", { exact: true }).fill("2");
  await setWibDateTime(page, "Batas waktu RSVP (WIB)", "2026-12-25T23:59");
  await page.getByLabel("Catatan internal").fill(" private note ");
  await page.getByLabel("Izinkan satu pendamping").check();
  await page.getByRole("button", { name: "Tambah tamu", exact: true }).click();
  await expect(page.locator("#invitee-1")).toBeFocused();
  await page.locator("#invitee-1").fill("Sample guest");
  await chooseOption(
    page.getByRole("group", { name: "Tamu 2", exact: true }),
    "Kategori",
    "Anak",
  );
  let posts = 0;
  let payload: unknown;
  let secure = false;
  await page.route("**/api/admin/invitations", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    posts++;
    payload = route.request().postDataJSON();
    const headers = await route.request().allHeaders();
    secure =
      Boolean(headers["x-csrf-token"]) &&
      headers.origin === "http://localhost:3001" &&
      Boolean(headers.cookie) &&
      !headers["idempotency-key"];
    await route.fulfill({ response: await route.fetch() });
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(
    page.getByRole("button", { name: "Membuat…", exact: true }),
  ).toBeDisabled();
  await expect(page.getByText("Membuat undangan…")).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Undangan berhasil dibuat",
      exact: true,
    }),
  ).toBeVisible();
  const publicUrl = await page
    .getByLabel("Tautan undangan", { exact: true })
    .inputValue();
  expect(new URL(publicUrl).pathname).toMatch(/^\/i\/[\w-]{43}$/);
  // No number yet: no untracked or English share, only the link and the way to add one.
  await expect(page.getByRole("link", { name: /tidak dicatat/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("region", { name: "Kirim lewat WhatsApp" }),
  ).toContainText("Nomor WhatsApp belum diisi.");
  expect(posts).toBe(1);
  expect(secure).toBe(true);
  expect(payload).toEqual({
    displayName: "New sample household",
    greetingName: "Dear guests",
    allowPlusOne: true,
    maxAdditionalChildren: 2,
    rsvpDeadlineAt: "2026-12-25T16:59:00.000Z",
    notes: "private note",
    side: null,
    eventIds: [events[0]!.id],
    invitees: [
      { fullName: "Sample guest", category: "ADULT", label: null },
      { fullName: "Sample guest", category: "CHILD", label: null },
    ],
  });
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
  ).toBe(0);
  await expect(page.locator("body")).not.toContainText("synthetic-create-only");
  await page
    .getByRole("link", { name: "Kembali ke undangan", exact: true })
    .last()
    .click();
  await expect(
    page.getByRole("rowheader", {
      name: "New sample household Belum ditentukan · Dear guests",
      exact: true,
    }),
  ).toHaveCount(1);
});
test("create: the owner sends the new invitation by recorded WhatsApp with its effective RSVP deadline", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes: { status: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/status"))
      writes.push(request.postDataJSON());
  });
  // "-batas": the general template names [BATAS RSVP] and the policy is readable.
  await form(page, "create-batas-owner@example.com");
  await page.getByLabel("Nomor WhatsApp (opsional)").fill("0812-3456-7890");
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Undangan berhasil dibuat",
      exact: true,
    }),
  ).toBeVisible();
  const send = page.getByRole("region", { name: "Kirim lewat WhatsApp" });
  await expect(send).toContainText("+6281234567890");
  await expect(page.getByRole("link", { name: /tidak dicatat/ })).toHaveCount(
    0,
  );
  await send
    .getByRole("button", { name: "Siapkan pesan WhatsApp", exact: true })
    .click();
  // No own deadline: [BATAS RSVP] is the general one from the public link read.
  const preview = send.getByLabel("Pratinjau pesan");
  await expect(preview).toHaveValue(
    /^Halo New sample household, mohon konfirmasi sebelum 25 Desember 2026 pukul 23\.59 WIB:\nhttp:\/\/localhost:3000\/i\//,
  );
  const text = await preview.inputValue();
  await send
    .getByRole("button", { name: "Buka WhatsApp", exact: true })
    .click();
  await expect.poll(() => opened.length).toBe(1);
  expect(opened[0]!.searchParams.get("phone")).toBe("6281234567890");
  expect(opened[0]!.searchParams.get("text")).toBe(text);
  const confirm = page.getByRole("group", { name: "Konfirmasi pengiriman" });
  await confirm.getByRole("button", { name: "Tandai terkirim" }).click();
  await expect(confirm).toHaveCount(0);
  expect(writes).toEqual([expect.objectContaining({ status: "SENT" })]);

  await page
    .getByRole("link", { name: "Kelola undangan ini", exact: true })
    .click();
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  await openDetailTab(page, "Pengaturan");
  await expect(
    page.getByText("Batas umum · 25 Des 2026, 23.59 WIB", { exact: true }),
  ).toBeVisible();
});
test("detail maps safe projections and loads public link only on demand", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Household 01", exact: true }),
  ).toBeVisible();
  await openDetailTab(page, "Tamu");
  await expect(page.getByText("Sample guest", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Reception/ })).toBeVisible();
  await openDetailTab(page, "Aktivitas");
  await expect(page.getByText("2 seluruhnya, 1 disembunyikan")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("publicTokenHash");
  await expect(page.locator("body")).not.toContainText("qrPayload");
  await expect(page.locator("#publicUrl")).toHaveCount(0);
  await openDetailTab(page, "Pengaturan");
  await page.getByRole("button", { name: "Lihat tautan undangan" }).click();
  await expect(page.locator("#publicUrl")).toContainText(
    "http://localhost:3000/i/mock-",
  );
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Tautan undangan dimuat.",
  );
  expect(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
  ).toBe(0);
});

test("detail manages invitees and event eligibility with explicit conflict recovery", async ({
  page,
}) => {
  await login(page, "invitee-event-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Household 01", exact: true }),
  ).toBeVisible();
  await openDetailTab(page, "Tamu");
  await expect(
    page.getByRole("checkbox", { name: /Old event/ }),
  ).toBeDisabled();

  let inviteePosts = 0;
  let createPayload: unknown;
  let createSecure = false;
  await page.route("**/api/admin/invitations/*/invitees", async (route) => {
    inviteePosts++;
    createPayload = route.request().postDataJSON();
    const headers = await route.request().allHeaders();
    createSecure =
      Boolean(headers["x-csrf-token"]) &&
      headers.origin === "http://localhost:3001" &&
      !headers["idempotency-key"];
    await route.fulfill({ response: await route.fetch() });
  });
  await page.getByRole("button", { name: "Tambah tamu", exact: true }).click();
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Sample guest");
  await chooseOption(page, "Kategori", "Dewasa");
  await page.getByLabel("Label (opsional)").fill("  duplicate  ");
  await page
    .getByRole("button", { name: "Tambah tamu", exact: true })
    .last()
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page).toHaveURL(/inviteeCreated=1/);
  expect(inviteePosts).toBe(1);
  expect(createSecure).toBe(true);
  expect(createPayload).toEqual({
    fullName: "Sample guest",
    category: "ADULT",
    label: "duplicate",
  });
  // Keep request interception active while the replacement document hydrates.
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Tamu ditambahkan.",
  );
  await expect(page.getByText("Sample guest")).toHaveCount(2);

  const sampleRow = page.getByRole("row", {
    name: /Sample guest Dewasa Tidak ada/,
  });
  await expect(rowMenuTrigger(sampleRow)).toBeEnabled();

  let patchPayload: unknown;
  await page.route("**/api/admin/invitees/*", async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.continue();
      return;
    }
    patchPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 409,
      json: {
        error: {
          code: "CONFLICT",
          message: "SYNTHETIC_BACKEND_DIAGNOSTIC_NOT_FOR_DISPLAY",
        },
      },
    });
  });
  await chooseRowAction(sampleRow, "Ubah");
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Edited guest");
  await chooseOption(page, "Kategori", "Anak");
  await page.getByLabel("Label (opsional)").fill("Child");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  // The conflict notice must sit inside the open form, not behind its backdrop.
  await expect(
    page
      .getByRole("form", { name: "Ubah tamu" })
      .getByRole("alert")
      .filter({ hasText: "Data tamu ini telah berubah" }),
  ).toBeVisible();
  await expect(page.getByLabel("Nama lengkap", { exact: true })).toHaveValue(
    "Edited guest",
  );
  expect(patchPayload).toEqual({
    expectedUpdatedAt: "2026-10-01T00:00:01.000Z",
    fullName: "Edited guest",
    category: "CHILD",
    label: "Child",
  });
  await page.unroute("**/api/admin/invitees/*");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page).toHaveURL(/inviteeUpdated=1/);
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Data tamu diperbarui.",
  );
  await expect(page.getByText("Edited guest", { exact: true })).toBeVisible();

  const editedRow = page.getByRole("row", { name: /Edited guest Anak Child/ });
  const deleteGuest = () => chooseRowAction(editedRow, "Hapus");
  await checkConfirmationKeyboard(
    page,
    rowMenuTrigger(editedRow),
    "Hapus tamu",
    deleteGuest,
  );
  await deleteGuest();
  await expect(
    page
      .getByRole("alertdialog", { name: "Hapus tamu" })
      .getByRole("button", { name: "Hapus tamu" }),
  ).toHaveAttribute("data-variant", "destructive");
  await page
    .getByRole("alertdialog", { name: "Hapus tamu" })
    .getByRole("button", { name: "Hapus tamu" })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "tercantum dalam RSVP" }),
  ).toBeVisible();
  await expect(page.getByText("Edited guest", { exact: true })).toBeVisible();

  // A rejected delete closes the modal so its feedback is reachable.
  let rejectDelete!: () => void;
  const deleteHeld = new Promise<void>((resolve) => {
    rejectDelete = resolve;
  });
  await page.route("**/api/admin/invitees/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    await deleteHeld;
    await route.fulfill({
      status: 403,
      json: { error: { code: "FORBIDDEN", message: "x" } },
    });
  });
  await deleteGuest();
  const deleteDialog = page.getByRole("alertdialog", { name: "Hapus tamu" });
  await deleteDialog.getByRole("button", { name: "Hapus tamu" }).click();
  // Escape must not dismiss the modal while the request is in flight.
  await expect(
    deleteDialog.getByRole("button", { name: "Menghapus…" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(deleteDialog).toBeVisible();
  rejectDelete();
  await expect(
    page.getByRole("alertdialog", { name: "Hapus tamu" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("alert").filter({ hasText: "akses" }),
  ).toBeVisible();
  await page.unroute("**/api/admin/invitees/*");

  await chooseRowAction(
    page.getByRole("row", { name: /Sample child Anak Child/ }),
    "Hapus",
  );
  await page
    .getByRole("alertdialog", { name: "Hapus tamu" })
    .getByRole("button", { name: "Hapus tamu" })
    .click();
  await expect(page).toHaveURL(/inviteeDeleted=1/);
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Tamu dihapus.",
  );
  await expect(
    page.getByRole("row", { name: /Sample child Anak Child/ }),
  ).toHaveCount(0);

  let eventPayload: unknown;
  await page.route("**/api/admin/invitations/*/events", async (route) => {
    eventPayload = route.request().postDataJSON();
    await route.fulfill({ response: await route.fetch() });
  });
  await page.getByRole("checkbox", { name: /Reception/ }).uncheck();
  await page.getByRole("button", { name: "Simpan pilihan acara" }).click();
  await expect(
    page.getByRole("alert").filter({
      hasText: "Pilihan acara bertentangan dengan RSVP yang tersimpan.",
    }),
  ).toBeVisible();
  expect(eventPayload).toEqual({ eventIds: [events[1]!.id] });
  await expect(
    page.getByRole("checkbox", { name: /Reception/ }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Reception/ }).check();
  await page.getByRole("checkbox", { name: /Ceremony/ }).uncheck();
  await page.getByRole("button", { name: "Simpan pilihan acara" }).click();
  await expect(page).toHaveURL(/eventsUpdated=1/);
  expect(eventPayload).toEqual({ eventIds: [events[0]!.id] });
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Pilihan acara disimpan.",
  );
  await expect(page.locator("body")).not.toContainText(
    "SYNTHETIC_BACKEND_DIAGNOSTIC_NOT_FOR_DISPLAY",
  );
  await expect(page.locator("body")).not.toContainText("csrf");
});

test("detail anchors preserve pending eligibility recovery and the unsaved selection", async ({
  page,
}) => {
  await login(page, "section-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await openDetailTab(page, "Tamu");
  const ceremony = page.getByRole("checkbox", { name: /Ceremony/ });
  await expect(ceremony).toBeEnabled();
  await ceremony.uncheck();

  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: unknown[] = [];
  await page.route("**/api/admin/invitations/*/events", async (route) => {
    writes.push(route.request().postDataJSON());
    await held;
    await route.fulfill({
      status: 503,
      json: { error: { code: "INTERNAL_ERROR" } },
    });
  });
  try {
    await page.getByRole("button", { name: "Simpan pilihan acara" }).click();
    await expect(
      page.getByRole("button", { name: "Menyimpan…" }),
    ).toBeDisabled();
    // Switching tabs mid-save keeps the pending recovery and the unsaved choice.
    await openDetailTab(page, "Aktivitas");
    await expect(page.locator("#invitation-activity")).toBeVisible();
    release();
    await openDetailTab(page, "Tamu");
    await expect(ceremony).not.toBeChecked();
    await expect(
      page.getByRole("button", { name: "Simpan pilihan acara" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("link", { name: "Muat ulang detail terbaru" }).first(),
    ).toBeVisible();
    expect(writes).toEqual([{ eventIds: [events[0]!.id] }]);
    expect(new URL(page.url()).searchParams.has("eventsUpdated")).toBe(false);
  } finally {
    release();
  }
});

test("edit sends expectedUpdatedAt, preserves conflict values, and refreshes after success", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await chooseRowAction(page.locator("main header").first(), "Ubah");
  await expect(
    page.getByRole("heading", { name: "Ubah Undangan", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Nama undangan", { exact: true })
    .fill("Edited household");
  await page
    .getByRole("button", { name: "Pendamping dan anak", exact: true })
    .click();
  await page.getByLabel("Jumlah anak", { exact: true }).fill("2");
  await page.getByLabel("Izinkan satu pendamping").check();
  let patchBody: unknown;
  await page.route("**/api/admin/invitations/*", async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.continue();
      return;
    }
    patchBody = JSON.parse(route.request().postData() ?? "null");
    await route.fulfill({
      status: 409,
      json: { error: { code: "CONFLICT", message: "private" } },
    });
  });
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
  ).toContainText("Undangan ini telah diubah oleh pengguna lain.");
  await expect(page.getByLabel("Nama undangan", { exact: true })).toHaveValue(
    "Edited household",
  );
  expect(patchBody).toMatchObject({
    allowPlusOne: true,
    displayName: "Edited household",
    expectedUpdatedAt: "2026-10-01T00:00:00.000Z",
    maxAdditionalChildren: 2,
  });
  await page.unroute("**/api/admin/invitations/*");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(page).toHaveURL(/updated=1/);
  await expect(
    page.getByText("Edited household", { exact: true }),
  ).toBeVisible();
});

test("archive confirmation and regeneration lost-response recovery stay explicit", async ({
  page,
}) => {
  await login(page, "lifecycle-owner@example.com");
  await page.goto("/invitations");
  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await openDetailTab(page, "Pengaturan");
  await page.getByRole("button", { name: "Ganti tautan undangan" }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Ganti tautan undangan" }),
  ).toBeVisible();
  let regeneratePosts = 0;
  await page.route("**/api/admin/invitations/*/regenerate-token", (route) => {
    regeneratePosts++;
    return route.abort("connectionreset");
  });
  await page
    .getByRole("button", { name: "Ganti tautan undangan", exact: true })
    .last()
    .click();
  await expect(
    page.getByRole("button", { name: "Muat ulang tautan" }),
  ).toBeVisible();
  expect(regeneratePosts).toBe(1);
  await page.unroute("**/api/admin/invitations/*/regenerate-token");
  await page.getByRole("button", { name: "Muat ulang tautan" }).click();
  await expect(page.locator("#publicUrl")).toContainText(
    "http://localhost:3000/i/mock-",
  );
  expect(regeneratePosts).toBe(1);
  const archive = page.getByRole("button", {
    name: "Arsipkan undangan",
    exact: true,
  });
  await checkConfirmationKeyboard(page, archive, "Arsipkan undangan");
  await archive.click();
  await expect(
    page
      .getByRole("alertdialog", { name: "Arsipkan undangan" })
      .getByRole("button", { name: "Arsipkan undangan" }),
  ).toHaveAttribute("data-variant", "default");
  await page
    .getByRole("button", { name: "Arsipkan undangan", exact: true })
    .last()
    .click();
  await expect(page).toHaveURL(/archived=1/);
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Undangan diarsipkan.",
  );
  await expect(
    page.getByRole("button", { name: "Lihat tautan undangan" }),
  ).toBeDisabled();
  await expect(page.getByRole("link", { name: "Ubah undangan" })).toHaveCount(
    0,
  );
});
test("row menu archives an active invitation after the same confirmation", async ({
  page,
}) => {
  await login(page, "row-archive-owner@example.com");
  await page.goto("/invitations");
  const row = (name: string) =>
    page.getByRole("row").filter({
      has: page.getByRole("link", { name, exact: true }),
    });
  // An archived row offers no second archive.
  const archivedMenu = await openRowMenu(row("Household 02"));
  await expect(
    archivedMenu.getByRole("menuitem", { name: "Arsipkan", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await chooseRowAction(row("Household 03"), "Arsipkan");
  const dialog = page.getByRole("alertdialog", { name: "Arsipkan undangan" });
  await expect(dialog).toContainText(
    "Tamu tidak bisa membuka undangan, menjawab RSVP, atau mengirim ucapan. Riwayatnya tetap tersedia dan undangan bisa dipulihkan kapan saja.",
  );
  await dialog.getByRole("button", { name: "Batal" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rowMenuTrigger(row("Household 03"))).toBeFocused();
  await chooseRowAction(row("Household 03"), "Arsipkan");
  await dialog
    .getByRole("button", { name: "Arsipkan undangan", exact: true })
    .click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "Undangan diarsipkan.",
  );
  await expect(row("Household 03")).toContainText("Diarsipkan");
  const menu = await openRowMenu(row("Household 03"));
  await expect(
    menu.getByRole("menuitem", { name: "Arsipkan", exact: true }),
  ).toHaveCount(0);
});
test("Pulihkan restores an archived invitation from the row menu and the detail page", async ({
  page,
}) => {
  await login(page, "row-restore-owner@example.com");
  await page.goto("/invitations");
  const row = (name: string) =>
    page.getByRole("row").filter({
      has: page.getByRole("link", { name, exact: true }),
    });
  const toast = page.locator("[data-sonner-toast]");
  await expect(row("Household 02")).toContainText("Diarsipkan");
  await chooseRowAction(row("Household 02"), "Pulihkan");
  await expect(toast).toContainText("Undangan dipulihkan.");
  await expect(row("Household 02")).not.toContainText("Diarsipkan");
  const menu = await openRowMenu(row("Household 02"));
  await expect(
    menu.getByRole("menuitem", { name: "Pulihkan", exact: true }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("menuitem", { name: "Arsipkan", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Household 04", exact: true }).click();
  await expect(page.locator("#sharing")).toContainText(
    "Undangan ini diarsipkan, jadi tamu tidak bisa membukanya. Pulihkan untuk membagikannya lagi.",
  );
  const header = page.locator("main header").first();
  await chooseRowAction(header, "Pulihkan");
  await expect(page.locator("#sharing")).not.toContainText("diarsipkan");
  const detailMenu = await openRowMenu(header);
  for (const item of ["Ubah", "Arsipkan", "Hapus…"])
    await expect(
      detailMenu.getByRole("menuitem", { name: item, exact: true }),
    ).toBeVisible();
  await expect(
    detailMenu.getByRole("menuitem", { name: "Salin tautan" }),
  ).toHaveCount(0);
});
test("cancelling a row archive mid-fade keeps the invitation and returns to its menu", async ({
  page,
}) => {
  await login(page, "row-archive-cancel@example.com");
  await page.goto("/invitations?status=ACTIVE");
  const row = (name: string) =>
    page.getByRole("row").filter({
      has: page.getByRole("link", { name, exact: true }),
    });
  // Household 03 is the second visible row, so focus must not fall back to the first.
  await expect(row("Household 01")).toBeVisible();
  const target = row("Household 03");
  const trigger = rowMenuTrigger(target);
  const menu = page
    .getByRole("menu", { name: "Aksi untuk Household 03", exact: true })
    .and(page.locator('[data-state="open"]'));
  const dialog = page.getByRole("alertdialog", { name: "Arsipkan undangan" });
  const cancel = dialog.getByRole("button", { name: "Batal", exact: true });
  let archivePosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/archive"))
      archivePosts++;
  });
  // Hydration and late fonts can still shift the page, so measure scroll once both settle.
  await expect(trigger).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await trigger.evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  const listUrl = page.url();
  const scrollY = await page.evaluate(() => window.scrollY);
  // Stretch the entrance fade so every cancellation below lands mid-transition.
  await page.addStyleTag({
    content:
      '@media (prefers-reduced-motion: no-preference) { [data-slot="alert-dialog-content"] { transition-duration: 60s !important; } }',
  });
  const closingMenu = page.locator('[role="menu"][data-state="closed"]');
  for (const dismiss of [
    () => cancel.click(),
    () => page.keyboard.press("Escape"),
    () => page.keyboard.press("Enter"),
  ]) {
    // Hold the row menu in its exit animation so the cancel and reopen below overlap it.
    const slowMenuExit = await page.addStyleTag({
      content:
        '[data-slot="dropdown-menu-content"][data-state="closed"] { animation-duration: 60s !important; }',
    });
    await chooseRowAction(target, "Arsipkan");
    await expect(dialog).toHaveCount(1);
    await expect(cancel).toBeFocused();
    expect(
      Number(
        await dialog.evaluate((element) => getComputedStyle(element).opacity),
      ),
    ).toBeLessThan(1);
    await expect(closingMenu).toHaveCount(1);
    await dismiss();
    await expect(dialog).toHaveCount(0);
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    // One key press reopens the same row's menu and moves focus into it.
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    // Radix returns focus once the menu unmounts, so let this close run at normal speed.
    await slowMenuExit.evaluate((style) => (style as Element).remove());
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
  // Reduced motion: the confirmation is fully opaque from its first frame.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await chooseRowAction(target, "Arsipkan");
  await expect(cancel).toBeFocused();
  expect(
    await dialog.evaluate((element) => getComputedStyle(element).opacity),
  ).toBe("1");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(archivePosts).toBe(0);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  await expect(target).not.toContainText("Diarsipkan");
  expect(page.url()).toBe(listUrl);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  const reopened = await openRowMenu(target);
  await expect(
    reopened.getByRole("menuitem", { name: "Arsipkan", exact: true }),
  ).toBeVisible();
});
test("client validation focuses errors without POST, dynamic remove retains rows", async ({
  page,
}) => {
  await login(page, "create-validation@example.com");
  await page.goto("/invitations/new");
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/admin/invitations"))
      posts++;
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(page.locator("#invitee-0")).toBeFocused();
  await expect(
    page.getByText("Pilih setidaknya satu acara aktif."),
  ).toHaveCount(0);
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Tambah tamu", exact: true }).click();
  await page.locator("#invitee-1").fill("Keep guest");
  await page.getByRole("button", { name: "Hapus tamu 1", exact: true }).click();
  await expect(page.locator("#invitee-0")).toHaveValue("Keep guest");
});
for (const [status, code, copy] of [
  [400, "VALIDATION_ERROR", "Undangan ditolak."],
  [403, "FORBIDDEN", "Anda tidak memiliki akses"],
  [409, "CONFLICT", "ada data yang bertentangan"],
] as const)
  test(`known rejection ${status} preserves form and permits explicit submit`, async ({
    page,
  }) => {
    await form(page);
    let posts = 0;
    await page.route("**/api/admin/invitations", (route) => {
      posts++;
      return route.fulfill({
        status,
        json: { error: { code, message: "private diagnostic", details: null } },
      });
    });
    await page
      .getByRole("button", { name: "Buat undangan", exact: true })
      .click();
    await expect(
      page.getByRole("form", { name: "Buat undangan" }).getByRole("alert"),
    ).toContainText(copy);
    await expect(page.getByLabel("Nama undangan", { exact: true })).toHaveValue(
      "  New sample household  ",
    );
    await expect(
      page.getByRole("button", { name: "Buat undangan", exact: true }),
    ).toBeEnabled();
    expect(posts).toBe(1);
    await expect(page.locator("body")).not.toContainText("private diagnostic");
  });
for (const mode of ["network", "500", "malformed"] as const)
  test(`uncertain ${mode} locks POST and directs fresh list read`, async ({
    page,
  }) => {
    await form(page);
    let posts = 0;
    await page.route("**/api/admin/invitations", (route) => {
      posts++;
      return mode === "network"
        ? route.abort("connectionreset")
        : route.fulfill({ status: mode === "500" ? 500 : 201, json: {} });
    });
    await page
      .getByRole("button", { name: "Buat undangan", exact: true })
      .click();
    await expect(
      page.getByRole("form", { name: "Buat undangan" }).getByRole("alert"),
    ).toContainText("belum terkonfirmasi");
    await expect(
      page.getByRole("button", { name: "Buat undangan", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("form", { name: "Buat undangan" })
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(posts).toBe(1);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Buat undangan", exact: true }),
    ).toBeDisabled();
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("invitation-create-pending"),
      ),
    ).toBe("pending");
    expect(posts).toBe(1);
    await expect(
      page.getByRole("link", { name: "Periksa daftar undangan" }),
    ).toHaveAttribute("href", "/invitations");
    await page.goto("/invitations");
    await expect(page.getByRole("table")).toBeVisible();
  });
test("create 401 signs in again in place; CSRF recovery never replays POST", async ({
  page,
}) => {
  await form(page);
  let posts = 0,
    reads = 0;
  await page.route("**/api/admin/auth/me", async (route) => {
    reads++;
    await route.continue();
  });
  await page.route("**/api/admin/invitations", (route) => {
    posts++;
    return route.fulfill({
      status: 403,
      json: { error: { code: "CSRF_INVALID" } },
    });
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("form", { name: "Buat undangan" }).getByRole("alert"),
  ).toContainText("Halaman diperbarui.");
  expect(posts).toBe(1);
  expect(reads).toBe(1);
  await page.unroute("**/api/admin/invitations");
  await page.route("**/api/admin/invitations", async (route) => {
    await page.context().clearCookies();
    await route.fulfill({
      status: 401,
      json: { error: { code: "UNAUTHENTICATED" } },
    });
  });
  await page
    .getByRole("button", { name: "Buat undangan", exact: true })
    .click();
  await expect(
    page.getByRole("alertdialog", { name: "Masuk kembali" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/invitations\/new$/);
});
test("list and dynamic create fit all required widths; keyboard controls work", async ({
  page,
}) => {
  await login(page, "create-layout@example.com");
  for (const width of [320, 375, 412, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/invitations", "/invitations/new"]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", {
          name: path.endsWith("new") ? "Buat Undangan" : "Undangan",
          exact: true,
          level: 1,
        }),
      ).toBeVisible();
      if (path.endsWith("new")) {
        await page
          .getByRole("button", { name: "Tambah tamu", exact: true })
          .click();
        await expect(page.locator("#invitee-1")).toBeFocused();
      } else {
        await expect(
          page.getByRole("region", { name: "Tabel undangan" }),
        ).toBeVisible();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

for (const width of [360, 1440]) {
  test(`filter toolbar stays usable at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await login(page);
    await page.goto("/invitations");
    const additional = page.getByRole("button", {
      name: "Filter lainnya",
      exact: true,
    });
    await expect(additional).toBeEnabled();
    await expect(
      page.getByRole("combobox", { name: "Status undangan", exact: true }),
    ).toBeHidden();
    await additional.focus();
    await expect(additional).toBeFocused();
    await additional.press("Enter");
    const status = page.getByRole("combobox", {
      name: "Status undangan",
      exact: true,
    });
    await expect(status).toBeVisible();
    await chooseOption(page, "Status undangan", "Diarsipkan");
    await expect(page).toHaveURL(/status=ARCHIVED/);
    await expect(status).toBeVisible();
    await expect(status).toHaveText("Diarsipkan");
    for (const path of ["/invitations", "/rsvps"]) {
      await page.goto(path);
      // The page-size form also renders a ListToolbar; pick the filter one.
      const toolbar = page.getByTestId("list-toolbar").filter({
        has: page.getByRole("searchbox"),
      });
      await expect(toolbar).toBeVisible();
      await expect(toolbar.getByRole("searchbox")).toBeEnabled();
      if (process.env.ADMIN_FILTER_SCREENSHOTS === "1") {
        await toolbar.screenshot({
          caret: "initial",
          path: testInfo.outputPath(path.slice(1) + "-" + width + ".png"),
        });
      }
      expect(
        await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      // Overflowing tabs scroll from their start; the first tab is never clipped.
      const tabs = page.getByRole("navigation", {
        name: /^(Status|Daftar) RSVP$/,
      });
      expect(
        await tabs.evaluate(
          (el) =>
            el.firstElementChild!.getBoundingClientRect().left >=
            el.getBoundingClientRect().left,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await toolbar.getByRole("searchbox").fill("Household");
      await toolbar.getByRole("searchbox").press("Enter");
      await expect(page).toHaveURL(/search=Household/);
    }
  });
}

for (const width of [375, 768, 1280]) {
  test(`invitation table keeps one row pattern at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    await page.goto("/invitations");
    const table = page.getByRole("region", { name: "Tabel undangan" });
    await expect(table.locator("tbody tr")).toHaveCount(25);
    // Long household names wrap or truncate inside the table; it never scrolls sideways.
    await expect(
      table.getByText("Keluarga Besar Bapak Raden Mas Soedarsono Hadiwidjojo"),
    ).toBeAttached();
    expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    // One row menu per row: no visible button beside it, no inline expanders.
    for (const count of await table
      .locator("tbody tr")
      .evaluateAll((rows) =>
        rows.map(
          (row) => row.lastElementChild!.querySelectorAll("button").length,
        ),
      ))
      expect(count).toBe(1);
    await expect(
      page.locator("table [data-slot=collapsible-trigger]"),
    ).toHaveCount(0);
    const columns = await page
      .getByTestId("stat-grid")
      .evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
      );
    expect(columns).toBe(width >= 1024 ? 4 : 2);
    if (width === 1280) {
      for (const height of await table
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.map((row) => row.getBoundingClientRect().height),
        )) {
        expect(height).toBeGreaterThanOrEqual(48);
        expect(height).toBeLessThanOrEqual(56);
      }
      for (const height of await table
        .locator("thead th")
        .evaluateAll((cells) =>
          cells.map((cell) => cell.getBoundingClientRect().height),
        ))
        expect(height).toBeLessThanOrEqual(40);
      // The owner's selection column adds a checkbox for each row.
      expect(
        await page.evaluate(() => document.querySelectorAll("*").length),
      ).toBeLessThan(950);
    }
  });
}

test("owner selects one invitation status at a time and a new page or search clears the selection", async ({
  page,
}) => {
  await login(page);
  await page.goto("/invitations");
  const table = page.getByRole("region", { name: "Tabel undangan" });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(25);
  await expect(rows.filter({ has: page.getByRole("checkbox") })).toHaveCount(
    25,
  );
  const selectAll = page.getByRole("checkbox", {
    name: /^Pilih semua undangan .* di halaman ini$/,
  });
  const bar = page.getByRole("region", { name: "Pilihan undangan" });
  const second = page.getByRole("checkbox", { name: "Pilih Household 02" });
  const first = page.getByRole("checkbox", { name: "Pilih Household 01" });
  await expect(selectAll).toHaveAccessibleName(
    "Pilih semua undangan aktif di halaman ini",
  );
  await selectAll.check();
  await expect(bar).toContainText("13 dipilih");
  await expect(first).toBeChecked();
  await expect(second).toBeDisabled();
  await expect(bar.getByRole("button", { name: "Arsipkan…" })).toBeVisible();
  await expect(bar.getByRole("button", { name: /Hapus/ })).toHaveCount(0);
  await selectAll.uncheck();
  await second.check();
  await expect(first).toBeDisabled();
  await expect(selectAll).toHaveAccessibleName(
    "Pilih semua undangan yang diarsipkan di halaman ini",
  );
  await expect(bar.getByRole("button", { name: /Arsipkan/ })).toHaveCount(0);
  await expect(selectAll).toHaveAttribute("data-state", "indeterminate");
  await expect(bar).toContainText("1 dipilih");
  await selectAll.click();
  await expect(selectAll).toBeChecked();
  await expect(bar).toContainText("12 dipilih");
  await selectAll.click();
  await expect(selectAll).toHaveAttribute("data-state", "unchecked");
  await expect(second).not.toBeChecked();
  await expect(bar).toHaveCount(0);

  await second.check();
  await page
    .getByRole("link", { name: "Halaman berikutnya", exact: true })
    .click();
  await expect(page).toHaveURL(/page=2/);
  await expect(rows).toHaveCount(2);
  await expect(bar).toHaveCount(0);
  // Coming back to page 1 shows the same rows, now unselected.
  await page
    .getByRole("link", { name: "Halaman sebelumnya", exact: true })
    .click();
  await expect(page).not.toHaveURL(/page=2/);
  await expect(rows).toHaveCount(25);
  await expect(second).not.toBeChecked();
  await expect(bar).toHaveCount(0);

  // Household 26 is still on page 1 of the search results, unselected.
  await page
    .getByRole("link", { name: "Halaman berikutnya", exact: true })
    .click();
  await page.getByRole("checkbox", { name: "Pilih Household 26" }).check();
  await expect(bar).toContainText("1 dipilih");
  const search = page.getByRole("searchbox");
  await search.fill("Household");
  await search.press("Enter");
  await expect(page).toHaveURL(/search=Household/);
  await expect(rows).toHaveCount(25);
  await expect(bar).toHaveCount(0);
  await expect(
    page.getByRole("checkbox", { name: "Pilih Household 26" }),
  ).not.toBeChecked();
  await expect(selectAll).toHaveAttribute("data-state", "unchecked");
});
