import type { ReactNode } from "react";
import { cn } from "cn";

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "mb-6 flex flex-wrap items-start justify-between gap-4",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        // Phones: actions take their own full-width row and text buttons share it evenly.
        <div
          data-slot="page-header-actions"
          className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>[data-size=default]]:grow"
        >
          {actions}
        </div>
      )}
    </header>
  );
}
