import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { MOCK_API_ORIGIN } from "./harness";
import { typographyFixtures } from "./typography-fixtures";
import {
  uuidPattern,
  type WishWrite,
  type WishesFixture,
} from "./wishes-fixture";

const path = `/i/${"A".repeat(43)}`;
const section = (page: Page) => page.locator(".guest-message-section");
const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const message = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "Ucapan Anda", exact: true });
const customName = (page: Page) =>
  dialog(page).getByRole("textbox", {
    name: "Nama yang akan ditampilkan",
    exact: true,
  });
const publicCard = (page: Page, text: string) =>
  section(page)
    .getByRole("region", { name: "Galeri ucapan" })
    .getByText(text, { exact: true });
const pageErrors = new WeakMap<Page, string[]>();

async function configure(request: APIRequestContext, data: WishesFixture) {
  expect(
    (
      await request.post(MOCK_API_ORIGIN + "/__wishes-fixture", { data })
    ).status(),
  ).toBe(200);
}
async function state(
  request: APIRequestContext,
): Promise<{ commits: number; requests: WishWrite[] }> {
  const response = await request.get(MOCK_API_ORIGIN + "/__wishes-state");
  expect(response.status()).toBe(200);
  return response.json();
}
async function open(page: Page, url = path) {
  await page.goto(url);
  await button(page, "Buka undangan").click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
}
async function compose(page: Page, edit = false) {
  await button(page, edit ? "Ubah ucapan" : "Tulis ucapan").click();
  await expect(dialog(page)).toBeVisible();
}
async function submit(page: Page, edit = false) {
  await dialog(page)
    .getByRole("button", {
      name: edit ? "Simpan perubahan" : "Kirim ucapan",
      exact: true,
    })
    .click();
}
async function capture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const modal = await dialog(page).isVisible();
  const target = modal ? dialog(page) : section(page).locator(".wish-panel");
  await target.evaluate((element) =>
    element.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const rect = await target.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(-1);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width + 1,
  );
  const size = await target.evaluate((el) => ({
    width: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(size.scrollWidth).toBeLessThanOrEqual(size.width + 1);
  await page.screenshot({
    path: info.outputPath(name + ".png"),
    animations: "disabled",
    style: "nextjs-portal {visibility:hidden}",
  });
}
test.beforeEach(async ({ page, request }) => {
  expect((await request.post(MOCK_API_ORIGIN + "/__reset")).status()).toBe(204);
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
  expect(new URL(page.url()).pathname).toBe(path);
  expect(new URL(page.url()).search).toBe("");
  expect(
    await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      storage: [...Object.keys(localStorage), ...Object.keys(sessionStorage)],
      cookies: document.cookie,
    })),
  ).toEqual({ overflow: false, storage: [], cookies: "" });
});

for (const width of [320, 375, 412, 768, 1280]) {
  test(`compose, cancel, publish and edit at ${width}px`, async ({
    page,
    request,
  }, info) => {
    await page.setViewportSize({ width, height: 850 });
    await configure(request, {
      cards: [
        {
          message:
            "Selamat menempuh hidup baru. Semoga rumah kalian selalu penuh tawa dan kasih.",
          authorName: "Keluarga Anggrek",
        },
        {
          message: "Doa terbaik untuk perjalanan kalian berdua.",
          authorName: null,
        },
        {
          message: "Semoga setiap langkah membawa kebahagiaan baru.",
          authorName: "Sahabat Melati",
        },
      ],
    });
    await open(page);
    await expect(publicCard(page, "Keluarga Anggrek")).toBeVisible();
    await compose(page);
    const recipient = dialog(page).getByRole("radio", {
      name: "Nama undangan",
      exact: true,
    });
    await expect(recipient).toBeChecked();
    await expect(
      dialog(page).getByText("Test Guest", { exact: true }),
    ).toBeVisible();
    await expect(customName(page)).toHaveCount(0);
    await expect(dialog(page)).toContainText(
      "Ucapan dan nama yang Anda pilih dapat dilihat oleh tamu lain di galeri undangan.",
    );
    await dialog(page)
      .getByRole("radio", { name: "Nama lain", exact: true })
      .check();
    await expect(customName(page)).toBeVisible();
    await expect(dialog(page)).toContainText(
      "Nama ini akan terlihat oleh tamu lain.",
    );
    await customName(page).fill("Keluarga Melati");
    const greeting = "Selamat berbahagia!\nSemoga selalu penuh sukacita.";
    await message(page).fill(greeting);
    await expect(message(page)).toBeFocused();
    await expect(message(page)).toHaveCSS("outline-style", "none");
    await expect(message(page)).toHaveCSS("box-shadow", /inset/);
    await capture(page, info, `compose-${width}`);
    await submit(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(publicCard(page, greeting)).toBeVisible();
    await expect(publicCard(page, "Keluarga Melati")).toBeVisible();
    const first = await state(request);
    expect(first).toEqual({
      commits: 1,
      requests: [
        {
          message: greeting,
          authorName: "Keluarga Melati",
          nameMode: "CUSTOM",
          expectedRevision: 0,
          submissionId: expect.stringMatching(uuidPattern),
        },
      ],
    });
    await capture(page, info, `gallery-${width}`);
    if (width === 1280) {
      const gallery = section(page).getByRole("region", {
        name: "Galeri ucapan",
      });
      const next = gallery.getByRole("button", { name: "Ucapan berikutnya" });
      const counter = gallery.locator('[aria-live="polite"]');
      await expect(counter).toHaveText("1 / 4");
      await next.click();
      await expect(counter).toHaveText("2 / 4");
      await next.click();
      await expect(next).toBeDisabled();
      await expect(counter).toHaveText("3 / 4");
      await expect(publicCard(page, "Sahabat Melati")).toBeInViewport({
        ratio: 0.95,
      });
    }
    await compose(page, true);
    await expect(message(page)).toHaveValue(greeting);
    await expect(customName(page)).toHaveValue("Keluarga Melati");
    await message(page).fill("Draf pribadi");
    await dialog(page)
      .getByRole("button", { name: "Batal", exact: true })
      .click();
    await expect(button(page, "Ubah ucapan")).toBeFocused();
    await expect(section(page)).not.toContainText("Draf pribadi");
    expect(await state(request)).toEqual(first);
    await page.reload();
    await button(page, "Buka undangan").click();
    await compose(page, true);
    await expect(message(page)).toHaveValue(greeting);
    await dialog(page)
      .getByRole("radio", { name: "Tanpa nama", exact: true })
      .check();
    await expect(customName(page)).toHaveCount(0);
    await expect(dialog(page)).toContainText(
      "Pengelola undangan tetap dapat mengetahui asal ucapan.",
    );
    await message(page).fill("Salam hangat untuk kalian");
    await submit(page, true);
    await expect(publicCard(page, "Salam hangat untuk kalian")).toBeVisible();
    await expect(publicCard(page, greeting)).toHaveCount(0);
    const after = await state(request);
    expect(after.commits).toBe(2);
    expect(after.requests[1]).toEqual({
      message: "Salam hangat untuk kalian",
      nameMode: "ANONYMOUS",
      expectedRevision: 1,
      submissionId: expect.stringMatching(uuidPattern),
    });
    expect(after.requests[1]!.submissionId).not.toBe(
      first.requests[0]!.submissionId,
    );
    await expect(publicCard(page, "Keluarga Melati")).toHaveCount(0);
  });
}

test("Unicode limits and blank custom signatures block writes; normalization preserves the exact limits", async ({
  page,
  request,
}) => {
  await open(page);
  await compose(page);
  for (const text of ["", "   ", "\n\n", "x".repeat(1001), "💐".repeat(1001)]) {
    await message(page).fill(text);
    await submit(page);
    await expect(message(page)).toBeFocused();
    await expect(message(page)).toHaveAttribute("aria-invalid", "true");
    expect((await state(request)).requests).toHaveLength(0);
  }
  await message(page).fill("  " + "💐".repeat(1000) + "  ");
  await dialog(page)
    .getByRole("radio", { name: "Nama lain", exact: true })
    .check();
  for (const author of ["   ", "x".repeat(101), "💐".repeat(101)]) {
    await customName(page).fill(author);
    await submit(page);
    await expect(customName(page)).toBeFocused();
    await expect(customName(page)).toHaveAttribute("aria-invalid", "true");
    expect((await state(request)).requests).toHaveLength(0);
  }
  await customName(page).fill(" " + "🌸".repeat(100) + " ");
  await submit(page);
  await expect(button(page, "Ubah ucapan")).toBeVisible();
  const after = await state(request);
  expect(after.commits).toBe(1);
  expect(after.requests[0]).toMatchObject({
    message: "💐".repeat(1000),
    authorName: "🌸".repeat(100),
    nameMode: "CUSTOM",
  });
});

test("double submit keeps one mutation and a second invitation sees only the published card", async ({
  page,
  request,
  context,
}) => {
  await open(page);
  await compose(page);
  const text = "Untuk kalian berdua, <em>selamat</em>!";
  await message(page).fill(text);
  const started = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>();
  await page.route(path, async (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().headers()["next-action"]
    ) {
      started.resolve();
      await release.promise;
    }
    await route.continue();
  });
  try {
    await submit(page);
    await started.promise;
    await expect(message(page)).toBeDisabled();
    await dialog(page)
      .locator("form")
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
  } finally {
    release.resolve();
  }
  await expect(publicCard(page, text)).toBeVisible();
  expect(await state(request)).toEqual({
    commits: 1,
    requests: [
      {
        message: text,
        nameMode: "INVITATION",
        expectedRevision: 0,
        submissionId: expect.stringMatching(uuidPattern),
      },
    ],
  });
  const other = await context.newPage();
  const organization = typographyFixtures.find(
    (fixture) => fixture.greetingName === null,
  )!;
  await open(other, `/i/${organization.credential}`);
  await expect(publicCard(other, text)).toBeVisible();
  await expect(section(other).locator("em")).toHaveCount(0);
  await expect(publicCard(other, "Test Guest")).toBeVisible();
  await expect(button(other, "Tulis ucapan")).toBeVisible();
  await expect(button(other, "Ubah ucapan")).toHaveCount(0);
  await compose(other);
  await expect(
    dialog(other).getByText(organization.name, { exact: true }),
  ).toBeVisible();
  await expect(message(other)).toHaveValue("");
  await message(other).fill("Salam dari kantor");
  await submit(other);
  await expect(publicCard(other, organization.name)).toBeVisible();
  await expect(publicCard(other, text)).toHaveCount(1);
  expect((await state(request)).commits).toBe(2);
  await other.close();
});

test("a second tab cannot overwrite the first tab's revision", async ({
  page,
  context,
  request,
}) => {
  await configure(request, {
    own: {
      message: "Ucapan semula",
      nameMode: "INVITATION",
      authorName: "Test Guest",
      revision: 1,
      published: true,
    },
  });
  await open(page);
  const other = await context.newPage();
  await open(other);
  await compose(other, true);
  await compose(page, true);
  await message(page).fill("Versi terbaru");
  await submit(page, true);
  await expect(publicCard(page, "Versi terbaru")).toBeVisible();
  await message(other).fill("Draf tab kedua");
  await submit(other, true);
  await expect(dialog(other).getByRole("status")).toContainText(
    "Ucapan telah berubah",
  );
  await expect(
    dialog(other).getByText("Versi terbaru", { exact: true }),
  ).toBeVisible();
  await expect(message(other)).toHaveValue("Draf tab kedua");
  const after = await state(request);
  expect(after.requests.map((r) => r.expectedRevision)).toEqual([1, 1]);
  expect(after.commits).toBe(1);
  await button(other, "Gunakan draf saya").click();
  await expect(message(other)).toHaveValue("Draf tab kedua");
  expect((await state(request)).commits).toBe(1);
  await submit(other, true);
  await expect(publicCard(other, "Draf tab kedua")).toBeVisible();
  const final = await state(request);
  expect(final.commits).toBe(2);
  expect(final.requests.map((r) => r.expectedRevision)).toEqual([1, 1, 2]);
  expect(final.requests[2]!.submissionId).not.toBe(
    final.requests[1]!.submissionId,
  );
  await other.close();
});

for (const mode of ["loseResponse", "malformed"] as const) {
  test(`${mode} after commit recovers the canonical wish without publishing twice`, async ({
    page,
    request,
  }) => {
    await open(page);
    await compose(page);
    await configure(request, {
      [mode]: true,
      failure: { method: "GET", status: 503, code: "UNAVAILABLE" },
    });
    await message(page).fill("Doa kami menyertai kalian");
    await submit(page);
    await expect(dialog(page).getByRole("status")).toContainText(
      "Status ucapan belum dapat diperiksa",
    );
    await expect(message(page)).toHaveValue("Doa kami menyertai kalian");
    await expect(message(page)).toBeDisabled();
    const before = await state(request);
    expect(before.commits).toBe(1);
    expect(before.requests).toHaveLength(1);
    await configure(request, {});
    await button(page, "Periksa ucapan").click();
    await expect(publicCard(page, "Doa kami menyertai kalian")).toBeVisible();
    expect(await state(request)).toEqual(before);
  });
}

test("uncommitted uncertain request can be explicitly replayed with the identical submission ID", async ({
  page,
  request,
}) => {
  await open(page);
  await compose(page);
  await configure(request, {
    failure: { method: "PUT", status: 503, code: "UNAVAILABLE" },
  });
  await message(page).fill("Kirim doa yang sama");
  await submit(page);
  await expect(dialog(page).getByRole("status")).toContainText(
    "Perubahan Anda belum terlihat",
  );
  await expect(message(page)).toBeDisabled();
  const before = await state(request);
  expect(before.commits).toBe(0);
  expect(before.requests).toHaveLength(1);
  await configure(request, {});
  await button(page, "Kirim ulang ucapan").click();
  await expect(publicCard(page, "Kirim doa yang sama")).toBeVisible();
  const final = await state(request);
  expect(final.commits).toBe(1);
  expect(final.requests).toEqual([before.requests[0], before.requests[0]]);
});

test("a throttled wish says it was not sent and can be sent again later", async ({
  page,
  request,
}) => {
  await open(page);
  await compose(page);
  await configure(request, {
    failure: { method: "PUT", status: 429, code: "TOO_MANY_REQUESTS" },
  });
  await message(page).fill("Doa yang tertahan");
  await submit(page);
  const status = dialog(page).getByRole("status");
  await expect(status).toContainText("Ucapan belum terkirim");
  await expect(status).toContainText("beberapa menit lagi");
  await expect(message(page)).toHaveValue("Doa yang tertahan");
  await expect(message(page)).toBeEnabled();
  expect((await state(request)).commits).toBe(0);

  await configure(request, {});
  await submit(page);
  await expect(publicCard(page, "Doa yang tertahan")).toBeVisible();
  expect((await state(request)).commits).toBe(1);
});

test("failed initial read keeps RSVP available and avoids a blind create", async ({
  page,
  request,
}) => {
  await configure(request, {
    failure: { method: "GET", status: 503, code: "UNAVAILABLE" },
  });
  await open(page);
  await expect(button(page, "Muat ulang ucapan")).toBeVisible();
  await expect(button(page, "Tulis ucapan")).toHaveCount(0);
  await expect(section(page)).not.toContainText("Belum ada ucapan");
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toBeAttached();
  await configure(request, {});
  await button(page, "Muat ulang ucapan").click();
  await expect(button(page, "Tulis ucapan")).toBeVisible();
  await expect(section(page)).toContainText("Belum ada ucapan");
  expect((await state(request)).requests).toHaveLength(0);
});

test("legacy content stays private until the owner explicitly chooses to publish", async ({
  page,
  context,
  request,
}) => {
  await configure(request, {
    own: {
      message: "Salam lama yang pribadi",
      authorName: "Tanda tangan lama",
      nameMode: null,
      revision: 1,
      published: false,
    },
  });
  await open(page);
  await expect(section(page)).not.toContainText("Salam lama yang pribadi");
  const viewer = await context.newPage();
  await open(viewer, `/i/${"D".repeat(43)}`);
  await expect(section(viewer)).not.toContainText("Salam lama yang pribadi");
  await compose(page, true);
  await expect(message(page)).toHaveValue("Salam lama yang pribadi");
  await page.keyboard.press("Escape");
  await expect(button(page, "Ubah ucapan")).toBeFocused();
  expect((await state(request)).requests).toHaveLength(0);
  await compose(page, true);
  await dialog(page)
    .getByRole("radio", { name: "Tanpa nama", exact: true })
    .check();
  const consent = dialog(page).getByRole("checkbox", { name: /saya setuju/i });
  await expect(consent).not.toBeChecked();
  await expect(button(page, "Simpan perubahan")).toBeDisabled();
  await consent.check();
  await submit(page, true);
  await expect(publicCard(page, "Salam lama yang pribadi")).toBeVisible();
  await open(viewer, `/i/${"D".repeat(43)}`);
  await expect(publicCard(viewer, "Salam lama yang pribadi")).toBeVisible();
  await expect(section(viewer)).not.toContainText("Tanda tangan lama");
  expect((await state(request)).requests[0]).toMatchObject({
    nameMode: "ANONYMOUS",
    expectedRevision: 1,
  });
  await viewer.close();
});

test("multiple legacy messages cannot be silently selected or published", async ({
  page,
  request,
}) => {
  await configure(request, { multipleLegacy: true });
  await open(page);
  await expect(button(page, "Tulis ucapan")).toHaveCount(0);
  await expect(button(page, "Ubah ucapan")).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect(section(page)).toContainText(/lebih dari satu|beberapa/i);
  expect(await state(request)).toEqual({ commits: 0, requests: [] });
});

const accepted = {
  status: "ACCEPTED",
  version: 7,
  dietaryNotes: "No seafood",
  attendeeQuantityTotal: 1,
  attendees: [
    { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
  ],
  eventSelections: [
    { eventId: "event-test-1", attending: true, expectedAttendeeCount: 1 },
  ],
};

for (const mode of ["accepted", "declined", "deadline"]) {
  test(`message submission is independent of ${mode} RSVP state`, async ({
    page,
    request,
  }) => {
    await request.post(`${MOCK_API_ORIGIN}/__rsvp-fixture`, {
      data: {
        rsvp:
          mode === "declined"
            ? {
                ...accepted,
                status: "DECLINED",
                attendees: [],
                eventSelections: [],
                attendeeQuantityTotal: 0,
                dietaryNotes: null,
              }
            : accepted,
        ...(mode === "deadline"
          ? {
              deadline: "2020-01-01T00:00:00Z",
              editBlockedReason: "DEADLINE_PASSED",
              failure: {
                status: 422,
                code: "RSVP_DEADLINE_PASSED",
                method: "PUT",
              },
            }
          : {}),
      },
    });
    await open(page);
    const rsvp = page.locator(".public-rsvp-form");
    const arrival = rsvp.getByText(
      "Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di lokasi acara.",
      { exact: true },
    );
    await expect(rsvp.locator(".guest-checkin-pass")).toHaveCount(0);
    const draft = rsvp.getByRole("textbox");
    if (mode === "accepted") {
      await expect(arrival).toBeVisible();
      await rsvp
        .getByRole("button", { name: "Ubah konfirmasi", exact: true })
        .click();
      await draft.fill("Unsaved RSVP draft");
      await expect(arrival).toHaveCount(0);
    }
    if (mode === "deadline") {
      await expect(
        rsvp
          .getByRole("status")
          .filter({ hasText: "Waktu untuk mengubah RSVP sudah berakhir" }),
      ).toBeVisible();
      await expect(
        rsvp.getByRole("button", { name: "Ubah konfirmasi", exact: true }),
      ).toHaveCount(0);
    }
    const before = await rsvp.innerHTML();
    const apiBefore = await (
      await request.get(`${MOCK_API_ORIGIN}/__rsvp-state`)
    ).json();
    await compose(page);
    await message(page).fill("Always wishing you joy");
    await submit(page);
    await expect(publicCard(page, "Always wishing you joy")).toBeVisible();
    expect(await state(request)).toEqual({
      commits: 1,
      requests: [
        {
          nameMode: "INVITATION",
          expectedRevision: 0,
          message: "Always wishing you joy",
          submissionId: expect.stringMatching(uuidPattern),
        },
      ],
    });
    expect((await rsvp.innerHTML()) === before).toBe(true);
    expect(
      await (await request.get(`${MOCK_API_ORIGIN}/__rsvp-state`)).json(),
    ).toEqual(apiBefore);
    if (mode === "accepted") {
      await expect(draft).toHaveValue("Unsaved RSVP draft");
      await expect(arrival).toHaveCount(0);
      await rsvp.getByRole("button", { name: "Batal", exact: true }).click();
      await expect(arrival).toBeVisible();
    } else if (mode === "declined") {
      await expect(arrival).toHaveCount(0);
    } else {
      await expect(arrival).toBeVisible();
    }
  });
}

test("gallery arrows, keyboard, horizontal touch and long wishes at phone width", async ({
  page,
  request,
  context,
}, info) => {
  await page.setViewportSize({ width: 375, height: 780 });
  const long = "Semoga bahagia selalu. ".repeat(32).trim();
  await configure(request, {
    cards: [
      { message: "Salam pertama", authorName: "Ayu" },
      { message: "Salam kedua", authorName: null },
      { message: long, authorName: "Dewi" },
    ],
  });
  await open(page);
  const gallery = section(page).getByRole("region", { name: "Galeri ucapan" });
  const previous = button(page, "Ucapan sebelumnya"),
    next = button(page, "Ucapan berikutnya");
  const counter = gallery.locator('[aria-live="polite"]');
  await expect(counter).toHaveText("1 / 3");
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  const track = gallery.getByRole("list", { name: "Ucapan tamu" });
  await track.focus();
  await page.keyboard.press("ArrowRight");
  await expect(publicCard(page, "Salam kedua")).toBeInViewport({ ratio: 0.9 });
  await expect(previous).toBeEnabled();
  await expect(counter).toHaveText("2 / 3");
  await next.click();
  await expect(next).toBeDisabled();
  await expect(counter).toHaveText("3 / 3");
  const expand = section(page).getByRole("button", { name: /selengkapnya/i });
  await expand.click();
  await expect(publicCard(page, long)).toBeVisible();
  await capture(page, info, "gallery-expanded-375");
  const collapse = button(page, "Tampilkan lebih sedikit");
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.click();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await previous.click();
  await track.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(previous).toBeDisabled();
  await expect(counter).toHaveText("1 / 3");
  const first = track.getByRole("listitem").first();
  await first.evaluate((el) =>
    el.scrollIntoView({
      block: "center",
      inline: "start",
      behavior: "instant",
    }),
  );
  await expect(first).toBeInViewport({ ratio: 0.95 });
  const rect = await first.boundingBox();
  expect(rect).not.toBeNull();
  const y = rect!.y + rect!.height / 2;
  const start = rect!.x + rect!.width * 0.9,
    end = rect!.x + rect!.width * 0.1;
  const touch = await context.newCDPSession(page);
  try {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: start, y }],
    });
    for (let i = 1; i <= 6; i++) {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start + ((end - start) * i) / 6, y }],
      });
    }
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } finally {
    await touch.detach();
  }
  await expect(previous).toBeEnabled();
  await expect(counter).toHaveText(/[23] \/ 3/);
  expect((await state(request)).requests).toHaveLength(0);
});

for (const status of [400, 404]) {
  test(`known ${status} write failure preserves the draft and never publishes a card`, async ({
    page,
    request,
  }) => {
    await configure(request, {
      failure: {
        method: "PUT",
        status,
        code: status === 400 ? "VALIDATION_ERROR" : "INVITATION_NOT_AVAILABLE",
      },
    });
    await open(page);
    await compose(page);
    await message(page).fill("Draf untuk diperiksa");
    await submit(page);
    await expect(dialog(page).getByRole("status")).toContainText(
      status === 400 ? "Periksa isi ucapan dan nama" : "Ucapan belum tersimpan",
    );
    await expect(message(page)).toHaveValue("Draf untuk diperiksa");
    expect((await state(request)).commits).toBe(0);
    expect((await state(request)).requests).toHaveLength(1);
  });
}

test("editing a moderated wish preserves the owner's text and the public gallery exclusion", async ({
  page,
  request,
  context,
}) => {
  await configure(request, {
    own: {
      message: "Salam pribadi",
      authorName: null,
      nameMode: "ANONYMOUS",
      revision: 3,
      published: false,
    },
  });
  await open(page);
  await expect(section(page)).not.toContainText("Salam pribadi");
  await compose(page, true);
  await expect(message(page)).toHaveValue("Salam pribadi");
  await message(page).fill("Salam yang diperbarui");
  await submit(page, true);
  await expect(dialog(page)).toHaveCount(0);
  await expect(section(page)).not.toContainText("Salam yang diperbarui");
  await compose(page, true);
  await expect(message(page)).toHaveValue("Salam yang diperbarui");
  const other = await context.newPage();
  await open(other, `/i/${"D".repeat(43)}`);
  await expect(section(other)).not.toContainText("Salam yang diperbarui");
  expect((await state(request)).requests[0]).toMatchObject({
    expectedRevision: 3,
    nameMode: "ANONYMOUS",
  });
  await other.close();
});

test("keyboard opens the named modal, closing a new draft restores focus and leaves nothing to reload", async ({
  page,
  request,
}) => {
  await open(page);
  const trigger = button(page, "Tulis ucapan");
  await trigger.focus();
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog", { name: "Tulis ucapan", exact: true });
  await expect(modal).toBeVisible();
  await expect(
    modal.getByRole("heading", { name: "Tulis ucapan" }),
  ).toBeFocused();
  await modal
    .getByRole("textbox", { name: "Ucapan Anda" })
    .fill("Belum untuk dibagikan");
  await modal.getByRole("button", { name: "Tutup", exact: true }).click();
  await expect(trigger).toBeFocused();
  await open(page);
  await compose(page);
  await expect(message(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(await state(request)).toEqual({ commits: 0, requests: [] });
});

test("cancelling an unchecked wish moves focus to the reload action", async ({
  page,
  request,
}) => {
  await open(page);
  await compose(page);
  await message(page).fill("Doa yang belum terperiksa");
  await configure(request, {
    loseResponse: true,
    failure: { method: "GET", status: 503, code: "UNAVAILABLE" },
  });
  await submit(page);
  await expect(button(page, "Periksa ucapan")).toBeVisible();
  await button(page, "Batal").click();
  await expect(button(page, "Muat ulang ucapan")).toBeFocused();
});

test("the saved-wish status region stays mounted so its message is announced", async ({
  page,
}) => {
  await open(page);
  await compose(page);
  // Live regions inserted together with their text are often not announced.
  const region = section(page).locator(".wish-panel > .wish-status");
  await expect(region).toHaveCount(1);
  await expect(region).toBeEmpty();
  await message(page).fill("Selamat menempuh hidup baru");
  await submit(page);
  await expect(region).toHaveText("Ucapan Anda tersimpan.");
});

test("two tabs submitting the same wish converge on one public card", async ({
  page,
  context,
  request,
}) => {
  const other = await context.newPage();
  await Promise.all([open(page), open(other)]);
  await Promise.all([compose(page), compose(other)]);
  const text = "Satu ucapan untuk kalian.";
  await Promise.all([message(page).fill(text), message(other).fill(text)]);
  await submit(page);
  await expect(dialog(page)).toHaveCount(0);
  await submit(other);
  await expect(
    dialog(other).getByText("Versi tersimpan", { exact: true }),
  ).toBeVisible();
  await expect(message(other)).toHaveValue(text);
  await expect(button(other, "Gunakan draf saya")).toBeVisible();
  await button(other, "Batal").click();
  for (const tab of [page, other]) {
    await expect(dialog(tab)).toHaveCount(0);
    await expect(publicCard(tab, text)).toHaveCount(1);
    await expect(button(tab, "Ubah ucapan")).toBeVisible();
  }
  const result = await state(request);
  expect(result.commits).toBe(1);
  expect(result.requests.map((r) => r.expectedRevision)).toEqual([0, 0]);
  expect(new Set(result.requests.map((r) => r.submissionId)).size).toBe(2);
  await other.close();
});

test("checking a lost response after another tab edits keeps the newer revision", async ({
  page,
  request,
  context,
}) => {
  const text = "Doa dari tab pertama";
  await open(page);
  await compose(page);
  await message(page).fill(text);
  await configure(request, {
    loseResponse: true,
    failure: { method: "GET", status: 503, code: "UNAVAILABLE" },
  });
  await submit(page);
  await expect(button(page, "Periksa ucapan")).toBeVisible();
  expect((await state(request)).commits).toBe(1);
  await configure(request, {});
  const other = await context.newPage();
  await open(other);
  await compose(other, true);
  await expect(message(other)).toHaveValue(text);
  const updated = "Doa terbaru dari tab kedua";
  await message(other).fill(updated);
  await submit(other, true);
  await expect(publicCard(other, updated)).toBeVisible();
  const before = await state(request);
  expect(before.commits).toBe(2);
  await button(page, "Periksa ucapan").click();
  await expect(dialog(page).getByText(updated, { exact: true })).toBeVisible();
  await expect(message(page)).toHaveValue(text);
  await expect(button(page, "Gunakan draf saya")).toBeVisible();
  await button(page, "Batal").click();
  await expect(publicCard(page, updated)).toBeVisible();
  await expect(publicCard(page, text)).toHaveCount(0);
  expect(await state(request)).toEqual(before);
  await other.close();
});

test("a successful replay returning another tab's newer revision requires an explicit choice", async ({
  page,
  request,
  context,
}) => {
  await open(page);
  await compose(page);
  await configure(request, {
    failure: { method: "PUT", status: 503, code: "UNAVAILABLE" },
  });
  const draft = "Salam dari kami berdua";
  await message(page).fill(draft);
  await submit(page);
  const retry = button(page, "Kirim ulang ucapan");
  await expect(retry).toBeVisible();
  const pending = await state(request);
  expect(pending.commits).toBe(0);
  expect(pending.requests).toHaveLength(1);
  await configure(request, {});
  // Deliver the original request after recovery has read revision zero.
  const original = pending.requests[0]!;
  const late = await request.put(
    MOCK_API_ORIGIN + "/api/public/invitations/" + "A".repeat(43) + "/wishes",
    { data: original },
  );
  expect(late.status()).toBe(200);
  expect((await late.json()).own.revision).toBe(1);
  const other = await context.newPage();
  await open(other);
  await compose(other, true);
  const newer = "Salam terbaru untuk kalian";
  await message(other).fill(newer);
  await submit(other, true);
  await expect(publicCard(other, newer)).toBeVisible();
  await retry.click();
  await expect(dialog(page).getByText(newer, { exact: true })).toBeVisible();
  await expect(message(page)).toHaveValue(draft);
  await expect(button(page, "Gunakan draf saya")).toBeVisible();
  await button(page, "Batal").click();
  await expect(publicCard(page, newer)).toHaveCount(1);
  await expect(publicCard(page, draft)).toHaveCount(0);
  const result = await state(request);
  expect(result.commits).toBe(2);
  expect(result.requests).toEqual([
    original,
    original,
    expect.objectContaining({ message: newer, expectedRevision: 1 }),
    original,
  ]);
  await other.close();
});
