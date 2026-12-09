import Link from "next/link";
import type { ReactNode } from "react";

/** One KPI tile inside a `StatGrid`. */
export function StatCard({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Makes the whole tile a link to the matching filtered list. */
  href?: string;
}) {
  return (
    <div
      data-testid="metric"
      className="relative rounded-lg border bg-card p-4 transition-colors has-[a:hover]:bg-muted/50 has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-ring"
    >
      <dt className="text-sm text-muted-foreground">
        {href ? (
          <Link
            href={href}
            prefetch={false}
            className="outline-none after:absolute after:inset-0 after:rounded-lg"
          >
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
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
