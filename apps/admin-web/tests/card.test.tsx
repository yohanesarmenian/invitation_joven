import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card } from "../components/ui/card";

describe("Card", () => {
  it("renders a section that keeps its accessible name", () => {
    const html = renderToStaticMarkup(<Card aria-label="Akses staf">isi</Card>);
    expect(html).toMatch(/^<section [^>]*data-slot="card"/);
    expect(html).toContain('aria-label="Akses staf"');
  });

  it("replaces every legacy import-panel box", () => {
    const offenders = readdirSync("components")
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        readFileSync(join("components", file), "utf8").includes("import-panel"),
      );
    expect(offenders).toEqual([]);
  });
});
