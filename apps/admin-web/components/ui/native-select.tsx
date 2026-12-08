import * as React from "react";
import { cn } from "../../lib/utils";
import { controlLook } from "./input";

// Trimmed from shadcn's native-select: keeps the browser arrow, so no wrapper or icon.
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      data-slot="native-select"
      className={cn(controlLook, "min-h-11", className)}
      {...props}
    />
  );
}

export { NativeSelect };
