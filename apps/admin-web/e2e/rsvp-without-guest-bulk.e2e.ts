import { expect, test, type Page } from "@playwright/test";
import { preview } from "../tests/import-fixtures";

const applyPath = "**/api/admin/invitations/rsvp-without-guest";
const reception = "11111111-1111-4111-8111-111111111111";
const ceremony = "22222222-2222-4222-8222-222222222222";

async function login(page: Page, email: string, home = "Dashboard") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: home, exact: true }),
  ).toBeVisible();
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

for (const width of [1280, 375]) {
  test(`OWNER marks households Tanpa RSVP in bulk at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    // rsvp-bulk-conflict-*: the guest of the first item answers before the first save.
    await login(page, `rsvp-bulk-conflict-${width}@example.com`);
    await page.goto("/invitations");
    for (const name of [
      "Household 01",
      "Household 03",
      "Household 13",
      "Household 19",
    ])
      await page.getByRole("checkbox", { name: `Pilih ${name}` }).check();
    await page.getByRole("button", { name: "Atur RSVP", exact: true }).click();
    await page.getByRole("menuitem", { name: "Tanpa RSVP dari tamu…" }).click();

    const dialog = page.getByRole("dialog", { name: "Tanpa RSVP dari tamu" });
    const skipped = dialog.locator("[data-rsvp-skipped]");
    await expect(skipped).toContainText("2 undangan dilewati");
    await expect(skipped).toContainText("Household 03: Sudah ada jawaban RSVP");
    await expect(skipped).toContainText(
      "Household 19: Tidak ada acara yang perlu RSVP",
    );
    const first = dialog.getByRole("group", { name: "Household 01" });
    const second = dialog.getByRole("group", { name: "Household 13" });
    await expect(first.getByLabel("Jumlah tamu Reception")).toHaveValue("1");
    await first.getByLabel("Anak hadir").fill("2");
    await expect(first.getByLabel("Jumlah tamu Reception")).toHaveValue("3");
    await expect(first.getByLabel("Jumlah tamu Ceremony")).toHaveValue("3");
    await second.getByRole("checkbox", { name: "Ceremony" }).uncheck();
    const totals = dialog.locator("[data-rsvp-totals]");
    await expect(totals).toContainText("Reception: 4 orang dari 2 undangan");
    await expect(totals).toContainText("Ceremony: 3 orang dari 1 undangan");

    const check = dialog.getByRole("button", { name: "Periksa", exact: true });
    await first.getByLabel("Jumlah tamu Reception").fill("9");
    await expect(first).toContainText(
      "Jumlah tamu di Reception harus 1 sampai 3.",
    );
    await expect(check).toBeDisabled();
    await first.getByLabel("Jumlah tamu Reception").fill("3");
    await noOverflow(page);
    await check.click();

    const confirm = page.getByRole("dialog", {
      name: "Periksa sebelum menyimpan",
    });
    const rows = confirm.locator("[data-rsvp-confirm] li");
    await expect(rows).toHaveText([
      "Household 01: Reception 3 orang, Ceremony 3 orang",
      "Household 13: Reception 1 orang",
    ]);
    await expect(confirm.locator("[data-rsvp-totals]")).toContainText(
      "Reception: 4 orang dari 2 undangan",
    );

    const posts: string[] = [];
    await page.route(applyPath, async (route) => {
      posts.push(route.request().postData() ?? "");
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.continue();
    });
    await confirm
      .getByRole("button", { name: "Simpan 2 undangan", exact: true })
      .dblclick();
    const result = page.getByRole("dialog", { name: "Hasil Tanpa RSVP" });
    await expect(result).toContainText(
      "1 undangan disimpan tanpa RSVP dari tamu.",
    );
    await expect(result.locator("[data-rsvp-failed]")).toContainText(
      "Household 01: RSVP berubah sejak dibuka.",
    );
    expect(posts).toHaveLength(1);
    const sent = JSON.parse(posts[0]!).items;
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      eventSelections: [
        { eventId: reception, attending: true, expectedAttendeeCount: 3 },
        { eventId: ceremony, attending: true, expectedAttendeeCount: 3 },
      ],
      attendees: [
        { type: "NAMED_INVITEE", quantity: 1 },
        { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 2 },
      ],
    });
    expect(sent[1].eventSelections).toEqual([
      { eventId: reception, attending: true, expectedAttendeeCount: 1 },
    ]);
    await noOverflow(page);

    await result
      .getByRole("button", {
        name: "Muat ulang yang belum disimpan",
        exact: true,
      })
      .click();
    await expect(
      dialog.getByRole("group", { name: "Household 01" }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("group", { name: "Household 13" }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
    await confirm
      .getByRole("button", { name: "Simpan 1 undangan", exact: true })
      .click();
    await expect(result).toContainText(
      "1 undangan disimpan tanpa RSVP dari tamu.",
    );
    expect(posts).toHaveLength(2);
    expect(
      JSON.parse(posts[1]!).items.map(
        (item: { invitationId: string }) => item.invitationId,
      ),
    ).toEqual(["aaaaaaaa-aaaa-4aaa-8aaa-000000000001"]);
    await result.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Pilihan undangan" }),
    ).toHaveCount(0);

    await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000013");
    await expect(page.locator("[data-guest-rsvp-off]").first()).toBeVisible();
  });
}

const previewPath = "**/api/admin/invitations/rsvp-without-guest/preview";
const householdId = (n: number) =>
  `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

async function openBulk(page: Page) {
  await page.getByRole("button", { name: "Atur RSVP", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tanpa RSVP dari tamu…" }).click();
}

test("a late preview for an earlier selection never replaces the current one", async ({
  page,
}) => {
  await login(page, "rsvp-bulk-stale@example.com");
  await page.goto("/invitations");
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  await page.route(previewPath, async (route) => {
    if (++calls === 1) await held;
    await route.continue();
  });
  for (const name of ["Household 01", "Household 13"])
    await page.getByRole("checkbox", { name: `Pilih ${name}` }).check();
  await openBulk(page);
  const dialog = page.getByRole("dialog", { name: "Tanpa RSVP dari tamu" });
  await expect(dialog.getByText("Memuat data RSVP…")).toBeVisible();
  await dialog.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Never empty the selection here: an empty bar unmounts the dialog and hides a stale write.
  await page.getByRole("checkbox", { name: "Pilih Household 25" }).check();
  for (const name of ["Household 01", "Household 13"])
    await page.getByRole("checkbox", { name: `Pilih ${name}` }).uncheck();
  await openBulk(page);
  await expect(
    dialog.getByRole("group", { name: "Household 25" }),
  ).toBeVisible();

  const late = page.waitForResponse(previewPath);
  release();
  await late;
  for (const name of ["Household 01", "Household 13"])
    await expect(dialog.getByRole("group", { name })).toHaveCount(0);
  await expect(
    dialog.getByRole("group", { name: "Household 25" }),
  ).toBeVisible();

  const posts: string[] = [];
  await page.route(applyPath, async (route) => {
    posts.push(route.request().postData() ?? "");
    await route.continue();
  });
  await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Periksa sebelum menyimpan" })
    .getByRole("button", { name: "Simpan 1 undangan", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Hasil Tanpa RSVP" }),
  ).toContainText("1 undangan disimpan tanpa RSVP dari tamu.");
  expect(
    JSON.parse(posts[0]!).items.map(
      (item: { invitationId: string }) => item.invitationId,
    ),
  ).toEqual([householdId(25)]);
});

test("a lost save response reloads as already answered and never saves twice", async ({
  page,
}) => {
  await login(page, "rsvp-bulk-lost@example.com");
  await page.goto("/invitations");
  await page.getByRole("checkbox", { name: "Pilih Household 25" }).check();
  await openBulk(page);
  const dialog = page.getByRole("dialog", { name: "Tanpa RSVP dari tamu" });
  await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
  let posts = 0;
  await page.route(applyPath, async (route) => {
    posts++;
    // The server saves, then the connection drops before the browser hears back.
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page
    .getByRole("dialog", { name: "Periksa sebelum menyimpan" })
    .getByRole("button", { name: "Simpan 1 undangan", exact: true })
    .click();
  const result = page.getByRole("dialog", { name: "Hasil Tanpa RSVP" });
  await expect(result).toContainText("Hasil penyimpanan belum terkonfirmasi.");
  await result.getByRole("button", { name: "Muat ulang", exact: true }).click();
  await expect(dialog.locator("[data-rsvp-skipped]")).toContainText(
    "Household 25: Sudah ada jawaban RSVP",
  );
  await expect(dialog.getByRole("group", { name: "Household 25" })).toHaveCount(
    0,
  );
  await expect(
    dialog.getByRole("button", { name: "Periksa", exact: true }),
  ).toHaveCount(0);
  expect(posts).toBe(1);
});

test("results and retry stay open under the Belum menjawab filter until closed", async ({
  page,
}) => {
  // rsvp-bulk-conflict-*: the guest of the first item answers before the first save.
  await login(page, "rsvp-bulk-conflict-filtered@example.com");
  await page.goto("/invitations?rsvpStatus=PENDING");
  const refreshes: string[] = [];
  page.on("request", (request) => {
    const headers = request.headers();
    if (
      headers.rsc === "1" &&
      !headers["next-router-prefetch"] &&
      new URL(request.url()).pathname === "/invitations"
    )
      refreshes.push(request.url());
  });
  for (const name of ["Household 01", "Household 13"])
    await page.getByRole("checkbox", { name: `Pilih ${name}` }).check();
  await openBulk(page);
  const dialog = page.getByRole("dialog", { name: "Tanpa RSVP dari tamu" });
  await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
  const confirm = page.getByRole("dialog", {
    name: "Periksa sebelum menyimpan",
  });
  await confirm
    .getByRole("button", { name: "Simpan 2 undangan", exact: true })
    .click();
  const result = page.getByRole("dialog", { name: "Hasil Tanpa RSVP" });
  await expect(result).toContainText(
    "1 undangan disimpan tanpa RSVP dari tamu.",
  );
  await expect(result.locator("[data-rsvp-failed]")).toContainText(
    "Household 01: RSVP berubah sejak dibuka.",
  );

  await result
    .getByRole("button", {
      name: "Muat ulang yang belum disimpan",
      exact: true,
    })
    .click();
  await expect(
    dialog.getByRole("group", { name: "Household 01" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
  await confirm
    .getByRole("button", { name: "Simpan 1 undangan", exact: true })
    .click();
  await expect(result).toContainText(
    "1 undangan disimpan tanpa RSVP dari tamu.",
  );
  expect(refreshes).toEqual([]);

  await result.getByRole("button", { name: "Tutup", exact: true }).click();
  await expect.poll(() => refreshes.length).toBeGreaterThan(0);
  for (const name of ["Household 01", "Household 13"])
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
});

test("INVITATION_MANAGER gets no Atur RSVP action", async ({ page }) => {
  await login(page, "invitation-manager@example.com", "Undangan");
  await page.goto("/invitations");
  await expect(
    page.getByRole("heading", { name: "Undangan", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Household 01", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Pilih Household 01" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Atur RSVP" })).toHaveCount(0);
});

for (const width of [1280, 375]) {
  test(`import preview marks Tanpa RSVP rows at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const simple = structuredClone(preview);
    simple.templateVersion = 3;
    const answer = {
      status: "ACCEPTED" as const,
      partnerAttending: false,
      childrenAttending: 1,
      totalGuests: 2,
      eventSlugs: ["reception"],
      eventNames: ["Reception"],
    };
    simple.rows[0]!.parsed!.rsvp = {
      ...answer,
      guestSelfServiceDisabled: true,
    };
    simple.rows[1]!.parsed!.rsvp = answer;
    await page.route("**/api/admin/imports/guest/validate", (route) =>
      route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(simple),
      }),
    );
    await login(page, `import-tanpa-${width}@example.com`);
    await page.goto("/invitations/import");
    await expect(
      page.getByRole("heading", { name: "Impor Undangan", exact: true }),
    ).toBeVisible();
    // Dev streaming can leave a hidden copy of the form (div#S:n) until React reveals it.
    await expect(page.locator("body > div[hidden][id^='S:']")).toHaveCount(0);
    await page
      .locator('input[type="file"]')
      .setInputFiles("e2e/fixtures/import.csv");
    await page
      .getByRole("button", { name: "Periksa file", exact: true })
      .click();
    const answers = page.getByTestId("import-rsvp");
    await expect(answers).toHaveCount(2);
    await expect(answers.nth(0).locator("[data-guest-rsvp-off]")).toHaveText(
      "Tanpa RSVP dari tamu",
    );
    await expect(answers.nth(1).locator("[data-guest-rsvp-off]")).toHaveCount(
      0,
    );
    await noOverflow(page);
  });
}

test("a household marked Tanpa RSVP shares its assigned template, labelled as adapted", async ({
  page,
}) => {
  // msgtpl-*: Household 01 is assigned Keluarga Pria, a template without RSVP wording.
  await login(page, "msgtpl-tanpa-bulk@example.com");
  await page.goto("/invitations");
  await page.getByRole("checkbox", { name: "Pilih Household 01" }).check();
  await page.getByRole("button", { name: "Atur RSVP", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tanpa RSVP dari tamu…" }).click();
  await page
    .getByRole("dialog", { name: "Tanpa RSVP dari tamu" })
    .getByRole("button", { name: "Periksa", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Periksa sebelum menyimpan" })
    .getByRole("button", { name: "Simpan 1 undangan", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Hasil Tanpa RSVP" }),
  ).toContainText("1 undangan disimpan tanpa RSVP dari tamu.");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Household 01", exact: true }).click();
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  await expect(page.getByTestId("share-template")).toHaveText(
    "Keluarga Pria (tanpa RSVP)",
  );
  await expect(page.getByTestId("share-recorded")).toHaveText(
    "Undangan ini tanpa RSVP dari tamu, jadi pesan tidak memuat permintaan RSVP.",
  );
  await expect(page.getByLabel("Pratinjau pesan")).toHaveValue(
    /^Halo Greeting 1, keluarga pria mengundang Anda: http:\/\/localhost:3000\/i\//,
  );
});
