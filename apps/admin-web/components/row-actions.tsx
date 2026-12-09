"use client";

import type { ReactNode } from "react";
import { MoreHorizontalIcon } from "lucide-react";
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
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          disabled={!hydrated}
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
