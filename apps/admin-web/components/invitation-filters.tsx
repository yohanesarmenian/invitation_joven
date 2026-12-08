"use client";
import { ListSort } from "./list-sort";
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
import { Button } from "./ui/button";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Label } from "./ui/label";
type EventOption = { id: string; name: string; isActive: boolean };
type FilterDraft = Record<
  Exclude<keyof InvitationQuery, "page" | "pageSize">,
  string
>;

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
    side: query.side ?? "",
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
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
    const next = parseInvitationQuery({
      ...Object.fromEntries(
        Object.entries(draft).filter(([, value]) => value !== ""),
      ),
      pageSize: String(query.pageSize),
    });
    if (!next) {
      setError(
        [...draft.search.trim()].length > 100
          ? "Gunakan maksimal 100 karakter untuk pencarian."
          : "Pilih sesi yang berbeda untuk sesi kedua.",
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
      className="invitation-filters list-toolbar"
      onSubmit={submit}
      aria-label="Cari dan filter undangan"
    >
      <div className="filter-search">
        <Label htmlFor="search">Cari undangan</Label>
        <Input
          {...field("search")}
          placeholder="Nama keluarga, sapaan, atau tamu"
          aria-describedby={error ? "search-error" : undefined}
        />
      </div>
      <div>
        <Label htmlFor="rsvpStatus">Status RSVP</Label>
        <NativeSelect {...field("rsvpStatus")}>
          <option value="">Semua RSVP</option>
          <option value="PENDING">Belum menjawab</option>
          <option value="ACCEPTED">Hadir</option>
          <option value="DECLINED">Tidak hadir</option>
        </NativeSelect>
      </div>
      <div>
        <Label htmlFor="side">Pihak tamu</Label>
        <NativeSelect {...field("side")}>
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
        invitations
        value={draft.sortBy + ":" + draft.sortOrder}
        disabled={!hydrated || pending}
        onChange={(value) => {
          if (submitting.current) return;
          const [sortBy, sortOrder] = value.split(":") as [string, string];
          setDraft((current) => ({ ...current, sortBy, sortOrder }));
        }}
      />
      <details
        className="list-more"
        open={Boolean(query.status || query.opening || query.eligibility)}
      >
        <summary>Filter lainnya</summary>
        <div className="list-more-fields">
          <div>
            <Label htmlFor="status">Status undangan</Label>
            <NativeSelect {...field("status")}>
              <option value="">Semua status</option>
              <option value="ACTIVE">Aktif</option>
              <option value="ARCHIVED">Diarsipkan</option>
            </NativeSelect>
          </div>
          <div>
            <Label htmlFor="opening">Riwayat pembukaan</Label>
            <NativeSelect {...field("opening")}>
              <option value="">Semua riwayat pembukaan</option>
              <option value="opened">Sudah dibuka</option>
              <option value="unopened">Belum dibuka</option>
            </NativeSelect>
          </div>
          <fieldset className="invitation-eligibility-filters">
            <legend>Sesi yang dapat dihadiri</legend>
            <div>
              <Label htmlFor="eligibility">Kriteria sesi</Label>
              <NativeSelect {...field("eligibility")}>
                <option value="">Semua pilihan sesi</option>
                <option value="includes">Mencakup sesi terpilih</option>
                <option value="exact">Hanya sesi terpilih</option>
                <option value="none">Tidak ada sesi yang dapat dihadiri</option>
                <option value="legacy">Lebih dari dua sesi</option>
              </NativeSelect>
            </div>
            {needsEvents && (
              <>
                <div>
                  <Label htmlFor="eventId">Sesi</Label>
                  <NativeSelect {...field("eventId")} required>
                    <option value="">Pilih sesi</option>
                    {eventOptions(query.eventId)}
                  </NativeSelect>
                </div>
                <div>
                  <Label htmlFor="secondEventId">Sesi kedua (opsional)</Label>
                  <NativeSelect {...field("secondEventId")}>
                    <option value="">Satu sesi saja</option>
                    {eventOptions(query.secondEventId)}
                  </NativeSelect>
                </div>
              </>
            )}
          </fieldset>
        </div>
      </details>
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
          <p className="hint">Filter belum diterapkan.</p>
        )}
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? "Menerapkan filter…" : "Terapkan filter"}
        </Button>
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
        {pending ? "Filter sedang diterapkan…" : ""}
      </p>
    </form>
  );
}
