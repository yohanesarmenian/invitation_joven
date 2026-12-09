"use client";

import { PanelLeft } from "lucide-react";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { isCurrentSection, navigationGroups } from "./admin-navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "./ui/breadcrumb";
import { Button } from "./ui/button";
import { Separator } from "./ui/separator";
import { useSidebar } from "./ui/sidebar";

const subscribeHydration = () => () => {};

export function AppHeader({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const { isMobile, open, openMobile, toggleSidebar } = useSidebar();
  // The trigger stays disabled until hydration attaches its handler.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  // Read at render time: admin-navigation imports this module too.
  const current =
    navigationGroups
      .flatMap((group) => group.items)
      .find((item) => isCurrentSection(pathname, item.href))?.label ?? "Admin";
  return (
    <header className="sticky top-0 z-10 flex min-h-14 shrink-0 flex-wrap items-center gap-x-2 border-b bg-background px-4 py-2">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="-ml-1"
        disabled={!hydrated}
        aria-controls="primary-navigation"
        aria-expanded={hydrated && (isMobile ? openMobile : open)}
        onClick={toggleSidebar}
      >
        <PanelLeft aria-hidden="true" />
        <span className="sr-only">Buka navigasi</span>
      </Button>
      <Separator orientation="vertical" className="mr-2 h-4!" />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {children}
    </header>
  );
}
