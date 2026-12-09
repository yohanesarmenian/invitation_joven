import { expect, type Page } from "@playwright/test";

// The invitation detail splits into tabs; a tab is disabled until hydration.
export async function openDetailTab(page: Page, name: string) {
  const tab = page.getByRole("tab", { name, exact: true });
  await expect(tab).toBeEnabled();
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}
