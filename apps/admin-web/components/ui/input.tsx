import * as React from "react";
import { cn } from "../../lib/utils";

// Look only: width/display stay with the surrounding layout CSS.
// No outline-none/ring: the global :focus-visible outline stays the focus indicator.
export const controlLook =
  "rounded-md border border-input bg-background px-3 py-1.5 text-base text-foreground shadow-xs placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm";

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn(controlLook, "min-h-9 min-w-0", className)}
      {...props}
    />
  );
}

export { Input };
