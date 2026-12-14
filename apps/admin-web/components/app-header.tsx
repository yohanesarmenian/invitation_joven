"use client";

import { ChevronLeft, ChevronRight, PanelLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useSyncExternalStore } from "react";
import { cn } from "cn";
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

export function AppHeader({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const { isMobile, open, openMobile, toggleSidebar } = useSidebar();
  // The trigger stays disabled until hydration attaches its handler.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const trail = breadcrumbTrail(pathname);
  // Below md only one crumb shows: the parent as a back link, or at the top level the group
  // ("Tamu"), since the leaf would repeat the h1 right under it.
  const back = trail.findLastIndex((crumb) => crumb.href);
  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4">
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
      <Separator
        orientation="vertical"
        className="mr-2 data-vertical:h-4 data-vertical:self-center"
      />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1;
            const mobile = back === -1 ? index === 0 : index === back;
            return (
              <Fragment key={crumb.label}>
                {index > 0 && (
                  <BreadcrumbSeparator className="hidden md:block">
                    <ChevronRight />
                  </BreadcrumbSeparator>
                )}
                <BreadcrumbItem
                  className={cn("min-w-0", !mobile && "hidden md:inline-flex")}
                >
                  {last ? (
                    <BreadcrumbPage className="truncate font-medium">
                      {crumb.label}
                    </BreadcrumbPage>
                  ) : crumb.href ? (
                    <BreadcrumbLink asChild>
                      <Link
                        href={crumb.href}
                        className="inline-flex items-center gap-1"
                      >
                        <ChevronLeft
                          aria-hidden="true"
                          className="size-4 md:hidden"
                        />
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
      {children}
    </header>
  );
}
