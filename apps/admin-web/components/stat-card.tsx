import type { ReactNode } from "react";

/** One KPI tile inside a `StatGrid`. */
export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div data-testid="metric" className="rounded-lg border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums lg:text-3xl">
        {value}
      </dd>
      {hint && <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

export function StatGrid({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    // A dl may not carry a name, and a role on it orphans dt/dd (axe dlitem): name a wrapper.
    <div role="group" aria-label={label}>
      <dl
        data-testid="stat-grid"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
      >
        {children}
      </dl>
    </div>
  );
}
