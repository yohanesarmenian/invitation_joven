import * as React from "react";
import { cn } from "../../lib/utils";

// Look only: width/display stay with the surrounding layout CSS.
// No outline-none/ring: the global :focus-visible outline stays the focus indicator.
export const controlLook =
  "rounded-[4px] border border-input bg-card p-[0.65rem] text-[1rem] text-foreground disabled:cursor-not-allowed disabled:opacity-65";

function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn(controlLook, "min-h-11", className)}
      {...props}
    />
  );
}

export { Input };
