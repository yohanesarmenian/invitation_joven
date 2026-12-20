"use client";

import { ChevronRight, PanelLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useSyncExternalStore } from "react";
import { cn } from "cn";
import type { ListReturn } from "../lib/list-return";
import { breadcrumbTrail } from "../lib/navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./ui/breadcrumb";
import { Button } from "./ui/button";
import { Separator } from "./ui/separator";
import { useSidebar } from "./ui/sidebar";

const subscribeHydration = () => () => {};

export function AppHeader({
  listReturn,
  children,
}: {
  listReturn?: ListReturn | null;
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  const { isMobile, open, openMobile, toggleSidebar } = useSidebar();
  // The trigger stays disabled until hydration attaches its handler.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const trail = breadcrumbTrail(pathname, listReturn);
  // Below md only the nearest linked parent (the way back) and the leaf show; the unlinked
  // group ("Tamu") is a sidebar heading, not a place.
  const back = trail.findLastIndex((crumb) => crumb.href);
  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4">
      {/* After the sidebar in tab order on purpose: on desktop the sidebar is already open and this
          only collapses it, and on mobile the closed sheet is not in the DOM, so this is the first stop. */}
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
        <span className="sr-only">Buka/tutup menu</span>
      </Button>
      {/* A lone crumb (Dashboard) would only repeat the h1 under it. */}
      {trail.length > 1 && (
        <Separator
          orientation="vertical"
          className="mr-2 data-vertical:h-4 data-vertical:self-center"
        />
      )}
      {trail.length > 1 && (
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            {trail.map((crumb, index) => {
              const last = index === trail.length - 1;
              const mobile = last || index === back;
              return (
                <Fragment key={crumb.label}>
                  {index > 0 && (
                    <BreadcrumbSeparator
                      className={cn(
                        !(last && back !== -1) && "hidden md:block",
                      )}
                    >
                      <ChevronRight />
                    </BreadcrumbSeparator>
                  )}
                  <BreadcrumbItem
                    className={cn(
                      "min-w-0",
                      !mobile && "hidden md:inline-flex",
                    )}
                  >
                    {last ? (
                      <BreadcrumbPage className="truncate font-medium">
                        {crumb.label}
                      </BreadcrumbPage>
                    ) : crumb.href ? (
                      <BreadcrumbLink asChild>
                        <Link href={crumb.href} className="shrink-0">
                          {crumb.label}
                        </Link>
                      </BreadcrumbLink>
                    ) : (
                      crumb.label
                    )}
                  </BreadcrumbItem>
                </Fragment>
              );
            })}
          </BreadcrumbList>
        </Breadcrumb>
      )}
      {children}
    </header>
  );
}
