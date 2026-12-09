import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
const { dashboard, session } = vi.hoisted(() => ({
  dashboard: vi.fn(),
  session: vi.fn(),
}));
vi.mock("../src/dashboard/server-dashboard", () => ({
  getDashboard: dashboard,
}));
vi.mock("../src/auth/server-session", () => ({
  getServerSession: session,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
import {
  Dashboard,
  DashboardError,
  DashboardLoading,
} from "../components/dashboard";
import { InvitationReadError } from "../components/invitation-list";
import { RsvpReadError } from "../components/rsvp-list";
import { DashboardContent } from "../components/dashboard-content";
import { AdminShell } from "../components/admin-shell";
import { isCurrentSection } from "../components/admin-navigation";
import DashboardPage from "../app/(protected)/page";

const data: AdminDashboardResponse = {
  invitations: { active: 7, archived: 2, openedActive: 5 },
  rsvp: { pending: 3, accepted: 9, declined: 4 },
  expectedByEvent: [
    {
      event: { id: "b", slug: "z", name: "Z ceremony" },
      expectedAttendeeCount: 11,
    },
    {
      event: { id: "a", slug: "a", name: "A reception" },
      expectedAttendeeCount: 6,
    },
  ],
};
beforeEach(() => {
  dashboard.mockReset();
  session.mockReset();
  session.mockResolvedValue({ kind: "authenticated" });
});
it("maps household and per-event metrics and preserves event order", () => {
  const html = renderToStaticMarkup(<Dashboard data={data} />);
  expect(
    [...html.matchAll(/<dt>(.*?)<\/dt>/g)].map((match) => match[1]),
  ).toEqual([
    "Belum menjawab",
    "Hadir",
    "Tidak hadir",
    "Undangan aktif",
    "Undangan diarsipkan",
    "Undangan aktif sudah dibuka",
    "Undangan aktif belum dibuka",
  ]);
  for (const [label, value] of [
    ["Undangan aktif", 7],
    ["Undangan diarsipkan", 2],
    ["Undangan aktif sudah dibuka", 5],
    ["Undangan aktif belum dibuka", 2],
    ["Belum menjawab", 3],
    ["Hadir", 9],
    ["Tidak hadir", 4],
  ])
    expect(html).toContain(`<dt>${label}</dt><dd>${value}</dd>`);
  expect(html).toMatch(/scope="row"[^>]*>Z ceremony<\/th><td[^>]*>11<\/td>/);
  expect(html).toMatch(/scope="row"[^>]*>A reception<\/th><td[^>]*>6<\/td>/);
  expect(html.indexOf("Z ceremony")).toBeLessThan(html.indexOf("A reception"));
  expect(html).not.toContain("Total Opens");
  expect(html).toContain('scope="col"');
});
it("summarises RSVP progress with one next step instead of repeating navigation", () => {
  const html = renderToStaticMarkup(<Dashboard data={data} />);
  expect(html).toContain("3 undangan belum menjawab");
  expect(html).toContain("13 dari 16 undangan aktif sudah menjawab (81%)");
  expect(html).toContain(
    'href="/invitations?status=ACTIVE&amp;rsvpStatus=PENDING">Tinjau yang belum menjawab</a>',
  );
  for (const href of ["/events", "/rsvps", "/messages", "/reports", "/event-content", "/settings/staff"])
    expect(html).not.toContain(`href="${href}"`);
  expect(html).not.toContain("Pengelolaan pernikahan");
  expect(html).not.toContain("↗");
});
it("drops the pending step once every active invitation has answered", () => {
  const answered = renderToStaticMarkup(
    <Dashboard data={{ ...data, rsvp: { pending: 0, accepted: 9, declined: 4 } }} />,
  );
  expect(answered).toContain("Semua undangan aktif sudah menjawab");
  expect(answered).not.toContain("rsvpStatus=PENDING");
  const empty = renderToStaticMarkup(
    <Dashboard data={{ ...data, rsvp: { pending: 0, accepted: 0, declined: 0 } }} />,
  );
  expect(empty).toContain("Belum ada undangan aktif");
  expect(empty).not.toContain("NaN");
});
it("presents one wedding without inferring readiness from attendance", () => {
  const html = renderToStaticMarkup(
    <Dashboard
      data={{ ...data, expectedByEvent: [data.expectedByEvent[0]!] }}
    />,
  );
  expect(html).toMatch(/scope="row"[^>]*>Z ceremony<\/th><td[^>]*>11<\/td>/);
  expect(html).not.toContain("A reception");
  expect(html).not.toMatch(/ready|configured|setup complete/i);
});
it("keeps the Dashboard heading and promotes the create invitation route", async () => {
  const page = await DashboardPage();
  // Inspect the header without rendering the asynchronous Suspense payload.
  const html = renderToStaticMarkup(page!.props.children[0]);
  expect(html).toMatch(/<h1 [^>]*>Dashboard<\/h1>/);
  expect(html).toContain('href="/invitations/new">Buat undangan</a>');
});
it("renders seven numeric zeros and an empty attendance aggregate", () => {
  const html = renderToStaticMarkup(
    <Dashboard
      data={{
        invitations: { active: 0, archived: 0, openedActive: 0 },
        rsvp: { pending: 0, accepted: 0, declined: 0 },
        expectedByEvent: [],
      }}
    />,
  );
  expect(html.match(/<dd>0<\/dd>/g)).toHaveLength(7);
  expect(html).toContain("Belum ada tamu yang mengonfirmasi hadir.");
  expect(html).not.toContain("No Events");
});
it("escapes event text", () => {
  expect(
    renderToStaticMarkup(
      <Dashboard
        data={{
          ...data,
          expectedByEvent: [
            {
              ...data.expectedByEvent[0]!,
              event: { id: "x", slug: "x", name: "<script>alert(1)</script>" },
            },
          ],
        }}
      />,
    ),
  ).toContain("&lt;script&gt;");
});
it("renders metrics as cards and loading as skeletons", () => {
  const html = renderToStaticMarkup(
    <Dashboard
      data={{
        invitations: { active: 0, archived: 0, openedActive: 0 },
        rsvp: { pending: 0, accepted: 0, declined: 0 },
        expectedByEvent: [],
      }}
    />,
  );
  const metrics = html.match(/<div [^>]*data-testid="metric"[^>]*>/g) ?? [];
  expect(metrics).toHaveLength(7);
  for (const metric of metrics) expect(metric).toContain('data-slot="card"');
  expect(html).toContain('data-slot="empty"');
  expect(html).not.toMatch(/class="[^"]*\b(metric|panel|report-table)\b/);
  const loading = renderToStaticMarkup(<DashboardLoading />);
  expect(loading).toContain('data-slot="skeleton"');
  expect(loading).toMatch(/role="status"[^>]*>[\s\S]*Memuat Dashboard…/);
});
it("loading communicates progress without invented counts", () => {
  const html = renderToStaticMarkup(<DashboardLoading />);
  expect(html).toContain('role="status"');
  expect(html).toContain("Memuat Dashboard…");
  expect(html).not.toContain("<dd>");
});
it.each(["unavailable", "forbidden"])(
  "shows bounded %s state without counts",
  async (kind) => {
    dashboard.mockResolvedValue({ kind });
    const html = renderToStaticMarkup(await DashboardContent());
    expect(html).toContain(
      kind === "forbidden"
        ? "Anda tidak memiliki akses ke Dashboard ini."
        : "Dashboard belum dapat dimuat",
    );
    expect(html).toContain('href="/"');
    expect(html).not.toContain("<dd>");
  },
);
it("dashboard 401 uses locked session-ended redirect", async () => {
  dashboard.mockResolvedValue({ kind: "unauthenticated" });
  await expect(DashboardContent()).rejects.toThrow(
    "redirect:/login?session=ended",
  );
});
it("renders the generated dashboard response", async () => {
  dashboard.mockResolvedValue({ kind: "ready", data });
  expect(renderToStaticMarkup(await DashboardContent())).toContain(
    "Z ceremony",
  );
});
it("shell has four exact destinations, current semantics, safe account and existing logout", () => {
  const html = renderToStaticMarkup(
    <AdminShell email="owner@example.test" csrfToken="test-csrf">
      <p>Content</p>
    </AdminShell>,
  );
  for (const [label, path] of [
    ["Dashboard", "/"],
    ["Undangan", "/invitations"],
    ["RSVP", "/rsvps"],
    ["Pesan", "/messages"],
  ]) {
    expect(html).toContain(`href="${path}"`);
    expect(html).toContain(label);
  }
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('aria-label="Navigasi utama"');
  expect(html).toContain("owner@example.test");
  expect(html).toContain("Keluar");
  expect(html).not.toContain("test-csrf");
  expect(html).toContain('aria-expanded="false"');
  // E2E target the mobile sheet trigger through this attribute, even before hydration.
  expect(html).toContain('aria-controls="primary-navigation"');
});
it.each([
  ["/", "/", true],
  ["/invitations", "/", false],
  ["/invitations/new", "/invitations", true],
  ["/rsvps/one", "/rsvps", true],
  ["/messages/one", "/messages", true],
  ["/invitations-other", "/invitations", false],
])("active navigation %s -> %s", (path, href, expected) =>
  expect(isCurrentSection(String(path), String(href))).toBe(expected),
);
it("error states render inside the shared Alert with today's copy and retry link", () => {
  const html = renderToStaticMarkup(<DashboardError />);
  expect(html).toMatch(
    /data-slot="alert"[^>]*>[\s\S]*<p role="alert">Jumlah terbaru belum dapat dimuat\. Coba lagi\.<\/p>/,
  );
  expect(html).toMatch(/href="\/"[^>]*>Coba lagi<\/a>/);
  for (const error of [
    <InvitationReadError key="i" href="/invitations" />,
    <RsvpReadError key="r" href="/rsvps" />,
  ]) {
    const markup = renderToStaticMarkup(error);
    expect(markup).toMatch(/^<div [^>]*data-slot="alert"/);
    expect(markup).toContain('role="alert"');
    expect(markup).not.toContain("dashboard-error");
  }
});
