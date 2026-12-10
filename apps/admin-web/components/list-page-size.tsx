"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { InvitationQuery } from "../src/invitations/query";
import type { RsvpQuery } from "../src/rsvps/query";
import type { MessageQuery } from "../src/messages/query";
import { FormSelect } from "./form-select";

const sizes = [10, 25, 50, 100];

/** Footer page-size picker: applies on change and returns to page 1 with the other filters kept. */
export function ListPageSize({
  action,
  query,
}: {
  action: "/invitations" | "/rsvps" | "/messages";
  query: InvitationQuery | RsvpQuery | MessageQuery;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // A size typed into the URL (e.g. 2) stays selectable so the control shows the truth.
  const options = [...new Set([...sizes, query.pageSize])]
    .sort((a, b) => a - b)
    .map((size) => [String(size), `${size} / halaman`] as const);
  return (
    <FormSelect
      id="pageSize"
      aria-label="Per halaman"
      className="w-auto min-w-32"
      value={String(query.pageSize)}
      disabled={pending}
      options={options}
      onValueChange={(pageSize) => {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(query))
          if (value !== undefined && key !== "page" && key !== "pageSize")
            params.set(key, String(value));
        params.set("page", "1");
        params.set("pageSize", pageSize);
        startTransition(() => router.push(`${action}?${params}`));
      }}
    />
  );
}
