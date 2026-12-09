"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import {
  messageListHref,
  parseMessageQuery,
  type MessageQuery,
} from "../src/messages/query";
import { Button } from "./ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { FormSelect } from "./form-select";
import { ListToolbar } from "./list-toolbar";

/** Selects apply at once; the page size applies on Enter or when the field is left. */
export function MessageFilters({ query }: { query: MessageQuery }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(query);
  const [error, setError] = useState("");
  const [pageSize, setPageSize] = useState(String(query.pageSize));
  const [seen, setSeen] = useState(query.pageSize);
  if (query.pageSize !== seen) {
    setSeen(query.pageSize);
    setPageSize(String(query.pageSize));
  }

  function apply(patch: Partial<Record<keyof MessageQuery, string>>) {
    const next = parseMessageQuery(
      Object.fromEntries(
        Object.entries({ ...shown, ...patch, page: undefined })
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, String(value)]),
      ),
    );
    if (!next) {
      setError("Tampilkan 1–100 ucapan per halaman.");
      return;
    }
    setError("");
    startTransition(() => {
      setShown(next);
      router.push(messageListHref(next, 1), { scroll: false });
    });
  }
  const applyPageSize = () => {
    if (pageSize !== String(shown.pageSize)) apply({ pageSize });
  };
  const reset = {
    ...parseMessageQuery({})!,
    invitationId: query.invitationId,
  };
  const resetHref = query.invitationId
    ? `/messages?invitationId=${query.invitationId}`
    : "/messages";

  return (
    <form
      className="mb-4 flex flex-col gap-2"
      aria-label="Filter ucapan tamu"
      data-list-pending={pending || undefined}
      onSubmit={(event) => event.preventDefault()}
    >
      <ListToolbar>
        <FormSelect
          id="hidden"
          aria-label="Status moderasi"
          className="w-auto min-w-48"
          value={shown.hidden}
          onValueChange={(hidden) => apply({ hidden })}
          options={[
            ["all", "Semua ucapan"],
            ["visible", "Tidak disembunyikan"],
            ["hidden", "Hanya yang disembunyikan"],
          ]}
        />
        <InputGroup className="w-36">
          <InputGroupInput
            id="pageSize"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            step={1}
            aria-label="Per halaman"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "message-filter-error" : undefined}
            value={pageSize}
            onChange={(event) => setPageSize(event.currentTarget.value)}
            onBlur={applyPageSize}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              applyPageSize();
            }}
          />
          <InputGroupAddon align="inline-end">/ halaman</InputGroupAddon>
        </InputGroup>
        {shown.hidden !== reset.hidden && (
          <Button asChild variant="ghost">
            <Link
              href={resetHref}
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
                setError("");
                startTransition(() => {
                  setShown(reset);
                  router.push(resetHref, { scroll: false });
                });
              }}
            >
              Hapus filter
            </Link>
          </Button>
        )}
        <FormSelect
          id="sortOrder"
          aria-label="Urutkan"
          className="ml-auto w-auto min-w-36"
          value={shown.sortOrder}
          onValueChange={(sortOrder) => apply({ sortOrder })}
          options={[
            ["desc", "Terbaru"],
            ["asc", "Terlama"],
          ]}
        />
      </ListToolbar>
      <p
        id="message-filter-error"
        className="text-sm text-destructive empty:hidden"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <p className="sr-only" role="status">
        {pending ? "Memuat ucapan…" : ""}
      </p>
    </form>
  );
}
