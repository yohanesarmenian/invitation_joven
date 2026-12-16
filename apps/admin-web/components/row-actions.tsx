"use client";

import { useState, type ReactNode } from "react";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

/** Secondary row actions; pass `DropdownMenuItem`s as children. Radix returns focus to the trigger on close. */
export function RowActions({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  // A click before hydration would be lost, so the trigger waits like the other row buttons.
  const hydrated = useHydrated();
  // Each open mounts fresh content: reopening one still in its exit animation would reuse it, and Radix
  // only moves focus into a menu when it mounts.
  const [opens, setOpens] = useState(0);
  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => open && setOpens((count) => count + 1)}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          disabled={!hydrated}
        >
          {/* lucide's ellipsis as one path: three circles per row add up on 25-row lists. */}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          >
            <path d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        key={opens}
        align="end"
        className="w-max max-w-[calc(100vw-2rem)]"
      >
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
