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
import { Field, FieldError, FieldLabel } from "./ui/field";
import { ListToolbar } from "./list-toolbar";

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
      className="mb-6 flex flex-col gap-2"
      ref={formRef}
      onSubmit={submit}
      aria-label="Cari dan filter RSVP"
    >
      <ListToolbar>
        <Field className="basis-full" data-invalid={Boolean(error)}>
          <FieldLabel htmlFor="search">Cari RSVP</FieldLabel>
          <Input
            id="search"
            name="search"
            defaultValue={query.search ?? ""}
            disabled={!hydrated || pending}
            placeholder="Nama keluarga, sapaan, atau tamu"
            aria-describedby={error ? "search-error" : undefined}
            aria-invalid={Boolean(error)}
          />
        </Field>
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="eventId">Acara</FieldLabel>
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
        </Field>
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="side">Pihak tamu</FieldLabel>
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
        </Field>
        <ListSort
          value={sort}
          onChange={setSort}
          disabled={!hydrated || pending}
        />
        <Button disabled={!hydrated || pending}>
          {pending ? "Memuat…" : "Terapkan filter"}
        </Button>
        <Button asChild variant="secondary">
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
        </Button>
      </ListToolbar>
      <FieldError id="search-error">{error}</FieldError>
    </form>
  );
}
