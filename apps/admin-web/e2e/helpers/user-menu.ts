import { expect, type Page } from "@playwright/test";

// The password link and sign-out live in the sidebar user menu; below 768px the sidebar is a sheet.
export async function openUserMenu(page: Page) {
  const toggle = page.locator("button[aria-controls='primary-navigation']");
  // The header toggle enables on hydration, so the menu trigger has its handler too.
  await expect(toggle).toBeEnabled();
  // A closing menu still hides the sidebar from the accessibility tree; wait so the trigger check is reliable.
  await expect(page.getByRole("menu")).toHaveCount(0);
  const trigger = page.getByRole("button", { name: /^Menu akun/ });
  if (!(await trigger.isVisible())) await toggle.click();
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

export async function signOutFromMenu(page: Page) {
  const menu = await openUserMenu(page);
  await menu.getByRole("menuitem", { name: "Keluar", exact: true }).click();
}
