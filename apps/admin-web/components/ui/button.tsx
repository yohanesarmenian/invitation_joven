import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "../../lib/utils";

// No outline-none/ring: the global :focus-visible outline stays the focus indicator.
//
// Admin button convention:
// - default: the one primary action of a form/panel (submit, save, create, publish).
// - secondary (outlined): cancel, close, retry/reload, pagination, alternate downloads,
//   unpressed toggle options; links that look like buttons use <Button asChild>.
// - destructive-outline: opens a delete/disable/reset/archive step; destructive: confirms it.
// - ghost: light inline actions next to a field (e.g. clear a date).
// - Pending: keep the button disabled and swap the label ("Menyimpan…"), not a spinner.
// - Icon-only buttons need an aria-label (or sr-only text).
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent text-center text-sm font-medium no-underline transition-colors disabled:cursor-default disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:not-disabled:bg-primary/90",
        secondary:
          "border-border bg-background text-foreground shadow-xs hover:not-disabled:bg-accent hover:not-disabled:text-accent-foreground",
        destructive:
          "bg-destructive text-white hover:not-disabled:bg-destructive/90",
        "destructive-outline":
          "border-destructive/40 bg-background text-destructive hover:not-disabled:bg-destructive/10",
        ghost:
          "text-foreground hover:not-disabled:bg-accent hover:not-disabled:text-accent-foreground",
      },
      size: {
        default: "min-h-9 px-4 py-2",
        sm: "min-h-8 gap-1 px-3 text-[0.8rem]",
        icon: "size-9",
        "icon-sm": "size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
