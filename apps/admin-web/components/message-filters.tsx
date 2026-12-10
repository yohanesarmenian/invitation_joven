"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import {
  messageListHref,
  messageQueryString,
  parseMessageQuery,
  type MessageQuery,
} from "../src/messages/query";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
import { ListToolbar } from "./list-toolbar";
import { ToolbarSearch } from "./toolbar-search";

/** Selects apply at once; the page size lives in the list footer. */
export function MessageFilters({ query }: { query: MessageQuery }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(query);
  const [searchError, setSearchError] = useState("");
  const [seen, setSeen] = useState(() => messageQueryString(query));
  if (messageQueryString(query) !== seen) {
    setSeen(messageQueryString(query));
    setSearchError("");
  }

  function apply(patch: Partial<Record<keyof MessageQuery, string>>) {
    const next = parseMessageQuery(
      Object.fromEntries(
        Object.entries({ ...shown, ...patch, page: undefined })
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, String(value)]),
      ),
    );
    // The selects only offer valid values, so a rejected query is a too-long search.
    if (!next)
      return setSearchError("Gunakan maksimal 100 karakter untuk pencarian.");
    setSearchError("");
    startTransition(() => {
      setShown(next);
      router.push(messageListHref(next, 1), { scroll: false });
    });
  }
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
        <ToolbarSearch
          label="Cari ucapan"
          placeholder="Ucapan, pengirim, atau undangan"
          value={shown.search ?? ""}
          at={messageQueryString(shown)}
          disabled={!hydrated}
          errorId={searchError ? "message-search-error" : undefined}
          onSearch={(search) => apply({ search })}
        />
        <FormSelect
          id="hidden"
          aria-label="Status moderasi"
          className="w-auto min-w-48"
          value={shown.hidden}
          onValueChange={(hidden) => apply({ hidden })}
          options={[
            ["all", "Semua ucapan"],
            ["visible", "Tampil"],
            ["hidden", "Tersembunyi"],
          ]}
        />
        {(shown.hidden !== reset.hidden || shown.search) && (
          <Button asChild variant="ghost">
            <Link
              href={resetHref}
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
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
        id="message-search-error"
        className="text-sm text-destructive empty:hidden"
        role={searchError ? "alert" : undefined}
      >
        {searchError}
      </p>
      <p className="sr-only" role="status">
        {pending ? "Memuat ucapan…" : ""}
      </p>
    </form>
  );
}
