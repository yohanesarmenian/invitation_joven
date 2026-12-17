import type { ReactNode } from "react";

export function ListToolbar({
  children,
  className = "flex flex-wrap items-center gap-2 max-sm:*:grow",
}: {
  children: ReactNode;
  /** Replaces the default layout, for toolbars that pair controls differently on phones. */
  className?: string;
}) {
  return (
    // Phones: each wrapped row fills the width, so no control is left as a ragged orphan.
    <div data-testid="list-toolbar" className={className}>
      {children}
    </div>
  );
}
