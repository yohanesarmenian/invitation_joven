import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  usePathname: () => "/reports",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
import { CateringReports } from "../components/catering-reports";
import { ReportsWorkspace } from "../components/reports-workspace";

// The two report filters stay separate because the catering one also scopes the next frozen version.
it("each report filter says which report it changes", () => {
  const catering = renderToStaticMarkup(<CateringReports csrfToken="csrf" />);
  const rsvp = renderToStaticMarkup(<ReportsWorkspace />);
  expect(catering).toContain("terpisah dari filter laporan RSVP");
  expect(rsvp).toContain("Filter laporan RSVP");
  expect(rsvp).toContain("Laporan katering memakai filternya sendiri");
});

it("renders reports on shadcn cards, tables and a collapsible deadline panel", () => {
  const catering = renderToStaticMarkup(<CateringReports csrfToken="csrf" />);
  const rsvp = renderToStaticMarkup(<ReportsWorkspace />);
  expect(catering).toMatch(
    /<section[^>]*data-slot="card"[^>]*aria-labelledby="catering-reports"/,
  );
  expect(catering).toMatch(
    /data-slot="collapsible-trigger"[^>]*>Atur batas waktu RSVP</,
  );
  // Closed but still mounted, so the settings form stays in the markup.
  expect(catering).toMatch(
    /data-state="closed"[^>]*data-slot="collapsible-content"[\s\S]*Pengaturan RSVP/,
  );
  expect(catering).not.toContain("<details");
  for (const html of [catering, rsvp])
    expect(html).toMatch(
      /role="checkbox"[^>]*id="[^"]+"[\s\S]*<label[^>]*for=/,
    );
  expect(rsvp).toMatch(/data-slot="card"[\s\S]*data-slot="card-title"/);
  // Tables only render with data, so check the sources for the legacy markup.
  for (const name of ["catering-reports.tsx", "reports-workspace.tsx"]) {
    const source = readFileSync(join(__dirname, "../components", name), "utf8");
    expect(source).not.toMatch(
      /report-table|"panel"|catering-panel|checkbox-label|form-actions|invitation-actions|checkin-workspace|<(table|thead|tbody|tr|th|td|caption)\b/,
    );
    expect(source).toContain("<TableCaption>");
  }
});
