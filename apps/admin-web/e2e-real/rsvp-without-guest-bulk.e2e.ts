import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import { runnerOrigins } from "./origins";

const origins = runnerOrigins();

async function cateringExpected(page: Page, eventId: string) {
  const response = await page.request.get("/api/admin/reports/catering/live");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    totals: { events: { id: string; rsvpExpected: number }[] };
  };
  return body.totals.events.find((event) => event.id === eventId)?.rsvpExpected;
}

test("OWNER marks pending households Tanpa RSVP in bulk; answered and ordinary households keep theirs", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const fixture = await createWorkflowFixture();
  const { prisma } = fixture;
  const code = randomUUID().slice(0, 8);
  try {
    const couple = await fixture.household(`TRB ${code} Berdua`, {
      pending: true,
      plusOne: true,
    });
    const single = await fixture.household(`TRB ${code} Sendiri`, {
      pending: true,
    });
    const answered = await fixture.household(`TRB ${code} Sudah`);
    const ordinary = await fixture.household(`TRB ${code} Biasa`, {
      pending: true,
    });
    const answeredBefore = await prisma.rSVP.findUniqueOrThrow({
      where: { invitationId: answered.id },
    });

    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
    await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(`${origins.admin}/`);
    const before = (await cateringExpected(page, fixture.event.id)) ?? 0;

    await page.goto(`/invitations?search=${encodeURIComponent(`TRB ${code}`)}`);
    for (const { name } of [couple, single, answered])
      await page.getByRole("checkbox", { name: `Pilih ${name}` }).check();
    await page.getByRole("button", { name: "Atur RSVP", exact: true }).click();
    await page.getByRole("menuitem", { name: "Tanpa RSVP dari tamu…" }).click();

    const dialog = page.getByRole("dialog", { name: "Tanpa RSVP dari tamu" });
    await expect(dialog.locator("[data-rsvp-skipped]")).toContainText(
      `${answered.name}: Sudah ada jawaban RSVP`,
    );
    const coupleGroup = dialog.getByRole("group", { name: couple.name });
    await coupleGroup.getByLabel("Pasangan hadir").check();
    const sessionCount = coupleGroup.getByLabel(
      `Jumlah tamu ${fixture.event.name}`,
    );
    await expect(sessionCount).toHaveValue("2");
    await dialog.getByRole("button", { name: "Periksa", exact: true }).click();
    const confirm = page.getByRole("dialog", {
      name: "Periksa sebelum menyimpan",
    });
    await confirm
      .getByRole("button", { name: "Simpan 2 undangan", exact: true })
      .click();
    const result = page.getByRole("dialog", { name: "Hasil Tanpa RSVP" });
    await expect(result).toContainText(
      "2 undangan disimpan tanpa RSVP dari tamu.",
    );

    for (const [household, count] of [
      [couple, 2],
      [single, 1],
    ] as const) {
      const saved = await prisma.rSVP.findUniqueOrThrow({
        where: { invitationId: household.id },
        select: {
          status: true,
          guestSelfServiceDisabled: true,
          eventSelections: {
            select: {
              eventId: true,
              attending: true,
              expectedAttendeeCount: true,
            },
          },
          changes: { select: { action: true, overrideReason: true } },
        },
      });
      expect(saved).toEqual({
        status: "ACCEPTED",
        guestSelfServiceDisabled: true,
        eventSelections: [
          {
            eventId: fixture.event.id,
            attending: true,
            expectedAttendeeCount: count,
          },
        ],
        changes: [
          { action: "OWNER_OVERRIDE", overrideReason: "Tanpa RSVP (massal)" },
        ],
      });
      const url = `${origins.api}/api/public/invitations/${household.publicCredential}`;
      const guestRead = await request.get(`${url}/rsvp`);
      expect(guestRead.status()).toBe(422);
      expect((await guestRead.json()).error.code).toBe("RSVP_NOT_REQUIRED");
      expect(
        (await (await request.get(url)).json()).invitation.rsvpRequired,
      ).toBe(false);
      expect(
        (
          await page.request.get(
            `/api/admin/invitations/${household.id}/reminders`,
          )
        ).status(),
      ).toBe(409);
    }
    expect(await cateringExpected(page, fixture.event.id)).toBe(before + 3);

    expect(
      await prisma.rSVP.findUniqueOrThrow({
        where: { invitationId: answered.id },
      }),
    ).toEqual(answeredBefore);
    expect(
      await prisma.rSVP.findUnique({ where: { invitationId: ordinary.id } }),
    ).toBeNull();
    expect(
      (
        await request.get(
          `${origins.api}/api/public/invitations/${ordinary.publicCredential}/rsvp`,
        )
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.get(
          `/api/admin/invitations/${ordinary.id}/reminders`,
        )
      ).status(),
    ).toBe(200);
  } finally {
    await fixture.cleanup();
  }
});
