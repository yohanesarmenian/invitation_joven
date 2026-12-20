import { resolve } from "node:path";
import { MOCK_API_ORIGIN } from "./harness";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { SubmitPublicRsvpRequest } from "../../../packages/api-client/src/index";

const MOCK = MOCK_API_ORIGIN;
// Music-enabled invitation: these layouts reserve room for the music toggle.
const CREDENTIAL = "M".repeat(43);
const PATH = `/i/${CREDENTIAL}`;
const accepted = {
  status: "ACCEPTED",
  version: 7,
  partyMode: "PLUS_ONE",
  dietaryNotes: "No seafood",
  attendeeQuantityTotal: 2,
  attendees: [
    { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
    { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
  ],
  eventSelections: [
    { eventId: "event-test-1", attending: true, expectedAttendeeCount: 2 },
    { eventId: "event-test-2", attending: false, expectedAttendeeCount: 0 },
  ],
};

async function configure(request: APIRequestContext, data: unknown) {
  expect((await request.post(`${MOCK}/__rsvp-fixture`, { data })).ok()).toBe(
    true,
  );
}

async function submissions(
  request: APIRequestContext,
): Promise<SubmitPublicRsvpRequest[]> {
  const response = await request.get(`${MOCK}/__rsvp-state`);
  return (await response.json()).requests;
}

async function open(page: Page) {
  await page.goto(PATH);
  await page.getByRole("button", { name: "Buka undangan" }).click();
  await page.getByRole("button", { name: "Lanjut tanpa musik" }).click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
}

function rsvpShortcut(page: Page, name: string) {
  return page.locator(".invitation-sticky-rsvp-link").filter({ hasText: name });
}

async function editSaved(page: Page) {
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Ubah konfirmasi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeVisible();
  await expectNoCheckin(page);
}

async function accept(page: Page) {
  await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await page
    .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
    .check();
}

const SCREENS = "../../test-results/rsvp-pasangan-anak-screens";
async function partyShot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("group", { name: "Jumlah tamu" }).screenshot({
    path: resolve(process.cwd(), `${SCREENS}/${name}.png`),
    animations: "disabled",
  });
}

const firstPass = "fixture-pass-1-".padEnd(43, "x");
const secondPass = "fixture-pass-2-".padEnd(43, "x");

const arrival =
  "Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di lokasi acara.";

async function expectNoCheckin(page: Page) {
  await expect(page.locator(".guest-checkin-pass, .checkin-code")).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Lihat QR Check-in" }),
  ).toHaveCount(0);
}

const browserErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ request, page }) => {
  const errors: string[] = [];
  browserErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  expect((await request.post(`${MOCK}/__reset`)).status()).toBe(204);
});

test.afterEach(async ({ page }) => {
  expect(browserErrors.get(page)).toEqual([]);
  expect(page.url().includes("fixture-pass-")).toBe(false);
  expect(
    await page.evaluate(() =>
      [
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
        document.cookie,
      ].some((value) => value.includes("fixture-pass-")),
    ),
  ).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

async function noticeScreenshot(page: Page, info: TestInfo, name: string) {
  const notice = page.locator(".rsvp-notice, .rsvp-confirmation");
  await expect(notice).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  const layout = await notice.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      clipped:
        box.left < 0 ||
        box.right > innerWidth ||
        element.scrollWidth > element.clientWidth + 1,
      smallActions: [...element.querySelectorAll("button")].some(
        (button) => button.getBoundingClientRect().height < 44,
      ),
      overlaps: [
        ...document.querySelectorAll(
          ".rsvp-information-section .invitation-decoration",
        ),
      ].some((art) => {
        const rect = art.getBoundingClientRect();
        return (
          rect.left < box.right &&
          rect.right > box.left &&
          rect.top < box.bottom &&
          rect.bottom > box.top
        );
      }),
    };
  });
  expect(layout).toEqual({
    clipped: false,
    smallActions: false,
    overlaps: false,
  });
  await notice.screenshot({
    path: info.outputPath(`${name}.png`),
    animations: "disabled",
  });
}

test.describe("mobile family choices", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("tap leaves the label clear and keyboard focus stays visible on its checkbox", async ({
    page,
    request,
  }) => {
    await configure(request, {
      rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
    });
    await open(page);
    await accept(page);
    await expect(page.getByText("Anda boleh mengajak hingga")).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: "Jumlah tamu" }).getByRole("radio"),
    ).toHaveCount(0);
    const count = page.getByRole("spinbutton", { name: "Anak yang ikut" });
    const summary = page.getByRole("region", {
      name: "Acara pilihan Anda",
    });
    await expect(count).toHaveValue("2");
    await expect(summary).not.toContainText("2 anak");
    await count.fill("1");
    await expect(summary.getByRole("listitem")).toHaveText([
      "Holy Matrimony Test",
    ]);
    await count.fill("2");
    const companion = page.getByRole("checkbox", {
      name: "Pasangan ikut hadir",
    });
    const label = page.locator("label").filter({ has: companion });
    await expect(companion).not.toBeChecked();
    await label.tap();
    await expect(companion).toBeChecked();
    await label.tap();
    await expect(companion).not.toBeChecked();
    await label.tap();
    await expect(companion).toBeChecked();
    await expect(summary).not.toContainText(
      /Test Guest|pendamping|pasangan|anak|orang/i,
    );
    await summary.screenshot({
      path: test.info().outputPath("rencana-kehadiran-390.png"),
    });
    await count.fill("0");
    await expect(summary).not.toContainText("2 anak");
    await expect(label).toHaveCSS("outline-style", "none");
    await page
      .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
      .focus();
    // The session radio group exits directly to the optional partner checkbox.
    await page.keyboard.press("Tab");
    await expect(companion).toBeFocused();
    await expect(companion).toHaveCSS("outline-style", "solid");
    await expect(label).toHaveCSS("outline-style", "none");
  });
});

for (const width of [320, 375, 412, 768, 1280]) {
  test(`RSVP create, edit and decline at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.setFixedTime(new Date("2026-12-26T05:00:00Z"));
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await configure(request, {
      deadline: "2027-01-08T16:59:00Z",
      rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
      nextVersion: 42,
    });
    await open(page);
    await expect(page.locator(".rsvp-reply-date")).toHaveText(
      "Paling lambat 8 Januari 2027 pukul 23.59 WIB.",
    );
    await expect(rsvpShortcut(page, "Konfirmasi kehadiran")).toBeAttached();
    await expectNoCheckin(page);
    const form = page.getByRole("form", { name: "RSVP Anda" });
    await expect(form.locator("input:checked")).toHaveCount(0);
    await accept(page);
    await expect(rsvpShortcut(page, "Konfirmasi kehadiran")).toBeAttached();
    await page
      .getByRole("radio", {
        name: "Kedua sesi",
        exact: true,
      })
      .check();
    const partner = page.getByRole("checkbox", { name: "Pasangan ikut hadir" });
    const children = page.getByRole("spinbutton", { name: "Anak yang ikut" });
    await expect(partner).not.toBeChecked();
    await expect(children).toHaveValue("2");
    await partner.check();
    await expect(page.locator(".rsvp-total")).toHaveText(
      "Total hadir: 4 orang (2 dewasa, 2 anak)",
    );
    const dietary = page.getByRole("textbox", {
      name: "Ada alergi atau kebutuhan makanan khusus? (opsional)",
    });
    await dietary.fill("No seafood");
    await expect(
      form
        .getByRole("region", { name: "Acara pilihan Anda" })
        .getByRole("listitem"),
    ).toHaveText(["Holy Matrimony Test", "Reception Test"]);
    await expect(dietary).toHaveAttribute("maxlength", "500");
    await dietary.fill("x".repeat(501));
    await expect(dietary).toHaveValue("x".repeat(500));
    await dietary.fill("  No seafood  ");

    // Inspect inner form geometry too: the invitation surface clips overflow.
    const geometry = await form.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const controls = [
        ...element.querySelectorAll("input, textarea, button, label"),
      ];
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        clipped: controls.some((control) => {
          const rect = control.getBoundingClientRect();
          return rect.left < box.left - 1 || rect.right > box.right + 1;
        }),
        smallTargets: [
          ...element.querySelectorAll(
            '.rsvp-choice, input[type="number"], textarea, button',
          ),
        ].filter((control) => control.getBoundingClientRect().height < 44)
          .length,
        decorationOverlap: [
          ...document.querySelectorAll(
            ".rsvp-information-section .invitation-decoration",
          ),
        ].some((decoration) => {
          const art = decoration.getBoundingClientRect();
          return controls.some((control) => {
            const rect = control.getBoundingClientRect();
            return (
              rect.left < art.right &&
              rect.right > art.left &&
              rect.top < art.bottom &&
              rect.bottom > art.top
            );
          });
        }),
      };
    });
    expect(geometry).toEqual({
      overflow: false,
      clipped: false,
      smallTargets: 0,
      decorationOverlap: false,
    });
    await page.evaluate(() => document.fonts.ready);
    await page.locator(".rsvp-information-section").screenshot({
      path: testInfo.outputPath(`rsvp-${width}.png`),
      animations: "disabled",
    });
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    expect((await submissions(request))[0]).toEqual({
      expectedVersion: null,
      status: "ACCEPTED",
      partyMode: "FAMILY",
      attendees: [
        { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
        { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
        { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 2 },
      ],
      eventSelections: [
        { eventId: "event-test-1", attending: true, expectedAttendeeCount: 4 },
        { eventId: "event-test-2", attending: true, expectedAttendeeCount: 4 },
      ],
      dietaryNotes: "No seafood",
    });
    await expect(
      page.getByRole("heading", {
        name: "Terima Kasih!",
        exact: true,
      }),
    ).toBeVisible();
    await expect(dietary).toHaveCount(0);
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    await expect(
      page.getByRole("heading", { name: "Terima Kasih!", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("heading", { name: "Terima Kasih!", exact: true }),
    ).toHaveCSS("outline-style", "none");
    await expect(page.getByText(arrival, { exact: true })).toBeVisible();
    await expectNoReplyRequest(page);
    await noticeScreenshot(page, testInfo, `accepted-${width}`);
    await expectNoCheckin(page);
    await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
    await editSaved(page);
    await page.getByRole("form", { name: "RSVP Anda" }).screenshot({
      path: testInfo.outputPath(`rsvp-edit-${width}.png`),
    });
    await page.getByRole("button", { name: "Batal", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expectNoCheckin(page);
    await page
      .getByRole("button", { name: "Ubah konfirmasi", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expectNoCheckin(page);
    await expect(dietary).toHaveValue("No seafood");
    await page
      .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
      .check();
    await dietary.fill("");
    const successNotice = page.locator("[data-rsvp-mutation-success]");
    await expect(successNotice).toHaveCount(0);
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    await expect(successNotice).toBeVisible();
    const update = (await submissions(request))[1]!;
    expect(update.expectedVersion).toBe(42);
    expect(update.dietaryNotes).toBeNull();
    expect(update.eventSelections).toEqual([
      { eventId: "event-test-1", attending: true, expectedAttendeeCount: 4 },
    ]);
    expect(update).not.toHaveProperty("guestNote");
    await expectNoCheckin(page);

    // Re-read dedicated RSVP state on a new invitation load.
    await open(page);
    await expect(page.getByText(arrival, { exact: true })).toBeVisible();
    await expectNoCheckin(page);
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    await editSaved(page);
    await expect(
      page.getByRole("radio", { name: "Dengan senang hati hadir" }),
    ).toBeChecked();
    await expect(
      page.getByRole("radio", { name: "Holy Matrimony Test", exact: true }),
    ).toBeChecked();
    await page
      .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
      .check();
    await expect(dietary).toHaveCount(0);
    await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
    await expect(
      page.getByRole("radio", { name: "Holy Matrimony Test", exact: true }),
    ).not.toBeChecked();
    await expect(children).toHaveCount(0);
    await page
      .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
      .check();
    // Re-accepting restores the saved party, not the dashboard estimate.
    await expect(children).toHaveValue("2");
    await expect(partner).toBeChecked();
    await page
      .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
      .check();
    await expect(successNotice).toHaveCount(0);
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Jawaban Anda telah tersimpan sebagai tidak hadir.");
    await expect(successNotice).toBeVisible();
    expect((await submissions(request))[2]).toEqual({
      expectedVersion: 43,
      status: "DECLINED",
      attendees: [],
      eventSelections: [],
      dietaryNotes: null,
    });
    await expect(page.getByText(arrival, { exact: true })).toHaveCount(0);
    await noticeScreenshot(page, testInfo, `declined-${width}`);
    await expectNoReplyRequest(page);
    await expectNoCheckin(page);
    await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
    expect((await page.locator("body").innerText()).includes(firstPass)).toBe(
      false,
    );
    await editSaved(page);
    await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
    await expect(dietary).toHaveCount(0);
    await accept(page);
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    await expectNoCheckin(page);
    expect((await page.locator("body").innerText()).includes(firstPass)).toBe(
      false,
    );
    expect((await submissions(request))[3]!.expectedVersion).toBe(44);
    expect(errors).toEqual([]);
    await expect(
      page.getByRole("button", { name: "Tulis ucapan", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(CREDENTIAL);
  });
}

for (const width of [360, 1280]) {
  test(`partner and children change independently at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    // The default fixture has no child estimate.
    await configure(request, {
      rules: { allowPlusOne: true, maxAdditionalChildren: 0 },
    });
    await open(page);
    await accept(page);
    const count = page.getByRole("spinbutton", { name: "Anak yang ikut" });
    const minus = page.getByRole("button", { name: "Kurangi jumlah anak" });
    const plus = page.getByRole("button", { name: "Tambah jumlah anak" });
    const total = page.locator(".rsvp-total");
    const partner = page.getByRole("checkbox", { name: "Pasangan ikut hadir" });
    await expect(count).toHaveValue("0");
    await expect(page.getByText(/Isi 0/)).toHaveCount(0);
    await expect(page.getByText(/namanya tidak tercantum/)).toHaveCount(0);
    await expect(minus).toBeDisabled();
    await expect(partner).not.toBeChecked();
    await expect(total).toHaveText("Total hadir: 1 orang");
    await partyShot(page, `start-${width}`);
    await partner.check();
    await expect(total).toHaveText("Total hadir: 2 orang");
    for (let i = 0; i < 5; i += 1) await plus.click();
    await expect(count).toHaveValue("5");
    await expect(plus).toBeDisabled();
    await minus.click();
    await expect(count).toHaveValue("4");
    await expect(total).toHaveText("Total hadir: 6 orang (2 dewasa, 4 anak)");
    await partner.uncheck();
    await expect(count).toHaveValue("4");
    await expect(total).toHaveText("Total hadir: 5 orang (1 dewasa, 4 anak)");
    await partner.check();
    await expect(total).toHaveText("Total hadir: 6 orang (2 dewasa, 4 anak)");
    const sizes = await page
      .locator(".rsvp-stepper")
      .evaluate((stepper) =>
        [...stepper.children].map(
          (child) => child.getBoundingClientRect().height,
        ),
      );
    expect(sizes.every((height) => height >= 44)).toBe(true);
    await partyShot(page, `partner-children-${width}`);
    await page.getByRole("button", { name: "Kirim RSVP", exact: true }).click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    expect((await submissions(request))[0]).toMatchObject({
      partyMode: "FAMILY",
      attendees: [
        { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
        { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
        { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 4 },
      ],
      eventSelections: [
        { eventId: "event-test-1", attending: true, expectedAttendeeCount: 6 },
      ],
    });
  });
}

for (const width of [390, 1280]) {
  test(`dashboard estimate 2 prefills a first RSVP and a saved 0 wins on reload at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await configure(request, {
      rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
    });
    await open(page);
    await accept(page);
    const count = page.getByRole("spinbutton", { name: "Anak yang ikut" });
    const minus = page.getByRole("button", { name: "Kurangi jumlah anak" });
    const plus = page.getByRole("button", { name: "Tambah jumlah anak" });
    const total = page.locator(".rsvp-total");
    const partner = page.getByRole("checkbox", { name: "Pasangan ikut hadir" });
    await expect(count).toHaveValue("2");
    await expect(count).toHaveAttribute("max", "5");
    await expect(partner).not.toBeChecked();
    // A parent can come with the children and no partner.
    await expect(total).toHaveText("Total hadir: 3 orang (1 dewasa, 2 anak)");
    await partyShot(page, `estimate-2-first-${width}`);
    for (let i = 0; i < 3; i += 1) await plus.click();
    await expect(count).toHaveValue("5");
    await expect(plus).toBeDisabled();
    for (let i = 0; i < 5; i += 1) await minus.click();
    await expect(count).toHaveValue("0");
    await expect(minus).toBeDisabled();
    await expect(total).toHaveText("Total hadir: 1 orang");
    await page.getByRole("button", { name: "Kirim RSVP", exact: true }).click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    expect((await submissions(request))[0]).toMatchObject({
      partyMode: "ALONE",
      attendees: [
        { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
      ],
    });
    // The saved guest summary stays private: no names or head counts.
    await expect(page.locator(".rsvp-confirmation")).not.toContainText(
      /Test Guest|pasangan|anak|orang/i,
    );

    await open(page);
    await editSaved(page);
    await expect(count).toHaveValue("0");
    await expect(partner).not.toBeChecked();
    await partner.check();
    await expect(total).toHaveText("Total hadir: 2 orang");
    await page
      .getByRole("button", { name: "Simpan perubahan", exact: true })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
    expect((await submissions(request))[1]).toMatchObject({
      partyMode: "PLUS_ONE",
      attendees: [
        { type: "NAMED_INVITEE", inviteeId: "invitee-test-1", quantity: 1 },
        { type: "PLUS_ONE", inviteeId: null, quantity: 1 },
      ],
    });

    await page.reload();
    await page.getByRole("button", { name: "Buka undangan" }).click();
    await page.getByRole("button", { name: "Lanjut tanpa musik" }).click();
    await editSaved(page);
    await expect(count).toHaveValue("0");
    await expect(partner).toBeChecked();
    await expect(total).toHaveText("Total hadir: 2 orang");
    await partyShot(page, `saved-0-reopened-${width}`);
  });
}

test("a stored child count above five is both the prefill and the limit, with partner disabled", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await configure(request, {
    rules: { allowPlusOne: false, maxAdditionalChildren: 7 },
  });
  await open(page);
  await accept(page);
  const count = page.getByRole("spinbutton", { name: "Anak yang ikut" });
  await expect(count).toHaveValue("7");
  await expect(count).toHaveAttribute("max", "7");
  await expect(
    page.getByRole("button", { name: "Tambah jumlah anak" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("checkbox", { name: "Pasangan ikut hadir" }),
  ).toHaveCount(0);
  await expect(page.locator(".rsvp-total")).toHaveText(
    "Total hadir: 8 orang (1 dewasa, 7 anak)",
  );
  await partyShot(page, "estimate-7-no-partner-390");
  await count.fill("8");
  await page.getByRole("button", { name: "Kirim RSVP", exact: true }).click();
  await expect(
    page.locator(".rsvp-information-section").getByRole("alert"),
  ).toContainText("Silakan periksa jumlah anak (0 sampai 7)");
  expect(await submissions(request)).toHaveLength(0);
  await count.fill("7");
  await page.getByRole("button", { name: "Kirim RSVP", exact: true }).click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("status"),
  ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
  expect((await submissions(request))[0]!.attendees).toContainEqual({
    type: "ADDITIONAL_CHILD",
    inviteeId: null,
    quantity: 7,
  });
});

test("validates progressive choice and an out-of-range child count before a request", async ({
  page,
  request,
}) => {
  await configure(request, {
    rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
  });
  await open(page);
  const send = page.getByRole("button", { name: "Kirim RSVP", exact: true });
  const alert = page.locator(".rsvp-information-section").getByRole("alert");
  await send.click();
  await expect(alert).toContainText("Silakan pilih apakah Anda dapat hadir.");
  await expect(alert).toBeFocused();
  // Repeating the same mistake must move focus back so it is announced again.
  await send.click();
  await expect(alert).toBeFocused();
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveAttribute(
    "aria-describedby",
    /error/,
  );
  await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await send.click();
  await expect(alert).toContainText("Silakan pilih sesi pernikahan");
  await page
    .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
    .check();
  const count = page.getByRole("spinbutton", { name: "Anak yang ikut" });
  await count.fill("");
  await send.click();
  await expect(alert).toContainText("Silakan periksa jumlah anak (0 sampai 5)");
  await count.fill("6");
  await send.click();
  await expect(alert).toContainText("Silakan periksa jumlah anak (0 sampai 5)");
  expect(await submissions(request)).toHaveLength(0);
  await count.fill("2");
  await expect(
    page
      .getByRole("region", { name: "Acara pilihan Anda" })
      .getByRole("listitem"),
  ).toHaveText(["Holy Matrimony Test"]);
});

for (const width of [320, 375, 412, 1280]) {
  test(`conflict reload and deadline notices at ${width}px`, async ({
    page,
    request,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await configure(request, {
      rsvp: accepted,
      deadline: "2031-11-08T16:59:59Z",
    });
    await open(page);
    await editSaved(page);
    const dietary = page.locator(".public-rsvp-form").getByRole("textbox");
    await expectNoCheckin(page);
    const send = page.getByRole("button", {
      name: /^(Kirim RSVP|Simpan perubahan)$/,
    });
    const alert = page.locator(".rsvp-information-section").getByRole("alert");
    await dietary.fill("My unsaved changes");
    await configure(request, {
      rsvp: { ...accepted, version: 23, dietaryNotes: "Saved elsewhere" },
      checkinPass: {
        status: "ACTIVE",
        issuedAt: "2026-09-30T00:00:00Z",
        qrPayload: secondPass,
      },
    });
    await send.click();
    await expect(alert).toContainText("diperbarui setelah Anda membuka");
    await expect(alert).toBeFocused();
    await expect(dietary).toHaveValue("My unsaved changes");
    await expect(send).toBeDisabled();
    await expectNoCheckin(page);
    await noticeScreenshot(page, info, `conflict-${width}`);
    await dietary.fill("Keep this draft until I reload");
    await expect(send).toBeDisabled();
    await page
      .getByRole("form", { name: "RSVP Anda" })
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(await submissions(request)).toHaveLength(1);

    // A failed GET must retain both the draft and the conflict lock.
    await configure(request, {
      failure: { status: 503, code: "UNEXPECTED", method: "GET" },
    });
    const reload = page.getByRole("button", { name: "Muat ulang RSVP" });
    await reload.focus();
    await page.keyboard.press("Enter");
    await expect(alert).toContainText("belum bisa dimuat");
    await expect(alert).toBeFocused();
    await expect(dietary).toHaveValue("Keep this draft until I reload");
    await expectNoCheckin(page);
    await expect(send).toBeDisabled();
    expect(await submissions(request)).toHaveLength(1);

    await configure(request, {});
    await reload.click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Jawaban RSVP terbaru sudah dimuat");
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toBeFocused();
    await editSaved(page);
    await expect(dietary).toHaveValue("Saved elsewhere");
    await expectNoCheckin(page);
    expect((await page.locator("body").innerText()).includes(firstPass)).toBe(
      false,
    );
    await expect(send).toBeEnabled();
    expect((await (await request.get(`${MOCK}/__count`)).json()).count).toBe(1);
    await dietary.fill("My reviewed response");
    await send.click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan");
    expect((await submissions(request))[1]!.expectedVersion).toBe(23);

    await editSaved(page);
    const beforeDeadline = await request.get(`${MOCK}/__rsvp-state`);
    const { reads } = await beforeDeadline.json();
    await configure(request, {
      failure: { status: 422, code: "RSVP_DEADLINE_PASSED", method: "PATCH" },
    });
    await send.click();
    await expect(alert).toContainText("RSVP sudah ditutup");
    await expect(alert).toBeFocused();
    await expectNoReplyRequest(page);
    await expect(send).toBeDisabled();
    await expect(dietary).toBeDisabled();
    await expectNoCheckin(page);
    await expect(dietary).toHaveValue("My reviewed response");
    await expect(
      page.getByRole("button", { name: /Coba lagi|Muat ulang RSVP/ }),
    ).toHaveCount(0);
    await noticeScreenshot(page, info, `deadline-${width}`);
    await page
      .getByRole("form", { name: "RSVP Anda" })
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(await submissions(request)).toHaveLength(3);
    await page.getByRole("button", { name: "Batal", exact: true }).click();
    await expectNoCheckin(page);
    await expect(
      page.getByRole("button", { name: "Ubah konfirmasi" }),
    ).toHaveCount(0);
    await expect(alert).toContainText("RSVP sudah ditutup");
    await browsePastHero(page);
    const shortcut = await expectStickyAction(page, "Lihat RSVP", "rsvp-title");
    await shortcut.focus();
    await expect(shortcut).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#rsvp-title")).toBeFocused();
    const afterShortcut = await request.get(`${MOCK}/__rsvp-state`);
    expect(await afterShortcut.json()).toMatchObject({ reads });
    expect(await submissions(request)).toHaveLength(3);
    await expect(page.getByText("See you at the Wedding!")).toBeAttached();
  });
}

test("ordinary reload feedback has no mutation-success marker", async ({
  page,
  request,
}) => {
  await configure(request, { rsvp: accepted });
  await open(page);
  const status = page.locator(".public-rsvp-form").getByRole("status");
  const successNotice = page.locator("[data-rsvp-mutation-success]");
  await expect(successNotice).toHaveCount(0);
  await editSaved(page);
  await expect(status).toContainText("Jawaban RSVP terbaru sudah dimuat.");
  await expect(successNotice).toHaveCount(0);
  await expectRsvpTraffic(request, 2);
});

test("temporary server failure requires reload before an explicit new edit", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    failure: { status: 500, code: "INTERNAL_SERVER_ERROR", method: "PATCH" },
  });
  await open(page);
  await editSaved(page);
  await page
    .getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)")
    .fill("Reviewed dietary notes");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("alert"),
  ).toContainText("belum dapat memastikan apakah");
  await expect(page.locator("[data-rsvp-mutation-success]")).toHaveCount(0);
  await expectNoCheckin(page);
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeDisabled();
  expect(await submissions(request)).toHaveLength(1);
  await configure(request, {});
  await page.getByRole("button", { name: "Muat ulang RSVP" }).click();
  await expectNoCheckin(page);
  await editSaved(page);
  await page
    .getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)")
    .fill("Reviewed dietary notes");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Terima Kasih!", exact: true }),
  ).toBeVisible();
  expect(
    (await submissions(request)).map((body) => body.expectedVersion),
  ).toEqual([7, 7]);
});

test("an uncertain save warns that reloading replaces the draft", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    failure: { status: 500, code: "INTERNAL_SERVER_ERROR", method: "PATCH" },
  });
  await open(page);
  await editSaved(page);
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("alert"),
  ).toContainText("Draf Anda akan diganti dengan jawaban yang tersimpan.");
});

test("a throttled save says nothing was stored and lets the guest retry later", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    failure: { status: 429, code: "TOO_MANY_REQUESTS", method: "PATCH" },
  });
  await open(page);
  await editSaved(page);
  await page
    .getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)")
    .fill("Retried dietary notes");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  const alert = page.locator(".public-rsvp-form").getByRole("alert");
  await expect(alert).toContainText("Terlalu banyak percobaan");
  await expect(alert).toContainText("belum tersimpan");
  await expect(alert).not.toContainText("belum terverifikasi");
  await expect(
    alert.getByRole("button", { name: "Muat ulang RSVP" }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)"),
  ).toHaveValue("Retried dietary notes");

  await configure(request, {});
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Terima Kasih!", exact: true }),
  ).toBeVisible();
  expect((await submissions(request)).map((body) => body.dietaryNotes)).toEqual(
    ["Retried dietary notes", "Retried dietary notes"],
  );
});

test("a failed edit reload keeps the edit intent when retried", async ({
  page,
  request,
}) => {
  await configure(request, { rsvp: accepted });
  await open(page);
  await configure(request, {
    readFailure: { status: 500, code: "INTERNAL_SERVER_ERROR" },
  });
  await page
    .getByRole("button", { name: "Ubah konfirmasi", exact: true })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("alert"),
  ).toContainText("Jawaban RSVP belum bisa dimuat");
  await configure(request, {});
  await page.getByRole("button", { name: "Muat ulang RSVP" }).click();
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeVisible();
  expect(await submissions(request)).toHaveLength(0);
});

test("edit reload that is no longer editable does not ask to review before sending", async ({
  page,
  request,
}) => {
  await configure(request, { rsvp: accepted });
  await open(page);
  await configure(request, { editBlockedReason: "DEADLINE_PASSED" });
  await page
    .getByRole("button", { name: "Ubah konfirmasi", exact: true })
    .click();
  const status = page
    .locator(".rsvp-confirmation")
    .locator(".rsvp-notice-success");
  await expect(status).toHaveText("Jawaban RSVP terbaru sudah dimuat.");
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
});

test("a lost save response recovers the committed result through GET without another mutation", async ({
  page,
  request,
}) => {
  await configure(request, { rsvp: accepted, dropResponse: true });
  await open(page);
  await editSaved(page);
  await page
    .getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)")
    .fill("Saved but response lost");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("alert"),
  ).toContainText("belum dapat memastikan apakah");
  await expect(page.locator("[data-rsvp-mutation-success]")).toHaveCount(0);
  await expectNoCheckin(page);
  await expect(
    page.getByRole("button", { name: "Simpan perubahan", exact: true }),
  ).toBeDisabled();
  await configure(request, {});
  await page.getByRole("button", { name: "Muat ulang RSVP" }).click();
  await expect(
    page.getByRole("heading", { name: "Terima Kasih!", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".public-rsvp-form")).toContainText(
    "Saved but response lost",
  );
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  await expectNoCheckin(page);
  expect(
    (await submissions(request)).map((body) => body.expectedVersion),
  ).toEqual([7]);
});

test("initial read retry loads existing state without re-opening the invitation", async ({
  page,
  request,
}, info) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await configure(request, {
    failure: { status: 503, code: "UNEXPECTED", method: "GET" },
  });
  await open(page);
  await browsePastHero(page);
  await expect(rsvpShortcut(page, "Lihat RSVP")).toBeAttached();
  await rsvpShortcut(page, "Lihat RSVP").click();
  await expect(page.locator("#rsvp-title")).toBeFocused();
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  await expectNoCheckin(page);
  const reload = page.getByRole("button", { name: "Muat ulang RSVP" });
  await expect(reload).toBeEnabled();
  await expect(rsvpShortcut(page, "Lihat RSVP")).toBeAttached();
  await noticeScreenshot(page, info, "initial-load-failure");
  await reload.click();
  await expect(
    page.locator(".rsvp-information-section").getByRole("alert"),
  ).toContainText("belum bisa dimuat");
  await expect(page.locator(".public-rsvp-form")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(reload).toBeEnabled();
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  expect(await submissions(request)).toHaveLength(0);
  await configure(request, { rsvp: { ...accepted, version: 19 } });
  await reload.click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("status"),
  ).toBeFocused();
  await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
  await editSaved(page);
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("No seafood");
  await expectNoCheckin(page);
  await page
    .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
    .check();
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("status"),
  ).toContainText("tersimpan sebagai tidak hadir");
  expect((await submissions(request))[0]!.expectedVersion).toBe(19);
  expect((await (await request.get(`${MOCK}/__count`)).json()).count).toBe(1);
});

for (const [code, button, group] of [
  [
    "EVENT_NOT_SELECTED",
    "Periksa pilihan sesi",
    "Sesi mana yang akan Anda hadiri?",
  ],
  ["PLUS_ONE_NOT_ALLOWED", "Periksa daftar tamu", "Jumlah tamu"],
] as const) {
  test(`${code} guides correction without blind retry`, async ({
    page,
    request,
  }, info) => {
    await page.setViewportSize({ width: 412, height: 900 });
    await configure(request, {
      rsvp: accepted,
      failure: { status: 422, code, method: "PATCH" },
    });
    await open(page);
    await editSaved(page);
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    const alert = page.locator(".rsvp-information-section").getByRole("alert");
    await expect(alert).toContainText("Periksa jawaban Anda");
    await expect(alert).toBeFocused();
    await expect(
      page.getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ }),
    ).toBeDisabled();
    await noticeScreenshot(page, info, code.toLowerCase());
    await page.getByRole("button", { name: button }).click();
    await expect(
      page.getByRole("group", { name: group, exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("group", { name: group, exact: true }),
    ).toHaveAttribute("aria-describedby", /error/);
    await configure(request, {});
    if (code === "PLUS_ONE_NOT_ALLOWED")
      await page
        .getByRole("checkbox", { name: "Pasangan ikut hadir", exact: true })
        .uncheck();
    else
      await page
        .getByRole("radio", { name: "Reception Test", exact: true })
        .check();
    await page
      .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
      .click();
    await expect(
      page.locator(".public-rsvp-form").getByRole("status"),
    ).toContainText("Konfirmasi kehadiran Anda telah tersimpan");
    expect(
      (await submissions(request)).map((body) => body.expectedVersion),
    ).toEqual([7, 7]);
  });
}

test("unavailable mutation locks the form without disclosing a reason", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    failure: { status: 404, code: "INVITATION_NOT_AVAILABLE", method: "PATCH" },
  });
  await open(page);
  await editSaved(page);
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
  const alert = page.locator(".rsvp-information-section").getByRole("alert");
  await expect(alert).toContainText("Undangan ini sudah tidak tersedia.");
  await expect(alert).not.toContainText(
    /archived|expired|credential|token|hash|INVITATION_NOT_AVAILABLE/,
  );
  await expect(
    page.getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ }),
  ).toBeDisabled();
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("No seafood");
  await expectNoCheckin(page);
  expect(await submissions(request)).toHaveLength(1);
});

test("pending state disables submission and prevents duplicate requests", async ({
  page,
  request,
}) => {
  await configure(request, { delayMs: 1000 });
  await open(page);
  await accept(page);
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
  await expect(
    page.getByRole("button", { name: "Menyimpan…", exact: true }),
  ).toBeDisabled();
  await expect(page.locator("[data-rsvp-mutation-success]")).toHaveCount(0);
  await expect(
    page.getByRole("radio", { name: "Dengan senang hati hadir" }),
  ).toBeDisabled();
  await page.getByRole("form", { name: "RSVP Anda" }).evaluate((element) => {
    element.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  await expect(
    page.locator(".public-rsvp-form").getByRole("status"),
  ).toContainText("Konfirmasi kehadiran Anda telah tersimpan.");
  expect(await submissions(request)).toHaveLength(1);
});

for (const status of ["ACCEPTED", "DECLINED"] as const) {
  test(`floating RSVP opens the saved ${status} view without submitting`, async ({
    page,
    request,
  }) => {
    await configure(request, {
      rsvp:
        status === "ACCEPTED"
          ? accepted
          : { ...accepted, status, partyMode: undefined },
    });
    await open(page);
    const confirmation = page.getByRole("region", {
      name: "Konfirmasi RSVP Anda",
    });
    await expect(confirmation).toBeVisible();
    const stateBefore = await request.get(`${MOCK}/__rsvp-state`);
    const { reads } = await stateBefore.json();
    await browsePastHero(page);
    const action = rsvpShortcut(page, "Lihat jawaban RSVP");
    const target = "rsvp-response-title";
    await expect(action).toHaveAttribute("href", `#${target}`);
    const heading = page.getByRole("heading", {
      name:
        status === "ACCEPTED"
          ? "Terima Kasih!"
          : "Terima Kasih Sudah Memberi Kabar",
    });
    if (status === "ACCEPTED") {
      await action.focus();
      await page.keyboard.press("Enter");
      await expectNoCheckin(page);
    } else {
      await action.click();
      await expectNoCheckin(page);
    }
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(heading).toHaveCSS(
      "outline-style",
      status === "ACCEPTED" ? "solid" : "none",
    );
    await heading.blur();
    await heading.click({ force: true });
    await expect(heading).not.toBeFocused();
    expect(new URL(page.url()).hash).toBe("");
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText(
      status === "ACCEPTED"
        ? "Terima Kasih!"
        : "Terima Kasih Sudah Memberi Kabar",
    );
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    const stateAfter = await request.get(`${MOCK}/__rsvp-state`);
    expect(await stateAfter.json()).toMatchObject({ reads, requests: [] });
  });
}

test("loads accepted state and keeps its draft on a version conflict", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    failure: { status: 409, code: "RSVP_VERSION_CONFLICT", method: "PATCH" },
  });
  await open(page);
  await editSaved(page);
  await expect(
    page.getByRole("radio", { name: "Dengan senang hati hadir" }),
  ).toBeChecked();
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("No seafood");
  await expect(
    page.getByRole("radio", { name: "Holy Matrimony Test", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Pasangan ikut hadir", exact: true }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
  await expect(
    page.locator(".rsvp-information-section").getByRole("alert"),
  ).toContainText("diperbarui setelah Anda membuka");
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("No seafood");
  expect((await submissions(request))[0]!.expectedVersion).toBe(7);
  await expect(
    page.getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ }),
  ).toBeDisabled();
});

test("an answer with different counts per acara keeps them on a dietary-only edit", async ({
  page,
  request,
}) => {
  await configure(request, {
    rules: { allowPlusOne: true, maxAdditionalChildren: 2 },
    rsvp: {
      ...accepted,
      dietaryNotes: null,
      attendeeQuantityTotal: 4,
      attendees: [
        ...accepted.attendees,
        { type: "ADDITIONAL_CHILD", inviteeId: null, quantity: 2 },
      ],
      eventSelections: [
        { eventId: "event-test-1", attending: true, expectedAttendeeCount: 2 },
        { eventId: "event-test-2", attending: true, expectedAttendeeCount: 4 },
      ],
    },
  });
  await open(page);
  await editSaved(page);
  const form = page.locator(".public-rsvp-form");
  const sessions = form.locator(".rsvp-saved-sessions li");
  await expect(sessions).toHaveText([
    /Holy Matrimony Test.*2 orang/,
    /Reception Test.*4 orang/,
  ]);
  await expect(form).toContainText("hubungi kedua mempelai");
  await expect(
    page.getByRole("radio", { name: "Dengan senang hati hadir" }),
  ).toHaveCount(0);
  await form.getByRole("textbox").fill("Tanpa kacang");
  await page.getByRole("button", { name: "Simpan perubahan" }).click();
  await expect(
    page.getByRole("button", { name: "Ubah konfirmasi" }),
  ).toBeVisible();
  expect(await submissions(request)).toEqual([
    { expectedVersion: 7, dietaryNotes: "Tanpa kacang" },
  ]);
  const state = await (await request.get(`${MOCK}/__rsvp-state`)).json();
  expect(state.rsvp.eventSelections).toEqual([
    { eventId: "event-test-1", attending: true, expectedAttendeeCount: 2 },
    { eventId: "event-test-2", attending: true, expectedAttendeeCount: 4 },
  ]);
});

test("declined initial state hides stale values and respects companion permissions", async ({
  page,
  request,
}) => {
  await configure(request, {
    // A saved decline stores no dietary note (the API writes null).
    rsvp: {
      ...accepted,
      status: "DECLINED",
      partyMode: undefined,
      dietaryNotes: null,
    },
    rules: { allowPlusOne: false, maxAdditionalChildren: 0 },
  });
  await open(page);
  await editSaved(page);
  await expect(
    page.getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" }),
  ).toBeChecked();
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: "Dengan senang hati hadir" }).check();
  await page
    .getByRole("radio", { name: "Holy Matrimony Test", exact: true })
    .check();
  await expect(
    page.getByRole("checkbox", { name: "Pasangan ikut hadir" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Jumlah tamu" }).getByRole("radio"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("spinbutton", { name: "Anak yang ikut" }),
  ).toHaveValue("0");
  await expect(page.locator(".rsvp-total")).toHaveText("Total hadir: 1 orang");
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("");
});

test("initial GET failure never enables a create-only form", async ({
  page,
  request,
}) => {
  await configure(request, {
    failure: { status: 404, code: "INVITATION_NOT_AVAILABLE", method: "GET" },
  });
  await open(page);
  await expect(
    page.locator(".rsvp-information-section").getByRole("alert"),
  ).toContainText("Undangan ini sudah tidak tersedia.");
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
  expect(await submissions(request)).toHaveLength(0);
});

test("attendance and event choices are keyboard operable with visible focus", async ({
  page,
}) => {
  await open(page);
  const choice = page.getByRole("radio", { name: "Dengan senang hati hadir" });
  await choice.focus();
  await page.keyboard.press("Space");
  await expect(choice).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" }),
  ).toBeChecked();
  await expect(choice).not.toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  const event = page.getByRole("radio", {
    name: "Holy Matrimony Test",
    exact: true,
  });
  await expect(event).toBeFocused();
  await page.keyboard.press("Space");
  await expect(event).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Pasangan ikut hadir", exact: true }),
  ).toBeVisible();
  expect(
    await event.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe("solid");
});

test("conflict reload adopts a saved decline and removes the previous pass", async ({
  page,
  request,
}) => {
  await configure(request, { rsvp: accepted });
  await open(page);
  await editSaved(page);
  await expectNoCheckin(page);
  await page.locator(".public-rsvp-form").getByRole("textbox").fill("My draft");
  await configure(request, {
    rsvp: {
      ...accepted,
      partyMode: undefined,
      status: "DECLINED",
      version: 8,
      dietaryNotes: null,
      attendees: [],
      eventSelections: [],
      attendeeQuantityTotal: 0,
    },
  });
  await page
    .getByRole("button", { name: /^(Kirim RSVP|Simpan perubahan)$/ })
    .click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("textbox"),
  ).toHaveValue("My draft");
  await expectNoCheckin(page);
  await expect(rsvpShortcut(page, "Lihat RSVP")).toBeAttached();
  await page.getByRole("button", { name: "Muat ulang RSVP" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Terima Kasih Sudah Memberi Kabar",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.locator(".public-rsvp-form").getByRole("status"),
  ).toContainText("Jawaban RSVP terbaru sudah dimuat");
  await expectNoCheckin(page);
  await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
  expect((await page.locator("body").innerText()).includes(firstPass)).toBe(
    false,
  );
});

test("an uncertain first acceptance never shows confirmation before explicit recovery", async ({
  page,
  request,
}) => {
  await configure(request, { dropResponse: true });
  await open(page);
  await accept(page);
  await page.getByRole("button", { name: "Kirim RSVP", exact: true }).click();
  await expect(
    page.locator(".public-rsvp-form").getByRole("alert"),
  ).toContainText("belum dapat memastikan apakah");
  await expect(page.locator("[data-rsvp-mutation-success]")).toHaveCount(0);
  await expectNoCheckin(page);
  await expect(rsvpShortcut(page, "Lihat RSVP")).toBeAttached();
  await configure(request, {});
  await page.getByRole("button", { name: "Muat ulang RSVP" }).click();
  await expectNoCheckin(page);
  await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
  expect(
    (await submissions(request)).map((body) => body.expectedVersion),
  ).toEqual([null]);
});

for (const width of [320, 375, 412]) {
  test(`saved RSVP opens read-only and Cancel performs no mutation at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await configure(request, { rsvp: accepted });
    await open(page);
    await expect(
      page.getByRole("heading", {
        name: "Terima Kasih!",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    await editSaved(page);
    await page
      .getByLabel("Ada alergi atau kebutuhan makanan khusus? (opsional)")
      .fill("Unsaved draft");
    await page.getByRole("button", { name: "Batal", exact: true }).click();
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    await expect(page.locator(".public-rsvp-form")).toContainText("No seafood");
    await expect(page.locator(".public-rsvp-form")).not.toContainText(
      "Unsaved draft",
    );
    expect(await submissions(request)).toHaveLength(0);
    await open(page);
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

async function expectNoReplyRequest(page: Page) {
  const copy = page.locator(".rsvp-section-copy");
  await expect(copy.locator("#rsvp-title")).toBeAttached();
  await expect(copy.locator(".figma-rsvp-intro, .rsvp-reply-date")).toHaveCount(
    0,
  );
}

test("a saved answer keeps the reply request hidden after reload", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    deadline: "2031-11-08T16:59:59Z",
  });
  await open(page);
  await expectNoReplyRequest(page);
  await open(page);
  await expectNoReplyRequest(page);
  await editSaved(page);
  await expectNoReplyRequest(page);
});

const CONTACT_PHONE = "6281234567890";

for (const [reason, rsvp] of [
  ["DEADLINE_PASSED", null],
  ["CHECKED_IN", accepted],
] as const) {
  test(`locked RSVP ${reason} offers a guest-initiated WhatsApp contact`, async ({
    page,
    request,
  }) => {
    await configure(request, {
      rsvp,
      editBlockedReason: reason,
      contactPhone: CONTACT_PHONE,
    });
    await open(page);
    await expectNoReplyRequest(page);
    const contact = page.getByRole("link", { name: "Hubungi pengantin" });
    await expect(contact).toBeVisible();
    const href = await contact.getAttribute("href");
    expect(href).toMatch(
      new RegExp(`^whatsapp://send\\?phone=${CONTACT_PHONE}&text=`),
    );
    const text = new URL(
      href!.replace("whatsapp://", "https://x/"),
    ).searchParams.get("text")!;
    expect(text).not.toMatch(/https?:|\/i\/|Test Guest|Test Household/);
    const web = page.getByRole("link", { name: "Buka WhatsApp Web" });
    await expect(web).toHaveAttribute(
      "href",
      href!.replace("whatsapp://send", "https://web.whatsapp.com/send"),
    );
    await expect(web).toHaveAttribute("rel", "noopener noreferrer");
    expect(await submissions(request)).toHaveLength(0);
  });
}

test("locked RSVP without a valid contact keeps the text fallback", async ({
  page,
  request,
}) => {
  await configure(request, {
    rsvp: accepted,
    editBlockedReason: "CHECKED_IN",
    contactPhone: "+6281234567890",
  });
  await open(page);
  await expect(page.getByText(/Hubungi kedua mempelai/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Hubungi pengantin" }),
  ).toHaveCount(0);
});

for (const reason of ["DEADLINE_PASSED", "CHECKED_IN"] as const) {
  test(`saved confirmation respects server editing restriction ${reason}`, async ({
    page,
    request,
  }) => {
    await configure(request, { rsvp: accepted, editBlockedReason: reason });
    await open(page);
    await expect(
      page.getByRole("heading", {
        name: "Terima Kasih!",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ubah konfirmasi", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    await expectNoCheckin(page);
    await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
    expect(await submissions(request)).toHaveLength(0);
  });
}

function stickyAction(page: Page) {
  return page.locator(".invitation-sticky-rsvp").getByRole("link");
}

async function browsePastHero(page: Page) {
  await page
    .locator("#couple-title")
    .evaluate((heading) =>
      heading.scrollIntoView({ block: "start", behavior: "instant" }),
    );
}

async function expectStickyAction(page: Page, label: string, target: string) {
  const action = stickyAction(page);
  await expect(action).toHaveAccessibleName(label);
  await expect(action).toHaveAttribute("href", `#${target}`);
  await expect(action).toBeInViewport({ ratio: 1 });
  return action;
}

async function expectRsvpTraffic(
  request: APIRequestContext,
  reads: number,
  mutations = 0,
) {
  const response = await request.get(`${MOCK}/__rsvp-state`);
  const state = await response.json();
  expect(state.reads).toBe(reads);
  expect(state.requests).toHaveLength(mutations);
}

for (const width of [320, 375, 412]) {
  test(`sticky RSVP shortcut clears the form and fits a ${width}px viewport`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PATH);
    await expect(page.locator(".invitation-sticky-rsvp")).toHaveCount(0);
    await page.getByRole("button", { name: "Buka undangan" }).click();
    await page.getByRole("button", { name: "Lanjut tanpa musik" }).click();
    await expect(
      page.locator(".invitation-hero").getByRole("link"),
    ).toHaveCount(0);
    await expect(stickyAction(page)).toBeHidden();

    await expect(page.locator(".invitation-opening-content")).toBeFocused();
    await browsePastHero(page);
    const action = await expectStickyAction(
      page,
      "Konfirmasi kehadiran",
      "rsvp-title",
    );
    const box = (await action.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(640);
    expect(
      await action.evaluate((link) => link.scrollWidth),
    ).toBeLessThanOrEqual(await action.evaluate((link) => link.clientWidth));
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
    await expect(action).toHaveCSS("outline-style", "solid");

    // Scrolling back across the threshold must not drop keyboard focus.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(".invitation-sticky-rsvp")).not.toHaveAttribute(
      "data-visible",
      "true",
    );
    await expect(action).toBeFocused();
    await page.keyboard.press("Enter");
    const heading = page.locator("#rsvp-title");
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(stickyAction(page)).toBeHidden();

    await page
      .getByRole("radio", { name: "Mohon maaf, tidak dapat hadir" })
      .check();
    const submit = page.getByRole("button", { name: "Kirim RSVP" });
    await submit.evaluate((button) =>
      button.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect(submit).toBeInViewport({ ratio: 1 });
    await expect(stickyAction(page)).toBeHidden();
    await expect(rsvpShortcut(page, "Konfirmasi kehadiran")).toBeAttached();
    await expectRsvpTraffic(request, 1);

    await submit.click();
    await expect(rsvpShortcut(page, "Lihat jawaban RSVP")).toBeAttached();
    await browsePastHero(page);
    await expectStickyAction(page, "Lihat jawaban RSVP", "rsvp-response-title");
    await expectRsvpTraffic(request, 1, 1);
  });
}

test("sticky RSVP shortcut responds to viewport changes, zoom and the message form", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 412, height: 700 });
  await open(page);
  await browsePastHero(page);
  await expectStickyAction(page, "Konfirmasi kehadiran", "rsvp-title");

  for (const size of [
    { width: 768, height: 900 },
    { width: 1280, height: 900 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await browsePastHero(page);
    await expectStickyAction(page, "Konfirmasi kehadiran", "rsvp-title");
  }

  await page.setViewportSize({ width: 375, height: 640 });
  await browsePastHero(page);
  await expectStickyAction(page, "Konfirmasi kehadiran", "rsvp-title");

  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  await expect(stickyAction(page)).toBeHidden();
  await client.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  await expectStickyAction(page, "Konfirmasi kehadiran", "rsvp-title");

  await page.getByRole("button", { name: "Tulis ucapan", exact: true }).click();
  const message = page
    .getByRole("dialog")
    .getByRole("textbox", { name: "Ucapan Anda", exact: true });
  await message.focus();
  await expect(message).toBeFocused();
  await expect(stickyAction(page)).toBeHidden();
  await message.fill("Synthetic message draft.");
  await expect(message).toHaveValue("Synthetic message draft.");
  await browsePastHero(page);
  await expect(message).toBeFocused();
  await expect(stickyAction(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await browsePastHero(page);
  await expectStickyAction(page, "Konfirmasi kehadiran", "rsvp-title");
  await expectRsvpTraffic(request, 1);
});

for (const status of ["ACCEPTED", "DECLINED"] as const) {
  test(`sticky RSVP shortcut opens the saved ${status} view without requests`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 375, height: 660 });
    await configure(request, {
      rsvp:
        status === "ACCEPTED"
          ? accepted
          : { ...accepted, status, partyMode: undefined },
    });
    await open(page);
    await browsePastHero(page);
    const target = "rsvp-response-title";
    const action = await expectStickyAction(page, "Lihat jawaban RSVP", target);
    await action.click();
    await expect(page.locator(`#${target}`)).toBeFocused();
    await expect(page.locator(`#${target}`)).toBeInViewport({ ratio: 1 });
    await expect(stickyAction(page)).toBeHidden();
    await expectNoCheckin(page);
    await expect(page.getByRole("form", { name: "RSVP Anda" })).toHaveCount(0);
    await expectRsvpTraffic(request, 1);
  });
}

test("sticky RSVP shortcut disconnects when observing a section fails", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 412, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PATH);
  const openInvitation = page.getByRole("button", { name: "Buka undangan" });
  await expect(openInvitation).toBeEnabled();

  await page.evaluate(() => {
    const BrowserObserver = window.IntersectionObserver;
    window.IntersectionObserver = class extends BrowserObserver {
      private sticky = false;

      override observe(target: Element) {
        if (this.sticky) throw new Error("Synthetic sticky observe failure");
        this.sticky = target.matches(".invitation-hero");
        super.observe(target);
      }

      override disconnect() {
        if (this.sticky)
          Reflect.set(window, "stickyObserverDisconnected", true);
        super.disconnect();
      }
    };
  });

  await openInvitation.press("Enter");
  await page.getByRole("button", { name: "Lanjut tanpa musik" }).press("Enter");
  await expect(page.locator(".invitation-opening-content")).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => Reflect.get(window, "stickyObserverDisconnected")),
    )
    .toBe(true);
  await browsePastHero(page);
  await expect(stickyAction(page)).toBeHidden();

  await page
    .locator("#rsvp-title")
    .evaluate((heading) => heading.scrollIntoView());
  await expect(page.locator("#rsvp-title")).toBeInViewport();
  await expect(page.getByRole("form", { name: "RSVP Anda" })).toBeVisible();
  await expectRsvpTraffic(request, 1);
});
