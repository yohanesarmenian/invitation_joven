import type { ReactNode } from "react";

export function ListToolbar({ children }: { children: ReactNode }) {
  return (
    // Phones: each wrapped row fills the width, so no control is left as a ragged orphan.
    <div
      data-testid="list-toolbar"
      className="flex flex-wrap items-center gap-2 max-sm:*:grow"
    >
      {children}
    </div>
  );
}
