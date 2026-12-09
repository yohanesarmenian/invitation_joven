import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionFeedback } from "../components/action-feedback";

describe("feedback alerts", () => {
  it("renders every feedback through ActionFeedback, not hand-rolled legacy classes", () => {
    const offenders = readdirSync("components")
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        /action-feedback--|"action-feedback /.test(
          readFileSync(join("components", file), "utf8"),
        ),
      );
    expect(offenders).toEqual([]);
  });
  it.each([
    ["error", "alert"],
    ["success", "status"],
    ["warning", "status"],
    ["info", "status"],
  ] as const)(
    "renders %s feedback as a shadcn alert with role %s",
    (tone, role) => {
      const html = renderToStaticMarkup(
        <ActionFeedback tone={tone} id="feedback" tabIndex={-1}>
          Pesan
        </ActionFeedback>,
      );
      expect(html).toMatch(
        new RegExp(
          `^<div (?=[^>]*data-slot="alert")(?=[^>]*data-variant="${tone}")(?=[^>]*role="${role}")(?=[^>]*aria-atomic="true")(?=[^>]*id="feedback")(?=[^>]*tabindex="-1")[^>]*>Pesan</div>$`,
        ),
      );
    },
  );
});
