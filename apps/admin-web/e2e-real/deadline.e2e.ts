import { expect, test, type Page, type Route } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
import {
  clearWibDateTime,
  expectWibDateTime,
  setWibDateTime,
  wibDateTimeField,
} from "../e2e/helpers/wib-date-time";
import { runnerOrigins } from "./origins";
let fixture: Awaited<ReturnType<typeof createWorkflowFixture>>;
let invitationId: string;
const original = "2027-06-01T11:30:45.678Z";

async function editBeforeHydration(
  page: Page,
  path: string,
  edit: () => Promise<void>,
) {
  const scripts = /\/_next\/static\/[^?]+\.js(?:\?|$)/;
  let heldScripts = 0;
  const gate = Promise.withResolvers<void>();
  const hold = async (route: Route) => {
    heldScripts++;
    await gate.promise;
    await route.continue();
  };
  await page.route(scripts, hold);
  try {
    await page.goto(path, { waitUntil: "commit" });
    await expect.poll(() => heldScripts).toBeGreaterThan(0);
    await edit();
  } finally {
    gate.resolve();
    await page.waitForLoadState("load");
    await page.unroute(scripts, hold);
  }
}

test.beforeAll(async () => {
  fixture = await createWorkflowFixture();
  const household = await fixture.household(
    "Deadline precision browser household",
    { pending: true },
  );
  invitationId = household.id;
  await fixture.prisma.invitation.update({
    where: { id: invitationId },
    data: { rsvpDeadlineAt: new Date(original) },
  });
});
test.afterAll(async () => {
  await fixture?.cleanup();
});

test("deadline invalid input never mutates PostgreSQL and untouched timestamps valid minutes and clear persist", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(fixture.owner.email);
  await page.getByLabel("Kata sandi", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(new URL("/", runnerOrigins().admin).href);
  const path = `/invitations/${invitationId}/edit`;
  const DEADLINE = "Batas waktu RSVP";
  const deadline = wibDateTimeField(page, DEADLINE);
  const save = page.getByRole("button", {
    name: "Simpan perubahan",
    exact: true,
  });
  const notes = page.getByLabel("Catatan internal", { exact: true });
  const saved = () =>
    fixture.prisma.invitation.findUniqueOrThrow({
      where: { id: invitationId },
    });
  const disabledUntilHydrated = async (value: string) => {
    // The section starts closed. Check its visible summary and the mounted SSR controls before hydration.
    await expect(page.locator("#deadline-notes-value")).toBeVisible();
    await expect(page.locator("#deadline-notes-value")).toContainText(value);
    const field = page.locator('[aria-labelledby="deadline-label"]');
    await expect(field.locator("#deadline")).toHaveText(value);
    for (const control of [
      field.locator("#deadline"),
      field.locator('input[aria-label="Jam (WIB)"]'),
      field.locator("button[title]"),
    ])
      await expect(control).toBeDisabled();
  };
  let writes = 0;
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      new URL(request.url()).pathname ===
        `/api/admin/invitations/${invitationId}`
    )
      writes++;
  });
  await editBeforeHydration(page, path, () =>
    disabledUntilHydrated("1 Jun 2027"),
  );
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await expect(deadline.date).toBeEnabled();
  const beforeInvalid = await saved();
  // A time without a date is incomplete.
  await clearWibDateTime(page, DEADLINE);
  await expectWibDateTime(page, DEADLINE, "");
  await deadline.time.fill("1");
  await notes.fill("Keep local notes through validation");
  await save.click();
  await expect(page.locator("#deadline-error")).toBeVisible();
  await expect(deadline.date).toHaveAttribute("aria-invalid", "true");
  await expect(deadline.date).toBeFocused();
  await expect(notes).toHaveValue("Keep local notes through validation");
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  expect(writes).toBe(0);
  expect(await saved()).toEqual(beforeInvalid);
  // Seconds are not a valid minute.
  await setWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await deadline.time.fill("18.30.45");
  await save.click();
  await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
  await expect(deadline.time).toBeFocused();
  expect(writes).toBe(0);
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(original);
  await page.reload();
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await notes.fill("Preserve canonical precision");
  await save.click();
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(original);
  await page.goto(path);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, DEADLINE, "2027-06-01T18:30");
  await setWibDateTime(page, DEADLINE, "2027-06-02T00:15");
  const before = writes;
  await save.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect(writes - before).toBe(1);
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(
    "2027-06-01T17:15:00.000Z",
  );
  const beforeRejection = await saved();
  await page.route(
    `**/api/admin/invitations/${invitationId}`,
    async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      await route.fulfill({
        status: 400,
        json: {
          error: { code: "VALIDATION_ERROR", message: "Synthetic rejection" },
        },
      });
    },
  );
  await editBeforeHydration(page, path, () =>
    disabledUntilHydrated("2 Jun 2027"),
  );
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await setWibDateTime(page, DEADLINE, "2027-06-03T00:45");
  await notes.fill("Unrelated draft edit after hydration");
  const rejected = page.waitForResponse(
    (response) => response.request().method() === "PATCH",
  );
  const beforeRejectedRequest = writes;
  await save.click();
  const response = await rejected;
  expect(response.status()).toBe(400);
  await expect(
    page.getByRole("form", { name: "Ubah undangan" }).getByRole("alert"),
  ).toContainText("Perubahan ditolak.");
  await expectWibDateTime(page, DEADLINE, "2027-06-03T00:45");
  expect(response.request().postDataJSON()).toMatchObject({
    rsvpDeadlineAt: "2027-06-02T17:45:00.000Z",
  });
  expect(writes - beforeRejectedRequest).toBe(1);
  expect(await saved()).toEqual(beforeRejection);
  await page.unroute(`**/api/admin/invitations/${invitationId}`);
  const beforeCorrection = writes;
  await deadline.time.fill("01.00");
  await save.click();
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect(writes - beforeCorrection).toBe(1);
  const corrected = await saved();
  expect(corrected.rsvpDeadlineAt?.toISOString()).toBe(
    "2027-06-02T18:00:00.000Z",
  );
  await page.goto(path);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, DEADLINE, "2027-06-03T01:00");
  // A date without a time is incomplete.
  const beforePartial = writes;
  await deadline.time.fill("");
  await save.click();
  await expect(deadline.time).toHaveAttribute("aria-invalid", "true");
  await expect(deadline.time).toBeFocused();
  expect(writes).toBe(beforePartial);
  expect(await saved()).toEqual(corrected);
  const readBack = await page.request.get(
    `/api/admin/invitations/${invitationId}`,
  );
  expect(readBack.status()).toBe(200);
  expect(await readBack.json()).toMatchObject({
    invitation: {
      id: invitationId,
      rsvpDeadlineAt: corrected.rsvpDeadlineAt?.toISOString(),
    },
  });
  const beforeClear = writes;
  await clearWibDateTime(page, DEADLINE);
  await expectWibDateTime(page, DEADLINE, "");
  const clearing = page.waitForResponse(
    (response) => response.request().method() === "PATCH",
  );
  await save.click();
  const cleared = await clearing;
  expect(cleared.status()).toBe(200);
  expect(cleared.request().postDataJSON()).toMatchObject({
    rsvpDeadlineAt: null,
  });
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect((await saved()).rsvpDeadlineAt).toBeNull();
  expect(writes - beforeClear).toBe(1);
  await page.goto(path);
  await page
    .getByRole("button", { name: "Batas RSVP dan catatan", exact: true })
    .click();
  await expectWibDateTime(page, DEADLINE, "");
});
