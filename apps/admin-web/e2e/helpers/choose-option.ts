import type { Locator, Page } from "@playwright/test";

// Picks an option by its visible label from a combobox found by its accessible name.
export async function chooseOption(
  scope: Page | Locator,
  label: string | RegExp,
  option: string | RegExp,
) {
  const exact = (name: string | RegExp) =>
    typeof name === "string" ? { name, exact: true } : { name };
  const control = scope.getByRole("combobox", exact(label));
  // shortcut: native <select> fallback while the migration is in progress, remove in P2-6.
  if (await control.evaluate((element) => element.tagName === "SELECT")) {
    const value = await control.evaluate(
      (element, [source, flags]) => {
        const match = (text: string) =>
          flags === null
            ? text === source
            : new RegExp(source, flags).test(text);
        return [...(element as HTMLSelectElement).options].find((item) =>
          match(item.label.trim()),
        )?.value;
      },
      typeof option === "string"
        ? ([option, null] as const)
        : ([option.source, option.flags] as const),
    );
    if (value === undefined) throw new Error(`No option ${String(option)}`);
    await control.selectOption(value);
    return;
  }
  await control.click();
  const page = "page" in scope ? scope.page() : scope;
  await page.getByRole("option", exact(option)).click();
}

// Event pickers append " · Nonaktif" to inactive events.
export const eventOption = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( · Nonaktif)?$`);
