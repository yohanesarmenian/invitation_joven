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
import { ChevronDownIcon } from "lucide-react";
import { ListToolbar } from "./list-toolbar";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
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
    <Card asChild className="mb-6">
      <form onSubmit={submit} aria-label="Cari dan filter undangan">
        <ListToolbar>
          <Field className="w-auto min-w-48 flex-[2_1_12rem]">
            <FieldLabel htmlFor="search">Cari undangan</FieldLabel>
            <Input
              {...field("search")}
              placeholder="Nama keluarga, sapaan, atau tamu"
              aria-describedby={error ? "search-error" : undefined}
            />
          </Field>
          <Field className={filterField}>
            <FieldLabel htmlFor="rsvpStatus">Status RSVP</FieldLabel>
            <NativeSelect {...field("rsvpStatus")}>
              <option value="">Semua RSVP</option>
              <option value="PENDING">Belum menjawab</option>
              <option value="ACCEPTED">Hadir</option>
              <option value="DECLINED">Tidak hadir</option>
            </NativeSelect>
          </Field>
          <Field className={filterField}>
            <FieldLabel htmlFor="side">Pihak tamu</FieldLabel>
            <NativeSelect {...field("side")}>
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
            invitations
            value={draft.sortBy + ":" + draft.sortOrder}
            disabled={!hydrated || pending}
            onChange={(value) => {
              if (submitting.current) return;
              const [sortBy, sortOrder] = value.split(":") as [string, string];
              setDraft((current) => ({ ...current, sortBy, sortOrder }));
            }}
          />
          {/* Fields stay mounted while collapsed so the GET form always submits them. */}
          <Collapsible
            className="basis-full"
            defaultOpen={Boolean(
              query.status || query.opening || query.eligibility,
            )}
          >
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="justify-start [&[data-state=open]>svg]:rotate-180"
              >
                Filter lainnya
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent
              forceMount
              className="flex flex-wrap items-end gap-2 border-b pt-2 pb-4 data-[state=closed]:hidden"
            >
              <Field className={filterField}>
                <FieldLabel htmlFor="status">Status undangan</FieldLabel>
                <NativeSelect {...field("status")}>
                  <option value="">Semua status</option>
                  <option value="ACTIVE">Aktif</option>
                  <option value="ARCHIVED">Diarsipkan</option>
                </NativeSelect>
              </Field>
              <Field className={filterField}>
                <FieldLabel htmlFor="opening">Riwayat pembukaan</FieldLabel>
                <NativeSelect {...field("opening")}>
                  <option value="">Semua riwayat pembukaan</option>
                  <option value="opened">Sudah dibuka</option>
                  <option value="unopened">Belum dibuka</option>
                </NativeSelect>
              </Field>
              <FieldSet className="min-w-0 basis-full flex-row flex-wrap items-end gap-2">
                <FieldLegend variant="label">
                  Sesi yang dapat dihadiri
                </FieldLegend>
                <Field className={filterField}>
                  <FieldLabel htmlFor="eligibility">Kriteria sesi</FieldLabel>
                  <NativeSelect {...field("eligibility")}>
                    <option value="">Semua pilihan sesi</option>
                    <option value="includes">Mencakup sesi terpilih</option>
                    <option value="exact">Hanya sesi terpilih</option>
                    <option value="none">
                      Tidak ada sesi yang dapat dihadiri
                    </option>
                    <option value="legacy">Lebih dari dua sesi</option>
                  </NativeSelect>
                </Field>
                {needsEvents && (
                  <>
                    <Field className={filterField}>
                      <FieldLabel htmlFor="eventId">Sesi</FieldLabel>
                      <NativeSelect {...field("eventId")} required>
                        <option value="">Pilih sesi</option>
                        {eventOptions(query.eventId)}
                      </NativeSelect>
                    </Field>
                    <Field className={filterField}>
                      <FieldLabel htmlFor="secondEventId">
                        Sesi kedua (opsional)
                      </FieldLabel>
                      <NativeSelect {...field("secondEventId")}>
                        <option value="">Satu sesi saja</option>
                        {eventOptions(query.secondEventId)}
                      </NativeSelect>
                    </Field>
                  </>
                )}
              </FieldSet>
            </CollapsibleContent>
          </Collapsible>
          <p
            id="search-error"
            ref={errorRef}
            tabIndex={-1}
            className="basis-full text-sm text-destructive empty:hidden"
            role={error ? "alert" : undefined}
          >
            {error}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            {hasUnappliedChanges && !pending && (
              <p className="text-sm text-muted-foreground">
                Filter belum diterapkan.
              </p>
            )}
            <Button type="submit" disabled={!hydrated || pending}>
              {pending ? "Menerapkan filter…" : "Terapkan filter"}
            </Button>
            {pending ? (
              <span
                role="link"
                aria-disabled="true"
                className="text-muted-foreground"
              >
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
        </ListToolbar>
        {/* Kept in the accessibility tree while empty so the live region announces. */}
        <p
          className="text-sm text-muted-foreground empty:absolute"
          role="status"
        >
          {pending ? "Filter sedang diterapkan…" : ""}
        </p>
      </form>
    </Card>
  );
}
const filterField = "w-auto min-w-36 flex-[1_1_8rem]";
