import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "../../lib/utils";

// Trimmed from shadcn's card: container only, a <section> because panels are titled regions.
// Variants mirror the legacy .import-panel (default) and the staff/reports/check-in paper panels.
const cardVariants = cva("min-w-0 rounded-[0.75rem] border wrap-anywhere", {
  variants: {
    variant: {
      default: "border-(--admin-slate) bg-white p-[clamp(0.875rem,2vw,1.5rem)]",
      paper: "border-border bg-card p-[clamp(16px,3vw,24px)]",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function Card({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"section"> &
  VariantProps<typeof cardVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "section";
  return (
    <Comp
      data-slot="card"
      data-variant={variant}
      className={cn(cardVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Card };
