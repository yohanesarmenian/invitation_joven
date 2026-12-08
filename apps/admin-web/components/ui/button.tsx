import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "../../lib/utils";

// Values mirror the legacy editorial buttons; editorial-layout.e2e.ts asserts the danger hover colours.
// No outline-none/ring: the global :focus-visible outline stays the focus indicator.
//
// Admin button convention (one size: min-h-11 = 44px touch target):
// - default: the one primary action of a form/panel (submit, save, create, publish).
// - secondary (outlined): cancel, close, retry/reload, pagination, alternate downloads,
//   unpressed toggle options; links that look like buttons use <Button asChild>.
// - destructive-outline: opens a delete/disable/reset/archive step; destructive: confirms it.
// - ghost: light inline actions next to a field (e.g. clear a date).
// - Pending: keep the button disabled and swap the label ("Menyimpan…"), not a spinner.
// - Icon-only buttons need an aria-label (or sr-only text).
const buttonVariants = cva(
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] border px-[1.2rem] py-[0.65rem] text-center text-[0.875rem] font-medium no-underline disabled:cursor-default disabled:opacity-65",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:not-disabled:bg-[#294257]",
        secondary:
          "border-[#9aa4a9] bg-transparent text-primary hover:not-disabled:bg-secondary",
        destructive:
          "border-[#9f2020] bg-[#9f2020] text-white hover:not-disabled:bg-destructive",
        "destructive-outline":
          "border-[#9f2020] bg-white text-destructive hover:not-disabled:bg-[#f8e9e4]",
        ghost:
          "border-transparent bg-transparent text-primary hover:not-disabled:bg-secondary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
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
      className={cn(buttonVariants({ variant, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
