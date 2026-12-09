import { expect, test, type Page, type Route } from "@playwright/test";
import { createWorkflowFixture } from "../../api/scripts/admin-workflow-fixture";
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
  const input = page.getByLabel("Batas waktu RSVP", { exact: true });
  const clear = page.getByRole("button", {
    name: "Kosongkan batas waktu RSVP",
  });
  const save = page.getByRole("button", {
    name: "Simpan perubahan",
    exact: true,
  });
  const children = page.getByLabel("Jumlah maksimal anak tambahan (wajib)", {
    exact: true,
  });
  const notes = page.getByLabel("Catatan internal", { exact: true });
  const saved = () =>
    fixture.prisma.invitation.findUniqueOrThrow({
      where: { id: invitationId },
    });
  let writes = 0;
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      new URL(request.url()).pathname ===
        `/api/admin/invitations/${invitationId}`
    )
      writes++;
  });
  await editBeforeHydration(page, path, async () => {
    await expect(input).toBeVisible();
    await expect(input).toBeEditable();
    await expect(clear).toBeDisabled();
  });
  await expect(input).toHaveValue("2027-06-01T18:30");
  const beforeInvalid = await saved();
  await clear.click();
  await expect(input).toHaveValue("");
  await children.focus();
  await expect(children).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  await page.keyboard.press("1");
  await notes.fill("Keep local notes through native validation");
  expect(
    await input.evaluate(
      (element: HTMLInputElement) =>
        element.validity.badInput && element.value === "",
    ),
  ).toBe(true);
  await expect(input).toHaveAttribute("aria-invalid", "false");
  await save.click();
  await expect(page.locator("#deadline-error")).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toBeFocused();
  await expect(notes).toHaveValue("Keep local notes through native validation");
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  expect(writes).toBe(0);
  expect(await saved()).toEqual(beforeInvalid);
  await input.fill("2027-06-01T18:30:45");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  expect(writes).toBe(0);
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(original);
  await expect(input).toBeFocused();
  await input.fill("2027-06-01T18:30");
  // Tab from the preceding field so Backspace clears the first date segment.
  await children.press("Tab");
  await expect(input).toBeFocused();
  await page.keyboard.press("Backspace");
  expect(
    await input.evaluate(
      (element: HTMLInputElement) =>
        element.validity.badInput && element.value === "",
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  expect(writes).toBe(0);
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(original);
  await page.reload();
  await expect(input).toHaveValue("2027-06-01T18:30");
  await page
    .getByLabel("Catatan internal", { exact: true })
    .fill("Preserve canonical precision");
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect((await saved()).rsvpDeadlineAt?.toISOString()).toBe(original);
  await page.goto(path);
  await expect(input).toHaveValue("2027-06-01T18:30");
  await clear.click();
  await input.fill("2027-06-02T00:15");
  const before = writes;
  await page
    .getByRole("button", { name: "Simpan perubahan", exact: true })
    .evaluate((button: HTMLButtonElement) => {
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
  await editBeforeHydration(page, path, async () => {
    await expect(input).toHaveValue("2027-06-02T00:15");
    await input.fill("2027-06-03T00:45");
    await expect(input).toHaveValue("2027-06-03T00:45");
  });
  await expect(input).toHaveValue("2027-06-03T00:45");
  await page
    .getByLabel("Catatan internal", { exact: true })
    .fill("Unrelated draft edit after hydration");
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
  await expect(input).toHaveValue("2027-06-03T00:45");
  expect(response.request().postDataJSON()).toMatchObject({
    rsvpDeadlineAt: "2027-06-02T17:45:00.000Z",
  });
  expect(writes - beforeRejectedRequest).toBe(1);
  expect(await saved()).toEqual(beforeRejection);
  await page.unroute(`**/api/admin/invitations/${invitationId}`);
  const beforeCorrection = writes;
  await input.fill("2027-06-03T01:00");
  await save.click();
  await expect(page).toHaveURL(
    new RegExp(`/invitations/${invitationId}\\?updated=1`),
  );
  expect(writes - beforeCorrection).toBe(1);
  const corrected = await saved();
  expect(corrected.rsvpDeadlineAt?.toISOString()).toBe(
    "2027-06-02T18:00:00.000Z",
  );
  await editBeforeHydration(page, path, async () => {
    // Wait for the HTML to finish parsing while hydration scripts are held.
    await expect
      .poll(() => page.evaluate(() => document.readyState))
      .toBe("interactive");
    await expect(input).toHaveValue("2027-06-03T01:00");
    // Tab from the preceding field enters the first native date segment.
    // Parsing can finish while the streamed input still has a hidden ancestor.
    await expect(children).toBeVisible();
    await children.focus();
    await expect(children).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(input).toBeFocused();
    await page.keyboard.press("Backspace");
    expect(
      await input.evaluate(
        (element: HTMLInputElement) =>
          element.validity.badInput && element.value === "",
      ),
    ).toBe(true);
  });
  const beforePartial = writes;
  expect(
    await input.evaluate((element: HTMLInputElement) => ({
      value: element.value,
      badInput: element.validity.badInput,
    })),
  ).toEqual({ value: "", badInput: true });
  await save.click();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toBeFocused();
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
  await clear.click();
  await expect(input).toHaveValue("");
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
  await expect(input).toHaveValue("");
});
