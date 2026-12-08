import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../components/ui/badge";

describe("Badge", () => {
  it("renders a span that exposes its variant", () => {
    expect(
      renderToStaticMarkup(<Badge variant="muted">Diarsipkan</Badge>),
    ).toMatch(
      /^<span data-slot="badge" data-variant="muted" class="[^"]+">Diarsipkan<\/span>$/,
    );
  });

  it("replaces every hand-rolled status-label pill", () => {
    const offenders = readdirSync("components")
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        readFileSync(join("components", file), "utf8").includes("status-label"),
      );
    expect(offenders).toEqual([]);
  });
});
