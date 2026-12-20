import { expect, test, type Page, type Request } from "@playwright/test";
import { interceptWhatsApp } from "./helpers/whatsapp";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL("http://localhost:3001/login");
}

/** Status writes as sent, so a retry can be shown to reuse its operation id. */
function statusWrites(page: Page) {
  const writes: { status: string; operationId: string }[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "PUT" && request.url().endsWith("/status"))
      writes.push(request.postDataJSON());
  });
  return writes;
}

const card = (page: Page) =>
  page.locator('[aria-labelledby="queue-card-title"]');
const cardTitle = (page: Page) => page.locator("#queue-card-title");

/** Defer and skip live in a secondary menu; wait for it to close so the next open is a fresh menu. */
async function queueAction(
  page: Page,
  name: "Tunda di sesi ini" | "Tandai dilewati",
) {
  await page
    .getByRole("button", { name: "Tunda atau lewati", exact: true })
    .click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function openCurrent(page: Page, opened: URL[], name = "Buka WhatsApp") {
  const before = opened.length;
  await page.getByRole("button", { name, exact: true }).click();
  await expect.poll(() => opened.length).toBe(before + 1);
  // The app opens over the tab; the queue stays where it was.
  await expect(page).toHaveURL("http://localhost:3001/pengiriman/antrean");
  return opened.at(-1)!;
}

test("a sender opens each prepared message, confirms it, and can undo", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "sender-happy@example.com");
  await expect(page).toHaveURL("http://localhost:3001/pengiriman");
  await expect(
    page.getByRole("group", { name: "Undangan saya" }),
  ).toContainText("3");
  await page.getByRole("link", { name: "Buka antrean", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Antrean Pengiriman", level: 1 }),
  ).toBeVisible();

  // First card has no number: WhatsApp asks for a contact, the message is still prefilled.
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await expect(page.getByTestId("queue-phone")).toHaveText("Tanpa nomor");
  await expect(
    page.getByText(/WhatsApp akan meminta Anda memilih kontak/),
  ).toBeVisible();
  const message = await page.getByTestId("queue-message").innerText();
  const noNumber = await openCurrent(page, opened);
  expect(noNumber.href).toMatch(/^whatsapp:\/\/send\?text=/);
  expect(noNumber.searchParams.get("phone")).toBeNull();
  expect(noNumber.searchParams.get("text")).toBe(message);

  // Back from WhatsApp: the card waits for an explicit answer.
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await expect(card(page).getByText("Perlu dicek")).toBeVisible();
  await expect(
    page.getByText(/Tandai terkirim setelah pesan benar-benar dikirim/),
  ).toBeVisible();
  // In case no app took it: explicit links, the web one to the final destination.
  await expect(
    card(page).getByRole("link", { name: "WhatsApp Web" }),
  ).toHaveAttribute(
    "href",
    "https://web.whatsapp.com/send?" + noNumber.href.split("?")[1],
  );
  // One press records this send and hands the next card, which has a number, to WhatsApp.
  await page
    .getByRole("button", {
      name: "Tandai terkirim & buka berikutnya",
      exact: true,
    })
    .click();
  await expect.poll(() => opened.length).toBe(2);
  const toast = page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Budi dan Sari ditandai terkirim." });
  await expect(toast).toBeVisible();

  // The card WhatsApp was opened for is on screen, so the sender can check who it went to.
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await expect(page.getByTestId("queue-phone")).toHaveText("+6587654321");
  await expect(page.getByTestId("queue-message")).toContainText(
    "https://undangan.example.test/i/",
  );
  await expect(card(page).getByText("Perlu dicek")).toBeVisible();
  const withNumber = opened[1]!;
  expect(withNumber.href).toMatch(/^whatsapp:\/\/send\?/);
  expect(withNumber.searchParams.get("phone")).toBe("6587654321");
  expect(withNumber.searchParams.get("text")).toBe(
    await page.getByTestId("queue-message").innerText(),
  );
  await expect(page).toHaveURL("http://localhost:3001/pengiriman/antrean");

  // The previous card's mark can still be undone; it returns unopened behind the opened one.
  await toast.getByRole("button", { name: "Urungkan" }).click();
  await expect(page.getByText("Tanda terkirim diurungkan.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Progres antrean" }),
  ).toContainText("1 ditandai terkirim");

  // Reload keeps "Perlu dicek": the server remembers WhatsApp was opened.
  await page.reload();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await expect(card(page).getByText("Perlu dicek")).toBeVisible();
  await queueAction(page, "Tunda di sesi ini");
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await expect(card(page).getByText("Perlu dicek")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }),
  ).toBeVisible();
  // No keyboard shortcut records a send.
  await page.locator("body").press("t");
  await page.locator("body").press("s");
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  expect(opened).toHaveLength(2);
  await page.evaluate(() => sessionStorage.clear());
});

test("the chained open stops at a next card without a number and at the last card", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "sender-queue-chain@example.com");
  await page.goto("/pengiriman/antrean");
  // Open Citra first, so after a fresh tab it leads and Budi (no number) is next.
  await queueAction(page, "Tunda di sesi ini");
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await openCurrent(page, opened);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await expect(
    page.getByRole("button", { name: "Tandai terkirim & buka berikutnya" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Tandai terkirim & lanjut", exact: true })
    .click();
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await expect(page.getByTestId("queue-phone")).toHaveText("Tanpa nomor");
  await expect(
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }),
  ).toBeEnabled();
  expect(opened).toHaveLength(1);

  // The last card has nothing to open next.
  await queueAction(page, "Tunda di sesi ini");
  await expect(cardTitle(page)).toHaveText("Keluarga Andi Wijaya");
  await expect(card(page)).toContainText("Undangan terakhir di antrean");
  await openCurrent(page, opened);
  await expect(
    page.getByRole("button", { name: "Tandai terkirim & buka berikutnya" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Tandai terkirim & lanjut", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Tinggal yang ditunda" }),
  ).toBeVisible();
  expect(opened).toHaveLength(2);
  await page.evaluate(() => sessionStorage.clear());
});

test("an assigned template renders, the greeting names the recipient, and Tunda defers for this tab", async ({
  page,
}) => {
  await login(page, "sender-later@example.com");
  await page.goto("/pengiriman/antrean");
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  // The tab-only defer and the recorded skip must not read alike.
  await page
    .getByRole("button", { name: "Tunda atau lewati", exact: true })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Tunda di sesi ini", exact: true }),
  ).toHaveAccessibleDescription(/Tidak ada yang dicatat/);
  await expect(
    page.getByRole("menuitem", { name: "Tandai dilewati", exact: true }),
  ).toHaveAccessibleDescription(/Bisa dikembalikan dari daftar Dilewati/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await queueAction(page, "Tunda di sesi ini");
  await expect(
    page.getByText("Budi dan Sari ditunda sampai tab ini ditutup."),
  ).toBeVisible();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await queueAction(page, "Tunda di sesi ini");
  await expect(cardTitle(page)).toHaveText("Keluarga Andi Wijaya");
  await expect(card(page)).toContainText("Bapak Andi & Keluarga");
  await expect(card(page)).toContainText("Keluarga mempelai pria");
  await expect(page.getByTestId("queue-message")).toContainText(
    "Kepada Bapak Andi & Keluarga,",
  );
  // [BATAS RSVP] is the invitation's effective deadline, in WIB.
  await expect(page.getByTestId("queue-message")).toContainText(
    "Mohon konfirmasi sebelum 9 Januari 2027 pukul 14.00 WIB.",
  );
  // Tandai dilewati is persisted; the skipped list can put it back.
  await queueAction(page, "Tandai dilewati");
  await expect(
    page.getByText("Keluarga Andi Wijaya ditandai dilewati."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Tinggal yang ditunda" }),
  ).toBeVisible();
  const skipped = page.getByRole("region", { name: "Dilewati" });
  await expect(skipped).toContainText("Keluarga Andi Wijaya");
  await expect(skipped).toContainText("Eko Prasetyo");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Tinggal yang ditunda" }),
  ).toBeVisible();
  await skipped
    .getByRole("listitem")
    .filter({ hasText: "Keluarga Andi Wijaya" })
    .getByRole("button", { name: "Kembalikan ke antrean" })
    .click();
  await expect(cardTitle(page)).toHaveText("Keluarga Andi Wijaya");
  await queueAction(page, "Tandai dilewati");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Budi dan Sari" })
    .getByRole("button", { name: "Kembalikan ke antrean" })
    .click();
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await page.evaluate(() => sessionStorage.clear());
});

test("a lost answer keeps the card and Coba lagi reuses the same attempt", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "sender-queue-savefail@example.com");
  await page.goto("/pengiriman/antrean");
  await openCurrent(page, opened);
  await page
    .getByRole("button", {
      name: "Tandai terkirim & buka berikutnya",
      exact: true,
    })
    .click();
  await expect(
    page.getByText(/^Tanda terkirim mungkin sudah tersimpan\./),
  ).toBeVisible();
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  expect(opened).toHaveLength(1);
  // The retry only confirms the save; the next card waits for its own Buka WhatsApp.
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  await expect(
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }),
  ).toBeEnabled();
  expect(opened).toHaveLength(1);
  expect(writes).toHaveLength(2);
  expect(writes[1]!.operationId).toBe(writes[0]!.operationId);
});

test("confirming an item another tab already marked says who did and moves on", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "sender-queue-duplicate@example.com");
  await page.goto("/pengiriman/antrean");
  await openCurrent(page, opened);
  await page
    .getByRole("button", {
      name: "Tandai terkirim & buka berikutnya",
      exact: true,
    })
    .click();
  await expect(
    page.getByText(/Sudah ditandai terkirim oleh tab-lain@example\.com/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Tandai terkirim/ }),
  ).toHaveCount(0);
  expect(opened).toHaveLength(1);
  await page.getByRole("button", { name: "Lanjut", exact: true }).click();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
});

test("an invitation reassigned away while open is dropped with a notice", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "sender-queue-reassigned@example.com");
  await page.goto("/pengiriman/antrean");
  await openCurrent(page, opened);
  await page
    .getByRole("button", {
      name: "Tandai terkirim & buka berikutnya",
      exact: true,
    })
    .click();
  await expect(
    page.getByText(
      "Budi dan Sari tidak lagi ditugaskan ke Anda. Lanjut ke undangan berikutnya.",
    ),
  ).toBeVisible();
  await expect(cardTitle(page)).toHaveText("Citra Lestari");
  expect(opened).toHaveLength(1);
});

// A refused "opened" marker stops the handoff; the marker never records a send.
for (const { hook, shows } of [
  { hook: "expired", shows: /Sesi Anda telah berakhir/ },
  { hook: "revoked", shows: /Akses pengiriman Anda sudah dicabut pemilik/ },
  { hook: "reassigned", shows: /Budi dan Sari tidak lagi ditugaskan ke Anda/ },
  { hook: "archived", shows: /sudah diarsipkan pemilik/ },
])
  test(`a refused opened marker (${hook}) never reaches WhatsApp`, async ({
    page,
  }) => {
    const opened = await interceptWhatsApp(page);
    const writes = statusWrites(page);
    await login(page, `sender-opened-${hook}@example.com`);
    await page.goto("/pengiriman/antrean");
    await expect(cardTitle(page)).toHaveText("Budi dan Sari");
    await page
      .getByRole("button", { name: "Buka WhatsApp", exact: true })
      .click();
    await expect(page.getByText(shows).first()).toBeVisible();
    expect(opened).toHaveLength(0);
    expect(writes).toHaveLength(0);
    await expect(card(page).getByText("Perlu dicek")).toHaveCount(0);
  });

test("an unanswered opened marker still hands off and records nothing", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "sender-opened-down@example.com");
  await page.goto("/pengiriman/antrean");
  await openCurrent(page, opened);
  expect(opened).toHaveLength(1);
  // The server never saw the marker, so after the reload the card is simply still pending.
  await page.reload();
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  await expect(
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }),
  ).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("a number changed after the card loaded needs a second click", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "sender-queue-changed@example.com");
  await page.goto("/pengiriman/antrean");
  // Skip the number-less card so the change shows on a number.
  await queueAction(page, "Tunda di sesi ini");
  await expect(page.getByTestId("queue-phone")).toHaveText("+6587654321");
  await page
    .getByRole("button", { name: "Buka WhatsApp", exact: true })
    .click();
  await expect(
    page.getByText(
      "Nomor WhatsApp baru saja berubah: +6587654321 → +6289999999999. Periksa, lalu tekan Buka WhatsApp sekali lagi.",
    ),
  ).toBeVisible();
  await expect(page.getByTestId("queue-phone")).toHaveText("+6289999999999");
  expect(opened).toHaveLength(0);
  const url = await openCurrent(page, opened);
  expect(url.searchParams.get("phone")).toBe("6289999999999");
  await page.evaluate(() => sessionStorage.clear());
});

test("the owner sees progress, assigns a sender, and hears which rows changed", async ({
  page,
}) => {
  await login(page, "owner-pengiriman@example.com");
  await page
    .getByRole("navigation", { name: "Navigasi utama" })
    .getByRole("link", { name: "Pengiriman", exact: true })
    .click();
  await expect(page).toHaveURL("http://localhost:3001/pengiriman");
  await expect(
    page.getByText(/1 dari 8 undangan ditandai terkirim/),
  ).toBeVisible();
  const table = page.getByRole("region", { name: "Tabel pengiriman" });
  await expect(
    table.getByRole("row").filter({ hasText: "Hadi Santoso" }),
  ).toContainText("Tidak bisa mengirim");
  await expect(
    table.getByRole("row").filter({ hasText: "Gita Permata" }),
  ).toContainText("Belum ada pengirim");
  // The list shows only the status; who marked it sent and when stay on the detail.
  const sent = table.getByRole("row").filter({ hasText: "Dewi Anggraini" });
  await expect(sent).toContainText("Ditandai terkirim");
  await expect(sent).not.toContainText("pemilik@example.com");
  await expect(sent.locator("time")).toHaveCount(0);

  await table.getByRole("checkbox", { name: "Pilih Gita Permata" }).check();
  await table.getByRole("checkbox", { name: "Pilih Fajar Nugroho" }).check();
  await page.getByRole("button", { name: "Tetapkan pengirim…" }).click();
  const dialog = page.getByRole("dialog", { name: "Tetapkan pengirim" });
  await dialog.getByLabel("manager-sender@example.com").check();
  await expect(dialog.getByTestId("assign-sender-plan")).toContainText(
    "1 undangan sudah punya pengirim lain",
  );
  await dialog.getByRole("button", { name: "Tetapkan ke 2 undangan" }).click();
  await expect(
    page.getByText("Pengirim ditetapkan untuk 2 undangan."),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(
    table.getByRole("row").filter({ hasText: "Gita Permata" }),
  ).toContainText("manager-sender@example.com");

  // Filters narrow the list from the URL.
  await page.getByRole("link", { name: /Tanpa nomor/ }).click();
  await expect(page).toHaveURL(/phone=missing/);
  await expect(table.getByRole("rowheader").getByRole("link")).toHaveText([
    "Budi dan Sari",
    "Gita Permata",
  ]);
  // Search and status stay in view; the other filters wait behind Filter with their count.
  await expect(page.getByRole("combobox", { name: "Status" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Nomor" })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Filter lainnya, 1 aktif", exact: true })
    .click();
  await expect(page.getByRole("combobox", { name: "Nomor" })).toHaveText(
    "Tanpa nomor",
  );
  await page.keyboard.press("Escape");
});

test("on a phone the recipient and message come before the actions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "sender-later@example.com");
  await page.goto("/pengiriman/antrean");
  await expect(cardTitle(page)).toHaveText("Budi dan Sari");
  // The greeting equals the invitation name, so it is shown once.
  await expect(card(page).getByText("Penerima", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByTestId("queue-phone")).toHaveText("Tanpa nomor");
  const message = await page.getByTestId("queue-message").boundingBox();
  const primary = await page
    .getByRole("button", { name: "Buka WhatsApp", exact: true })
    .boundingBox();
  // The message starts on the first screen, above the sticky action bar.
  expect(message!.y).toBeLessThan(primary!.y);
  expect(primary!.y + primary!.height).toBeLessThanOrEqual(844);
  await expect(
    page.getByRole("button", { name: "Salin pesan", exact: true }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Tunda atau lewati", exact: true }),
  ).toBeInViewport();
  await page.evaluate(() => sessionStorage.clear());
});

test("an assignment refused because a row changed names that row", async ({
  page,
}) => {
  await login(page, "owner-assign-changed@example.com");
  await page.goto("/pengiriman");
  const table = page.getByRole("region", { name: "Tabel pengiriman" });
  await table.getByRole("checkbox", { name: "Pilih Gita Permata" }).check();
  await page.getByRole("button", { name: "Tetapkan pengirim…" }).click();
  const dialog = page.getByRole("dialog", { name: "Tetapkan pengirim" });
  await dialog.getByLabel(/^Saya/).check();
  await dialog.getByRole("button", { name: "Tetapkan ke 1 undangan" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Gita Permata berubah sejak daftar dimuat, jadi belum ada yang diubah.",
  );
});

test("an assignee who lost the sender role is refused in place", async ({
  page,
}) => {
  await login(page, "owner-assign-ineligible@example.com");
  await page.goto("/pengiriman");
  const table = page.getByRole("region", { name: "Tabel pengiriman" });
  await table.getByRole("checkbox", { name: "Pilih Gita Permata" }).check();
  await page.getByRole("button", { name: "Tetapkan pengirim…" }).click();
  const dialog = page.getByRole("dialog", { name: "Tetapkan pengirim" });
  await dialog.getByLabel("pengirim-dua@example.com").check();
  await dialog.getByRole("button", { name: "Tetapkan ke 1 undangan" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "pengirim-dua@example.com tidak lagi bisa menerima tugas pengiriman.",
  );
  await expect(dialog.getByLabel("pengirim-dua@example.com")).toBeDisabled();
});

test("Nomor WhatsApp is validated by the server and shown on the detail", async ({
  page,
}) => {
  await login(page, "owner-phone@example.com");
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit");
  const phone = page.getByLabel("Nomor WhatsApp");
  await phone.fill("12");
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page.getByText(/Nomor WhatsApp tidak valid/)).toBeVisible();
  await phone.fill("0812-3456-7890");
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page).toHaveURL(
    "http://localhost:3001/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001?updated=1",
  );
  await expect(page.getByText("+6281234567890")).toBeVisible();

  // Clearing is explicit: the edit sends null, and an untouched number is not sent at all.
  const patches: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().includes("/invitations/"))
      patches.push(request.postDataJSON());
  });
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit");
  await phone.fill("");
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page).toHaveURL(/\?updated=1$/);
  await expect(page.getByText("+6281234567890")).toHaveCount(0);
  await page.goto("/invitations/aaaaaaaa-aaaa-4aaa-8aaa-000000000001/edit");
  // Notes live in the closed "Batas RSVP dan catatan" group of the simplified form.
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await page.getByLabel("Catatan internal", { exact: true }).fill("synthetic");
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page).toHaveURL(/\?updated=1$/);
  expect(patches).toHaveLength(2);
  expect(patches[0]).toHaveProperty("recipientPhone", null);
  expect(patches[1]).not.toHaveProperty("recipientPhone");
});

test("a prepared message without the invitation link cannot be opened or copied", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const openings: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/opened"))
      openings.push(request.url());
  });
  // "nolink": every prepared message lacks [LINK UNDANGAN].
  await login(page, "sender-queue-nolink@example.com");
  await page.goto("/pengiriman/antrean");
  await expect(card(page)).toContainText(
    "Pesan belum memuat tautan undangan ini.",
  );
  await expect(
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Salin pesan", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Muat ulang pesan", exact: true }),
  ).toBeEnabled();
  expect(opened).toEqual([]);
  expect(openings).toEqual([]);
});
