import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/rsvps",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock(
  "../components/ui/dropdown-menu",
  async () => (await import("./inline-ui")).inlineDropdownMenu,
);

import { AdminShell } from "../components/admin-shell";
import { navigationGroups } from "../lib/navigation";
import { NavUser } from "../components/nav-user";
import { useLogout } from "../components/logout-button";
import { SidebarProvider } from "../components/ui/sidebar";

const html = renderToStaticMarkup(
  <AdminShell email="owner@example.test" area="owner" csrfToken="test-csrf">
    <p>Content</p>
  </AdminShell>,
);

it("renders the shadcn sidebar shell with the skip link and main landmark", () => {
  expect(html).toContain('data-slot="sidebar"');
  expect(html).toMatch(
    /<a [^>]*href="#main-content"[^>]*>Langsung ke konten<\/a>/,
  );
  expect(html).toMatch(/<main [^>]*id="main-content"/);
  expect(html.match(/<main\b/g)).toHaveLength(1);
});

it("keeps every navigation destination inside the labelled nav", () => {
  const nav = html.match(
    /<nav [^>]*aria-label="Navigasi utama"[^>]*>([\s\S]*?)<\/nav>/,
  )?.[1];
  expect(nav).toBeDefined();
  for (const label of [
    "Dashboard",
    "Undangan",
    "RSVP",
    "Ucapan",
    "Laporan",
    "Acara",
    "Materi Acara",
    "Musik",
    "Staf",
  ])
    expect(nav).toContain(`>${label}<`);
  expect(nav).not.toContain("Ubah Kata Sandi");
  expect(nav?.match(/<a [^>]*href="\/rsvps"[^>]*>/)?.[0]).toContain(
    'aria-current="page"',
  );
});

it("shows the signed-in email in the sidebar footer and a breadcrumb of the page", () => {
  expect(html).not.toContain("Akun pemilik");
  const footer = html.match(
    /data-slot="sidebar-footer"[^>]*>([\s\S]*?)<\/div><\/div><\/div>/,
  )?.[1];
  expect(footer).toContain("owner@example.test");
  expect(html).toMatch(/data-slot="breadcrumb-page"[^>]*>RSVP</);
});

it("groups the navigation exactly as the copy glossary names it", () => {
  expect(
    navigationGroups.map((group) => [
      group.label,
      group.items.map((item) => item.label),
    ]),
  ).toEqual([
    [undefined, ["Dashboard"]],
    ["Tamu", ["Undangan", "Pengiriman", "RSVP", "Ucapan", "Laporan"]],
    [
      "Pengaturan",
      [
        "Acara",
        "Aturan RSVP",
        "Materi Acara",
        "Musik",
        "Template Pesan",
        "Staf",
        "Aktivitas",
      ],
    ],
  ]);
});

it("shows admin undangan only the invitation workspace", () => {
  const managerHtml = renderToStaticMarkup(
    <AdminShell
      email="manager@example.test"
      area="manager"
      csrfToken="test-csrf"
    >
      <p>Konten</p>
    </AdminShell>,
  );
  const links = [...managerHtml.matchAll(/<a [^>]*href="([^"]+)"/g)].map(
    (match) => match[1],
  );
  expect(links).toContain("/invitations");
  for (const href of [
    "/",
    "/rsvps",
    "/messages",
    "/settings/staff",
    "/settings/activity",
  ])
    expect(links).not.toContain(href);
});

it("NavUser shows a generic avatar, the email once and a menu labelled with the role", () => {
  function Probe() {
    return (
      <SidebarProvider>
        <NavUser
          email="owner@example.test"
          area="owner"
          logout={useLogout("test-csrf")}
        />
      </SidebarProvider>
    );
  }
  const user = renderToStaticMarkup(<Probe />);
  expect(user).toContain(">Menu akun<");
  expect(user).toContain('data-slot="avatar"');
  expect(user).toMatch(
    /data-slot="avatar-fallback"[^>]*><svg[^>]*lucide-user-round/,
  );
  expect(user).toMatch(/title="owner@example\.test"[^>]*>owner@example\.test</);
  expect(user.match(/owner@example\.test</g)).toHaveLength(1);
  expect(user).toContain(">Pemilik<");
  expect(user).toMatch(
    /href="\/account\/password"[^>]*>[\s\S]*Ubah Kata Sandi/,
  );
  expect(user).toMatch(/role="menuitem"[^>]*>[\s\S]*Keluar/);
  expect(user).not.toContain("test-csrf");
});
