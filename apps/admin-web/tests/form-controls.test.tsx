import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Input } from "../components/ui/input";
import { NativeSelect } from "../components/ui/native-select";
import { Textarea } from "../components/ui/textarea";

it.each([
  ["input", <Input key="i" aria-describedby="field-error" />],
  ["textarea", <Textarea key="t" aria-describedby="field-error" />],
  ["native-select", <NativeSelect key="s" aria-describedby="field-error" />],
])("renders the %s control with its slot and error link", (slot, element) => {
  const html = renderToStaticMarkup(element);
  expect(html).toContain(`data-slot="${slot}"`);
  expect(html).toContain('aria-describedby="field-error"');
});

// Text-like controls go through components/ui; only these input types stay native.
const nativeInput = /type="(checkbox|radio|file|range|hidden)"/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "ui" ? [] : sources(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

it("uses the shared form controls instead of raw text inputs", () => {
  const raw = ["components", "app", "src"].flatMap((dir) =>
    sources(join(__dirname, "..", dir)).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/<(input|select|textarea)\b[\s\S]*?\/?>/g)]
        .filter(([tag, name]) => name !== "input" || !nativeInput.test(tag))
        .map(([tag]) => `${file}: ${tag.split("\n")[0]}`);
    }),
  );
  expect(raw).toEqual([]);
});
