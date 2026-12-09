import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Table } from "../components/ui/table";

describe("Table", () => {
  it("wraps the native table in a scrollable container that keeps region attributes", () => {
    const html = renderToStaticMarkup(
      <Table
        className="detail-table"
        containerClassName="mt-4"
        containerProps={{
          role: "region",
          "aria-label": "Tabel RSVP",
          tabIndex: 0,
        }}
      >
        <tbody />
      </Table>,
    );
    expect(html).toMatch(
      /^<div data-slot="table-container" class="relative w-full overflow-x-auto mt-4" role="region" aria-label="Tabel RSVP" tabindex="0"><table data-slot="table" class="w-full caption-bottom text-sm detail-table">/,
    );
  });

  it("replaces every hand-rolled table and scroll wrapper", () => {
    const offenders = readdirSync("components")
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) =>
        /<table\b|table-scroll/.test(
          readFileSync(join("components", file), "utf8"),
        ),
      );
    expect(offenders).toEqual([]);
  });
});
