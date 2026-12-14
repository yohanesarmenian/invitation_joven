import { expect, test } from "@playwright/test";
import { chooseRowAction } from "./helpers/row-menu";

test("invitee Edit cannot silently lose a click before detail hydration", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill("invitee-hydration@example.com");
  await page
    .getByLabel("Kata sandi", { exact: true })
    .fill("synthetic test password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Dashboard", exact: true }),
  ).toBeVisible();
  await page.goto("/invitations");
  const href = await page
    .getByRole("link", { name: "Household 01", exact: true })
    .getAttribute("href");
  let release!: () => void;
  const scripts = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/_next/static/**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith(".js")) await scripts;
    await route.continue();
  });
  try {
    await page.goto(href!, { waitUntil: "commit" });
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Household 01",
        exact: true,
      }),
    ).toBeVisible();
    // Guests live behind the Tamu tab, so that is the first click a user can lose.
    const guests = page.getByRole("tab", { name: "Tamu", exact: true });
    const initiallyEnabled = await guests.isEnabled();
    const info = test.info();
    info.annotations.push({
      type: "before-hydration",
      description: initiallyEnabled
        ? "Tamu tab enabled before handlers attached"
        : "Tamu tab disabled until handlers attach",
    });
    if (initiallyEnabled) await guests.click();
    release();
    await page.waitForLoadState("load");
    if (!initiallyEnabled) await guests.click();
    await expect(guests).toHaveAttribute("aria-selected", "true");
    await chooseRowAction(
      page.getByRole("row", { name: /Sample guest Dewasa Tidak ada/ }),
      "Ubah",
    );
    await expect(
      page.getByRole("form", { name: "Ubah tamu", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Nama lengkap", { exact: true })).toHaveValue(
      "Sample guest",
    );
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});
