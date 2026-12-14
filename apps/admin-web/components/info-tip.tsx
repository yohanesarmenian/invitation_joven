"use client";

import { InfoIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

/** A small info button; tap, click, Enter or Space opens the note (a tooltip never opens on touch). */
export function InfoTip({ label, text }: { label: string; text: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* 24px keeps the minimum pointer target inside a compact table header. */}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          className="size-6 text-muted-foreground"
        >
          <InfoIcon aria-hidden="true" className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        className="w-auto max-w-72 font-normal whitespace-normal"
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}
