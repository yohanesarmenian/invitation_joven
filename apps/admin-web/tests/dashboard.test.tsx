import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { AdminDashboardResponse } from "@wedding-invitation/api-client/src/index";
const { dashboard, invitations, session } = vi.hoisted(() => ({
  dashboard: vi.fn(),
  invitations: vi.fn(),
  session: vi.fn(),
}));
vi.mock("../src/invitations/server-invitations", async (original) => ({
  ...(await original<object>()),
  getInvitations: invitations,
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
import { isCurrentSection } from "../lib/navigation";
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
  invitations.mockReset();
  invitations.mockResolvedValue({ kind: "unavailable" });
  session.mockReset();
  session.mockResolvedValue({
    kind: "authenticated",
    auth: { user: { role: "OWNER", roles: ["OWNER"] } },
  });
});
it("leads with RSVP progress, then linked invitation counts, and preserves event order", () => {
  const html = renderToStaticMarkup(
    <Dashboard data={data} eligible={{ a: 4, b: 7 }} />,
  );
  const kpis = [
    ...html.matchAll(
      /data-testid="metric"[^>]*>[\s\S]*?<dt[^>]*><a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a><\/dt><dd[^>]*>([^<]*)/g,
    ),
  ].map((match) => [match[2], match[3], match[1]!.replaceAll("&amp;", "&")]);
  expect(kpis).toEqual([
    ["Undangan aktif", "7", "/invitations?status=ACTIVE"],
    ["Sudah dibuka", "5", "/invitations?status=ACTIVE&opening=opened"],
    ["Belum dibuka", "2", "/invitations?status=ACTIVE&opening=unopened"],
    ["Diarsipkan", "2", "/invitations?status=ARCHIVED"],
  ]);
  // Progress and its follow-up lead; the counts are secondary.
  expect(html.indexOf("Progres RSVP")).toBeLessThan(
    html.indexOf('data-testid="metric"'),
  );
  expect(html).toMatch(/scope="col"[^>]*>Undangan<\/th>/);
  expect(html).toMatch(
    /scope="row"[^>]*>Z ceremony<\/th><td[^>]*>7 undangan<\/td><td[^>]*>11 orang<\/td>/,
  );
  expect(html).toMatch(
    /scope="row"[^>]*>A reception<\/th><td[^>]*>4 undangan<\/td><td[^>]*>6 orang<\/td>/,
  );
  expect(html.indexOf("Z ceremony")).toBeLessThan(html.indexOf("A reception"));
  expect(html).not.toContain("Total Opens");
  expect(html).toContain('scope="col"');
});
it("draws RSVP progress as one labelled stacked bar with a visible legend", () => {
  const html = renderToStaticMarkup(<Dashboard data={data} />);
  const bar = html.match(/<div [^>]*role="img"[^>]*>/)?.[0];
  expect(bar).toContain(
    'aria-label="9 hadir, 4 tidak hadir, 3 belum menjawab dari 16 undangan aktif."',
  );
  // Same tokens as RsvpStatusBadge, so a status has one colour across screens.
  for (const token of [
    "--success-foreground",
    "--muted-foreground",
    "--warning-foreground",
  ])
    expect(html).toContain(`var(${token})`);
  for (const [label, value] of [
    ["Hadir", "9 (56%)"],
    ["Tidak hadir", "4 (25%)"],
    ["Belum menjawab", "3 (19%)"],
  ])
    expect(html).toMatch(
      new RegExp(
        `<dt[^>]*>(<span[^>]*></span>)?${label}</dt><dd[^>]*>${value!.replace(/[()]/g, "\\$&")}</dd>`,
      ),
    );
  // The percentage lives in the legend only, not repeated as a headline.
  expect(html).not.toContain(">81%<");
});
it("states progress once with its single follow-up instead of repeating navigation", () => {
  const html = renderToStaticMarkup(<Dashboard data={data} />);
  expect(html).toContain("13 dari 16 undangan sudah dijawab");
  expect(html.match(/rsvpStatus=PENDING/g)).toHaveLength(1);
  expect(html).toContain(
    'href="/invitations?status=ACTIVE&amp;rsvpStatus=PENDING">Lihat 3 yang belum menjawab</a>',
  );
  // The follow-up sits with the progress, before the counts, so phones see it first.
  expect(html.indexOf("rsvpStatus=PENDING")).toBeLessThan(
    html.indexOf('data-testid="metric"'),
  );
  expect(html).not.toContain("Langkah berikutnya");
  for (const href of [
    "/events",
    "/rsvps",
    "/messages",
    "/reports",
    "/event-content",
    "/settings/staff",
  ])
    expect(html).not.toContain(`href="${href}"`);
  expect(html).not.toContain("Pengelolaan pernikahan");
  expect(html).not.toContain("↗");
});
it("drops the pending step once every active invitation has answered", () => {
  const answered = renderToStaticMarkup(
    <Dashboard
      data={{ ...data, rsvp: { pending: 0, accepted: 9, declined: 4 } }}
    />,
  );
  expect(answered).toContain("Semua undangan sudah dijawab");
  expect(answered).not.toContain("rsvpStatus=PENDING");
  const empty = renderToStaticMarkup(
    <Dashboard
      data={{ ...data, rsvp: { pending: 0, accepted: 0, declined: 0 } }}
    />,
  );
  expect(empty).toContain("Belum ada undangan aktif");
  expect(empty).toContain("Buat undangan pertama atau impor dari Excel.");
  expect(empty).not.toContain('role="img"');
  expect(empty).not.toContain("Langkah berikutnya");
  expect(empty).not.toContain("NaN");
});
it("presents one wedding without inferring readiness from attendance", () => {
  const html = renderToStaticMarkup(
    <Dashboard
      data={{ ...data, expectedByEvent: [data.expectedByEvent[0]!] }}
    />,
  );
  expect(html).toMatch(
    /scope="row"[^>]*>Z ceremony<\/th><td[^>]*>—<\/td><td[^>]*>11 orang<\/td>/,
  );
  expect(html).not.toContain("A reception");
  expect(html).not.toMatch(/ready|configured|setup complete/i);
});
it("titles the page Dashboard and promotes the create invitation route", async () => {
  dashboard.mockReturnValue(new Promise(() => {}));
  const page = await DashboardPage();
  // Inspect the header without rendering the asynchronous Suspense payload.
  const html = renderToStaticMarkup(page!.props.children[0]);
  expect(html).toMatch(/<h1 [^>]*>Dashboard<\/h1>/);
  expect(html).not.toMatch(/Dasbor|tanggapan|Ringkasan pernikahan/);
  expect(html).toContain('href="/invitations/new">Buat undangan</a>');
});
it("renders zero KPIs and an empty attendance aggregate", () => {
  const html = renderToStaticMarkup(
    <Dashboard
      data={{
        invitations: { active: 0, archived: 0, openedActive: 0 },
        rsvp: { pending: 0, accepted: 0, declined: 0 },
        expectedByEvent: [],
      }}
    />,
  );
  expect(html.match(/<dd[^>]*>0</g)).toHaveLength(4);
  // Zero counts lead nowhere: no links, no chevrons.
  expect(html).not.toContain('href="/invitations?status=');
  expect(html).not.toContain("lucide-chevron-right");
  // The empty state carries both next steps and hides the header action.
  expect(html).toMatch(
    /data-hide-page-actions[\s\S]*href="\/invitations\/new">Buat undangan<\/a>[\s\S]*href="\/invitations\/import">Impor undangan<\/a>/,
  );
  expect(html).toContain("Belum ada tamu yang akan hadir");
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
it("renders counts as one labelled compact list and loading as skeletons", () => {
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
  expect(metrics).toHaveLength(4);
  // One description list holds the counts; each row pairs a dt link with a dd value.
  // axe dlitem: a dl with a role orphans its dt/dd, so the name sits on the card.
  expect(html).toMatch(
    /<section [^>]*aria-labelledby="invitation-counts-heading"[^>]*>[\s\S]*?<h2 id="invitation-counts-heading"[^>]*>Undangan<\/h2>[\s\S]*?<dl [^>]*><div [^>]*data-testid="metric"/,
  );
  expect(html).not.toContain("stat-grid");
  expect(html).toContain('data-slot="empty"');
  expect(html).not.toMatch(/class="[^"]*\b(metric|panel|report-table)\b/);
  const loading = renderToStaticMarkup(<DashboardLoading />);
  expect(loading).toContain('data-slot="skeleton"');
  // Same outline as the loaded page: two cards side by side, then the table.
  expect(loading).toContain("lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]");
  expect(loading).toMatch(/role="status"[^>]*>[\s\S]*Memuat ringkasan…/);
});
it("loading communicates progress without invented counts", () => {
  const html = renderToStaticMarkup(<DashboardLoading />);
  expect(html).toContain('role="status"');
  expect(html).toContain("Memuat ringkasan…");
  expect(html).not.toContain("<dd>");
});
it.each(["unavailable", "forbidden"])(
  "shows bounded %s state without counts",
  async (kind) => {
    dashboard.mockResolvedValue({ kind });
    const html = renderToStaticMarkup(await DashboardContent());
    expect(html).toContain(
      kind === "forbidden"
        ? "Akses tidak tersedia"
        : "Belum dapat memuat ringkasan",
    );
    expect(html).not.toContain("Dasbor");
    // The dashboard is the home: access denied names who can help instead of linking back here.
    if (kind === "forbidden") {
      expect(html).toContain(
        "Minta pemilik undangan memeriksa akses akun Anda.",
      );
      expect(html).not.toContain("href=");
      expect(html).toContain("data-hide-page-actions");
    } else expect(html).toContain('href="/"');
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
it("fills the Undangan column from the invitation overview, or a dash without it", async () => {
  dashboard.mockResolvedValue({ kind: "ready", data });
  invitations.mockResolvedValue({
    kind: "ready",
    data: { overview: { events: [{ id: "b", eligibleHouseholds: 3 }] } },
  });
  const html = renderToStaticMarkup(await DashboardContent());
  expect(html).toMatch(
    /Z ceremony<\/th><td[^>]*>3 undangan<\/td><td[^>]*>11 orang<\/td>/,
  );
  expect(html).toMatch(
    /A reception<\/th><td[^>]*>—<\/td><td[^>]*>6 orang<\/td>/,
  );
  invitations.mockResolvedValue({ kind: "unavailable" });
  expect(renderToStaticMarkup(await DashboardContent())).toMatch(
    /Z ceremony<\/th><td[^>]*>—<\/td><td[^>]*>11 orang<\/td>/,
  );
});
it("shell has four exact destinations, current semantics and the account menu", () => {
  const html = renderToStaticMarkup(
    <AdminShell email="owner@example.test" area="owner" csrfToken="test-csrf">
      <p>Content</p>
    </AdminShell>,
  );
  for (const [label, path] of [
    ["Dashboard", "/"],
    ["Undangan", "/invitations"],
    ["RSVP", "/rsvps"],
    ["Ucapan", "/messages"],
  ]) {
    expect(html).toContain(`href="${path}"`);
    expect(html).toContain(label);
  }
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('aria-label="Navigasi utama"');
  expect(html).toContain("owner@example.test");
  expect(html).toContain(">Menu akun<");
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
    /data-slot="alert"[^>]*role="alert"[\s\S]*Belum dapat memuat ringkasan/,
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
