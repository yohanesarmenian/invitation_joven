import { expect, type Locator, type Page } from "@playwright/test";

// Picks an option by its visible label from a combobox found by its accessible name.
export async function chooseOption(
  scope: Page | Locator,
  label: string | RegExp,
  option: string | RegExp,
) {
  const exact = (name: string | RegExp) =>
    typeof name === "string" ? { name, exact: true } : { name };
  const control = scope.getByRole("combobox", exact(label));
  await control.click();
  const page = "page" in scope ? scope.page() : scope;
  await page.getByRole("option", exact(option)).click();
  // The closing list keeps the rest of the page aria-hidden and then returns focus to the trigger.
  await expect(page.locator("[data-slot=select-content]")).toHaveCount(0);
}

// Event pickers append " · Nonaktif" to inactive events.
export const eventOption = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( · Nonaktif)?$`);
