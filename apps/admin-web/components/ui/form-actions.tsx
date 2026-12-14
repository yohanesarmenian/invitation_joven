import * as React from "react";
import { cn } from "../../lib/utils";

// One action-row rule for forms, dialogs and sheets. Children go cancel first, primary last:
// right-aligned on desktop, stacked full width on phones with the primary on top.
// A destructive-outline opener goes first and sits apart on the left (at the bottom on phones).
export const actionRow =
  "flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:[&>[data-variant=destructive-outline]]:mr-auto";

function FormActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="form-actions"
      className={cn(actionRow, className)}
      {...props}
    />
  );
}

export { FormActions };
