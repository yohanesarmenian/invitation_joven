import type { ReactNode } from "react";
import { cn } from "cn";
import { Card } from "./ui/card";
import { Skeleton } from "./ui/skeleton";

// Shapes mirror the loaded layout (same cards, gaps and grids) so nothing jumps when data lands.

/** Announces the wait once; the shapes stay out of the accessibility tree. */
export function LoadingState({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function PageHeaderSkeleton({
  actions = 0,
  description = false,
  eyebrow = false,
}: {
  actions?: number;
  description?: boolean;
  eyebrow?: boolean;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow && <Skeleton className="h-5 w-32" />}
        <Skeleton className="h-8 w-48" />
        {description && <Skeleton className="h-5 w-80 max-w-full" />}
      </div>
      {actions > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {Array.from({ length: actions }, (_, index) => (
            <Skeleton key={index} className="h-[38px] w-36" />
          ))}
        </div>
      )}
    </div>
  );
}

const tiles = (count: number, className: string) =>
  Array.from({ length: count }, (_, index) => (
    <Skeleton key={index} className={className} />
  ));
const metricGrid =
  "my-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2";
const field = (className: string) => (
  <div className={cn("flex flex-col gap-2", className)}>
    <Skeleton className="h-5 w-24" />
    <Skeleton className="h-8 w-full" />
  </div>
);

/** A results card: heading row, count line and rows at the table's row height. */
export function TableSkeleton({
  rows = 10,
  note = false,
}: {
  rows?: number;
  note?: boolean;
}) {
  return (
    <Card className="mb-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-5 w-32" />
      </div>
      {note && <Skeleton className="h-5 w-full max-w-md" />}
      <div data-slot="table-skeleton" className="flex flex-col gap-1">
        {tiles(rows, "h-13 w-full")}
      </div>
    </Card>
  );
}

/** `header` is set by route loading files, where the page header has not rendered yet. */
export function InvitationListSkeleton({ header }: { header?: ReactNode }) {
  return (
    <LoadingState label="Memuat undangan…">
      {header}
      <Card variant="paper" className="mb-6 flex flex-col gap-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-5 w-full max-w-lg" />
        <div className={metricGrid}>{tiles(4, "h-[74px]")}</div>
        <div className={metricGrid}>{tiles(3, "h-[74px]")}</div>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-5 w-72 max-w-full" />
        <div className={metricGrid}>{tiles(2, "h-[42px]")}</div>
      </Card>
      <Card className="mb-6">
        <div className="flex flex-wrap items-end gap-2">
          {field("min-w-48 flex-[2_1_12rem]")}
          {field("min-w-36 flex-[1_1_8rem]")}
          {field("min-w-36 flex-[1_1_8rem]")}
          {field("min-w-36 flex-[1_1_8rem]")}
          {/* "Filter lainnya" toggle, then the apply/reset row. */}
          <div className="basis-full">
            <Skeleton className="h-[38px] w-36" />
          </div>
          <Skeleton className="h-[38px] w-36" />
        </div>
      </Card>
      <TableSkeleton note />
    </LoadingState>
  );
}

/** RSVP and Ucapan: optional tabs, a filter card and the results table. */
export function ListSkeleton({
  label,
  tabs = false,
  filters = true,
  header,
}: {
  label: string;
  tabs?: boolean;
  filters?: boolean;
  header?: ReactNode;
}) {
  return (
    <LoadingState label={label}>
      {header}
      {tabs && (
        <div className="mb-4 flex flex-wrap gap-2">{tiles(4, "h-9 w-28")}</div>
      )}
      {filters && (
        <Card className="mb-6">
          <div className="flex flex-wrap items-end gap-2">
            {field("min-w-48 flex-[2_1_12rem]")}
            {field("min-w-36 flex-[1_1_8rem]")}
            {field("min-w-36 flex-[1_1_8rem]")}
          </div>
        </Card>
      )}
      <TableSkeleton />
    </LoadingState>
  );
}

/** Detail, form and settings pages: stacked cards. */
export function CardsSkeleton({
  label,
  cards = [56, 40],
  header,
}: {
  label: string;
  /** Card heights in Tailwind spacing units. */
  cards?: number[];
  header?: ReactNode;
}) {
  return (
    <LoadingState label={label}>
      {header}
      <div className="flex flex-col gap-6">
        {cards.map((height, index) => (
          <Card key={index} className="flex flex-col gap-3">
            <Skeleton className="h-7 w-48" />
            <Skeleton
              className="w-full"
              style={{ height: `calc(var(--spacing) * ${height})` }}
            />
          </Card>
        ))}
      </div>
    </LoadingState>
  );
}
