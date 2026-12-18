"use client";

import type { ReactNode } from "react";
import { Button } from "./ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./ui/sheet";

/** Phones open one activity's details in a sheet, so table rows keep a fixed height. */
export function ActivityDetails({
  action,
  when,
  children,
}: {
  action: string;
  when: string;
  children: ReactNode;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 px-2 text-xs text-muted-foreground"
        >
          Rincian
          <span className="sr-only">
            {" "}
            {action}, {when}
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle className="text-lg font-semibold">
            Rincian aktivitas
          </SheetTitle>
          <SheetDescription>
            {action} · {when}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col items-start gap-2 p-4">{children}</div>
        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="secondary">
              Tutup
            </Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
