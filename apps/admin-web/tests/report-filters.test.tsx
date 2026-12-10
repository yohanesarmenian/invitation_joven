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
import { RsvpPolicySettings } from "../components/rsvp-policy-settings";

// The two report filters stay separate because the catering one also scopes the next frozen version.
// The explanations live in info tips so the numbers lead each card.
it("each report filter is named and explained in an info tip, not a paragraph", () => {
  const catering = renderToStaticMarkup(<CateringReports csrfToken="csrf" />);
  const rsvp = renderToStaticMarkup(<ReportsWorkspace />);
  expect(catering).toMatch(/<legend[^>]*sr-only[^>]*>Filter laporan katering</);
  expect(catering).toContain('aria-label="Tentang laporan katering"');
  expect(rsvp).toContain('aria-label="Filter laporan RSVP"');
  expect(rsvp).toContain('aria-label="Tentang filter laporan RSVP"');
  for (const gone of [
    "Filter data terkini",
    "Perkiraan jumlah tamu</h3>",
    "Satu orang bisa terhitung",
    "Hanya mengubah laporan RSVP",
  ])
    expect(catering + rsvp).not.toContain(gone);
});

it("renders reports on shadcn cards, tables and an open deadline card", () => {
  const catering = renderToStaticMarkup(<CateringReports csrfToken="csrf" />);
  const rsvp = renderToStaticMarkup(<ReportsWorkspace />);
  const policy = renderToStaticMarkup(<RsvpPolicySettings csrfToken="csrf" />);
  expect(catering).toMatch(
    /<section[^>]*data-slot="card"[^>]*aria-labelledby="catering-reports"/,
  );
  // The deadline card moved to the RSVP tab and is never collapsed.
  expect(catering).not.toContain("batas waktu RSVP");
  expect(policy).toMatch(/data-slot="card"[\s\S]*<h2[^>]*>Batas waktu RSVP</);
  expect(policy).not.toContain("collapsible");
  expect(catering).not.toContain("<details");
  for (const html of [catering, rsvp])
    expect(html).toMatch(
      /role="checkbox"[^>]*id="[^"]+"[\s\S]*<label[^>]*for=/,
    );
  expect(rsvp).toMatch(/data-slot="card"[^>]*aria-label="Filter laporan RSVP"/);
  // Tables only render with data, so check the sources for the legacy markup.
  for (const name of ["catering-reports.tsx", "reports-workspace.tsx"]) {
    const source = readFileSync(join(__dirname, "../components", name), "utf8");
    expect(source).not.toMatch(
      /report-table|"panel"|catering-panel|checkbox-label|form-actions|invitation-actions|checkin-workspace|<(table|thead|tbody|tr|th|td|caption)\b/,
    );
    expect(source).toContain("<TableCaption>");
  }
});
