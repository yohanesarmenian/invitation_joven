import type { ReactNode } from "react";

export function ListToolbar({ children }: { children: ReactNode }) {
  return (
    <div
      data-testid="list-toolbar"
      className="flex flex-wrap items-center gap-2"
    >
      {children}
    </div>
  );
}
