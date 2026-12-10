import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

// Trimmed from shadcn's alert: only the container is used. Neutral by default; tints only for outcomes.
const alertVariants = cva(
  "my-3 rounded-lg border px-4 py-3 text-sm leading-normal wrap-anywhere empty:hidden",
  {
    variants: {
      variant: {
        info: "bg-muted/40 text-foreground",
        success: "border-[#347354] bg-[#eef7f1] text-[#18472f]",
        error: "border-[#a53330] bg-[#fff1ef] text-[#812624]",
        warning: "border-[#96691e] bg-[#fff8e9] text-[#654512]",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  },
);

function Alert({
  className,
  variant = "info",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Alert };
