import { expect, test, type Page } from "@playwright/test";
import {
  readSmokeState,
  runFixtureCli,
  type SmokeFixtureRead,
  type SmokeMessageState,
  type SmokePassState,
} from "./smoke-fixture";

// Internal fields that must never reach the browser. `publicTokenHash` and
// `tokenHash` in particular would let the raw credential be recovered by brute
// force offline, and `credentialVersion` is explicitly non-public per the
// "Public IDs" section of docs/API-CONTRACT.md.
const LEAKED_INTERNAL_FIELDS = [
  "publicTokenHash",
  "publicTokenVersion",
  "tokenHash",
  "credentialVersion",
  "firstOpenedAt",
  "lastOpenedAt",
  "openCount",
  "open_count",
];

// The compiled Nest API started by `playwright.real.config.ts`. Reached
// directly so the browser-rendered pass can be compared against the real
// canonical response without going through the Next server.
const REAL_API_BASE_URL = "http://127.0.0.1:4000";

const ARRIVAL =
  "Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di lokasi acara.";

/**
 * Compares two secret values without ever placing them in an assertion
 * message. `expect(a).toBe(b)` would print both on failure; this prints only
 * `false`.
 */
function sameSecret(a: string, b: string): boolean {
  return a === b;
}

type CanonicalRsvp = {
  checkinPass: {
    issuedAt: string;
    qrPayload: string;
    status: string;
  } | null;
  rsvp: { status: string; version: number } | null;
};

async function fetchCanonicalRsvp(
  publicCredential: string,
): Promise<CanonicalRsvp> {
  const response = await fetch(
    `${REAL_API_BASE_URL}/api/public/invitations/${publicCredential}/rsvp`,
  );

  expect(response.status).toBe(200);

  return (await response.json()) as CanonicalRsvp;
}

async function openInvitation(page: Page, publicCredential: string) {
  await page.goto(`/i/${publicCredential}`);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await page
    .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
    .click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await expect(page.locator(".invitation-opening-content")).toBeFocused();
  await expect(page.locator(".public-rsvp-form")).toBeVisible();
}

async function editSaved(page: Page) {
  await page
    .getByRole("button", { name: "Ubah konfirmasi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeVisible();
}
async function acceptInBrowser(page: Page) {
  if (
    await page
      .getByRole("button", { name: "Ubah konfirmasi", exact: true })
      .count()
  )
    await editSaved(page);
  await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await page
    .getByRole("radio", { name: "Saya hadir sendiri", exact: true })
    .check();
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
}

function passState(): SmokePassState {
  return runFixtureCli<SmokePassState>("pass-state");
}

function resetRsvp(): void {
  runFixtureCli<{ status: string }>("reset-rsvp");
}

test("real backend: one retrieval per server render, client stages stay local", async ({
  page,
}) => {
  const state = readSmokeState();
  const expectedOpenCount = state.beforeOpenCount + 1;
  const { updatedAt } = runFixtureCli<SmokeFixtureRead>("read");

  await page.goto(`/i/${state.publicCredential}`);

  // Closed state: the invitation was retrieved server-side exactly once for
  // this render, which is what bumps open_count.
  const openButton = page.getByRole("button", { name: "Buka undangan" });
  await expect(openButton).toBeVisible();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "closed",
  );
  await expect(page.getByRole("heading", { name: "Smoke Guest" })).toBeHidden();

  const afterRender = runFixtureCli<SmokeFixtureRead>("read");
  expect(afterRender.openCount).toBe(expectedOpenCount);
  expect(afterRender.firstOpenedAtPresent).toBe(true);
  expect(afterRender.lastOpenedAtPresent).toBe(true);
  expect(afterRender.updatedAt).toBe(updatedAt);

  await openButton.click();
  await page
    .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
    .click();

  // The single activation starts a local transition without a new server render.
  expect(runFixtureCli<SmokeFixtureRead>("read").openCount).toBe(
    expectedOpenCount,
  );

  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
  await expect(page.locator(".invitation-opening-content")).toBeFocused();

  // Content state: rendered from the single server-side retrieval.
  await expect(
    page.getByRole("heading", { name: "Smoke Guest" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "5C Smoke Ceremony" }),
  ).toBeVisible();
  await expect(page.getByText("5C Smoke Venue")).toBeVisible();
  await expect(page.getByText("1 Smoke Test Lane")).toBeVisible();
  expect(runFixtureCli<SmokeFixtureRead>("read").openCount).toBe(
    expectedOpenCount,
  );

  // Privacy: distinguish the identifiers the public contract allows from the
  // ones it forbids (docs/API-CONTRACT.md, "Public IDs"). `state.eventId` is
  // the public `events[].id` and is required in the payload because the browser
  // submits it as `eventSelections[].eventId`, so its presence is asserted
  // rather than rejected. The internal `Invitation.id` is not part of that
  // projection and stays forbidden, as does all hash/version material.
  const html = await page.content();
  const visibleText = await page.locator("body").innerText();

  for (const field of LEAKED_INTERNAL_FIELDS) {
    expect(html).not.toContain(field);
  }

  expect(html).toContain(state.eventId);
  expect(html).not.toContain(state.invitationId);
  expect(visibleText).not.toContain(state.publicCredential);
});

test("real backend: only guest page views record an open", async ({
  page,
  request,
}) => {
  const state = readSmokeState();
  const path = `/i/${state.publicCredential}`;
  const read = () => runFixtureCli<SmokeFixtureRead>("read");
  // Works from a fresh fixture (no opens yet) or after earlier tests opened it.
  const before = read();
  const forged = { "x-invitation-open": "1" };
  const whatsApp = "WhatsApp/2.23.20.0 A";

  // Each of these still gets a normal response, but none is a guest view, and
  // a visitor-supplied marker must not turn any of them into one.
  const nonViews = [
    request.head(path, { headers: forged }),
    request.get(path, { headers: { ...forged, "user-agent": whatsApp } }),
    request.get(path, {
      headers: { ...forged, "user-agent": "facebookexternalhit/1.1" },
    }),
    request.get(path, {
      headers: { ...forged, "user-agent": "TelegramBot (like TwitterBot)" },
    }),
    request.get(path, {
      headers: { ...forged, "sec-purpose": "prefetch;prerender" },
    }),
    request.get(`${path}/calendar/${state.eventId}`, { headers: forged }),
    // Next renders this as a full document; the proxy must still judge it.
    request.get(path, {
      headers: {
        ...forged,
        "next-router-prefetch": "1",
        "user-agent": whatsApp,
      },
    }),
  ];
  for (const response of await Promise.all(nonViews)) {
    expect(response.status()).toBe(200);
  }

  // A real Next router prefetch is answered with an RSC payload and never runs
  // the page body, so it cannot record even with a forged marker.
  const prefetch = await request.get(path, {
    headers: { ...forged, rsc: "1", "next-router-prefetch": "1" },
  });
  expect(prefetch.status()).toBe(200);
  expect(prefetch.headers()["content-type"]).toContain("text/x-component");

  expect(read()).toEqual(before);

  // First browser visit: one open. A first-ever open sets both timestamps in
  // the same statement; an existing history keeps its first open.
  await page.goto(path);
  await expect(
    page.getByRole("button", { name: "Buka undangan" }),
  ).toBeVisible();
  const first = read();
  expect(first.openCount).toBe(before.openCount + 1);
  expect(first.lastOpenedAt).not.toBeNull();
  expect(first.firstOpenedAt).toBe(before.firstOpenedAt ?? first.lastOpenedAt);
  expect(Date.parse(first.lastOpenedAt!)).toBeGreaterThan(
    Date.parse(before.lastOpenedAt ?? "1970-01-01T00:00:00Z"),
  );
  expect(first.updatedAt).toBe(before.updatedAt);

  // Repeat visit: the count and last open move, first open and the admin
  // edit-conflict token do not.
  await page.goto(path);
  await expect(
    page.getByRole("button", { name: "Buka undangan" }),
  ).toBeVisible();
  const second = read();
  expect(second.openCount).toBe(before.openCount + 2);
  expect(second.firstOpenedAt).toBe(first.firstOpenedAt);
  expect(Date.parse(second.lastOpenedAt!)).toBeGreaterThan(
    Date.parse(first.lastOpenedAt!),
  );
  expect(second.updatedAt).toBe(before.updatedAt);
});

// ---------------------------------------------------------------------------
test("real backend: guests accept, reopen, edit and decline without digital attendance", async ({
  page,
}) => {
  const state = readSmokeState();
  resetRsvp();
  try {
    await page.setViewportSize({ width: 320, height: 720 });
    await openInvitation(page, state.publicCredential);
    const opened = runFixtureCli<SmokeFixtureRead>("read").openCount;
    await acceptInBrowser(page);
    await expect(page.getByText(ARRIVAL, { exact: true })).toBeVisible();
    // The RSVP server action re-renders the page; that is not a new open.
    expect(runFixtureCli<SmokeFixtureRead>("read").openCount).toBe(opened);
    await expect(
      page.locator(".guest-checkin-pass, .checkin-code"),
    ).toHaveCount(0);
    expect(await fetchCanonicalRsvp(state.publicCredential)).toMatchObject({
      checkinPass: null,
      rsvp: { status: "ACCEPTED" },
    });
    expect(passState().totalPassCount).toBe(0);

    await openInvitation(page, state.publicCredential);
    await expect(page.getByText(ARRIVAL, { exact: true })).toBeVisible();
    await editSaved(page);
    await page
      .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
      .check();
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Terima Kasih Sudah Memberi Kabar",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText(ARRIVAL, { exact: true })).toHaveCount(0);
    await openInvitation(page, state.publicCredential);
    await expect(
      page.getByRole("heading", {
        name: "Terima Kasih Sudah Memberi Kabar",
        exact: true,
      }),
    ).toBeVisible();
    expect(await fetchCanonicalRsvp(state.publicCredential)).toMatchObject({
      checkinPass: null,
      rsvp: { status: "DECLINED" },
    });
    expect(passState().totalPassCount).toBe(0);
  } finally {
    resetRsvp();
  }
});

function isServerActionRequest(request: {
  headers: () => Record<string, string>;
  method: () => string;
}): boolean {
  return (
    request.method() === "POST" &&
    Object.keys(request.headers()).some(
      (header) => header.toLowerCase() === "next-action",
    )
  );
}

test.describe("public wishes gallery", () => {
  test.beforeEach(() => {
    runFixtureCli("reset-messages");
  });

  test("editing uses the existing wish, and cancel or reload never publishes a draft", async ({
    page,
  }) => {
    const { publicCredential } = readSmokeState();
    const calls: string[] = [];
    const urls: string[] = [];
    page.on("request", (req) => urls.push(req.url()));
    page.on("console", (msg) => calls.push(msg.text()));
    await openInvitation(page, publicCredential);
    await page
      .getByRole("button", { name: "Tulis ucapan", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const message = dialog.getByRole("textbox", {
      name: "Ucapan Anda",
      exact: true,
    });
    await expect(
      dialog.getByRole("heading", { name: "Tulis ucapan", exact: true }),
    ).toBeFocused();
    const first = "Synthetic wish with <em>literal markup</em>";
    const author = "Smoke Guest Alias";
    await expect(
      dialog.getByRole("radio", { name: "Nama undangan", exact: true }),
    ).toBeChecked();
    await expect(
      dialog.getByText(/dapat dilihat oleh tamu lain/),
    ).toBeVisible();
    await message.fill(first);
    await dialog.getByRole("radio", { name: "Nama lain", exact: true }).check();
    const customName = dialog.getByRole("textbox", {
      name: "Nama yang akan ditampilkan",
    });
    await dialog
      .getByRole("button", { name: "Kirim ucapan", exact: true })
      .click();
    await expect(customName).toBeFocused();
    expect(runFixtureCli<SmokeMessageState>("message-state").messageCount).toBe(
      0,
    );
    await dialog
      .getByRole("textbox", { name: "Nama yang akan ditampilkan" })
      .fill(author);
    for (const width of [320, 375, 412, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(message).toBeVisible();
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    }
    await dialog
      .getByRole("button", { name: "Kirim ucapan", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const gallery = page.getByRole("region", {
      name: "Galeri ucapan",
      exact: true,
    });
    await expect(gallery.getByText(first, { exact: true })).toBeVisible();
    await expect(gallery.getByText(author, { exact: true })).toBeVisible();
    await expect(
      gallery.locator("em").filter({ hasText: "literal markup" }),
    ).toHaveCount(0);

    await openInvitation(page, publicCredential);
    const edit = page.getByRole("button", { name: "Ubah ucapan", exact: true });
    await edit.click();
    await expect(message).toHaveValue(first);
    await expect(
      dialog.getByRole("radio", { name: "Nama lain", exact: true }),
    ).toBeChecked();
    await message.fill("Unpublished draft");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(edit).toBeFocused();
    await openInvitation(page, publicCredential);
    await expect(gallery.getByText(first, { exact: true })).toBeVisible();
    await edit.click();
    await expect(message).toHaveValue(first);
    const updated = "Updated anonymous smoke wish";
    await message.fill(updated);
    await dialog
      .getByRole("radio", { name: "Tanpa nama", exact: true })
      .check();
    await dialog
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(gallery.getByText(updated, { exact: true })).toBeVisible();
    await expect(gallery.getByText(first, { exact: true })).toHaveCount(0);
    await expect(gallery.getByText(author, { exact: true })).toHaveCount(0);
    const persisted = runFixtureCli<SmokeMessageState>("message-state");
    expect(persisted.messageCount).toBe(1);
    expect(persisted.messages[0]?.authorNamePresent).toBe(false);
    const storage = await page.evaluate(() => [
      JSON.stringify(localStorage),
      JSON.stringify(sessionStorage),
      document.cookie,
    ]);
    for (const value of [first, author, updated, "Unpublished draft"]) {
      expect(
        [...storage, ...calls, ...urls].some(
          (item) =>
            item.includes(value) || item.includes(encodeURIComponent(value)),
        ),
      ).toBe(false);
    }
    expect(
      urls.every((url) => new URL(url).origin === new URL(page.url()).origin),
    ).toBe(true);
    const url = new URL(page.url());
    expect(sameSecret(url.pathname, `/i/${publicCredential}`)).toBe(true);
    expect(url.search).toBe("");
  });

  test("an unavailable invitation keeps the draft out of the gallery", async ({
    page,
  }) => {
    const { publicCredential } = readSmokeState();
    await openInvitation(page, publicCredential);
    await page
      .getByRole("button", { name: "Tulis ucapan", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const field = dialog.getByRole("textbox", {
      name: "Ucapan Anda",
      exact: true,
    });
    const draft = "Synthetic unsubmitted wish";
    await field.fill(draft);
    runFixtureCli("set-invitation-status", ["archived"]);
    try {
      await dialog
        .getByRole("button", { name: "Kirim ucapan", exact: true })
        .click();
      await expect(dialog.getByRole("status")).toContainText(
        "Ucapan belum tersimpan",
      );
      await expect(field).toHaveValue(draft);
      expect(
        runFixtureCli<SmokeMessageState>("message-state").messageCount,
      ).toBe(0);
    } finally {
      runFixtureCli("set-invitation-status", ["active"]);
    }
  });

  test("a response lost after commit is recovered from the saved wish", async ({
    page,
  }) => {
    const { publicCredential } = readSmokeState();
    await openInvitation(page, publicCredential);
    await page
      .getByRole("button", { name: "Tulis ucapan", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const content = "Synthetic recovered wish";
    await dialog
      .getByRole("textbox", { name: "Ucapan Anda", exact: true })
      .fill(content);
    let committed = 0;
    await page.route(
      "**/i/**",
      async (route) => {
        if (!isServerActionRequest(route.request())) return route.continue();
        await route.fetch({ maxRetries: 0 });
        committed++;
        await route.abort("failed");
      },
      { times: 1 },
    );
    await dialog
      .getByRole("button", { name: "Kirim ucapan", exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect.poll(() => committed).toBe(1);
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText("Ucapan Anda tersimpan.", { exact: true }),
    ).toBeVisible();
    await openInvitation(page, publicCredential);
    const gallery = page.getByRole("region", {
      name: "Galeri ucapan",
      exact: true,
    });
    await expect(gallery.getByText(content, { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ubah ucapan", exact: true }),
    ).toBeVisible();
    const rows = runFixtureCli<SmokeMessageState>("message-state");
    expect(rows.messageCount).toBe(1);
  });
});
