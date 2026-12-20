"use client";

import { Loader2, X, type LucideIcon } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { readListReturn } from "../lib/list-return";
import { isCurrentSection, navigationFor } from "../lib/navigation";
import { coupleName } from "../lib/wedding";
import type { AccessArea } from "../src/auth/roles";
import { AppHeader } from "./app-header";
import { useLogout } from "./logout-button";
import { NavUser } from "./nav-user";
import { Alert } from "./ui/alert";
import { useUnsavedChanges } from "./unsaved-changes";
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

// Swaps the item icon for a spinner when a navigation is still pending after 150 ms.
function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  const { pending } = useLinkStatus();
  const [slow, setSlow] = useState(false);
  const icon = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 150);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);
  useEffect(() => {
    // The link status is only readable inside the link, so mark the link itself busy from here.
    icon.current?.closest("a")?.setAttribute("aria-busy", String(slow));
  }, [slow]);
  return slow ? (
    <Loader2 ref={icon} aria-hidden="true" className="animate-spin" />
  ) : (
    <Icon ref={icon} aria-hidden="true" />
  );
}

export function AdminNavigation({
  email,
  area,
  csrfToken,
  children,
}: {
  email: string;
  area: Exclude<AccessArea, "none">;
  csrfToken: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const back = useSearchParams().getAll("back");
  const groups = navigationFor(area);
  const opened = readListReturn(pathname, back);
  // Only a list this account can open is offered as the way back.
  const listReturn =
    opened &&
    groups.some((group) =>
      group.items.some((item) => item.href === opened.section),
    )
      ? opened
      : null;
  const { isMobile, state, setOpenMobile } = useSidebar();
  // One sign-out state for the sidebar footer and the mobile header, which outlives the closed sheet.
  const logout = useLogout(csrfToken);
  const { guard } = useUnsavedChanges();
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
                {coupleName}
              </p>
            </div>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <nav id="primary-navigation" aria-label="Navigasi utama">
            {groups.map((group) => (
              <SidebarGroup key={group.items[0]!.href}>
                {group.label && (
                  <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                )}
                <SidebarMenu>
                  {group.items.map((item) => {
                    const current = listReturn
                      ? item.href === listReturn.section
                      : isCurrentSection(pathname, item.href);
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
                          <Link
                            href={
                              listReturn?.section === item.href
                                ? listReturn.href
                                : item.href
                            }
                            aria-current={current ? "page" : undefined}
                            onClick={() => setOpenMobile(false)}
                          >
                            <NavIcon icon={item.icon} />
                            <span>{item.label}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </nav>
        </SidebarContent>
        <SidebarFooter>
          {/* Sign-out sits inside the menu on mobile so a header mis-tap cannot end the session. */}
          <NavUser
            email={email}
            area={area}
            logout={{
              ...logout,
              logout: async () => guard(() => void logout.logout()),
            }}
          />
        </SidebarFooter>
        {isMobile && (
          // Last in tab order, shown first: the first Tab after opening reaches Dashboard.
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            className="order-first m-2 self-end"
            onClick={() => setOpenMobile(false)}
          >
            <X aria-hidden="true" />
            <span className="sr-only">Tutup menu</span>
          </Button>
        )}
      </Sidebar>
      <SidebarInset>
        <AppHeader listReturn={listReturn} />
        {/* Keeps a mobile sign-out failure visible after the menu sheet closes, below the header row. */}
        <Alert role="status" aria-live="polite" className="mx-4 mb-0 md:hidden">
          {logout.message}
        </Alert>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-4 py-6 md:px-6 lg:px-8"
        >
          {children}
        </main>
      </SidebarInset>
    </>
  );
}
