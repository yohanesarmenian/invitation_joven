import type { ComponentProps, ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { ListPageSize } from "./list-page-size";
import { Button } from "./ui/button";
import { Pagination, PaginationContent, PaginationItem } from "./ui/pagination";
import Link from "next/link";

type PageSizeProps =
  | ComponentProps<typeof ListPageSize>
  | { action?: undefined; query?: undefined };

/**
 * The one list pager: "a–b dari N {noun}", optional page size and secondary prev/next
 * ("Sebelumnya" / "Berikutnya" from sm; chevrons only on phones).
 * Server lists pass `href` (links); client lists pass `onPage` (buttons).
 * Prev/next hide when everything fits on one page; the count stays.
 * Render only when the page has rows.
 */
export function ListFooter({
  label,
  noun,
  page,
  shown,
  href,
  onPage,
  disabled = false,
  ...pageSize
}: {
  label: string;
  noun: string;
  page: {
    number: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  shown: number;
  href?: (page: number) => string;
  onPage?: (page: number) => void;
  /** Client lists: blocks paging while a read or action is running. */
  disabled?: boolean;
} & PageSizeProps) {
  const first = (page.number - 1) * page.pageSize + 1;
  const target = (n: number) =>
    disabled || n < 1 || n > page.totalPages ? null : n;
  // Past the last page (rows removed meanwhile) still needs the way back.
  const paged = page.totalPages > 1 || page.number > 1;
  return (
    <Pagination
      aria-label={label}
      className="mx-0 flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-muted-foreground tabular-nums">
        {`${first}–${first + shown - 1} dari ${page.totalItems} ${noun}`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {pageSize.action && <ListPageSize {...pageSize} />}
        {paged && (
          <PaginationContent className="gap-2">
            <PaginationItem>
              <PageLink
                label="Halaman sebelumnya"
                page={target(page.number - 1)}
                href={href}
                onPage={onPage}
                text="sm:after:content-['Sebelumnya']"
              >
                <ChevronLeftIcon aria-hidden="true" />
              </PageLink>
            </PaginationItem>
            <PaginationItem>
              <PageLink
                label="Halaman berikutnya"
                page={target(page.number + 1)}
                href={href}
                onPage={onPage}
                text="sm:before:content-['Berikutnya']"
              >
                <ChevronRightIcon aria-hidden="true" />
              </PageLink>
            </PaginationItem>
          </PaginationContent>
        )}
      </div>
    </Pagination>
  );
}

// Square on phones, text button from sm (the shadcn PaginationPrevious shape).
// The word is a pseudo-element, so long lists pay no extra node; aria-label carries the name.
const look = "h-9 min-w-9 px-2.5 max-sm:px-0";

function PageLink({
  label,
  page,
  href,
  onPage,
  text,
  children,
}: {
  label: string;
  text: string;
  page: number | null;
  href?: (page: number) => string;
  onPage?: (page: number) => void;
  children: ReactNode;
}) {
  if (page !== null && href)
    return (
      <Button
        asChild
        variant="secondary"
        size={null}
        className={`${look} ${text}`}
      >
        {/* next/link keeps client navigation; prefetch off like the lists before. */}
        <Link prefetch={false} href={href(page)} aria-label={label}>
          {children}
        </Link>
      </Button>
    );
  return (
    <Button
      type="button"
      variant="secondary"
      size={null}
      className={`${look} ${text}`}
      disabled={page === null}
      aria-label={label}
      onClick={page === null ? undefined : () => onPage?.(page)}
    >
      {children}
    </Button>
  );
}
