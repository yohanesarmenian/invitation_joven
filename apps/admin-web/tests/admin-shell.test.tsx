import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/rsvps" }));
// Radix renders closed menu content into a portal only on the client; render it inline to inspect the items.
vi.mock("../components/ui/dropdown-menu", () => {
  const pass = ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  );
  const item = ({
    children,
    asChild,
    ...props
  }: {
    children?: React.ReactNode;
    asChild?: boolean;
    onSelect?: () => void;
  }) =>
    asChild ? (
      <>{children}</>
    ) : (
      <div role="menuitem" {...props}>
        {children}
      </div>
    );
  return {
    DropdownMenu: pass,
    DropdownMenuTrigger: pass,
    DropdownMenuContent: pass,
    DropdownMenuGroup: pass,
    DropdownMenuLabel: pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: item,
  };
});

import { AdminShell } from "../components/admin-shell";
import { navigationGroups } from "../components/admin-navigation";
import { NavUser } from "../components/nav-user";
import { useLogout } from "../components/logout-button";
import { SidebarProvider } from "../components/ui/sidebar";

const html = renderToStaticMarkup(
  <AdminShell email="owner@example.test" csrfToken="test-csrf">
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
    "Ringkasan",
    "Undangan",
    "RSVP",
    "Ucapan",
    "Laporan",
    "Acara",
    "Materi acara",
    "Musik undangan",
    "Staf",
  ])
    expect(nav).toContain(`>${label}<`);
  expect(nav).not.toContain("Ubah kata sandi");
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
    ["Tamu", ["Ringkasan", "Undangan", "RSVP", "Ucapan"]],
    ["Perencanaan", ["Laporan"]],
    ["Pengaturan", ["Acara", "Materi acara", "Musik undangan", "Staf"]],
  ]);
});

it("NavUser shows initials, the email and a menu with the password link and sign-out", () => {
  function Probe() {
    return (
      <SidebarProvider>
        <NavUser email="owner@example.test" logout={useLogout("test-csrf")} />
      </SidebarProvider>
    );
  }
  const user = renderToStaticMarkup(<Probe />);
  expect(user).toContain(">Menu akun<");
  expect(user).toContain('data-slot="avatar"');
  expect(user).toMatch(/data-slot="avatar-fallback"[^>]*>OW</);
  expect(user).toMatch(/title="owner@example\.test"[^>]*>owner@example\.test</);
  expect(user).toMatch(
    /href="\/account\/password"[^>]*>[\s\S]*Ubah kata sandi/,
  );
  expect(user).toMatch(/role="menuitem"[^>]*>[\s\S]*Keluar/);
  expect(user).not.toContain("test-csrf");
});
