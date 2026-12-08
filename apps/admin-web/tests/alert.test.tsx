import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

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
});
