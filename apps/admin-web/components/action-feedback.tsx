import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "../lib/utils";
import { Alert } from "./ui/alert";

export type FeedbackTone = "success" | "error" | "warning" | "info";

/**
 * One feedback message. `action` puts the follow-up control (usually a small
 * secondary Button) inside the same Alert, e.g. the uncertain-save pattern:
 * `<ActionFeedback tone="warning" action={<Button size="sm">Muat ulang</Button>}>`.
 */
export function ActionFeedback({
  tone = "info",
  action,
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  tone?: FeedbackTone;
  action?: ReactNode;
  children: ReactNode;
}) {
  if (children === "") return null;
  return (
    <Alert
      variant={tone}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      className={cn(
        action && "flex flex-wrap items-center gap-x-4 gap-y-2",
        className,
      )}
      {...props}
    >
      {action ? (
        <>
          <div className="min-w-0 flex-1 basis-56">{children}</div>
          <div className="flex shrink-0 flex-wrap gap-2">{action}</div>
        </>
      ) : (
        children
      )}
    </Alert>
  );
}
