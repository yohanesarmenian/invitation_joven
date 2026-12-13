import { expect, type Locator } from "@playwright/test";

/** What a user sees on a permanent-delete dialog: Batal's focus ring and the confirm button's surface and text contrast. */
export async function deleteDialogLook(dialog: Locator, confirm: string) {
  const batal = dialog.getByRole("button", { name: "Batal" });
  await expect(batal).toBeFocused();
  const ring = await batal.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      visible: el.matches(":focus-visible"),
      width: style.outlineStyle === "none" ? 0 : parseFloat(style.outlineWidth),
    };
  });
  const confirmLook = await dialog
    .getByRole("button", { name: confirm })
    .evaluate((el) => {
      // Paint each computed colour (oklch, with alpha) onto white and read back sRGB.
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      const paint = (...colors: string[]) => {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, 1, 1);
        for (const color of colors) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        }
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        const linear = (c: number) =>
          (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
      };
      const style = getComputedStyle(el);
      const background = paint(style.backgroundColor);
      const text = paint(style.backgroundColor, style.color);
      return {
        // Relative luminance of the button surface: near 1 is a light tint, a solid red is about 0.2.
        surface: background,
        contrast:
          (Math.max(background, text) + 0.05) /
          (Math.min(background, text) + 0.05),
      };
    });
  return { ring, ...confirmLook };
}
