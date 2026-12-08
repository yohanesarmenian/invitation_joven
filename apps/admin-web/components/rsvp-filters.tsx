"use client";

import { ListSort } from "./list-sort";
import { useHydrated } from "../src/invitations/use-hydrated";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import {
  parseRsvpQuery,
  rsvpListHref,
  type RsvpQuery,
} from "../src/rsvps/query";
import { Button } from "./ui/button";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Label } from "./ui/label";

export function RsvpFilters({
  events,
  query,
}: {
  events: AdminEventsResponse["events"];
  query: RsvpQuery;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const hydrated = useHydrated();
  const [sort, setSort] = useState(query.sortBy + ":" + query.sortOrder);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || pending) return;
    const form = new FormData(event.currentTarget);
    const [sortBy, sortOrder] = sort.split(":");
    const next = parseRsvpQuery({
      search: String(form.get("search") ?? ""),
      eventId: String(form.get("eventId") ?? ""),
      side: String(form.get("side") ?? ""),
      status: query.status,
      sortBy,
      sortOrder,
      pageSize: String(query.pageSize),
    });
    if (!next) {
      setError("Gunakan maksimal 100 karakter untuk pencarian.");
      return;
    }
    setError("");
    startTransition(() => router.push(rsvpListHref(next, 1)));
  }

  return (
    <form
      className="invitation-filters list-toolbar"
      ref={formRef}
      onSubmit={submit}
      aria-label="Cari dan filter RSVP"
    >
      <div className="filter-search">
        <Label htmlFor="search">Cari RSVP</Label>
        <Input
          id="search"
          name="search"
          defaultValue={query.search ?? ""}
          disabled={!hydrated || pending}
          placeholder="Nama keluarga, sapaan, atau tamu"
          aria-describedby={error ? "search-error" : undefined}
          aria-invalid={Boolean(error)}
        />
      </div>
      <div>
        <Label htmlFor="eventId">Acara</Label>
        <NativeSelect
          disabled={!hydrated || pending}
          id="eventId"
          name="eventId"
          defaultValue={query.eventId ?? ""}
        >
          <option value="">Semua acara</option>
          {query.eventId &&
            !events.some((event) => event.id === query.eventId) && (
              <option value={query.eventId}>Sesi tidak tersedia</option>
            )}
          {events.map((event) => (
            <option key={event.id} value={event.id}>
              {event.name}
              {event.isActive ? "" : " (Tidak aktif)"}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div>
        <Label htmlFor="side">Pihak tamu</Label>
        <NativeSelect
          disabled={!hydrated || pending}
          id="side"
          name="side"
          defaultValue={query.side ?? ""}
        >
          <option value="">Semua pihak</option>
          {Object.entries(sideLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
          <option value="UNASSIGNED">{unassignedSideLabel}</option>
        </NativeSelect>
      </div>
      <ListSort
        value={sort}
        onChange={setSort}
        disabled={!hydrated || pending}
      />
      <p
        id="search-error"
        className="field-error"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <div className="invitation-actions">
        <Button disabled={!hydrated || pending}>
          {pending ? "Memuat…" : "Terapkan filter"}
        </Button>
        <Link
          href="/rsvps"
          prefetch={false}
          onNavigate={(event) => {
            if (pending) {
              event.preventDefault();
              return;
            }
            setSort("updatedAt:desc");
            setError("");
            formRef.current?.reset();
          }}
        >
          Atur ulang semua
        </Link>
      </div>
    </form>
  );
}
