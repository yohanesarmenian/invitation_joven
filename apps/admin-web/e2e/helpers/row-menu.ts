import { expect, type Locator } from "@playwright/test";

// Secondary row actions live in the row's "Aksi untuk …" menu.
export const rowMenuTrigger = (row: Locator) =>
  row.getByRole("button", { name: /^Aksi untuk / });

export async function openRowMenu(row: Locator) {
  const trigger = rowMenuTrigger(row);
  // A menu animating closed (this row's or another's) still looks visible, so match only an open menu.
  const menu = row
    .page()
    .getByRole("menu", {
      name: (await trigger.getAttribute("aria-label"))!,
      exact: true,
    })
    .and(row.page().locator('[data-state="open"]'));
  // A click before hydration is lost under load, so retry until the menu opens.
  await expect(async () => {
    if (!(await menu.isVisible())) await trigger.click();
    await expect(menu).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  return menu;
}

export async function chooseRowAction(row: Locator, item: string) {
  // Under load the dev server can remount the row and close the menu, so retry open + click together.
  await expect(async () => {
    const menu = await openRowMenu(row);
    await menu
      .getByRole("menuitem", { name: item, exact: true })
      .click({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}
