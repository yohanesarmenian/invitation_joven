import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Alert } from "./ui/alert";

export type FeedbackTone = "success" | "error" | "warning" | "info";
export function ActionFeedback({
  tone = "info",
  children,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  tone?: FeedbackTone;
  children: ReactNode;
}) {
  if (children === "") return null;
  return (
    <Alert
      variant={tone}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
      {...props}
    >
      {children}
    </Alert>
  );
}
