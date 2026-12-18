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
}: {
  actions?: number;
  description?: boolean;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <Skeleton className="h-8 w-48" />
        {description && <Skeleton className="h-5 w-80 max-w-full" />}
      </div>
      {actions > 0 && (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {Array.from({ length: actions }, (_, index) => (
            <Skeleton key={index} className="h-[38px] w-36 max-sm:grow" />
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

/** The list toolbar: optional status tabs over one row of 36px controls, sort on the right. */
function ToolbarSkeleton({
  tabs,
  controls,
}: {
  tabs: boolean;
  controls: string[];
}) {
  return (
    <div className="mb-4 flex flex-col gap-3">
      {tabs && <Skeleton className="h-9 w-full max-w-md" />}
      <div className="flex flex-wrap items-center gap-2">
        {controls.map((width, index) => (
          <Skeleton key={index} className={cn("h-9", width)} />
        ))}
        <Skeleton className="ml-auto h-9 w-40" />
      </div>
    </div>
  );
}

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
      {/* Phones show the totals below the list, so the table keeps its place. */}
      <div className="mb-6 max-sm:hidden">
        {/* The "Undangan aktif" title above the totals. */}
        <Skeleton className="mb-3 h-5 w-32" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {tiles(4, "h-[110px] lg:h-[114px] rounded-lg")}
        </div>
      </div>
      <ToolbarSkeleton tabs controls={["w-full sm:w-72", "w-36"]} />
      <DataTableSkeleton rows={8} />
    </LoadingState>
  );
}

/** The bordered data table: a 36px header bar and rows at the 52px row height. */
function DataTableSkeleton({ rows }: { rows: number }) {
  return (
    <div
      data-slot="table-skeleton"
      className="mb-6 overflow-hidden rounded-lg border"
    >
      <div className="h-9 border-b bg-muted/40" />
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex h-[53px] items-center gap-6 border-b px-3 last:border-0"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
          <Skeleton className="h-5 w-28" />
          <Skeleton className="size-8" />
        </div>
      ))}
    </div>
  );
}

/** RSVP and Ucapan: the toolbar (with or without status tabs) and the results table. */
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
      {filters && (
        <ToolbarSkeleton
          tabs={tabs}
          controls={
            tabs ? ["w-full sm:w-72", "w-36", "w-36"] : ["w-48", "w-36"]
          }
        />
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
