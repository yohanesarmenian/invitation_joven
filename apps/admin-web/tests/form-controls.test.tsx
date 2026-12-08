import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { NativeSelect } from "../components/ui/native-select";
import { Textarea } from "../components/ui/textarea";

it("renders the label with its slot and target", () => {
  const html = renderToStaticMarkup(<Label htmlFor="email">Email</Label>);
  expect(html).toMatch(/^<label [^>]*data-slot="label"/);
  expect(html).toContain('for="email"');
});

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

// Unrouted check-in/reception workspaces are being deleted separately.
const rawButtonAllowed = [
  "checkin-camera.tsx",
  "checkin-workspace.tsx",
  "reception-assistance.tsx",
  "reception-workspace.tsx",
];

it("uses the shared Button instead of raw buttons", () => {
  const raw = ["components", "app", "src"].flatMap((dir) =>
    sources(join(__dirname, "..", dir))
      .filter((file) => !rawButtonAllowed.some((name) => file.endsWith(name)))
      .flatMap((file) =>
        [...readFileSync(file, "utf8").matchAll(/<button\b/g)].map(() => file),
      ),
  );
  expect(raw).toEqual([]);
});

it("uses the shared Label instead of raw labels", () => {
  const raw = ["components", "app", "src"].flatMap((dir) =>
    sources(join(__dirname, "..", dir)).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/<label\b/g)].map(() => file),
    ),
  );
  expect(raw).toEqual([]);
});
