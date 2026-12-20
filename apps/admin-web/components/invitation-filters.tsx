"use client";
import { inviterFilterOptions } from "../src/invitations/inviter";
import { ListFilterIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  parseInvitationQuery,
  listHref,
  queryString,
  type InvitationQuery,
} from "../src/invitations/query";
import { sideFilterOptions } from "../src/invitations/side";
import {
  templateFilterOptions,
  type TemplateOption,
} from "../src/invitations/message-templates";
import { FormSelect, type SelectOption } from "./form-select";
import { ListSort } from "./list-sort";
import { ListToolbar } from "./list-toolbar";
import { StatusTabs } from "./status-tabs";
import { ToolbarSearch } from "./toolbar-search";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type EventOption = { id: string; name: string; isActive: boolean };
type Filters = Record<
  Exclude<keyof InvitationQuery, "page" | "pageSize">,
  string
>;
type EventFilters = Pick<Filters, "eligibility" | "eventId" | "secondEventId">;

const defaultQuery = parseInvitationQuery({})!;
const needsEvent = (eligibility: string) =>
  eligibility === "exact" || eligibility === "includes";

function filtersOf(query: InvitationQuery): Filters {
  return {
    search: query.search ?? "",
    status: query.status ?? "",
    rsvpStatus: query.rsvpStatus ?? "",
    opening: query.opening ?? "",
    eligibility: query.eligibility ?? "",
    eventId: query.eventId ?? "",
    secondEventId: query.secondEventId ?? "",
    side: query.side ?? "",
    inviter: query.inviter ?? "",
    messageTemplate: query.messageTemplate ?? "",
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  };
}

/** Every change applies at once (search after a pause); the list below dims while it loads. */
export function InvitationFilters({
  query,
  events,
  rsvp,
  templates,
  noMatches = false,
}: {
  query: InvitationQuery;
  /** The filtered list came back empty: its empty state offers Hapus filter, so the toolbar does not. */
  noMatches?: boolean;
  events: EventOption[];
  /** OWNER only: the message template filter. */
  templates?: TemplateOption[];
  /** Absent for admin undangan, who sees no RSVP or open tracking. */
  rsvp?: {
    pending: number;
    accepted: number;
    declined: number;
    notRequired: number;
  };
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, startTransition] = useTransition();
  // Shows the chosen filters while their page loads; falls back to the URL once it lands.
  const [shown, setShown] = useOptimistic(query);
  // An event criterion waits here until its event is chosen (the URL cannot hold it alone).
  const [held, setHeld] = useState<EventFilters | null>(null);
  const [searchError, setSearchError] = useState("");
  const [eventError, setEventError] = useState("");
  const [seen, setSeen] = useState(() => queryString(query));
  if (queryString(query) !== seen) {
    setSeen(queryString(query));
    setHeld(null);
    setSearchError("");
    setEventError("");
  }
  const current = { ...filtersOf(shown), ...held };
  const go = (next: InvitationQuery, href: string) =>
    startTransition(() => {
      setShown(next);
      router.push(href, { scroll: false });
    });

  function apply(patch: Partial<Filters>) {
    const draft = { ...current, ...patch };
    if (!needsEvent(draft.eligibility))
      Object.assign(draft, { eventId: "", secondEventId: "" });
    const next = parseInvitationQuery({
      ...Object.fromEntries(
        Object.entries(draft).filter(([, value]) => value !== ""),
      ),
      pageSize: String(query.pageSize),
    });
    if (next) {
      setHeld(null);
      setSearchError("");
      setEventError("");
      return go(next, listHref(next, 1));
    }
    if ([...draft.search.trim()].length > 100)
      return setSearchError("Gunakan maksimal 100 karakter untuk pencarian.");
    const { eligibility, eventId, secondEventId } = draft;
    setHeld({ eligibility, eventId, secondEventId });
    setEventError(eventId ? "Pilih acara yang berbeda untuk acara kedua." : "");
  }
  const select = (name: keyof Filters) => ({
    id: name,
    value: current[name],
    disabled: !hydrated,
    onValueChange: (value: string) => apply({ [name]: value }),
  });
  const eventOptions = (selected: string): SelectOption[] => [
    ...(selected && !events.some(({ id }) => id === selected)
      ? [[selected, "Acara tidak tersedia"] as const]
      : []),
    ...events.map(
      ({ id, name, isActive }) =>
        [id, isActive ? name : `${name} · Nonaktif`] as const,
    ),
  ];
  const more = [
    current.status,
    current.inviter,
    current.opening,
    current.eligibility,
    current.messageTemplate,
  ].filter(Boolean).length;
  const filtered =
    more > 0 || Boolean(shown.search || shown.rsvpStatus || shown.side);

  return (
    <form
      aria-label="Cari dan filter undangan"
      // Tighter on phones so the first rows reach the first screen. The RSVP tabs become a 2 × 2 grid
      // where four do not fit one row; below 20rem the natural wrap already pairs them.
      className="@container mb-4 flex flex-col gap-3 max-sm:mb-2 max-sm:gap-2"
      data-list-pending={pending || undefined}
      onSubmit={(event) => event.preventDefault()}
    >
      {rsvp && (
        <StatusTabs
          label="Status RSVP"
          value={shown.rsvpStatus}
          options={[
            [undefined, "Semua RSVP"],
            ["PENDING", "Belum menjawab", rsvp.pending],
            ["ACCEPTED", "Hadir", rsvp.accepted],
            ["DECLINED", "Tidak hadir", rsvp.declined],
            // Only when an event skips RSVP, so most weddings keep the 2 × 2 phone grid.
            ...(rsvp.notRequired || shown.rsvpStatus === "NOT_REQUIRED"
              ? ([["NOT_REQUIRED", "Tanpa RSVP", rsvp.notRequired]] as const)
              : []),
          ]}
          href={(rsvpStatus) => listHref({ ...query, rsvpStatus }, 1)}
          onChange={(rsvpStatus) => apply({ rsvpStatus: rsvpStatus ?? "" })}
        />
      )}
      <ListToolbar>
        <ToolbarSearch
          label="Cari undangan"
          value={shown.search ?? ""}
          at={queryString(shown)}
          disabled={!hydrated}
          errorId={searchError ? "search-error" : undefined}
          onSearch={(search) => apply({ search })}
        />
        <FormSelect
          {...select("side")}
          aria-label="Pihak"
          className="w-auto sm:min-w-36"
          emptyLabel="Semua pihak"
          options={sideFilterOptions}
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              disabled={!hydrated}
              aria-label={
                more ? `Filter lainnya, ${more} aktif` : "Filter lainnya"
              }
            >
              <ListFilterIcon aria-hidden="true" />
              Filter
              {more > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {more}
                </Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            collisionPadding={16}
            className="max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) gap-4 overflow-y-auto p-4"
          >
            <Field>
              <FieldLabel htmlFor="inviter">Pengundang</FieldLabel>
              <FormSelect
                {...select("inviter")}
                emptyLabel="Semua pengundang"
                options={inviterFilterOptions}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="status">Status undangan</FieldLabel>
              <FormSelect
                {...select("status")}
                emptyLabel="Semua status"
                options={[
                  ["ACTIVE", "Aktif"],
                  ["ARCHIVED", "Diarsipkan"],
                ]}
              />
            </Field>
            {templates && (
              <Field>
                <FieldLabel htmlFor="messageTemplate">
                  Template pesan
                </FieldLabel>
                <FormSelect
                  {...select("messageTemplate")}
                  emptyLabel="Semua template"
                  options={templateFilterOptions(
                    templates,
                    current.messageTemplate,
                  )}
                />
              </Field>
            )}
            {rsvp && (
              <Field>
                <FieldLabel htmlFor="opening">Riwayat pembukaan</FieldLabel>
                <FormSelect
                  {...select("opening")}
                  emptyLabel="Semua riwayat pembukaan"
                  options={[
                    ["opened", "Sudah dibuka"],
                    ["unopened", "Belum dibuka"],
                  ]}
                />
              </Field>
            )}
            <FieldSet className="gap-3">
              {/* Screen readers only: a visible legend stacked on "Kriteria acara" reads as two headings. */}
              <FieldLegend variant="label" className="sr-only">
                Acara dalam undangan
              </FieldLegend>
              <Field>
                <FieldLabel htmlFor="eligibility">Kriteria acara</FieldLabel>
                <FormSelect
                  {...select("eligibility")}
                  emptyLabel="Semua pilihan acara"
                  options={[
                    ["includes", "Mencakup acara terpilih"],
                    ["exact", "Hanya acara terpilih"],
                    ["none", "Tidak ada acara yang dapat dihadiri"],
                    ["legacy", "Lebih dari dua acara"],
                  ]}
                />
              </Field>
              {needsEvent(current.eligibility) && (
                <>
                  <Field>
                    <FieldLabel htmlFor="eventId">Acara</FieldLabel>
                    <FormSelect
                      {...select("eventId")}
                      required
                      placeholder="Pilih acara"
                      options={eventOptions(current.eventId)}
                    />
                  </Field>
                  <Field data-invalid={Boolean(eventError) || undefined}>
                    <FieldLabel htmlFor="secondEventId">
                      Acara kedua (opsional)
                    </FieldLabel>
                    <FormSelect
                      {...select("secondEventId")}
                      emptyLabel="Satu acara saja"
                      options={eventOptions(current.secondEventId)}
                      aria-invalid={Boolean(eventError)}
                      aria-describedby={
                        eventError ? "event-filter-error" : undefined
                      }
                    />
                    <FieldError id="event-filter-error">
                      {eventError}
                    </FieldError>
                  </Field>
                </>
              )}
            </FieldSet>
          </PopoverContent>
        </Popover>
        {filtered && !noMatches && (
          <Button asChild variant="ghost">
            <Link
              href="/invitations"
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
                setHeld(null);
                setSearchError("");
                setEventError("");
                go(defaultQuery, "/invitations");
              }}
            >
              Hapus filter
            </Link>
          </Button>
        )}
        <ListSort
          invitations
          withOpens={Boolean(rsvp)}
          value={current.sortBy + ":" + current.sortOrder}
          disabled={!hydrated}
          onChange={(value) => {
            const [sortBy, sortOrder] = value.split(":") as [string, string];
            apply({ sortBy, sortOrder });
          }}
        />
      </ListToolbar>
      <FieldError id="search-error">{searchError}</FieldError>
      <p className="sr-only" role="status">
        {pending ? "Memuat undangan…" : ""}
      </p>
    </form>
  );
}
