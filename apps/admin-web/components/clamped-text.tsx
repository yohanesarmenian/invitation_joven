"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

/**
 * Guest-written text clamped to a few lines. The toggle shows only when the clamp actually cuts
 * text off, measured again whenever the box resizes (viewport, breakpoint clamp, font load).
 */
export function ClampedText({
  text,
  clamp = "line-clamp-2",
  className,
  testId,
}: {
  text: string;
  /** Tailwind line-clamp classes, e.g. "line-clamp-3 md:line-clamp-2". */
  clamp?: string;
  className?: string;
  testId?: string;
}) {
  const box = useRef<HTMLParagraphElement>(null),
    id = useId();
  const [open, setOpen] = useState(false),
    [clamped, setClamped] = useState(false);
  useEffect(() => {
    const element = box.current;
    // Expanded text never overflows, so keep the last measurement while open.
    if (!element || open) return;
    const measure = () =>
      setClamped(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);
  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <p
        ref={box}
        id={id}
        data-testid={testId}
        className={cn("whitespace-pre-wrap wrap-anywhere", !open && clamp)}
      >
        {text}
      </p>
      {(open || clamped) && (
        // No intrinsic width: in an auto-sized table column the toggle must not widen the
        // column, or the text unclamps, the toggle goes, and the layout flips every frame.
        <div className="self-stretch contain-inline-size">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            // Ghost padding pulls back so the label lines up with the text above.
            className="-ml-3"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Tutup" : "Selengkapnya"}{" "}
            <span aria-hidden="true">{open ? "▴" : "▾"}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
