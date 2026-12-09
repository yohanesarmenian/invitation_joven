"use client";

import { InfoIcon } from "lucide-react";
import { Button } from "./ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./ui/tooltip";

/** A small focusable info icon; the note is its tooltip and accessible description. */
export function InfoTip({ label, text }: { label: string; text: string }) {
  // Own provider: works outside the admin shell (tests, error pages).
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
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
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
