import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../../lib/utils";

// Trimmed shadcn Badge: the editorial status pill. Font size only, so the line height stays inherited.
const badgeVariants = cva(
  "inline-block rounded-[20px] px-[9px] py-[3px] text-[0.75rem]",
  {
    variants: {
      variant: {
        default: "bg-[#e8eee5] text-[#305140]",
        muted: "bg-[#eef0ed] text-[#596471]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge };
