"use client";

import { ListSort } from "./list-sort";
import { useHydrated } from "../src/invitations/use-hydrated";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import {
  parseRsvpQuery,
  rsvpListHref,
  rsvpQueryString,
  type RsvpQuery,
} from "../src/rsvps/query";
import { Button } from "./ui/button";
import { FieldError } from "./ui/field";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { FormSelect, type SelectOption } from "./form-select";
import { ListToolbar } from "./list-toolbar";
import { StatusTabs } from "./status-tabs";
import { ToolbarSearch } from "./toolbar-search";

const sideOptions: SelectOption[] = [
  ...Object.entries(sideLabels),
  ["UNASSIGNED", unassignedSideLabel],
];
const defaultQuery = parseRsvpQuery({})!;

/** Every change applies at once (search after a pause); the list below dims while it loads. */
export function RsvpFilters({
  events,
  query,
  counts = {},
}: {
  events: AdminEventsResponse["events"];
  query: RsvpQuery;
  /** Totals per status tab; a missing status shows no count. */
  counts?: Partial<Record<NonNullable<RsvpQuery["status"]>, ReactNode>>;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(query);
  const [error, setError] = useState("");

  function apply(patch: Partial<Record<keyof RsvpQuery, string>>) {
    const next = parseRsvpQuery({
      ...Object.fromEntries(
        Object.entries({ ...shown, ...patch, page: undefined })
          .filter(([, value]) => value !== undefined && value !== "")
          .map(([key, value]) => [key, String(value)]),
      ),
    });
    if (!next) {
      setError("Gunakan maksimal 100 karakter untuk pencarian.");
      return;
    }
    setError("");
    startTransition(() => {
      setShown(next);
      router.push(rsvpListHref(next, 1), { scroll: false });
    });
  }
  const filtered = Boolean(
    shown.search || shown.eventId || shown.side || shown.status,
  );

  return (
    <form
      className="@container mb-3 flex flex-col gap-2"
      aria-label="Cari dan filter RSVP"
      data-list-pending={pending || undefined}
      onSubmit={(event) => event.preventDefault()}
    >
      <StatusTabs
        label="Daftar RSVP"
        value={shown.status}
        options={[
          [undefined, "Semua RSVP"],
          ["PENDING", "Belum menjawab", counts.PENDING],
          ["ACCEPTED", "Hadir", counts.ACCEPTED],
          ["DECLINED", "Tidak hadir", counts.DECLINED],
          // Only when an event skips RSVP, so most weddings keep the 2 × 2 phone grid.
          ...(counts.NOT_REQUIRED || shown.status === "NOT_REQUIRED"
            ? ([["NOT_REQUIRED", "Tanpa RSVP", counts.NOT_REQUIRED]] as const)
            : []),
          // Answers the OWNER recorded by hand or through Excel import; a later guest change leaves it.
          ...(counts.ADMIN_CONFIRMED || shown.status === "ADMIN_CONFIRMED"
            ? ([
                [
                  "ADMIN_CONFIRMED",
                  "Dikonfirmasi Admin",
                  counts.ADMIN_CONFIRMED,
                ],
              ] as const)
            : []),
        ]}
        href={(status) => rsvpListHref({ ...query, status }, 1)}
        onChange={(status) => apply({ status: status ?? "" })}
      />
      {/* Phones: two rows of paired controls instead of three, so the first RSVP stays near the top. */}
      <ListToolbar className="grid grid-cols-2 gap-2 *:min-w-0 sm:flex sm:flex-wrap sm:items-center">
        <ToolbarSearch
          label="Cari RSVP"
          placeholder="Cari nama"
          value={shown.search ?? ""}
          at={rsvpQueryString(shown)}
          disabled={!hydrated}
          errorId={error ? "search-error" : undefined}
          onSearch={(search) => apply({ search })}
        />
        <FormSelect
          id="eventId"
          aria-label="Acara"
          className="w-auto sm:min-w-36"
          disabled={!hydrated}
          value={shown.eventId ?? ""}
          onValueChange={(eventId) => apply({ eventId })}
          emptyLabel="Semua acara"
          options={[
            ...(shown.eventId &&
            !events.some((event) => event.id === shown.eventId)
              ? [[shown.eventId, "Acara tidak tersedia"] as const]
              : []),
            ...events.map(
              ({ id, name, isActive }) =>
                [id, isActive ? name : `${name} · Nonaktif`] as const,
            ),
          ]}
        />
        <FormSelect
          id="side"
          aria-label="Pihak"
          className="w-auto sm:min-w-36"
          disabled={!hydrated}
          value={shown.side ?? ""}
          onValueChange={(side) => apply({ side })}
          emptyLabel="Semua pihak"
          options={sideOptions}
        />
        <ListSort
          value={shown.sortBy + ":" + shown.sortOrder}
          disabled={!hydrated}
          onChange={(value) => {
            const [sortBy, sortOrder] = value.split(":") as [string, string];
            apply({ sortBy, sortOrder });
          }}
        />
        {filtered && (
          <Button asChild variant="ghost">
            <Link
              href="/rsvps"
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
                setError("");
                startTransition(() => {
                  setShown(defaultQuery);
                  router.push("/rsvps", { scroll: false });
                });
              }}
            >
              Hapus filter
            </Link>
          </Button>
        )}
      </ListToolbar>
      <FieldError id="search-error">{error}</FieldError>
      <p className="sr-only" role="status">
        {pending ? "Memuat RSVP…" : ""}
      </p>
    </form>
  );
}
