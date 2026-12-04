"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import {
  parseRsvpQuery,
  rsvpListHref,
  type RsvpQuery,
} from "../src/rsvps/query";

export function RsvpFilters({
  events,
  query,
}: {
  events: AdminEventsResponse["events"];
  query: RsvpQuery;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.reset();
  }, [query]);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = parseRsvpQuery(
      Object.fromEntries(
        [...form.entries()].map(([key, value]) => [key, String(value)]),
      ),
    );
    if (!next) {
      setError(
        "Periksa filter RSVP. Gunakan maksimal 100 karakter untuk pencarian dan tampilkan 1–100 hasil per halaman.",
      );
      return;
    }
    setError("");
    startTransition(() => router.push(rsvpListHref(next, 1)));
  }

  return (
    <form
      ref={formRef}
      className="invitation-filters"
      onSubmit={submit}
      aria-label="Cari dan filter RSVP"
    >
      <div className="filter-search">
        <label htmlFor="search">Cari RSVP</label>
        <input
          id="search"
          name="search"
          defaultValue={query.search ?? ""}
          aria-describedby="search-help search-error"
          aria-invalid={Boolean(error)}
        />
        <p id="search-help" className="hint">
          Nama undangan, sapaan, atau nama tamu. Maksimal 100 karakter.
        </p>
      </div>
      <div>
        <label htmlFor="status">Status RSVP</label>
        <select id="status" name="status" defaultValue={query.status ?? ""}>
          <option value="">Semua status</option>
          <option value="PENDING">Belum menjawab</option>
          <option value="ACCEPTED">Hadir</option>
          <option value="DECLINED">Tidak hadir</option>
        </select>
      </div>
      <div>
        <label htmlFor="eventId">Acara</label>
        <select id="eventId" name="eventId" defaultValue={query.eventId ?? ""}>
          <option value="">Semua acara</option>
          {events.map((event) => (
            <option key={event.id} value={event.id}>
              {event.name}
              {event.isActive ? "" : " (inactive)"}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="sortBy">Urutkan berdasarkan</label>
        <select id="sortBy" name="sortBy" defaultValue={query.sortBy}>
          <option value="updatedAt">Tanggal diperbarui</option>
          <option value="createdAt">Tanggal dibuat</option>
          <option value="status">Status RSVP</option>
        </select>
      </div>
      <div>
        <label htmlFor="sortOrder">Urutan</label>
        <select id="sortOrder" name="sortOrder" defaultValue={query.sortOrder}>
          <option value="desc">Menurun</option>
          <option value="asc">Menaik</option>
        </select>
      </div>
      <div>
        <label htmlFor="pageSize">Per halaman</label>
        <input
          id="pageSize"
          name="pageSize"
          type="number"
          min={1}
          max={100}
          step={1}
          required
          defaultValue={query.pageSize}
        />
      </div>
      <p
        id="search-error"
        className="field-error"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <div className="invitation-actions">
        <button disabled={pending}>
          {pending ? "Memuat…" : "Terapkan pencarian dan filter"}
        </button>
        <Link href="/rsvps" prefetch={false}>
          Atur ulang semua
        </Link>
      </div>
    </form>
  );
}
