import { expect, type Locator, type Page } from "@playwright/test";

// Chromium may hand focus to browser chrome at a tab boundary. The underlying
// Admin workspace must remain inert until the modal is dismissed.
export async function checkConfirmationKeyboard(
  page: Page,
  trigger: Locator,
  name: string,
  // Row menus open the dialog from a menu item; focus still returns to the trigger.
  open: () => Promise<void> = () => trigger.click(),
) {
  await open();
  // Most headings ask the question ("Ubah RSVP?") and the confirm button repeats it without "?".
  const dialog = page.getByRole("alertdialog", {
    name: new RegExp(`^${name}\\??$`),
  });
  const cancel = dialog.getByRole("button", { name: "Batal", exact: true });
  await expect(cancel).toBeFocused();
  // A stale link or script must not move focus onto the underlying workspace.
  await page.locator("#main-content").evaluate((element) => element.focus());
  await expect(cancel).toBeFocused();
  for (const key of ["Shift+Tab", "Tab"]) {
    await (
      key === "Shift+Tab"
        ? cancel
        : dialog.getByRole("button", { name, exact: true })
    ).focus();
    await page.keyboard.press(key);
    expect(
      await dialog.evaluate(
        (node) =>
          node.contains(document.activeElement) ||
          document.activeElement === document.body,
      ),
    ).toBe(true);
  }
  await cancel.focus();
  await cancel.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
}
