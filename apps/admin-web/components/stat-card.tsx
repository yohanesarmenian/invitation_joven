import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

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
      className={cn(
        // Same radius and shadow as Card, so tiles and panels share one surface.
        "relative rounded-[0.75rem] border bg-card p-4 shadow-sm",
        href &&
          "group transition-colors has-[a:hover]:border-foreground/25 has-[a:hover]:bg-muted/50 has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-ring",
      )}
    >
      {href && (
        <ArrowUpRight
          aria-hidden="true"
          className="absolute top-3 right-3 size-4 text-muted-foreground transition-colors group-has-[a:hover]:text-foreground"
        />
      )}
      {/* Two lines on phones, so values in one row share a baseline however labels wrap. */}
      <dt
        className={cn(
          "min-h-[2lh] text-sm text-muted-foreground sm:min-h-0",
          href && "pr-6",
        )}
      >
        {href ? (
          <Link
            href={href}
            prefetch={false}
            className="outline-none after:absolute after:inset-0 after:rounded-[0.75rem]"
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
  columns = 4,
}: {
  label: string;
  children: ReactNode;
  /** Desktop columns: 2 when only two tiles render, so they fill the row. */
  columns?: 2 | 4;
}) {
  return (
    // A dl may not carry a name, and a role on it orphans dt/dd (axe dlitem): name a wrapper.
    <div role="group" aria-label={label}>
      <dl
        data-testid="stat-grid"
        className={cn(
          "grid grid-cols-2 gap-3 lg:gap-4",
          columns === 4 && "lg:grid-cols-4",
        )}
      >
        {children}
      </dl>
    </div>
  );
}
