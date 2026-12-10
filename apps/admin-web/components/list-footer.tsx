import type { ComponentProps, ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { ListPageSize } from "./list-page-size";
import { Button } from "./ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
} from "./ui/pagination";

/** List footer: "a–b dari N {noun}", page size and icon prev/next. Render only when the page has rows. */
export function ListFooter({
  label,
  noun,
  page,
  shown,
  href,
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
  href: (page: number) => string;
} & ComponentProps<typeof ListPageSize>) {
  const first = (page.number - 1) * page.pageSize + 1;
  return (
    <Pagination
      aria-label={label}
      className="mx-0 flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-muted-foreground tabular-nums">
        {`${first}–${first + shown - 1} dari ${page.totalItems} ${noun}`}
      </p>
      <div className="flex items-center gap-2">
        <ListPageSize {...pageSize} />
        <PaginationContent>
          <PaginationItem>
            <PageLink
              label="Sebelumnya"
              href={page.number > 1 ? href(page.number - 1) : null}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </PageLink>
          </PaginationItem>
          <PaginationItem>
            <PageLink
              label="Berikutnya"
              href={
                page.number < page.totalPages ? href(page.number + 1) : null
              }
            >
              <ChevronRightIcon aria-hidden="true" />
            </PageLink>
          </PaginationItem>
        </PaginationContent>
      </div>
    </Pagination>
  );
}

function PageLink({
  label,
  href,
  children,
}: {
  label: string;
  href: string | null;
  children: ReactNode;
}) {
  return href ? (
    <PaginationLink size="icon" href={href} aria-label={label}>
      {children}
    </PaginationLink>
  ) : (
    <Button variant="ghost" size="icon" disabled aria-label={label}>
      {children}
    </Button>
  );
}
