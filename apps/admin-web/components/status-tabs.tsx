"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { tabsListVariants } from "./ui/tabs";

/**
 * Tab-styled status filter. Each tab is a link (the status lives in the URL), so it works before
 * hydration and in a new tab; plain clicks go through `onChange` so the list applies it in place.
 */
export function StatusTabs<T extends string | undefined>({
  label,
  value,
  options,
  href,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [status: T, label: string, count?: ReactNode])[];
  href: (status: T) => string;
  onChange: (status: T) => void;
}) {
  return (
    <nav
      aria-label={label}
      className={cn(
        tabsListVariants(),
        // Wraps onto a second row on phones: every status stays visible, none scrolls away.
        // Wrapped rows fill the width, so the pill reads as even rows, not a ragged block.
        "h-auto min-h-9 max-w-full flex-wrap justify-start max-sm:w-full max-sm:*:grow",
        options.length >= 4 &&
          "@min-[20rem]:@max-[32rem]:grid @min-[20rem]:@max-[32rem]:w-full @min-[20rem]:@max-[32rem]:grid-cols-2 @min-[20rem]:@max-[32rem]:*:h-auto @min-[20rem]:@max-[32rem]:*:min-h-[30px] @min-[20rem]:@max-[32rem]:*:px-1 @min-[20rem]:@max-[32rem]:*:whitespace-normal",
        // A fifth tab: "Semua" takes the full first row, the rest pair up below.
        options.length === 5 && "@min-[20rem]:@max-[32rem]:*:first:col-span-2",
      )}
    >
      {options.map(([status, text, count]) => (
        <Link
          key={text}
          href={href(status)}
          prefetch={false}
          aria-current={status === value ? "page" : undefined}
          onNavigate={(event) => {
            event.preventDefault();
            if (status !== value) onChange(status);
          }}
          className="inline-flex h-[30px] items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground/60 no-underline transition-colors hover:text-foreground aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
        >
          {text}
          {count !== undefined && (
            <span className="text-muted-foreground tabular-nums empty:hidden">
              {count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
