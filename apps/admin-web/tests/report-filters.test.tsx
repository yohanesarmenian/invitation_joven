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
