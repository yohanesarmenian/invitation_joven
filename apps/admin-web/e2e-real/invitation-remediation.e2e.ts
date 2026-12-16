import { randomUUID } from "node:crypto";
import {
  expect,
  test as base,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";
import { chooseRowAction } from "../e2e/helpers/row-menu";
import { openDetailTab } from "../e2e/helpers/detail-tab";

const origins = runnerOrigins();

const test = base.extend<{
  wedding: {
    fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
    ceremonySlug: string;
    unrelatedSlug: string;
    householdName: string;
  };
}>({
  wedding: async ({}, runTest) => {
    const fixture = await createWorkflowFixture();
    const ceremonySlug = `ceremony-${randomUUID()}`;
    const unrelatedSlug = `unrelated-${randomUUID()}`;
    const householdName = `Synthetic two-session household ${randomUUID()}`;
    try {
      await runTest({ fixture, ceremonySlug, unrelatedSlug, householdName });
    } finally {
      // Playwright fixture teardown has its own budget after a test timeout.
      // Resolve only this test's records, even if a create response was lost.
      const [invitations, events] = await Promise.all([
        fixture.prisma.invitation.findMany({
          where: { displayName: householdName },
          select: { id: true },
        }),
        fixture.prisma.event.findMany({
          where: { slug: { in: [ceremonySlug, unrelatedSlug] } },
          select: { id: true },
        }),
      ]);
      await fixture.cleanup({
        additionalInvitationIds: invitations.map(({ id }) => id),
        additionalEventIds: events.map(({ id }) => id),
      });
    }
  },
});

async function openInvitation(page: Page, credential: string) {
  await page.goto(`${origins.invitation}/i/${credential}`);
  await page
    .getByRole("button", { name: "Buka undangan", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Lanjut tanpa musik", exact: true })
    .click();
  await expect(page.locator(".invitation-opening-flow")).toHaveAttribute(
    "data-stage",
    "content",
  );
}

test("legacy wishes stay private until their author publishes, and edits update the shared gallery", async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createWorkflowFixture();
  try {
    const guest = await fixture.household("Synthetic invitation author", {
      pending: true,
    });
    const viewer = await fixture.household("Synthetic gallery reader", {
      pending: true,
    });
    const blocked = await fixture.household("Synthetic legacy collection", {
      pending: true,
    });
    const legacy = "Synthetic private legacy text";
    const oldName = "Private legacy signature";
    const blockedTexts = ["Private earlier message", "Private later message"];
    await fixture.prisma.guestMessage.createMany({
      data: [
        { invitationId: guest.id, message: legacy, authorName: oldName },
        ...blockedTexts.map((message) => ({
          invitationId: blocked.id,
          message,
        })),
      ],
    });
    const gallery = page.getByRole("region", {
      name: "Galeri ucapan",
      exact: true,
    });
    const edit = page.getByRole("button", { name: "Ubah ucapan", exact: true });
    const compose = page.getByRole("button", {
      name: "Tulis ucapan",
      exact: true,
    });
    await openInvitation(page, viewer.publicCredential);
    await expect(compose).toBeVisible();
    await expect(gallery.getByRole("listitem")).toHaveCount(0);
    await openInvitation(page, blocked.publicCredential);
    await expect(page.getByText(/beberapa ucapan lama/i)).toBeVisible();
    await expect(edit).toHaveCount(0);
    await expect(compose).toHaveCount(0);
    await expect(gallery.getByRole("listitem")).toHaveCount(0);

    await openInvitation(page, guest.publicCredential);
    for (const width of [320, 390, 430, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const title = page.locator("#invitation-hero-title");
      const geometry = await title.evaluate(async (element) => {
        await document.fonts.ready;
        const parts = Array.from(element.children, (child) => {
          const text = document.createRange();
          text.selectNodeContents(child);
          return {
            line: child.getBoundingClientRect().toJSON(),
            text: text.getBoundingClientRect().toJSON(),
          };
        });
        return {
          parts,
          fits: document.documentElement.scrollWidth <= innerWidth + 1,
        };
      });
      expect(geometry.fits).toBe(true);
      expect(geometry.parts).toHaveLength(3);
      const [firstName, ampersand, secondName] = geometry.parts;
      for (const { text } of geometry.parts) {
        expect(text.left).toBeGreaterThanOrEqual(0);
        expect(text.right).toBeLessThanOrEqual(width);
      }
      if (width < 700) {
        expect(firstName!.line.bottom).toBeLessThanOrEqual(ampersand!.line.top);
        expect(ampersand!.line.bottom).toBeLessThanOrEqual(
          secondName!.line.top,
        );
        for (const { text } of geometry.parts) {
          expect(
            Math.abs((text.left + text.right) / 2 - width / 2),
          ).toBeLessThanOrEqual(2);
        }
      } else {
        expect(firstName!.text.right).toBeLessThan(ampersand!.text.left);
        expect(ampersand!.text.right).toBeLessThan(secondName!.text.left);
        expect(
          Math.abs(firstName!.text.top - secondName!.text.top),
        ).toBeLessThanOrEqual(2);
      }
      await page.locator(".invitation-hero").screenshot({
        path: testInfo.outputPath(`hero-${width}.png`),
      });
    }

    const dialog = page.getByRole("dialog");
    const text = dialog.getByRole("textbox", {
      name: "Ucapan Anda",
      exact: true,
    });
    const save = dialog.getByRole("button", {
      name: "Simpan perubahan",
      exact: true,
    });
    await edit.click();
    await expect(text).toHaveValue(legacy);
    await expect(save).toBeDisabled();
    // Cancelling a private legacy edit cannot opt its author into the gallery.
    await dialog.getByRole("button", { name: "Batal", exact: true }).click();
    await expect(gallery.getByRole("listitem")).toHaveCount(0);
    await edit.click();
    const longWish =
      "Synthetic wedding wish. ".repeat(9) + "Visible final sentence.";
    await text.fill(longWish);
    await dialog
      .getByRole("radio", { name: "Nama undangan", exact: true })
      .check();
    await dialog.getByRole("checkbox", { name: /setuju/i }).check();
    await save.click();
    await expect(dialog).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 900 });
    await openInvitation(page, viewer.publicCredential);
    await expect(gallery.getByRole("listitem")).toHaveCount(1);
    await expect(gallery.getByText(guest.name, { exact: true })).toBeVisible();
    await expect(page.getByText(oldName, { exact: true })).toHaveCount(0);
    await expect(gallery.getByText(longWish, { exact: true })).toHaveCount(0);
    await gallery.getByRole("button", { name: "Baca selengkapnya" }).click();
    await expect(gallery.getByText(longWish, { exact: true })).toBeVisible();
    await gallery
      .getByRole("button", { name: "Tampilkan lebih sedikit" })
      .click();
    const endpoint = (credential: string) =>
      `${origins.api}/api/public/invitations/${credential}/wishes`;
    const secondCard = "A second synthetic gallery card";
    expect(
      (
        await request.put(endpoint(viewer.publicCredential), {
          data: {
            message: secondCard,
            nameMode: "ANONYMOUS",
            expectedRevision: 0,
            submissionId: randomUUID(),
          },
        })
      ).status(),
    ).toBe(200);
    await openInvitation(page, guest.publicCredential);
    await expect(gallery.getByRole("listitem")).toHaveCount(2);
    const track = gallery.getByRole("list");
    await gallery.getByRole("button", { name: "Ucapan berikutnya" }).click();
    await expect
      .poll(() => track.evaluate((node) => node.scrollLeft))
      .toBeGreaterThan(0);
    await gallery.getByRole("button", { name: "Ucapan sebelumnya" }).click();
    await expect
      .poll(() => track.evaluate((node) => node.scrollLeft))
      .toBeLessThanOrEqual(1);

    await edit.click();
    const privateDraft = "Synthetic revised wish";
    await text.fill(privateDraft);
    await dialog
      .getByRole("radio", { name: "Tanpa nama", exact: true })
      .check();
    // A second client saves first. The original editor must not silently overwrite it.
    const canonical = (
      await (await request.get(endpoint(guest.publicCredential))).json()
    ).own;
    const concurrent = "Concurrent synthetic edit";
    expect(
      (
        await request.put(endpoint(guest.publicCredential), {
          data: {
            message: concurrent,
            nameMode: "CUSTOM",
            authorName: "Secondary author",
            expectedRevision: canonical.revision,
            submissionId: randomUUID(),
          },
        })
      ).status(),
    ).toBe(200);
    await save.click();
    await expect(dialog.getByText(concurrent, { exact: true })).toBeVisible();
    await expect(text).toHaveValue(privateDraft);
    await dialog
      .getByRole("button", { name: "Gunakan draf saya", exact: true })
      .click();
    await save.click();
    await expect(dialog).toHaveCount(0);

    await openInvitation(page, viewer.publicCredential);
    const edited = gallery
      .getByRole("listitem")
      .filter({ hasText: privateDraft });
    await expect(edited.getByText("Tanpa nama", { exact: true })).toBeVisible();
    await expect(gallery.getByText(guest.name, { exact: true })).toHaveCount(0);
    const state = await (
      await request.get(endpoint(viewer.publicCredential))
    ).json();
    expect(state.own.message).toBe(secondCard);
    expect(state.cards).toHaveLength(2);
    expect(state.cards).toContainEqual({
      message: privateDraft,
      authorName: null,
    });
    expect(
      await fixture.prisma.guestMessage.count({
        where: { invitationId: guest.id },
      }),
    ).toBe(1);
    expect(
      await fixture.prisma.guestMessage.count({
        where: { invitationId: blocked.id },
      }),
    ).toBe(2);
  } finally {
    await fixture.cleanup();
  }
});

async function captureSessionPicker(
  page: Page,
  picker: Locator,
  tag: string,
  testInfo: TestInfo,
) {
  for (const width of [320, 375, 384, 412, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
    for (const card of await picker
      .getByTestId("wedding-session-option")
      .all()) {
      const box = await card.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    if ([320, 768, 1280].includes(width)) {
      await picker.screenshot({
        path: testInfo.outputPath(`${tag}-sessions-${width}.png`),
      });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("OWNER assigns wedding sessions and RSVP preserves named guests, counts and dietary edits", async ({
  page,
  browser,
  request,
  wedding: { fixture, ceremonySlug, unrelatedSlug, householdName },
}, testInfo) => {
  const guestContext = await browser.newContext({
    viewport: { width: 375, height: 900 },
  });
  try {
    const receptionOnly = await fixture.household("Synthetic reception only", {
      pending: true,
    });
    const ceremonyOnly = await fixture.household("Synthetic ceremony only", {
      pending: true,
    });
    const receptionName = "Resepsi";
    const ceremonyName = "Pemberkatan";
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(`${origins.admin}/`);
    await page.goto("/events");
    const pickEvent = (name: string) =>
      chooseRowAction(
        page.getByRole("row").filter({
          has: page.getByRole("rowheader").getByText(name, { exact: true }),
        }),
        "Ubah",
      );
    await pickEvent(fixture.event.name);
    await page.getByLabel("Nama acara").fill(receptionName);
    await page.getByRole("button", { name: "Simpan perubahan" }).click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Acara disimpan." })
        .last(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Buat acara", exact: true }).click();
    await page.getByLabel("Nama acara").fill(ceremonyName);
    await page
      .getByLabel("Kode acara (slug)", { exact: true })
      .fill(ceremonySlug);
    await page.getByLabel("Nama tempat").fill("Synthetic ceremony venue");
    await page
      .getByLabel("Alamat (opsional)", { exact: true })
      .fill("Synthetic ceremony address");
    await page.getByRole("button", { name: "Simpan acara" }).click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Acara disimpan." })
        .last(),
    ).toBeVisible();
    // The first save's toast can still be on screen, so wait for the row itself.
    await expect
      .poll(() =>
        fixture.prisma.event.findUnique({ where: { slug: ceremonySlug } }),
      )
      .not.toBeNull();
    const ceremony = await fixture.prisma.event.findUniqueOrThrow({
      where: { slug: ceremonySlug },
    });
    const ceremonyMap =
      "https://www.google.com/maps/search/?api=1&query=Synthetic+North";
    const receptionMap =
      "https://www.google.com/maps/search/?api=1&query=Synthetic+South";
    await fixture.prisma.event.update({
      where: { id: ceremony.id },
      data: {
        startsAt: new Date("2027-01-02T03:00:00Z"),
        endsAt: new Date("2027-01-02T05:00:00Z"),
        googleMapsUrl: ceremonyMap,
      },
    });
    await fixture.prisma.event.update({
      where: { id: fixture.event.id },
      data: { googleMapsUrl: receptionMap },
    });
    await fixture.prisma.invitationEvent.updateMany({
      where: { invitationId: ceremonyOnly.id },
      data: { eventId: ceremony.id },
    });
    await page.reload();
    await pickEvent(ceremonyName);
    await expect(page.getByLabel("Nama tempat")).toHaveValue(
      "Synthetic ceremony venue",
    );
    await page.keyboard.press("Escape");
    await pickEvent(receptionName);
    await expect(page.getByLabel("Nama acara")).toHaveValue(receptionName);
    await expect(page.getByLabel("Nama tempat")).toHaveValue("Synthetic venue");
    const unrelated = await fixture.prisma.event.create({
      data: {
        name: "Synthetic ineligible session",
        slug: unrelatedSlug,
        displayOrder: 5,
      },
    });
    const catering = async () => {
      const response = await page.request.get(
        "/api/admin/reports/catering/live",
      );
      expect(response.status()).toBe(200);
      return (await response.json()).totals;
    };
    const reportBefore = await catering();
    await page.goto("/invitations/new");
    await expect(
      page.getByRole("group", { name: "Acara", exact: true }),
    ).toBeVisible();
    const ceremonyOption = page.getByRole("checkbox", {
      name: ceremonyName,
      exact: true,
    });
    const receptionOption = page.getByRole("checkbox", {
      name: receptionName,
      exact: true,
    });
    await expect(ceremonyOption).not.toBeChecked();
    await expect(receptionOption).not.toBeChecked();
    const sessionPicker = page.getByRole("group", {
      name: "Acara",
      exact: true,
    });
    const third = sessionPicker.getByRole("checkbox", {
      name: unrelated.name,
      exact: true,
    });
    await expect(
      sessionPicker.getByText("Tanggal dan jam mulai belum diisi"),
    ).toBeVisible();
    await expect(sessionPicker.getByText("Lokasi belum diisi")).toBeVisible();
    await expect(
      sessionPicker.getByText(/2 Jan 2027.*10\.00.*12\.00 WIB/),
    ).toBeVisible();
    await expect(ceremonyOption).toBeEnabled();
    await ceremonyOption.focus();
    await page.keyboard.press("Space");
    await expect(ceremonyOption).toBeChecked();
    await receptionOption.check();
    await expect(third).toBeDisabled();
    await expect(sessionPicker.getByRole("status")).toHaveText(
      "2 dari 2 dipilih",
    );
    await receptionOption.uncheck();
    await third.check();
    await expect(receptionOption).toBeDisabled();
    await third.uncheck();
    await receptionOption.check();
    const review = page.getByRole("region", { name: "Periksa undangan" });
    await expect(review).toContainText(ceremonyName);
    await expect(review).toContainText(receptionName);
    await expect(review).not.toContainText(unrelated.name);

    await captureSessionPicker(page, sessionPicker, "create", testInfo);
    await page.locator("#invitee-0").fill("Synthetic Named A");
    await page.getByRole("button", { name: "Tambah tamu" }).click();
    await page.locator("#invitee-1").fill("Synthetic Named B");
    await page.getByText("Nama undangan (opsional)", { exact: true }).click();
    await page.getByLabel("Nama undangan", { exact: true }).fill(householdName);
    await page
      .getByText("Sapaan, pendamping, anak, dan batas waktu RSVP", {
        exact: true,
      })
      .click();
    await page.getByLabel("Izinkan satu pendamping").check();
    await page
      .getByRole("button", { name: "Buat undangan", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Undangan berhasil dibuat",
        exact: true,
      }),
    ).toBeVisible();
    const invitation = await fixture.prisma.invitation.findFirstOrThrow({
      where: { displayName: householdName },
      include: { invitees: true, invitationEvents: true },
    });
    const eventIds = [ceremony.id, fixture.event.id];
    expect(
      invitation.invitationEvents.map((entry) => entry.eventId).sort(),
    ).toEqual([...eventIds].sort());
    const link = await page
      .getByLabel("Tautan undangan", { exact: true })
      .inputValue();
    expect(new URL(link).origin === origins.invitation).toBe(true);
    const credential = new URL(link).pathname.split("/").at(-1)!;
    const beforeEligibility = () =>
      fixture.prisma.invitationEvent.findMany({
        where: { invitationId: receptionOnly.id },
        select: { eventId: true },
      });
    expect(await beforeEligibility()).toEqual([{ eventId: fixture.event.id }]);
    const guest = await guestContext.newPage();
    const rsvpUrl = (value: string) =>
      `${origins.api}/api/public/invitations/${value}/rsvp`;
    const readRsvp = async () => {
      const result = await request.get(rsvpUrl(credential));
      expect(result.status()).toBe(200);
      return (await result.json()).rsvp;
    };
    await openInvitation(guest, credential);
    await expect(
      guest.getByRole("heading", { name: ceremonyName, exact: true }),
    ).toBeVisible();
    await expect(
      guest.getByRole("heading", { name: receptionName, exact: true }),
    ).toBeVisible();
    await expect(guest.getByText(unrelated.name, { exact: true })).toHaveCount(
      0,
    );
    const maps = guest.getByRole("link", {
      name: "Buka di Google Maps",
      exact: true,
    });
    await expect(maps).toHaveCount(2);
    expect(
      await maps.evaluateAll((links) =>
        links.map((link) => link.getAttribute("href")).sort(),
      ),
    ).toEqual([ceremonyMap, receptionMap].sort());
    const ceremonyGuest = await guestContext.newPage();
    await openInvitation(ceremonyGuest, ceremonyOnly.publicCredential);
    await expect(
      ceremonyGuest.getByRole("heading", { name: ceremonyName, exact: true }),
    ).toBeVisible();
    await expect(
      ceremonyGuest.getByRole("heading", {
        name: receptionName,
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      ceremonyGuest.getByRole("link", {
        name: "Buka di Google Maps",
        exact: true,
      }),
    ).toHaveAttribute("href", ceremonyMap);

    const namedA = guest.getByRole("radio", {
      name: "Synthetic Named A",
      exact: true,
    });
    const namedB = guest.getByRole("radio", {
      name: "Synthetic Named B",
      exact: true,
    });
    const withPlusOne = guest.getByRole("radio", {
      name: "Saya hadir bersama pendamping",
      exact: true,
    });
    const alone = guest.getByRole("radio", {
      name: "Saya hadir sendiri",
      exact: true,
    });
    const bothSessions = guest.getByRole("radio", {
      name: "Kedua sesi",
      exact: true,
    });
    await guest
      .getByRole("radio", { name: "Dengan senang hati hadir" })
      .check();
    await bothSessions.check();
    await alone.check();
    await namedB.check();
    await guest
      .getByRole("button", { name: "Kirim RSVP", exact: true })
      .click();
    const savedCard = guest.getByRole("region", {
      name: "Konfirmasi RSVP Anda",
    });
    await expect(savedCard).toBeVisible();
    await expect(
      savedCard.getByText("Synthetic Named B", { exact: true }),
    ).toHaveCount(0);
    const first = await readRsvp();
    const namedId = invitation.invitees.find(
      ({ fullName }) => fullName === "Synthetic Named B",
    )!.id;
    expect(first).toMatchObject({
      version: 1,
      attendeeQuantityTotal: 1,
      attendees: [{ type: "NAMED_INVITEE", inviteeId: namedId, quantity: 1 }],
      eventSelections: expect.arrayContaining(
        eventIds.map((eventId) => ({
          eventId,
          attending: true,
          expectedAttendeeCount: 1,
        })),
      ),
    });
    const edit = () =>
      guest.getByRole("button", { name: "Ubah konfirmasi" }).click();
    const save = () =>
      guest
        .getByRole("button", { name: "Simpan perubahan", exact: true })
        .click();
    const dietary = guest.getByLabel(
      "Kebutuhan dan preferensi makanan (opsional)",
    );
    await edit();
    await expect(namedA).not.toBeChecked();
    await expect(namedB).toBeChecked();
    await withPlusOne.check();
    await save();
    await expect(
      savedCard.getByText(ceremony.name, { exact: true }),
    ).toBeVisible();
    const withCompanion = await readRsvp();
    expect(
      withCompanion.attendees.map((item: { type: string }) => item.type).sort(),
    ).toEqual(["NAMED_INVITEE", "PLUS_ONE"]);
    expect(withCompanion.eventSelections).toEqual(
      expect.arrayContaining([
        { eventId: ceremony.id, attending: true, expectedAttendeeCount: 2 },
        {
          eventId: fixture.event.id,
          attending: true,
          expectedAttendeeCount: 2,
        },
      ]),
    );
    await edit();
    await alone.check();
    await expect(namedB).toBeChecked();
    await expect(bothSessions).toBeChecked();
    await save();
    await expect(
      savedCard.getByText(ceremony.name, { exact: true }),
    ).toBeVisible();
    await edit();
    await dietary.fill("Synthetic no peanuts");
    await save();
    await expect(
      guest.getByText("Catatan makanan: Synthetic no peanuts", {
        exact: true,
      }),
    ).toBeVisible();
    const latest = await readRsvp();
    expect(latest).toMatchObject({
      version: 4,
      dietaryNotes: "Synthetic no peanuts",
      attendees: first.attendees,
      eventSelections: first.eventSelections,
    });
    const db = await fixture.prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: invitation.id },
      include: { attendees: true, eventSelections: true },
    });
    expect(db).toMatchObject({
      version: 4,
      dietaryNotes: latest.dietaryNotes,
    });
    expect(db.attendees).toHaveLength(1);
    expect(db.attendees[0]).toMatchObject({
      inviteeId: namedId,
      attendeeType: "NAMED_INVITEE",
      quantity: 1,
    });
    expect(db.eventSelections).toHaveLength(2);
    expect(db.eventSelections).toEqual(
      expect.arrayContaining(
        eventIds.map((eventId) =>
          expect.objectContaining({
            eventId,
            attending: true,
            expectedAttendeeCount: 1,
          }),
        ),
      ),
    );
    expect(
      await fixture.prisma.checkinRecord.count({
        where: { invitationId: invitation.id },
      }),
    ).toBe(0);
    const stale = await request.put(rsvpUrl(credential), {
      data: {
        status: "ACCEPTED",
        attendees: first.attendees,
        eventSelections: first.eventSelections,
        dietaryNotes: "Ignored stale edit",
        expectedVersion: 1,
      },
    });
    expect(stale.status()).toBe(409);
    expect(await readRsvp()).toEqual(latest);
    await openInvitation(guest, credential);
    await expect(
      savedCard.getByText(ceremony.name, { exact: true }),
    ).toBeVisible();
    await expect(
      savedCard.getByText("Synthetic Named B", { exact: true }),
    ).toHaveCount(0);
    await expect(
      guest.getByText("Catatan makanan: Synthetic no peanuts", {
        exact: true,
      }),
    ).toBeVisible();
    await page.goto(`/rsvps/${db.id}`);
    await expect(
      page.getByText("Synthetic no peanuts", { exact: true }).first(),
    ).toBeVisible();
    const reportAfter = await catering();
    expect(reportAfter.households - reportBefore.households).toBe(1);
    expect(reportAfter.namedInvitees - reportBefore.namedInvitees).toBe(2);
    expect(reportAfter.events).toEqual(
      expect.arrayContaining(
        eventIds.map((id) =>
          expect.objectContaining({ id, rsvpExpected: 1, actual: 0 }),
        ),
      ),
    );
    const receptionGuest = await guestContext.newPage();
    await openInvitation(receptionGuest, receptionOnly.publicCredential);
    await expect(
      receptionGuest.getByRole("heading", {
        name: ceremonyName,
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      receptionGuest.getByRole("link", {
        name: "Buka di Google Maps",
        exact: true,
      }),
    ).toHaveAttribute("href", receptionMap);
    await receptionGuest
      .getByRole("radio", { name: "Dengan senang hati hadir" })
      .check();
    await expect(
      receptionGuest.getByText("Sesi untuk undangan ini:"),
    ).toContainText("Resepsi");
    await expect(
      receptionGuest.getByRole("radio", {
        name: "Pemberkatan",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      receptionGuest.getByRole("radio", {
        name: "Saya hadir bersama pendamping",
      }),
    ).toHaveCount(0);
    const receptionInvitee = await fixture.prisma.invitee.findFirstOrThrow({
      where: { invitationId: receptionOnly.id },
    });
    const ownerInvitee = {
      type: "NAMED_INVITEE",
      inviteeId: receptionInvitee.id,
      quantity: 1,
    };
    for (const [attendees, eventId, code] of [
      [
        [ownerInvitee, { type: "PLUS_ONE", quantity: 1 }],
        fixture.event.id,
        "PLUS_ONE_NOT_ALLOWED",
      ],
      [[ownerInvitee], ceremony.id, "EVENT_NOT_ALLOWED"],
      [[ownerInvitee], unrelated.id, "EVENT_NOT_ALLOWED"],
      [
        [{ type: "NAMED_INVITEE", inviteeId: namedId, quantity: 1 }],
        fixture.event.id,
        "RSVP_ATTENDEE_INVALID",
      ],
    ] as const) {
      const result = await request.put(
        rsvpUrl(receptionOnly.publicCredential),
        {
          data: {
            status: "ACCEPTED",
            attendees,
            eventSelections: [
              { eventId, expectedAttendeeCount: 1, attending: true },
            ],
            expectedVersion: null,
            dietaryNotes: null,
          },
        },
      );
      expect(result.status()).toBe(422);
      expect((await result.json()).error.code).toBe(code);
    }
    expect(
      await fixture.prisma.rSVP.count({
        where: { invitationId: receptionOnly.id },
      }),
    ).toBe(0);
    await page.goto(`/invitations/${receptionOnly.id}`);
    await openDetailTab(page, "Tamu");
    await page.getByRole("checkbox", { name: /Pemberkatan/ }).check();
    await page.getByRole("button", { name: "Simpan pilihan acara" }).click();
    await expect(
      page
        .locator("[data-sonner-toast]")
        .filter({ hasText: "Pilihan acara disimpan." }),
    ).toBeVisible();
    await expect
      .poll(async () =>
        (await beforeEligibility()).map(({ eventId }) => eventId).sort(),
      )
      .toEqual([...eventIds].sort());
    await page.reload();
    await openDetailTab(page, "Tamu");
    await expect(
      page.getByRole("checkbox", { name: /Pemberkatan/ }),
    ).toBeChecked();

    await fixture.prisma.invitationEvent.create({
      data: { invitationId: receptionOnly.id, eventId: unrelated.id },
    });
    await page.reload();
    await openDetailTab(page, "Tamu");
    const eligibility = page.getByRole("region", {
      name: "Acara dalam undangan ini",
      exact: true,
    });
    const proposedSessions = eligibility.getByRole("group", {
      name: "Pilihan acara baru",
    });
    const legacyThird = proposedSessions.getByRole("checkbox", {
      name: unrelated.name,
      exact: true,
    });
    const saveEligibility = page.getByRole("button", {
      name: "Simpan pilihan acara",
      exact: true,
    });
    await expect(legacyThird).toBeChecked();
    await expect(saveEligibility).toBeDisabled();
    await expect(
      page.getByText("Undangan ini memiliki lebih dari dua acara", {
        exact: false,
      }),
    ).toBeVisible();
    await captureSessionPicker(page, eligibility, "legacy-edit", testInfo);

    let writes = 0;
    await page.route("**/api/admin/invitations/*/events", async (route) => {
      writes++;
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort("failed");
    });
    await legacyThird.uncheck();
    await expect(saveEligibility).toBeEnabled();
    await saveEligibility.click();
    await expect(
      page.getByText("Perubahan acara mungkin sudah tersimpan.", {
        exact: false,
      }),
    ).toBeVisible();
    await expect(saveEligibility).toBeDisabled();
    await eligibility
      .getByRole("link", { name: "Muat ulang detail terbaru", exact: true })
      .click();
    await expect(legacyThird).not.toBeChecked();
    await expect(
      page.getByText("Undangan ini memiliki lebih dari dua acara", {
        exact: false,
      }),
    ).toHaveCount(0);
    expect(writes).toBe(1);
    expect(
      (await beforeEligibility()).map(({ eventId }) => eventId).sort(),
    ).toEqual([...eventIds].sort());
  } finally {
    await guestContext.close();
  }
});
