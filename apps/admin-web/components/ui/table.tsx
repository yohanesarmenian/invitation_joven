import * as React from "react";

import { cn } from "../../lib/utils";

// Trimmed shadcn Table: only the scroll container and native table; cell styling stays per table in legacy CSS.
function Table({
  className,
  containerClassName,
  containerProps,
  ...props
}: React.ComponentProps<"table"> & {
  containerClassName?: string;
  containerProps?: React.ComponentProps<"div">;
}) {
  return (
    <div
      data-slot="table-container"
      className={cn("max-w-full overflow-x-auto", containerClassName)}
      {...containerProps}
    >
      <table data-slot="table" className={className} {...props} />
    </div>
  );
}

export { Table };
