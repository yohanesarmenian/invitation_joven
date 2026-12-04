"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  type ChangeEvent,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import {
  parseInvitationQuery,
  listHref,
  queryString,
  type InvitationQuery,
} from "../src/invitations/query";
type EventOption = { id: string; name: string; isActive: boolean };
type FilterDraft = Record<Exclude<keyof InvitationQuery, "page">, string>;

const defaultQuery = parseInvitationQuery({})!;

function filterDraft(query: InvitationQuery): FilterDraft {
  return {
    search: query.search ?? "",
    status: query.status ?? "",
    rsvpStatus: query.rsvpStatus ?? "",
    opening: query.opening ?? "",
    eligibility: query.eligibility ?? "",
    eventId: query.eventId ?? "",
    secondEventId: query.secondEventId ?? "",
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    pageSize: String(query.pageSize),
  };
}

export function InvitationFilters({
  query,
  events,
}: {
  query: InvitationQuery;
  events: EventOption[];
}) {
  const router = useRouter();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const submitting = useRef(false);
  const hydrated = useHydrated();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  // InvitationResults is keyed by its committed query, including pagination.
  const [draft, setDraft] = useState(() => filterDraft(query));
  const applied = filterDraft(query);
  const hasUnappliedChanges = (
    Object.keys(draft) as (keyof FilterDraft)[]
  ).some((name) => draft[name] !== applied[name]);
  const needsEvents =
    draft.eligibility === "exact" || draft.eligibility === "includes";
  function field(name: keyof FilterDraft) {
    return {
      id: name,
      name,
      value: draft[name],
      disabled: !hydrated || pending,
      onChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
        if (pending || submitting.current) return;
        const value = event.currentTarget.value;
        setDraft((current) => ({
          ...current,
          [name]: value,
          ...(name === "eligibility" &&
          value !== "exact" &&
          value !== "includes"
            ? { eventId: "", secondEventId: "" }
            : {}),
        }));
      },
    };
  }
  const eventOptions = (selected: string | undefined) => (
    <>
      {selected && !events.some(({ id }) => id === selected) && (
        <option value={selected}>Sesi tidak tersedia</option>
      )}
      {events.map(({ id, name, isActive }) => (
        <option key={id} value={id}>
          {name}
          {isActive ? "" : " (Tidak aktif)"}
        </option>
      ))}
    </>
  );
  useEffect(() => {
    if (!pending) submitting.current = false;
  }, [pending]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || pending || submitting.current) return;
    const form = new FormData(event.currentTarget);
    const next = parseInvitationQuery(
      Object.fromEntries(
        [...form.entries()]
          .filter(
            ([key, value]) =>
              value !== "" ||
              !["eligibility", "eventId", "secondEventId", "opening"].includes(
                key,
              ),
          )
          .map(([key, value]) => [key, String(value)]),
      ),
    );
    if (!next) {
      setError(
        "Pilih sesi yang berbeda, gunakan maksimal 100 karakter untuk pencarian, dan tampilkan 1–100 hasil per halaman.",
      );
      return;
    }
    submitting.current = true;
    setError("");
    if (queryString(next) === queryString(query)) setDraft(filterDraft(next));
    startTransition(() =>
      router.push(listHref(next, 1) + "#invitation-results-heading"),
    );
  }
  return (
    <form
      className="invitation-filters"
      onSubmit={submit}
      aria-label="Cari dan filter undangan"
    >
      <div className="filter-search">
        <label htmlFor="search">Cari undangan</label>
        <input
          {...field("search")}
          aria-describedby="search-help search-error"
        />
        <p id="search-help" className="hint">
          Nama tampilan, sapaan, atau nama tamu. Maksimal 100 karakter.
        </p>
      </div>
      <div>
        <label htmlFor="status">Status undangan</label>
        <select {...field("status")}>
          <option value="">Semua status</option>
          <option value="ACTIVE">Aktif</option>
          <option value="ARCHIVED">Diarsipkan</option>
        </select>
      </div>
      <div>
        <label htmlFor="rsvpStatus">Status RSVP</label>
        <select {...field("rsvpStatus")}>
          <option value="">Semua RSVP</option>
          <option value="PENDING">Belum menjawab</option>
          <option value="ACCEPTED">Hadir</option>
          <option value="DECLINED">Tidak hadir</option>
        </select>
      </div>
      <div>
        <label htmlFor="opening">Riwayat pembukaan</label>
        <select {...field("opening")}>
          <option value="">Semua riwayat pembukaan</option>
          <option value="opened">Sudah dibuka</option>
          <option value="unopened">Belum dibuka</option>
        </select>
      </div>
      <fieldset className="invitation-eligibility-filters">
        <legend>Sesi yang dapat dihadiri</legend>
        <div>
          <label htmlFor="eligibility">Kriteria sesi</label>
          <select {...field("eligibility")}>
            <option value="">Semua pilihan sesi</option>
            <option value="includes">Mencakup sesi terpilih</option>
            <option value="exact">Hanya sesi terpilih</option>
            <option value="none">Tidak ada sesi yang dapat dihadiri</option>
            <option value="legacy">Lebih dari dua sesi</option>
          </select>
        </div>
        {needsEvents && (
          <>
            <div>
              <label htmlFor="eventId">Sesi</label>
              <select {...field("eventId")} required>
                <option value="">Pilih sesi</option>
                {eventOptions(query.eventId)}
              </select>
            </div>
            <div>
              <label htmlFor="secondEventId">Sesi kedua (opsional)</label>
              <select {...field("secondEventId")}>
                <option value="">Satu sesi saja</option>
                {eventOptions(query.secondEventId)}
              </select>
            </div>
          </>
        )}
      </fieldset>
      <div>
        <label htmlFor="sortBy">Urutkan berdasarkan</label>
        <select {...field("sortBy")}>
          <option value="createdAt">Tanggal dibuat</option>
          <option value="updatedAt">Tanggal diperbarui</option>
          <option value="displayName">Nama tampilan</option>
          <option value="status">Status undangan</option>
          <option value="lastOpenedAt">Terakhir dibuka</option>
        </select>
      </div>
      <div>
        <label htmlFor="sortOrder">Urutan</label>
        <select {...field("sortOrder")}>
          <option value="desc">Menurun</option>
          <option value="asc">Menaik</option>
        </select>
      </div>
      <div>
        <label htmlFor="pageSize">Per halaman</label>
        <input
          {...field("pageSize")}
          type="number"
          min={1}
          max={100}
          step={1}
          required
        />
      </div>
      <p
        id="search-error"
        ref={errorRef}
        tabIndex={-1}
        className="field-error"
        role={error ? "alert" : undefined}
      >
        {error}
      </p>
      <div className="invitation-actions">
        {hasUnappliedChanges && !pending && (
          <p className="hint">Terapkan perubahan untuk memperbarui hasil.</p>
        )}
        <button type="submit" disabled={!hydrated || pending}>
          {pending ? "Menerapkan filter…" : "Terapkan pencarian dan filter"}
        </button>
        {pending ? (
          <span role="link" aria-disabled="true">
            Atur ulang semua
          </span>
        ) : (
          <Link
            href="/invitations"
            prefetch={false}
            onClick={(event) => {
              if (submitting.current) event.preventDefault();
            }}
            onNavigate={() => {
              // A reset on the default query may keep this form mounted.
              if (queryString(query) === queryString(defaultQuery)) {
                setDraft(filterDraft(defaultQuery));
                setError("");
              }
            }}
          >
            Atur ulang semua
          </Link>
        )}
      </div>
      <p className="hint" role="status">
        {pending
          ? "Filter sedang diterapkan. Tunggu sebelum mengubahnya lagi."
          : ""}
      </p>
    </form>
  );
}
