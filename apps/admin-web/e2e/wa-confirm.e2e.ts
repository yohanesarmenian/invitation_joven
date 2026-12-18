import { expect, test, type Page } from "@playwright/test";
import { chooseRowAction, openRowMenu } from "./helpers/row-menu";
import { interceptWhatsApp, returnFromApp } from "./helpers/whatsapp";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

function statusWrites(page: Page) {
  const writes: { status: string; operationId: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/status"))
      writes.push(request.postDataJSON());
  });
  return writes;
}

const ID = (n: number) =>
  `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });
const toast = (page: Page, text: string | RegExp) =>
  page.locator("[data-sonner-toast]").filter({ hasText: text });
const prompt = (page: Page) =>
  page.getByRole("group", { name: "Konfirmasi pengiriman" });

async function setPhone(page: Page, n: number, phone: string) {
  await page.goto(`/invitations/${ID(n)}/edit`);
  await page.getByLabel("Nomor WhatsApp").fill(phone);
  await page.getByRole("button", { name: /^Simpan/ }).click();
  await expect(page).toHaveURL(/\?updated=1$/);
}

async function handOff(page: Page, opened: URL[], button: () => Promise<void>) {
  const before = opened.length;
  await button();
  await expect.poll(() => opened.length).toBe(before + 1);
  return opened.at(-1)!;
}

async function sentSummary(page: Page) {
  await page.goto("/pengiriman");
  return page.getByText(/\d+ dari \d+ undangan ditandai terkirim/);
}

test("list: the owner opens the recipient's number, returns, refreshes, and confirms once", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-wa-list@example.com");
  await setPhone(page, 1, "0812-3456-7890");
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 01"), "Kirim WhatsApp");
  const dialog = page.getByRole("dialog", { name: "Buka WhatsApp?" });
  const status = dialog.getByTestId("send-status");
  await expect(status).toContainText("Belum dikirim");
  await expect(status).toContainText("+6281234567890");

  const url = await handOff(page, opened, () =>
    dialog.getByRole("button", { name: "Buka WhatsApp" }).click(),
  );
  expect(url.href).toMatch(/^whatsapp:\/\/send\?/);
  expect(url.searchParams.get("phone")).toBe("6281234567890");
  expect(url.searchParams.get("text")).toContain("localhost:3000/i/mock-");
  expect(writes).toEqual([]);

  // The app opened over the list: the dialog asks, with links in case no app took it.
  await expect(prompt(page)).toBeVisible();
  await expect(
    prompt(page).getByRole("link", { name: "WhatsApp Web" }),
  ).toHaveAttribute(
    "href",
    "https://web.whatsapp.com/send?" + url.href.split("?")[1],
  );
  expect(opened).toHaveLength(1);

  // Back from the app on a phone: offered, never assumed.
  await returnFromApp(page);
  await expect(page).toHaveURL(/\/invitations$/);
  const offer = toast(page, "Sudah mengirim ke Greeting 1?");
  await expect(offer).toBeVisible();
  await page.reload();
  await expect(offer).toBeVisible();
  expect(writes).toEqual([]);
  await expect(await sentSummary(page)).toHaveText(
    /1 dari 9 undangan ditandai terkirim/,
  );

  // The dialog shows the same pending confirmation from the server.
  await page.goto("/invitations");
  await offer.getByRole("button", { name: "Tandai terkirim" }).click();
  await expect(toast(page, "Greeting 1 ditandai terkirim.")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ status: "SENT" });
  await expect(await sentSummary(page)).toHaveText(
    /2 dari 9 undangan ditandai terkirim/,
  );

  // No offer after the confirmation; the dialog shows the recorded state.
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 01"), "Kirim WhatsApp");
  await expect(dialog.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  await expect(prompt(page)).toHaveCount(0);
  await expect(offer).toHaveCount(0);
});

test("list: without a number WhatsApp asks for a contact, and Belum records nothing", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-wa-nophone@example.com");
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 03"), "Kirim WhatsApp");
  const dialog = page.getByRole("dialog", { name: "Buka WhatsApp?" });
  await expect(dialog.getByTestId("send-status")).toContainText(
    "Tanpa nomor. WhatsApp akan meminta Anda memilih kontak.",
  );
  const url = await handOff(page, opened, () =>
    dialog.getByRole("button", { name: "Buka WhatsApp" }).click(),
  );
  expect(url.searchParams.get("phone")).toBeNull();
  await returnFromApp(page);
  const offer = toast(page, "Sudah mengirim ke Greeting 3?");
  await offer.getByRole("button", { name: "Belum" }).click();
  await expect(offer).toHaveCount(0);
  await page.reload();
  await expect(row(page, "Household 03")).toBeVisible();
  await expect(offer).toHaveCount(0);
  expect(writes).toEqual([]);

  // Still unconfirmed on the server: the dialog keeps offering it.
  await chooseRowAction(row(page, "Household 03"), "Kirim WhatsApp");
  await expect(dialog.getByTestId("send-status")).toContainText("Perlu dicek");
  await expect(prompt(page)).toBeVisible();
  await expect(await sentSummary(page)).toHaveText(
    /1 dari 9 undangan ditandai terkirim/,
  );
});

test("detail: the owner's prompt survives a refresh and a double confirm records once", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-wa-detail@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await expect(page.getByTestId("send-status")).toContainText("Belum dikirim");
  await expect(prompt(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  const url = await handOff(page, opened, () =>
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  expect(url.searchParams.get("phone")).toBeNull();

  await expect(prompt(page)).toBeVisible();
  await expect(page.getByTestId("send-status")).toContainText("Perlu dicek");
  await page.reload();
  await expect(prompt(page)).toContainText(
    /^Sudah dikirim\?WhatsApp dibuka \d{1,2} \w{3}, \d{2}\.\d{2}\. Tandai terkirim setelah pesan benar-benar dikirim lewat WhatsApp, Instagram, atau aplikasi lain\./,
  );
  expect(writes).toEqual([]);

  await prompt(page)
    .getByRole("button", { name: "Tandai terkirim" })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  await expect(prompt(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await page.reload();
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  // The detail is where the owner reads who marked it sent and when.
  await expect(page.getByTestId("send-status")).toContainText(
    /oleh owner-wa-detail@example\.com \(\d{1,2} \w{3}, \d{2}\.\d{2}\)/,
  );
  await expect(prompt(page)).toHaveCount(0);
});

test("detail: a message sent through any channel is marked once after Salin Pesan", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://localhost:3001",
  });
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-copy-send@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await expect(prompt(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  // Ready to mark as soon as the message is prepared, without opening WhatsApp.
  await expect(prompt(page)).toContainText("Sudah dikirim?");
  await expect(
    prompt(page).getByRole("button", { name: "Belum terkirim" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Salin Pesan", exact: true }).click();
  await expect(prompt(page)).toContainText("Pesan disalin. Sudah dikirim?");
  expect(writes).toEqual([]);

  await prompt(page)
    .getByRole("button", { name: "Tandai terkirim" })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  await expect(prompt(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(opened).toHaveLength(0);

  await page.goto("/invitations");
  const sent = row(page, "Household 01");
  await expect(
    sent.getByTestId("invitation-sent").filter({ visible: true }),
  ).toHaveText("Terkirim");
  // At 1280 the mark sits beside the status badge, inside the row and width budgets.
  expect((await sent.boundingBox())!.height).toBeLessThanOrEqual(56);
  const table = page.getByRole("region", { name: "Tabel undangan" });
  expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(
    row(page, "Household 02").getByTestId("invitation-sent"),
  ).toHaveCount(0);
});

test("detail: a confirmation from a stale tab shows who recorded it first", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "owner-queue-duplicate-wa@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  await handOff(page, opened, () =>
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  await prompt(page).getByRole("button", { name: "Tandai terkirim" }).click();
  await expect(
    page.getByText(/Sudah ditandai terkirim oleh tab-lain@example\.com/),
  ).toBeVisible();
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  await expect(prompt(page)).toHaveCount(0);
});

test("detail: a lost answer is retried with the same operation id", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-queue-savefail-wa@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  await handOff(page, opened, () =>
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  const confirm = prompt(page).getByRole("button", { name: "Tandai terkirim" });
  await confirm.click();
  await expect(
    page.getByText(/^Status mungkin sudah tersimpan\./),
  ).toBeVisible();
  await confirm.click();
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  expect(writes).toHaveLength(2);
  expect(writes[1]!.operationId).toBe(writes[0]!.operationId);
});

test("a refusal to record the opening stops the handoff", async ({ page }) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "owner-opened-revoked@example.com");
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 01"), "Kirim WhatsApp");
  const dialog = page.getByRole("dialog", { name: "Buka WhatsApp?" });
  await dialog.getByRole("button", { name: "Buka WhatsApp" }).click();
  await expect(dialog).toContainText("tidak memiliki akses");
  await page.waitForTimeout(500);
  expect(opened).toHaveLength(0);
  await expect(page).toHaveURL(/\/invitations$/);
});

test("an admin undangan who sends: assigned invitation is recorded, others stay share-only", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "manager-sender@example.com");
  await page.goto("/invitations");
  const menu = await openRowMenu(row(page, "Household 01"));
  await expect(
    menu.getByRole("menuitem", { name: "Kirim WhatsApp" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto(`/invitations/${ID(3)}`);
  await expect(
    page.getByText(
      "Undangan ini tidak ditugaskan ke Anda untuk dikirim. Menyalin tautan tidak mencatat pengiriman.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Buka WhatsApp" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Salin tautan" }),
  ).toBeVisible();

  await page.goto(`/invitations/${ID(1)}`);
  await expect(page.getByTestId("send-status")).toContainText("Belum dikirim");
  const url = await handOff(page, opened, () =>
    page.getByRole("button", { name: "Buka WhatsApp" }).click(),
  );
  expect(url.searchParams.get("phone")).toBeNull();
  expect(url.searchParams.get("text")).toContain("Greeting 1");
  await page.reload();
  await prompt(page).getByRole("button", { name: "Tandai terkirim" }).click();
  await expect(page.getByTestId("send-status")).toContainText(
    "Ditandai terkirim",
  );
  expect(writes).toHaveLength(1);
});

test("an admin undangan without the sender role keeps the copy-only view", async ({
  page,
}) => {
  const reads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/admin/distribution/"))
      reads.push(request.url());
  });
  await login(page, "invitation-manager@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await expect(
    page.getByRole("button", { name: "Salin tautan" }),
  ).toBeVisible();
  await expect(page.getByTestId("send-status")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Buka WhatsApp" })).toHaveCount(
    0,
  );
  expect(reads).toEqual([]);
});

function openedWrites(page: Page) {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/opened"))
      posts.push(request.url());
  });
  return posts;
}

const changedTo = (page: Page) =>
  page.getByText(
    "Nomor WhatsApp baru saja berubah menjadi +6281234567890. Tekan Buka WhatsApp sekali lagi bila sudah benar.",
  );

test("detail: after a failed first read the owner never opens a number Ringkasan did not show", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const marks = openedWrites(page);
  let failing = true;
  let failed = 0;
  await page.route(`**/api/admin/distribution/${ID(1)}/prepared`, (route) => {
    if (!failing) return route.continue();
    failed += 1;
    return route.abort();
  });
  await login(page, "owner-wa-unseen@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await expect(page.getByText("Tanpa nomor", { exact: true })).toBeVisible();
  await expect.poll(() => failed).toBeGreaterThan(0);
  await expect(page.getByTestId("send-status")).toHaveCount(0);
  failing = false;

  // Another admin adds a number after this page rendered "Tanpa nomor".
  const other = await page.context().newPage();
  await setPhone(other, 1, "0812-3456-7890");
  await other.close();

  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  const press = () =>
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }).click();
  await press();
  await expect(changedTo(page)).toBeVisible();
  expect(opened).toHaveLength(0);
  expect(marks).toHaveLength(0);
  // The prepared message may be marked sent, but nothing was handed to WhatsApp.
  await expect(prompt(page)).toContainText("Sudah dikirim?");

  const url = await handOff(page, opened, press);
  expect(url.searchParams.get("phone")).toBe("6281234567890");
  expect(marks).toHaveLength(1);
});

test("detail: an admin undangan who sends must see a number a background re-read picked up", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const marks = openedWrites(page);
  // Once changed, the server holds a number this page never rendered.
  let changed = false;
  await page.route(
    `**/api/admin/distribution/${ID(1)}/prepared`,
    async (route) => {
      if (!changed) return route.continue();
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), recipientPhone: "6281234567890" },
      });
    },
  );
  await login(page, "manager-sender-unseen@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await expect(page.getByTestId("send-status")).toContainText("Belum dikirim");

  // Back/forward cache restore: the send panel quietly re-reads the new number.
  changed = true;
  const reread = page.waitForResponse((r) => r.url().endsWith("/prepared"));
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await reread;

  const press = () =>
    page.getByRole("button", { name: "Buka WhatsApp" }).click();
  await press();
  await expect(changedTo(page)).toBeVisible();
  expect(opened).toHaveLength(0);
  expect(marks).toHaveLength(0);

  const url = await handOff(page, opened, press);
  expect(url.searchParams.get("phone")).toBe("6281234567890");
  expect(marks).toHaveLength(1);
});

test("detail: opening WhatsApp for a skipped invitation keeps it Dilewati", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  // The server answers as for a skipped row: it never flags SKIPPED "Perlu dicek".
  await page.route(
    `**/api/admin/distribution/${ID(1)}/prepared`,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: {
          ...(await response.json()),
          status: "SKIPPED",
          needsCheck: false,
        },
      });
    },
  );
  await login(page, "owner-wa-skipped@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  const status = page.getByTestId("send-status");
  await expect(status).toContainText("Dilewati");
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  await handOff(page, opened, () =>
    page.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  await expect(prompt(page)).toBeVisible();
  await expect(status).toContainText("Dilewati");
  await expect(status).not.toContainText("Perlu dicek");
});

test("list: a late Tandai terkirim answer does not reopen a closed dialog", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  await login(page, "owner-wa-late@example.com");
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 03"), "Kirim WhatsApp");
  const dialog = page.getByRole("dialog", { name: "Buka WhatsApp?" });
  await handOff(page, opened, () =>
    dialog.getByRole("button", { name: "Buka WhatsApp" }).click(),
  );
  await page.route("**/api/admin/distribution/*/status", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
  const answered = page.waitForResponse((r) => r.url().endsWith("/status"));
  await prompt(page).getByRole("button", { name: "Tandai terkirim" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await answered;
  await expect(toast(page, "Greeting 3 ditandai terkirim.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("list: the owner sends an RSVP reminder, marks it once, and the send status stays", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const writes = statusWrites(page);
  const marks: { operationId: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/reminders"))
      marks.push(request.postDataJSON());
  });
  await login(page, "owner-reminder@example.com");
  await setPhone(page, 1, "0812-3456-7890");
  await page.goto("/invitations");
  await chooseRowAction(row(page, "Household 01"), "Kirim pengingat RSVP…");
  const dialog = page.getByRole("dialog", { name: "Kirim pengingat RSVP" });
  const message = dialog.getByLabel("Pesan pengingat");
  // Fixed wording: greeting, the invitation's own deadline in WIB, and its current link.
  await expect(message).toHaveValue(/^Halo Greeting 1,\n/);
  await expect(message).toHaveValue(
    /sebelum 25 Desember 2026 pukul 23\.59 WIB melalui tautan berikut:\nhttp:\/\/localhost:3000\/i\/mock-aaaaaaaa-aaaa-4aaa-8aaa-000000000001-1\n/,
  );
  await expect(dialog.getByTestId("reminder-phone")).toHaveText(
    "+6281234567890",
  );
  await expect(dialog).toContainText(
    "Belum ada pengingat yang ditandai terkirim.",
  );
  const url = await handOff(page, opened, () =>
    dialog.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  expect(url.searchParams.get("phone")).toBe("6281234567890");
  expect(url.searchParams.get("text")).toBe(await message.inputValue());

  await returnFromApp(page);
  const confirm = dialog.getByRole("group", { name: "Konfirmasi pengingat" });
  await confirm
    .getByRole("button", { name: "Tandai pengingat terkirim" })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(
    toast(page, "Pengingat untuk Household 01 ditandai terkirim."),
  ).toBeVisible();
  await expect(confirm).toHaveCount(0);
  await expect(
    dialog.getByTestId("reminder-history").getByRole("listitem"),
  ).toHaveCount(1);
  expect(marks).toHaveLength(1);
  expect(marks[0]!.operationId).toMatch(/^[0-9a-f-]{36}$/);

  // A reload after a lost response must recognize the already-committed attempt.
  await page.evaluate(
    ({ id, operationId }) =>
      sessionStorage.setItem("invitation-reminder:" + id, operationId),
    { id: ID(1), operationId: marks[0]!.operationId },
  );
  await page.reload();
  await chooseRowAction(row(page, "Household 01"), "Kirim pengingat RSVP…");
  await expect(
    dialog.getByTestId("reminder-history").locator("time"),
  ).toHaveCount(1);
  await expect(confirm).toHaveCount(0);
  // A second reminder is listed first; the invitation's send status never moves.
  await handOff(page, opened, () =>
    dialog.getByRole("button", { name: "Buka WhatsApp", exact: true }).click(),
  );
  await confirm
    .getByRole("button", { name: "Tandai pengingat terkirim" })
    .click();
  const history = dialog.getByTestId("reminder-history").locator("time");
  await expect(history).toHaveCount(2);
  const [newest, older] = await history.evaluateAll((times) =>
    times.map((time) => Date.parse(time.getAttribute("datetime")!)),
  );
  expect(newest).toBeGreaterThanOrEqual(older!);
  expect(marks).toHaveLength(2);
  expect(marks[1]!.operationId).not.toBe(marks[0]!.operationId);
  expect(writes).toEqual([]);
  await page.goto(`/invitations/${ID(1)}`);
  await expect(page.getByTestId("send-status")).toContainText("Belum dikirim");
});

test("list: a reminder is offered only while waiting for an answer, and a refusal opens nothing", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  await login(page, "owner-reminder-closed@example.com");
  await page.goto("/invitations");
  // Household 03 already declined.
  const menu = await openRowMenu(row(page, "Household 03"));
  await expect(
    menu.getByRole("menuitem", { name: "Kirim WhatsApp" }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Kirim pengingat RSVP…" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // The server says no (answered elsewhere or past the deadline): no message, no WhatsApp.
  await chooseRowAction(row(page, "Household 01"), "Kirim pengingat RSVP…");
  const dialog = page.getByRole("dialog", { name: "Kirim pengingat RSVP" });
  await expect(dialog).toContainText(
    "Undangan ini tidak bisa diberi pengingat lagi.",
  );
  await expect(dialog.getByLabel("Pesan pengingat")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: /^Buka WhatsApp/ }),
  ).toHaveCount(0);
  expect(opened).toEqual([]);
});

test("detail: a message without the invitation link never opens WhatsApp or records an opening", async ({
  page,
}) => {
  const opened = await interceptWhatsApp(page);
  const openings: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/opened"))
      openings.push(request.url());
  });
  // "nolink": the general template has no [LINK UNDANGAN].
  await login(page, "owner-wa-nolink@example.com");
  await page.goto(`/invitations/${ID(1)}`);
  await page.getByRole("button", { name: "Siapkan Pesan" }).click();
  await expect(page.getByLabel("Pratinjau pesan")).toHaveValue(
    "Halo Greeting 1, sampai jumpa di hari bahagia kami.",
  );
  await page
    .getByRole("button", { name: "Buka WhatsApp", exact: true })
    .click();
  await expect(
    page.getByText(
      "Pesan belum memuat tautan undangan ini, jadi WhatsApp tidak dibuka.",
      { exact: false },
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Salin Pesan" }).click();
  await expect(
    page.getByText(
      "Pesan belum memuat tautan undangan ini, jadi tidak disalin.",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.getByTestId("send-status")).toContainText("Belum dikirim");
  expect(opened).toEqual([]);
  expect(openings).toEqual([]);
});
