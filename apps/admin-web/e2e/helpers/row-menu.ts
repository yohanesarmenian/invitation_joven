import { expect, type Locator } from "@playwright/test";

// Secondary row actions live in the row's "Aksi untuk …" menu.
export const rowMenuTrigger = (row: Locator) =>
  row.getByRole("button", { name: /^Aksi untuk / });

export async function openRowMenu(row: Locator) {
  const trigger = rowMenuTrigger(row);
  await trigger.click();
  // Another row's menu may still be animating closed; the menu is labelled by its trigger.
  const menu = row.page().getByRole("menu", {
    name: (await trigger.getAttribute("aria-label"))!,
    exact: true,
  });
  await expect(menu).toBeVisible();
  return menu;
}

export async function chooseRowAction(row: Locator, item: string) {
  const menu = await openRowMenu(row);
  await menu.getByRole("menuitem", { name: item, exact: true }).click();
}
