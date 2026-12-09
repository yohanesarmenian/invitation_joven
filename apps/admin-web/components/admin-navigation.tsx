"use client";

import {
  CalendarDays,
  ChartColumn,
  CircleCheck,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Music,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppHeader } from "./app-header";
import { LogoutControls, useLogout } from "./logout-button";
import { Button } from "./ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";

export const navigationGroups: {
  label: string;
  items: { label: string; href: string; icon: LucideIcon }[];
}[] = [
  {
    label: "Tamu",
    items: [
      { label: "Dashboard", href: "/", icon: LayoutDashboard },
      { label: "Undangan", href: "/invitations", icon: Mail },
      { label: "RSVP", href: "/rsvps", icon: CircleCheck },
      { label: "Pesan", href: "/messages", icon: MessageSquare },
    ],
  },
  {
    label: "Perencanaan",
    items: [{ label: "Laporan", href: "/reports", icon: ChartColumn }],
  },
  {
    label: "Pengaturan",
    items: [
      { label: "Acara", href: "/events", icon: CalendarDays },
      { label: "Materi acara", href: "/event-content", icon: FolderOpen },
      { label: "Musik Undangan", href: "/settings/music", icon: Music },
      { label: "Staf", href: "/settings/staff", icon: Users },
      { label: "Ubah kata sandi", href: "/account/password", icon: KeyRound },
    ],
  },
];

export function isCurrentSection(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

// Event editors guard unsaved drafts with beforeunload, so links to and from them are full page loads.
const eventEditor = (href: string) =>
  href === "/events" || href === "/event-content";

export function AdminNavigation({
  email,
  csrfToken,
  children,
}: {
  email: string;
  csrfToken: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { isMobile, state, setOpenMobile } = useSidebar();
  // One sign-out state for the sidebar footer and the mobile header, which outlives the closed sheet.
  const logout = useLogout(csrfToken);
  return (
    <>
      <Sidebar
        collapsible="icon"
        role="complementary"
        aria-label="Ruang kerja admin"
      >
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground"
            >
              hj
            </span>
            <div className="grid min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
              <p className="truncate font-semibold">heyjo.</p>
              <p className="truncate text-xs text-muted-foreground">
                Jo &amp; Venta
              </p>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <nav id="primary-navigation" aria-label="Navigasi utama">
            {navigationGroups.map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const current = isCurrentSection(pathname, item.href);
                    const fullLoad =
                      eventEditor(pathname) || eventEditor(item.href);
                    const content = (
                      <>
                        <item.icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </>
                    );
                    const linkProps = {
                      href: item.href,
                      "aria-current": current ? ("page" as const) : undefined,
                      onClick: () => setOpenMobile(false),
                    };
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton
                          asChild
                          isActive={current}
                          // Only collapsed icons need a tooltip; an open one would swallow Escape.
                          tooltip={
                            state === "collapsed" ? item.label : undefined
                          }
                        >
                          {fullLoad ? (
                            <a {...linkProps}>{content}</a>
                          ) : (
                            <Link prefetch={false} {...linkProps}>
                              {content}
                            </Link>
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </nav>
        </SidebarContent>
        <SidebarFooter className="group-data-[collapsible=icon]:hidden">
          <p className="min-w-0 px-2 text-xs wrap-anywhere text-muted-foreground">
            <span className="block font-medium text-sidebar-foreground">
              Akun pemilik
            </span>{" "}
            {email}
          </p>
          {/* Sign-out sits inside the menu on mobile so a header mis-tap cannot end the session. */}
          <LogoutControls state={logout} />
        </SidebarFooter>
        {isMobile && (
          // Last in tab order, shown first: the first Tab after opening reaches Dashboard.
          <Button
            variant="ghost"
            type="button"
            className="order-first m-2 self-end"
            onClick={() => setOpenMobile(false)}
          >
            Tutup navigasi
          </Button>
        )}
      </Sidebar>
      <SidebarInset>
        <AppHeader>
          {/* Keeps a mobile sign-out failure visible after the menu sheet closes. */}
          <div role="status" aria-live="polite" className="text-sm md:hidden">
            {logout.message}
          </div>
        </AppHeader>
        <main
          id="main-content"
          tabIndex={-1}
          className="w-full max-w-[1440px] min-w-0 flex-1 px-5 pt-6 pb-8 md:px-10 md:pt-10 md:pb-11"
        >
          {children}
        </main>
      </SidebarInset>
    </>
  );
}
