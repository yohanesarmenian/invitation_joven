import { checkConfirmationKeyboard } from "./confirmation-keyboard";
import { expect, test, type Page } from "@playwright/test";
import { rsvpEvents } from "../tests/rsvp-fixtures";
import { chooseOption } from "./helpers/choose-option";

async function login(page: Page, email = "rsvp-owner@example.com") {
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

test("owner can open the RSVP deadline from RSVP while reports default to catering", async ({
  page,
}) => {
  await login(page, "list-owner@example.com");
  await page.goto("/rsvps");
  await page.getByRole("link", { name: "Atur batas RSVP" }).click();
  await expect(page).toHaveURL(/\/settings\/rsvp$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Aturan RSVP" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Batas waktu RSVP" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Simpan pengaturan RSVP" }),
  ).toBeVisible();
  // Letting guests change answers is its own setting, apart from the deadline.
  await expect(
    page
      .getByRole("group", { name: "Izin ubah RSVP", exact: true })
      .getByRole("checkbox"),
  ).toBeVisible();
  await page.goto("/reports");
  await expect(page.getByRole("tab", { name: "Katering" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("phones see the first RSVP near the top; follow-up targets active invitations only", async ({
  page,
}) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/rsvps");
  const tabs = page.getByRole("navigation", { name: "Daftar RSVP" });
  // The counts stream in and widen the tabs; measure once they are there.
  await expect(tabs.getByRole("link", { name: /^Belum menjawab/ })).toHaveText(
    /\d/,
  );
  const first = page.getByRole("rowheader").first().getByRole("link");
  await expect(first).toBeVisible();
  expect((await first.boundingBox())!.y).toBeLessThanOrEqual(400);
  const deadline = page.getByRole("link", {
    name: "Atur batas RSVP",
    exact: true,
  });
  await expect(deadline).toBeVisible();
  expect((await deadline.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(
    page.getByPlaceholder("Cari nama", { exact: true }),
  ).toBeVisible();
  const positions = await tabs
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => link.getBoundingClientRect().top),
    );
  expect(positions).toHaveLength(4);
  expect(positions[0]).toEqual(positions[1]);
  expect(positions[2]).toEqual(positions[3]);
  expect(positions[0]).toBeLessThan(positions[2]!);
  await expect(
    page.getByRole("link", { name: "Tindak lanjuti undangan aktif" }),
  ).toHaveAttribute("href", "/invitations?status=ACTIVE&rsvpStatus=PENDING");
});

test("RSVP list filters, pagination, persisted rows and navigation", async ({
  page,
}) => {
  await login(page);
  await page.goto("/rsvps");
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(12);
  await expect(
    page.getByRole("rowheader", { name: /RSVP Household 01/ }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Pemilik");
  await expect(page.getByRole("table")).toContainText("Tamu");
  // Each status tab shows how many RSVPs it holds under the current filters.
  const tabs = page.getByRole("navigation", { name: "Daftar RSVP" });
  for (const name of ["Belum menjawab 4", "Hadir 4", "Tidak hadir 4"])
    await expect(tabs.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(
    tabs.getByRole("link", { name: "Semua RSVP", exact: true }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: /^Hadir \d+$/ }).click();
  await expect(page).toHaveURL(/status=ACCEPTED/);
  await page.getByLabel("Cari RSVP", { exact: true }).fill("  Household  ");
  await page.getByLabel("Cari RSVP", { exact: true }).press("Enter");
  await expect(page).toHaveURL(/search=Household/);
  await chooseOption(page, "Acara", rsvpEvents[1]!.name);
  await expect(page).toHaveURL(/eventId=/);
  await chooseOption(page, "Urutkan", "Belum menjawab dahulu");
  await expect(page).toHaveURL(/sortBy=status/);
  await chooseOption(page, "Per halaman", "10 / halaman");
  await expect(page).toHaveURL(/page=1&pageSize=10/);
  // The picker offers 10+; a smaller URL size gives this flow a second page.
  await page.goto(page.url().replace("pageSize=10", "pageSize=2"));
  await expect(page).toHaveURL(/pageSize=2/);
  await expect(page).toHaveURL(/eventId=/);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText("Belum ada RSVP");
  await page.reload();
  await expect(page.getByLabel("Cari RSVP", { exact: true })).toHaveValue(
    "Household",
  );
  const queues = page.getByRole("navigation", { name: "Daftar RSVP" });
  await expect(
    queues.getByRole("link", { name: /^Hadir \d+$/ }),
  ).toHaveAttribute("aria-current", "page");
  await queues.getByRole("link", { name: "Belum menjawab" }).click();
  await expect(page).toHaveURL(/status=PENDING/);
  await expect(page).toHaveURL(/search=Household/);
  await expect(page).toHaveURL(/eventId=/);
  await expect(page).toHaveURL(/page=1(?:&|$)/);
  await queues.getByRole("link", { name: /^Hadir \d+$/ }).click();
  await expect(page).toHaveURL(/status=ACCEPTED/);
  await page.getByRole("table").getByRole("link").first().click();
  await expect(
    page.getByRole("heading", { name: "Detail RSVP", exact: true }),
  ).toBeVisible();
});

test("RSVP empty, no matches, beyond last and invalid URL are distinct", async ({
  page,
}) => {
  await login(page, "rsvp-empty@example.com");
  await page.goto("/rsvps");
  await expect(
    page.getByRole("heading", { name: "Belum ada RSVP" }),
  ).toBeVisible();
  await page.goto("/rsvps?search=absent");
  await expect(
    page.getByRole("heading", { name: "Tidak ada RSVP yang cocok" }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "Hasil pencarian RSVP" })
    .getByRole("link", { name: "Hapus filter", exact: true })
    .click();
  await expect(page).toHaveURL(/\/rsvps$/);
  await expect(
    page.getByRole("heading", { name: "Belum ada RSVP" }),
  ).toBeVisible();
  await page.goto("/rsvps?status=invalid");
  await expect(
    page.getByRole("heading", { name: "Pencarian atau filter tidak valid" }),
  ).toBeVisible();
  await page.context().clearCookies();
  await login(page);
  await page.goto("/rsvps?page=99");
  await expect(
    page.getByRole("heading", { name: "Tidak ada RSVP di halaman ini" }),
  ).toBeVisible();
});

test("RSVP detail renders saved responses without legacy check-in metadata", async ({
  page,
}) => {
  await login(page);
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await expect(page.getByText("Snapshot Guest", { exact: true })).toBeVisible();
  await expect(page.getByText("Snapshot Companion")).toBeVisible();
  await expect(
    page.getByRole("rowheader", { name: "Anak (tanpa nama)", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /Reception Hadir 4/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /Ceremony Tidak hadir 0/ }),
  ).toBeVisible();
  await expect(page.getByText("Vegetarian")).toBeVisible();
  await expect(
    page.getByText(/^Diubah oleh owner@example\.com · /),
  ).toBeVisible();
  await expect(page.getByText("Alasan: Guest replied by phone")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Check-in pass lifecycle" }),
  ).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("RSVP_DECLINED");
  await expect(page.locator("body")).not.toContainText("qrPayload");
  await expect(page.locator("body")).not.toContainText("tokenHash");
  await expect(page.locator("body")).not.toContainText("publicTokenHash");
});

test("RSVP history reads as one line per answer, then only what changed", async ({
  page,
}) => {
  await login(page, "rsvp-history@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  const history = page.getByRole("region", { name: "Riwayat perubahan RSVP" });
  // The current answer's author, then the reason because one was given.
  await expect(history).toContainText(/Diubah oleh owner@example\.com · /);
  await expect(history).toContainText("Alasan: Guest replied by phone");
  // Newest first: the owner change, then the guest's first answer.
  const [latest, initial] = [
    history.getByRole("listitem").nth(0),
    history.getByRole("listitem").nth(1),
  ];
  await expect(latest.getByRole("heading")).toHaveText("Diubah oleh pemilik");
  await expect(latest).toContainText("owner@example.com");
  await expect(latest).toContainText("Jumlah hadir3 orang → 2 orang");
  await expect(latest).toContainText("Anak1 anak → 0 anak");
  await expect(latest).toContainText(
    "Alasan perubahan: Guest replied by phone",
  );
  await expect(initial.getByRole("heading")).toHaveText("RSVP pertama");
  await expect(initial).toContainText("Pemegang tautan undangan");
  await expect(initial).not.toContainText("owner@example.com");
  await expect(initial).toContainText(
    "Hadir · 3 orang (2 dewasa, 1 anak) · Reception 3",
  );
  await expect(initial).toContainText("Catatan makanan: Vegetarian");
  await expect(initial).not.toContainText("→");
});

test("a guest's own answer names no admin and shows no empty fields", async ({
  page,
}) => {
  await login(page, "rsvp-guest-history@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  const history = page.getByRole("region", { name: "Riwayat perubahan RSVP" });
  await expect(history).toContainText(/Dijawab tamu lewat tautan undangan · /);
  await expect(history).not.toContainText("@");
  await expect(history).not.toContainText("Tidak ada");
  await expect(history.getByRole("listitem")).toHaveCount(1);
});

test("OWNER override validates, confirms, submits once, and reloads detail", async ({
  page,
}) => {
  const puts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      /\/api\/admin\/invitations\/[^/]+\/rsvp$/.test(request.url())
    )
      puts.push(request.postData() ?? "");
  });
  await login(page);
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  // The edit action sits in the page header, like Undangan detail, and opens a sheet.
  await page
    .locator("[data-slot=page-header-actions]")
    .getByRole("button", { name: "Ubah RSVP" })
    .click();
  const sheet = page.getByRole("dialog", { name: "Ubah RSVP sebagai pemilik" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Catatan tamu (hanya baca)")).toBeVisible();
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await expect(page.getByText("Tulis alasan perubahan.")).toBeVisible();
  await page.getByLabel("Alasan perubahan").fill("Guest called the owner");
  await page.getByLabel("Tidak hadir").check();
  await checkConfirmationKeyboard(
    page,
    page.getByRole("button", { name: "Periksa perubahan" }),
    "Ubah RSVP",
  );
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Ubah RSVP" }),
  ).toBeVisible();
  await page
    .getByRole("alertdialog", { name: "Ubah RSVP" })
    .getByRole("button", { name: "Ubah RSVP" })
    .dblclick();
  const receipt = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "RSVP disimpan." });
  await expect(receipt).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("Tidak hadir", { exact: true })).toBeVisible();
  await expect(page.getByText("Guest called the owner")).toBeVisible();
  expect(puts).toHaveLength(1);
  expect(JSON.parse(puts[0]!)).toMatchObject({
    attendees: [],
    dietaryNotes: null,
    eventSelections: [],
    expectedVersion: 3,
    overrideReason: "Guest called the owner",
    status: "DECLINED",
  });
  expect(puts[0]).not.toContain("guestNote");
  expect(puts[0]).not.toContain("adminUser");
  await page.reload();
  await expect(page.getByText("Guest called the owner")).toBeVisible();
  await expect(receipt).toHaveCount(0);
  await page.goto(
    "/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001?rsvpOverridden=1",
  );
  await expect(page.getByText("Guest called the owner")).toBeVisible();
  await expect(receipt).toHaveCount(0);
  expect(puts).toHaveLength(1);
});

test("Dikonfirmasi Admin lists only answers the OWNER recorded", async ({
  page,
}) => {
  await login(page, "admin-confirmed@example.com");
  await page.goto("/rsvps");
  const tab = page.getByRole("link", { name: /^Dikonfirmasi Admin/ });
  await expect(tab).toContainText("2");
  await tab.click();
  await expect(page).toHaveURL(/status=ADMIN_CONFIRMED/);
  // Household 05 accepted and 09 declined; Household 01 is admin-marked but unanswered.
  await expect(page.locator("tbody tr")).toHaveCount(2);
});

test("OWNER override names the guest's own answer it replaces", async ({
  page,
}) => {
  await login(page, "rsvp-guest-history@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await page.getByRole("button", { name: "Ubah RSVP" }).click();
  const sheet = page.getByRole("dialog", { name: "Ubah RSVP sebagai pemilik" });
  await expect(sheet.getByTestId("guest-answer-notice")).toContainText(
    "Tamu sudah menjawab sendiri",
  );
  await expect(sheet.getByTestId("guest-answer-notice")).toContainText(
    "mengganti jawaban tamu",
  );
  await page.getByLabel("Alasan perubahan").fill("Tamu menelepon");
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await expect(
    page.getByRole("alertdialog", { name: "Ubah RSVP" }),
  ).toContainText("Jawaban yang dikirim tamu akan diganti");
});

test("OWNER override stale conflict preserves form values and requires reload", async ({
  page,
}) => {
  const puts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      /\/api\/admin\/invitations\/[^/]+\/rsvp$/.test(request.url())
    )
      puts.push(request.postData() ?? "");
  });
  await login(page, "rsvp-conflict@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await page.getByRole("button", { name: "Ubah RSVP" }).click();
  await page.getByLabel("Alasan perubahan").fill("Stale operator note");
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await page
    .getByRole("alertdialog", { name: "Ubah RSVP" })
    .getByRole("button", { name: "Ubah RSVP" })
    .click();
  await expect(
    page.getByText("RSVP ini sudah berubah sejak Anda membukanya."),
  ).toBeVisible();
  await expect(page.getByLabel("Alasan perubahan")).toHaveValue(
    "Stale operator note",
  );
  await expect(
    page.getByRole("link", { name: "Muat ulang detail RSVP", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("RSVP disimpan.", { exact: true })).toHaveCount(
    0,
  );
  expect(puts).toHaveLength(1);
});

test("OWNER override CSRF refresh and uncertain outcomes do not replay", async ({
  page,
}) => {
  const csrfPuts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      /\/api\/admin\/invitations\/[^/]+\/rsvp$/.test(request.url())
    )
      csrfPuts.push(request.postData() ?? "");
  });
  await login(page, "rsvp-csrf@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await page.getByRole("button", { name: "Ubah RSVP" }).click();
  await page.getByLabel("Alasan perubahan").fill("Refresh token only");
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await page
    .getByRole("alertdialog", { name: "Ubah RSVP" })
    .getByRole("button", { name: "Ubah RSVP" })
    .click();
  await expect(
    page.getByText(
      "Perubahan RSVP belum tersimpan. Tekan Periksa perubahan sekali lagi.",
    ),
  ).toBeVisible();
  expect(csrfPuts).toHaveLength(1);

  const uncertainPuts: string[] = [];
  page.removeAllListeners("request");
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      /\/api\/admin\/invitations\/[^/]+\/rsvp$/.test(request.url())
    )
      uncertainPuts.push(request.postData() ?? "");
  });
  await page.context().clearCookies();
  await login(page, "rsvp-uncertain@example.com");
  await page.goto("/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001");
  await page.getByRole("button", { name: "Ubah RSVP" }).click();
  await page.getByLabel("Alasan perubahan").fill("Uncertain note");
  await page.getByRole("button", { name: "Periksa perubahan" }).click();
  await page
    .getByRole("alertdialog", { name: "Ubah RSVP" })
    .getByRole("button", { name: "Ubah RSVP" })
    .click();
  await expect(
    page.getByText("Perubahan RSVP mungkin sudah tersimpan"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Muat ulang detail RSVP", exact: true }),
  ).toBeVisible();
  expect(uncertainPuts).toHaveLength(1);
});

for (const [email, title] of [
  ["rsvp-error@example.com", "Belum dapat memuat RSVP"],
  ["rsvp-forbidden@example.com", "Akses tidak tersedia"],
  ["rsvp-malformed@example.com", "Belum dapat memuat RSVP"],
])
  test(`bounded RSVP read failure ${email}`, async ({ page }) => {
    await login(page, email);
    await page.goto("/rsvps");
    await expect(
      page.getByRole("heading", { name: title!, exact: true }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Private diagnostic");
  });

test("RSVP 401 reads use generic session-ended route", async ({ page }) => {
  await login(page, "rsvp-ended@example.com");
  await page.goto("/rsvps");
  await expect(page).toHaveURL(/\/login\?session=ended$/);
  await expect(page.getByText("Anda perlu masuk lagi.")).toBeVisible();
});

test("RSVP list and detail fit all required widths", async ({ page }) => {
  await login(page);
  for (const width of [320, 375, 412, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/rsvps",
      "/rsvps/aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
    ]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", {
          name: path === "/rsvps" ? "RSVP" : "Detail RSVP",
          exact: true,
          level: 1,
        }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test("status tabs wrap on phones instead of scrolling sideways", async ({
  page,
}) => {
  await login(page);
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, name] of [
      ["/rsvps", "Daftar RSVP"],
      ["/invitations", "Status RSVP"],
    ] as const) {
      await page.goto(path);
      const tabs = page.getByRole("navigation", { name });
      // Streaming can park the nav in a hidden container first; measure it in place.
      await expect(tabs).toBeVisible();
      // The counts stay, so the tabs are at their widest.
      await expect(
        tabs.getByRole("link", { name: /^Belum menjawab/ }),
      ).toHaveText(/\d/);
      const measure = (nav: HTMLElement) => {
        const links = [...nav.querySelectorAll("a")];
        // Phones stretch the tabs to fill each row; measure their natural width.
        for (const a of links) a.style.flexGrow = "0";
        const widest = Math.max(
          ...links.map((a) => a.getBoundingClientRect().width),
        );
        for (const a of links) a.style.flexGrow = "";
        return {
          width: nav.clientWidth,
          scrolls: nav.scrollWidth > nav.clientWidth,
          right: nav.getBoundingClientRect().right,
          // Linux CI fonts render ~3% wider: the widest tab keeps 16px spare.
          spare: nav.clientWidth - widest,
          inside: links.every(
            (a) =>
              a.getBoundingClientRect().right <=
              nav.getBoundingClientRect().right,
          ),
        };
      };
      // A swap back into the hidden streaming copy measures 0; re-measure until laid out.
      let fit = { width: 0, scrolls: true, right: 0, spare: 0, inside: false };
      await expect
        .poll(async () => (fit = await tabs.evaluate(measure)).width)
        .toBeGreaterThan(0);
      expect(fit.scrolls, `${path} at ${width}`).toBe(false);
      expect(fit.inside, `${path} at ${width}`).toBe(true);
      expect(fit.right).toBeLessThanOrEqual(width);
      expect(fit.spare).toBeGreaterThanOrEqual(16);
    }
  }
});
