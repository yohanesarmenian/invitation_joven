"use client";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  ChevronRight,
  CircleCheck,
  FolderOpen,
  Mail,
  RefreshCw,
} from "lucide-react";
import { sessionEnded } from "../src/auth/session-expiry";
import * as api from "../src/events/client";
import { eventHref, replaceEventSelection } from "../src/events/selection";
import { useEditorNavigation } from "../src/forms/use-editor-navigation";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  wibMinuteError,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { WibDateTimeField } from "./wib-date-time-field";
import { MaterialBadge, publishedMaterialVisibility } from "./event-overview";
import { PageHeader } from "./page-header";
import { InfoTip } from "./info-tip";
import { useUnsavedChanges } from "./unsaved-changes";
import { RsvpStatusBadge } from "./status-badge";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty";
import {
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Field,
} from "./ui/field";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

type ScheduleField = "startsAt" | "endsAt";
type Tone = "info" | "success" | "error" | "warning";
const empty = (): api.EventFields => ({
  slug: "",
  name: "",
  description: null,
  startsAt: null,
  endsAt: null,
  venueName: null,
  address: null,
  googleMapsUrl: null,
  displayOrder: 0,
  isActive: true,
  rsvpRequired: true,
});
const fieldsOf = (row: api.ManagedEvent): api.EventFields => ({
  slug: row.slug,
  name: row.name,
  description: row.description,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  venueName: row.venueName,
  address: row.address,
  googleMapsUrl: row.googleMapsUrl,
  displayOrder: row.displayOrder,
  isActive: row.isActive,
  rsvpRequired: row.rsvpRequired,
});
const messages: Record<string, string> = {
  EVENT_VERSION_CONFLICT:
    "Data ini sudah berubah. Muat ulang untuk melihat versi terbaru, lalu ulangi perubahan Anda.",
  EVENT_IN_USE:
    "Tidak dapat mengubah kode acara karena acara ini sudah dipakai. Sebelum menonaktifkan acara, arsipkan undangan aktif yang masih terhubung.",
  EVENT_SCHEDULE_LOCKED:
    "Tidak dapat mengubah jadwal karena kehadiran tamu sudah tercatat.",
  EVENT_UNIQUE_CONFLICT:
    "Kode acara atau urutan tampilan sudah digunakan. Gunakan nilai lain.",
  VALIDATION_ERROR:
    "Periksa waktu dan tautan peta. Waktu selesai harus setelah waktu mulai, dan tautan harus berupa tautan HTTPS Google Maps.",
  CSRF_INVALID: "Halaman diperbarui. Simpan sekali lagi.",
  FORBIDDEN: "Hanya pemilik yang dapat mengelola acara.",
};
const UNAVAILABLE = "Belum dapat memuat data acara. Coba lagi.";
const INVALID_SELECTION =
  "Acara yang diminta tidak valid atau sudah tidak tersedia. Pilih acara dari daftar.";
const day = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const time = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function scheduleText({ startsAt, endsAt }: api.ManagedEvent) {
  if (!startsAt) return null;
  const start = new Date(startsAt);
  const range = endsAt
    ? `${time.format(start)}–${time.format(new Date(endsAt))}`
    : time.format(start);
  return `${day.format(start)}, ${range}`;
}
const visibleMaterial = (overview?: api.EventOverview) =>
  !!overview &&
  [overview.parking, overview.rundown].some(
    (state) => state === "published" || state === "changed",
  );

/** The confirmation a save needs first. An inactive event asks for no RSVP anyway, so deactivating wins. */
export function confirmationFor(
  saved: api.ManagedEvent | null,
  draft: api.EventFields,
) {
  if (saved?.isActive && !draft.isActive) return "deactivate";
  if (saved?.rsvpRequired && !draft.rsvpRequired && saved.usage.rsvps > 0)
    return "stopRsvp";
  return null;
}

function EventStatus({ active }: { active: boolean }) {
  return active ? (
    <Badge variant="outline">Aktif</Badge>
  ) : (
    <Badge variant="muted">Nonaktif</Badge>
  );
}

export function EventManagement({
  csrfToken,
  initialSelection,
  initialItems,
}: {
  csrfToken: string;
  initialSelection: string | null;
  /** Catalog read on the server; null when it was unavailable. */
  initialItems: api.ManagedEventOverview[] | null;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const { guard } = useUnsavedChanges();
  const initialRow =
    initialItems?.find((item) => item.id === initialSelection) ?? null;
  const [csrf, setCsrf] = useState(csrfToken);
  const [items, setItems] = useState<api.ManagedEvent[]>(initialItems ?? []);
  const [overviews, setOverviews] = useState<Map<string, api.EventOverview>>(
    () => new Map(initialItems?.map((row) => [row.id, row.overview])),
  );
  const [catalogLoaded, setCatalogLoaded] = useState(initialItems !== null);
  const [saved, setSaved] = useState<api.ManagedEvent | null>(initialRow);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<api.EventFields>(() =>
    initialRow ? fieldsOf(initialRow) : empty(),
  );
  const [busy, setBusy] = useState(false);
  const [deactivating, setDeactivating] = useState<{
    startsAt: string | null;
    endsAt: string | null;
  } | null>(null);
  const [stoppingRsvp, setStoppingRsvp] = useState<{
    startsAt: string | null;
    endsAt: string | null;
  } | null>(null);
  const [blocked, setBlocked] = useState(initialItems === null);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState(
    initialItems === null
      ? UNAVAILABLE
      : initialSelection && !initialRow
        ? INVALID_SELECTION
        : "Data acara telah dimuat.",
  );
  const [tone, setTone] = useState<Tone>(
    initialItems === null
      ? "error"
      : initialSelection && !initialRow
        ? "warning"
        : "info",
  );
  const submission = useRef(false);
  const stopped = useRef(false);
  const recoverySlug = useRef<string | null>(null);
  const requested = useRef(initialRow?.id ?? null);
  // Row whose menu opened the sheet; focus returns there on close.
  const returnTo = useRef<string | null>(initialRow?.id ?? null);
  const form = useRef<HTMLFormElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [schedule, setSchedule] = useState<
    Partial<Record<ScheduleField, WibMinuteEdit>>
  >({});
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const used = saved ? Object.values(saved.usage).some((n) => n > 0) : false;
  const scheduleLocked = !!saved && saved.usage.checkins > 0;
  const open = saved !== null || creating;
  useEditorNavigation(
    () => ({
      pending: !stopped.current && (submission.current || busy),
      blocked: !stopped.current && catalogLoaded && blocked,
      dirty: !stopped.current && dirty,
    }),
    () => {
      setTone("warning");
      setMessage(
        "Selesaikan tindakan ini atau muat ulang data acara sebelum keluar.",
      );
    },
  );
  function installCatalog(rows: api.ManagedEventOverview[]) {
    setCatalogLoaded(true);
    setItems(rows);
    setOverviews(new Map(rows.map((row) => [row.id, row.overview])));
  }
  function loadRow(row: api.ManagedEvent | null, rows = items) {
    setFieldErrors({});
    setSchedule({});
    setScheduleRevision((revision) => revision + 1);
    setSaved(row);
    setDraft(
      row
        ? fieldsOf(row)
        : {
            ...empty(),
            displayOrder: rows.length
              ? Math.min(
                  2147483647,
                  Math.max(...rows.map((r) => r.displayOrder)) + 1,
                )
              : 0,
          },
    );
    setDirty(false);
  }
  function fail(result: Exclude<api.Result<unknown>, { kind: "ok" }>) {
    setTone(result.kind === "uncertain" ? "warning" : "error");
    if (result.kind === "uncertain") {
      setBlocked(true);
      setMessage(
        "Data acara mungkin sudah tersimpan. Muat ulang data acara untuk memeriksanya sebelum menyimpan lagi.",
      );
    } else {
      if (result.csrfToken) setCsrf(result.csrfToken);
      // The draft stays for in-place sign-in; sign-out clears it via "admin:session-ended".
      if (result.code === "UNAUTHENTICATED") sessionEnded();
      if (
        [
          "EVENT_VERSION_CONFLICT",
          "EVENT_IN_USE",
          "EVENT_SCHEDULE_LOCKED",
          "FORBIDDEN",
          "NOT_FOUND",
        ].includes(result.code)
      )
        setBlocked(true);
      setMessage(messages[result.code] ?? UNAVAILABLE);
    }
  }
  useEffect(() => {
    const signout = () => {
      stopped.current = true;
      setItems([]);
      setOverviews(new Map());
      setSaved(null);
      setDraft(empty());
      setCreating(false);
      setBlocked(true);
    };
    window.addEventListener("admin:session-ended", signout);
    return () => window.removeEventListener("admin:session-ended", signout);
  }, []);
  async function reloadNow() {
    if (submission.current || busy || stopped.current) return;
    submission.current = true;
    setBusy(true);
    setBlocked(true);
    setTone("info");
    setMessage("Memuat data acara…");
    const result = await api.list();
    submission.current = false;
    if (stopped.current) return;
    if (result.kind === "ok") {
      const rows = result.data.items;
      const slug = recoverySlug.current;
      const row = rows.find((r) =>
        slug ? r.slug === slug : r.id === requested.current,
      );
      recoverySlug.current = null;
      installCatalog(rows);
      loadRow(row ?? null, rows);
      setCreating(creating && !slug && !row);
      if (slug) {
        requested.current = row?.id ?? null;
        returnTo.current = row?.id ?? null;
        replaceEventSelection("/events", row?.id);
      }
      setBlocked(false);
      if (slug) {
        setTone("warning");
        setMessage(
          row
            ? "Kode acara ini sudah digunakan. Periksa data acara yang tersimpan sebelum melanjutkan."
            : "Tidak ditemukan acara dengan kode tersebut. Periksa daftar sebelum membuat acara baru.",
        );
      } else if (requested.current && !row) {
        setTone("warning");
        setMessage(INVALID_SELECTION);
      } else {
        setTone("info");
        setMessage("Data acara telah dimuat.");
      }
    } else {
      setOverviews(new Map());
      fail(result);
    }
    setBusy(false);
  }
  const reload = () => guard(() => void reloadNow());
  function select(row: api.ManagedEvent | null) {
    if (submission.current || busy || blocked || stopped.current) return;
    setCreating(!row);
    requested.current = row?.id ?? null;
    returnTo.current = row?.id ?? null;
    replaceEventSelection("/events", row?.id);
    loadRow(row);
    setTone("info");
    setMessage(row ? "Data tersimpan telah dimuat." : "Draf acara baru.");
  }
  function close() {
    setCreating(false);
    requested.current = null;
    replaceEventSelection("/events");
    loadRow(null);
    // A blocked state stays on the page so its reason and reload remain visible.
    if (!blocked) setMessage("");
  }
  function requestClose() {
    if (stopped.current) return close();
    if (submission.current || busy) {
      setTone("warning");
      setMessage("Tunggu sampai acara selesai disimpan.");
      return;
    }
    guard(close);
  }
  function change<K extends keyof api.EventFields>(
    key: K,
    value: api.EventFields[K],
  ) {
    if (submission.current || busy || blocked) return;
    setDraft((d) => ({ ...d, [key]: value }));
    markChanged(key);
  }
  function changeTime(key: ScheduleField, edit: WibMinuteEdit) {
    if (submission.current || busy || blocked) return;
    setSchedule((current) => ({ ...current, [key]: edit }));
    markChanged("startsAt", "endsAt");
  }
  function markChanged(...keys: (keyof api.EventFields)[]) {
    setDirty(true);
    setTone("info");
    setMessage("Perubahan acara belum disimpan.");
    setFieldErrors((current) => {
      const next = { ...current };
      for (const key of keys) delete next[key];
      return next;
    });
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      busy ||
      blocked ||
      submission.current ||
      stopped.current ||
      (!saved && !creating)
    )
      return;
    const startEdit = scheduleLocked ? undefined : schedule.startsAt;
    const endEdit = scheduleLocked ? undefined : schedule.endsAt;
    const errors: Record<string, string> = {};
    if (!draft.name.trim()) errors.name = "Isi nama acara.";
    if (!used) {
      if (!draft.slug) errors.slug = "Isi kode acara.";
      else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(draft.slug))
        errors.slug =
          "Gunakan huruf kecil, angka, dan tanda hubung, misalnya resepsi-malam.";
    }
    if (
      !Number.isInteger(draft.displayOrder) ||
      draft.displayOrder < 0 ||
      draft.displayOrder > 2147483647
    )
      errors.displayOrder = "Isi bilangan bulat mulai dari 0.";
    const startsAt = wibMinuteTimestamp(draft.startsAt, startEdit, null);
    const endsAt = wibMinuteTimestamp(draft.endsAt, endEdit, null);
    if (startEdit?.kind === "invalid") errors.startsAt = wibMinuteError;
    if (endEdit?.kind === "invalid") errors.endsAt = wibMinuteError;
    if (!errors.startsAt && !errors.endsAt && endsAt) {
      if (!startsAt)
        errors.startsAt = "Isi waktu mulai atau kosongkan waktu selesai.";
      else if (Date.parse(endsAt) <= Date.parse(startsAt))
        errors.endsAt = "Waktu selesai harus setelah waktu mulai dalam WIB.";
    }
    if (draft.googleMapsUrl) {
      try {
        const url = new URL(draft.googleMapsUrl);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.port ||
          !(
            (["google.com", "www.google.com"].includes(url.hostname) &&
              /^\/maps(?:\/|$)/.test(url.pathname)) ||
            (url.hostname === "maps.app.goo.gl" && url.pathname.length > 1)
          )
        )
          errors.googleMapsUrl =
            "Masukkan tautan HTTPS Google Maps yang didukung.";
      } catch {
        errors.googleMapsUrl = "Masukkan tautan Google Maps yang valid.";
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setTone("error");
      setMessage("Periksa kolom acara yang ditandai.");
      const target = e.currentTarget;
      requestAnimationFrame(() =>
        (
          target.querySelector<HTMLElement>(
            '[aria-invalid="true"]:not(:disabled)',
          ) ?? feedback.current
        )?.focus(),
      );
      return;
    }
    // Deactivating or stopping RSVP asks first; the request only starts from the dialog's confirm.
    const confirmation = confirmationFor(saved, draft);
    if (confirmation === "deactivate")
      return setDeactivating({ startsAt, endsAt });
    if (confirmation === "stopRsvp")
      return setStoppingRsvp({ startsAt, endsAt });
    await save(startsAt, endsAt);
  }
  async function save(startsAt: string | null, endsAt: string | null) {
    submission.current = true;
    setBusy(true);
    setTone("info");
    setMessage("Menyimpan acara…");
    const result = await api.save({ ...draft, startsAt, endsAt }, csrf, saved);
    if (stopped.current) return;
    if (
      result.kind === "ok" &&
      (saved
        ? result.data.id === saved.id &&
          result.data.version === saved.version + 1
        : result.data.slug === draft.slug && result.data.version === 1)
    ) {
      let rows: api.ManagedEvent[] = [
        ...items.filter((r) => r.id !== result.data.id),
        result.data,
      ].sort((a, b) => a.displayOrder - b.displayOrder);
      setItems(rows);
      setOverviews(new Map());
      const overview = await api.list();
      if (stopped.current) return;
      if (overview.kind === "ok") {
        installCatalog(overview.data.items);
        rows = overview.data.items;
      } else if (
        overview.kind === "error" &&
        overview.code === "UNAUTHENTICATED"
      ) {
        fail(overview);
        return;
      }
      const scheduleChanged =
        saved &&
        (saved.startsAt !== result.data.startsAt ||
          saved.endsAt !== result.data.endsAt);
      returnTo.current = result.data.id;
      setCreating(false);
      requested.current = null;
      replaceEventSelection("/events");
      loadRow(null, rows);
      setMessage("");
      toast.success(
        "Acara disimpan.",
        scheduleChanged
          ? {
              description:
                "Jadwal tersimpan. Periksa susunan acara terkait di Materi acara.",
            }
          : undefined,
      );
    } else {
      const failure =
        result.kind === "ok" ? { kind: "uncertain" as const } : result;
      if (!saved && failure.kind === "uncertain")
        recoverySlug.current = draft.slug;
      fail(failure);
      requestAnimationFrame(() => {
        feedback.current?.focus();
        feedback.current?.scrollIntoView({ block: "nearest" });
      });
    }
    setBusy(false);
    submission.current = false;
  }
  const alertTone = tone === "error" || tone === "warning";
  // One live message: visible for problems, announced only for progress.
  const feedbackNode = alertTone ? (
    <div ref={feedback} tabIndex={-1} className="scroll-my-4 outline-none">
      <ActionFeedback tone={tone}>{message}</ActionFeedback>
    </div>
  ) : (
    <p role="status" className="sr-only">
      {message}
    </p>
  );
  const overview = saved ? overviews.get(saved.id) : undefined;
  return (
    <section
      className="flex min-w-0 flex-col gap-4 wrap-anywhere"
      aria-label="Pengaturan acara"
    >
      <PageHeader
        title="Acara"
        description="Semua waktu dalam WIB."
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Muat ulang"
              title="Muat ulang"
              disabled={!hydrated || busy}
              onClick={reload}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
            <Button
              ref={createButton}
              type="button"
              disabled={!hydrated || busy || blocked}
              onClick={() => select(null)}
            >
              Buat acara
            </Button>
          </>
        }
      />
      {open ? null : feedbackNode}
      {catalogLoaded && !items.length && !blocked ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              <h2>Belum ada acara</h2>
            </EmptyTitle>
            <EmptyDescription>
              Buat acara agar tamu dapat diundang dan mengisi RSVP.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              type="button"
              disabled={!hydrated || busy || blocked}
              onClick={() => select(null)}
            >
              Buat acara
            </Button>
          </EmptyContent>
        </Empty>
      ) : items.length ? (
        <Table
          containerClassName="rounded-lg border"
          containerProps={{
            id: "events-table",
            role: "region",
            "aria-label": "Tabel acara",
            tabIndex: 0,
          }}
          role="table"
        >
          <TableCaption className="sr-only">
            Acara, status, jadwal, undangan, kehadiran, dan materi
          </TableCaption>
          <TableHeader role="rowgroup">
            <TableRow role="row" className="hover:bg-transparent">
              <TableHead scope="col" role="columnheader" className="min-w-32">
                Acara
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden w-24 sm:table-cell"
              >
                Status
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden lg:table-cell"
              >
                Jadwal
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden text-right md:table-cell"
              >
                Undangan
              </TableHead>
              <TableHead scope="col" role="columnheader" className="text-right">
                <span className="inline-flex items-center gap-1">
                  Akan hadir
                  <InfoTip
                    label="Tentang jumlah akan hadir"
                    text="Jumlah orang yang menjawab hadir lewat RSVP, bukan kehadiran di hari acara."
                  />
                </span>
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="hidden xl:table-cell"
              >
                Materi
              </TableHead>
              <TableHead scope="col" role="columnheader" className="w-10">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup">
            {items.map((event) => {
              const when = scheduleText(event);
              const facts = overviews.get(event.id);
              return (
                <TableRow key={event.id} role="row">
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="py-2 font-normal whitespace-normal"
                  >
                    <span className="block font-medium">{event.name}</span>
                    {/* Phones fold Status in here so the row menu stays on screen at 320px. */}
                    <span className="block sm:hidden">
                      <EventStatus active={event.isActive} />
                    </span>
                    {when || event.venueName ? (
                      <span className="block text-xs text-muted-foreground">
                        {when ? (
                          <span className="lg:hidden">
                            {when}
                            {event.venueName ? " · " : ""}
                          </span>
                        ) : null}
                        {event.venueName}
                      </span>
                    ) : null}
                  </TableHead>
                  <TableCell role="cell" className="hidden sm:table-cell">
                    <EventStatus active={event.isActive} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden whitespace-nowrap tabular-nums lg:table-cell"
                  >
                    {when ?? (
                      <span className="text-muted-foreground">Belum diisi</span>
                    )}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden text-right tabular-nums md:table-cell"
                  >
                    {facts?.activeEligibleHouseholds ?? "–"}
                  </TableCell>
                  <TableCell role="cell" className="text-right tabular-nums">
                    {event.rsvpRequired ? (
                      (facts?.confirmedPeople ?? "–")
                    ) : (
                      <RsvpStatusBadge status="PENDING" rsvpRequired={false} />
                    )}
                  </TableCell>
                  <TableCell role="cell" className="hidden xl:table-cell">
                    {facts ? (
                      <span className="flex flex-wrap gap-1">
                        <MaterialBadge label="Parkir" state={facts.parking} />
                        <MaterialBadge
                          label="Susunan acara"
                          state={facts.rundown}
                        />
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell role="cell" data-event-id={event.id}>
                    <DeleteAdminRecord
                      kind="event"
                      id={event.id}
                      name={event.name}
                      csrfToken={csrf}
                      disabled={busy || blocked}
                      menuLabel={`Aksi untuk ${event.name}`}
                      menuItems={
                        <>
                          <DropdownMenuItem
                            disabled={busy || blocked}
                            onSelect={() => select(event)}
                          >
                            Ubah
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={busy || blocked}
                            onSelect={() =>
                              router.push(eventHref("/event-content", event.id))
                            }
                          >
                            Atur materi
                          </DropdownMenuItem>
                        </>
                      }
                      onDeleted={() => {
                        setItems((rows) =>
                          rows.filter((row) => row.id !== event.id),
                        );
                        setMessage("");
                        toast.success("Acara dihapus.");
                        requestAnimationFrame(() =>
                          (
                            document.getElementById("events-table") ??
                            createButton.current
                          )?.focus(),
                        );
                      }}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
      >
        <SheetContent
          className="w-full gap-0 p-0 sm:max-w-xl"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const id = returnTo.current;
            const trigger = id
              ? document.querySelector<HTMLElement>(
                  `[data-event-id="${id}"] button`,
                )
              : null;
            (trigger ?? createButton.current)?.focus();
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle className="text-lg font-semibold">
              {saved ? "Ubah acara" : "Buat acara"}
            </SheetTitle>
          </SheetHeader>
          <form
            ref={form}
            className="flex flex-1 flex-col"
            noValidate
            aria-busy={busy}
            onSubmit={(e) => void submit(e)}
          >
            <div className="flex flex-1 flex-col gap-6 p-4">
              {feedbackNode}
              {alertTone && blocked ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="self-start"
                  disabled={busy}
                  onClick={reload}
                >
                  Muat ulang data acara
                </Button>
              ) : null}
              <FieldSet
                disabled={busy || blocked}
                aria-label="Formulir acara"
                className="gap-6"
              >
                <FieldSet>
                  <FieldLegend>Identitas acara</FieldLegend>
                  <Field data-invalid={!!fieldErrors.name || undefined}>
                    <FieldLabel htmlFor="managed-name">Nama acara</FieldLabel>
                    <Input
                      id="managed-name"
                      required
                      maxLength={200}
                      value={draft.name}
                      aria-invalid={!!fieldErrors.name}
                      aria-describedby={
                        fieldErrors.name ? "event-name-error" : undefined
                      }
                      onChange={(e) => change("name", e.target.value)}
                    />
                    {fieldErrors.name ? (
                      <FieldError id="event-name-error" role={undefined}>
                        {fieldErrors.name}
                      </FieldError>
                    ) : null}
                  </Field>
                  <Field data-invalid={!!fieldErrors.slug || undefined}>
                    <FieldLabel htmlFor="managed-slug">Kode acara</FieldLabel>
                    <Input
                      id="managed-slug"
                      required
                      maxLength={80}
                      disabled={used}
                      aria-invalid={!!fieldErrors.slug}
                      aria-describedby={
                        fieldErrors.slug
                          ? "event-slug-error event-slug-help"
                          : "event-slug-help"
                      }
                      value={draft.slug}
                      onChange={(e) => change("slug", e.target.value)}
                    />
                    {fieldErrors.slug ? (
                      <FieldError id="event-slug-error" role={undefined}>
                        {fieldErrors.slug}
                      </FieldError>
                    ) : null}
                    <FieldDescription id="event-slug-help">
                      Dipakai sebagai kolom acara di file impor Excel. Tidak
                      bisa diubah setelah dipakai pada undangan atau RSVP.
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="managed-description">
                      Deskripsi (opsional)
                    </FieldLabel>
                    <Textarea
                      id="managed-description"
                      maxLength={2000}
                      value={draft.description ?? ""}
                      onChange={(e) =>
                        change("description", e.target.value || null)
                      }
                    />
                  </Field>
                </FieldSet>
                <FieldSet>
                  <FieldLegend>Jadwal (WIB)</FieldLegend>
                  {scheduleLocked ? (
                    <FieldDescription>
                      Waktu mulai dan selesai tidak dapat diubah karena
                      kehadiran tamu sudah tercatat.
                    </FieldDescription>
                  ) : null}
                  <WibDateTimeField
                    id="managed-startsAt"
                    key={`start-${scheduleRevision}`}
                    label="Mulai"
                    clearLabel="Kosongkan waktu mulai"
                    disabled={scheduleLocked}
                    original={draft.startsAt}
                    edit={schedule.startsAt}
                    onEdit={(edit) => changeTime("startsAt", edit)}
                    error={fieldErrors.startsAt}
                  />
                  <WibDateTimeField
                    id="managed-endsAt"
                    key={`end-${scheduleRevision}`}
                    label="Selesai"
                    clearLabel="Kosongkan waktu selesai"
                    disabled={scheduleLocked}
                    original={draft.endsAt}
                    edit={schedule.endsAt}
                    onEdit={(edit) => changeTime("endsAt", edit)}
                    error={fieldErrors.endsAt}
                  />
                </FieldSet>
                <FieldSet>
                  <FieldLegend>Lokasi acara</FieldLegend>
                  <Field>
                    <FieldLabel htmlFor="managed-venueName">
                      Nama tempat (opsional)
                    </FieldLabel>
                    <Input
                      id="managed-venueName"
                      maxLength={300}
                      value={draft.venueName ?? ""}
                      onChange={(e) =>
                        change("venueName", e.target.value || null)
                      }
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="managed-address">
                      Alamat (opsional)
                    </FieldLabel>
                    <Textarea
                      id="managed-address"
                      maxLength={2000}
                      value={draft.address ?? ""}
                      onChange={(e) =>
                        change("address", e.target.value || null)
                      }
                    />
                  </Field>
                  <Field
                    data-invalid={!!fieldErrors.googleMapsUrl || undefined}
                  >
                    <FieldLabel htmlFor="managed-googleMapsUrl">
                      Tautan Google Maps (opsional)
                    </FieldLabel>
                    <Input
                      id="managed-googleMapsUrl"
                      type="url"
                      maxLength={2048}
                      value={draft.googleMapsUrl ?? ""}
                      aria-invalid={!!fieldErrors.googleMapsUrl}
                      aria-describedby={
                        fieldErrors.googleMapsUrl
                          ? "event-maps-error"
                          : undefined
                      }
                      onChange={(e) =>
                        change("googleMapsUrl", e.target.value || null)
                      }
                    />
                    {fieldErrors.googleMapsUrl ? (
                      <FieldError id="event-maps-error" role={undefined}>
                        {fieldErrors.googleMapsUrl}
                      </FieldError>
                    ) : null}
                  </Field>
                </FieldSet>
                <FieldSet>
                  <FieldLegend>Tampilan dan status</FieldLegend>
                  <Field data-invalid={!!fieldErrors.displayOrder || undefined}>
                    <FieldLabel htmlFor="managed-displayOrder">
                      Urutan tampilan
                    </FieldLabel>
                    <Input
                      id="managed-displayOrder"
                      type="number"
                      required
                      min={0}
                      max={2147483647}
                      step={1}
                      aria-invalid={!!fieldErrors.displayOrder}
                      aria-describedby={
                        fieldErrors.displayOrder
                          ? "event-order-error event-order-help"
                          : "event-order-help"
                      }
                      value={draft.displayOrder}
                      onChange={(e) =>
                        change("displayOrder", Number(e.target.value))
                      }
                    />
                    {fieldErrors.displayOrder ? (
                      <FieldError id="event-order-error" role={undefined}>
                        {fieldErrors.displayOrder}
                      </FieldError>
                    ) : null}
                    <FieldDescription id="event-order-help">
                      Gunakan nomor urut yang belum dipakai. Tamu akan melihat
                      perubahan saat membuka kembali undangan.
                    </FieldDescription>
                  </Field>
                  <div className="flex flex-col gap-1.5">
                    <Field orientation="horizontal">
                      <Checkbox
                        id="managed-isActive"
                        checked={draft.isActive}
                        onCheckedChange={(v) => change("isActive", v === true)}
                      />
                      <FieldLabel htmlFor="managed-isActive">
                        Acara aktif
                      </FieldLabel>
                    </Field>
                    {used && saved?.isActive ? (
                      <FieldDescription>
                        Sebelum menonaktifkan acara, arsipkan undangan aktif
                        yang masih terhubung. Riwayat undangan yang diarsipkan
                        tetap tersedia.
                      </FieldDescription>
                    ) : null}
                    {saved && visibleMaterial(overview) ? (
                      <FieldDescription>
                        {publishedMaterialVisibility(saved.isActive)}
                      </FieldDescription>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Field orientation="horizontal">
                      <Checkbox
                        id="managed-rsvpRequired"
                        checked={draft.rsvpRequired}
                        aria-describedby="event-rsvp-help"
                        onCheckedChange={(v) =>
                          change("rsvpRequired", v === true)
                        }
                      />
                      <FieldLabel htmlFor="managed-rsvpRequired">
                        Perlu RSVP
                      </FieldLabel>
                    </Field>
                    <FieldDescription id="event-rsvp-help">
                      Jika aktif, tamu acara ini diminta mengonfirmasi
                      kehadiran.
                    </FieldDescription>
                  </div>
                </FieldSet>
              </FieldSet>
              {saved ? (
                <nav
                  aria-label="Tindakan untuk acara terpilih"
                  className="flex flex-col gap-2 border-t pt-4"
                >
                  <h3 className="text-sm font-medium">Terkait acara ini</h3>
                  {busy || blocked ? (
                    <p className="text-sm text-muted-foreground">
                      Selesaikan tindakan ini atau muat ulang data untuk membuka
                      halaman terkait.
                    </p>
                  ) : (
                    <ul className="divide-y rounded-md border text-sm">
                      {(
                        [
                          [
                            `/invitations?status=ACTIVE&eligibility=includes&eventId=${saved.id}`,
                            "Lihat undangan aktif untuk acara ini, termasuk tamu yang mendaftar di lokasi",
                            Mail,
                          ],
                          [
                            `/rsvps?eventId=${saved.id}`,
                            "Lihat jawaban RSVP untuk acara ini",
                            CircleCheck,
                          ],
                          [
                            eventHref("/event-content", saved.id),
                            "Kelola materi acara",
                            FolderOpen,
                          ],
                        ] as const
                      ).map(([href, label, Icon]) => (
                        <li
                          key={label}
                          className="first:*:rounded-t-md last:*:rounded-b-md"
                        >
                          <a
                            href={href}
                            className="flex min-h-11 items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/50"
                          >
                            <Icon
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                            <span className="flex-1">{label}</span>
                            <ChevronRight
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </nav>
              ) : null}
            </div>
            <SheetFooter>
              <Button type="button" variant="secondary" onClick={requestClose}>
                Batal
              </Button>
              <Button
                type="submit"
                disabled={!hydrated || !dirty || busy || blocked}
              >
                {busy
                  ? "Menyimpan…"
                  : saved
                    ? "Simpan perubahan"
                    : "Simpan acara"}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {deactivating && saved ? (
        <ConfirmationDialog
          id="deactivate-event-title"
          describedBy="deactivate-event-description"
          heading="Nonaktifkan acara?"
          confirmLabel="Nonaktifkan acara"
          pendingLabel="Menonaktifkan…"
          destructive
          pending={busy}
          onCancel={() => setDeactivating(null)}
          onConfirm={() => {
            // A second fast activation lands before the dialog disables itself.
            if (submission.current) return;
            void save(deactivating.startsAt, deactivating.endsAt).finally(() =>
              setDeactivating(null),
            );
          }}
        >
          <p>
            {saved.name} tidak lagi muncul di pilihan undangan baru, template
            Excel, dan tampilan awal laporan perencanaan, tetapi riwayatnya
            tetap tersedia.
          </p>
        </ConfirmationDialog>
      ) : null}
      {stoppingRsvp && saved ? (
        <ConfirmationDialog
          id="stop-rsvp-title"
          describedBy="stop-rsvp-description"
          heading={`Matikan RSVP untuk ${saved.name}?`}
          confirmLabel="Matikan RSVP"
          pendingLabel="Menyimpan…"
          pending={busy}
          onCancel={() => setStoppingRsvp(null)}
          onConfirm={() => {
            if (submission.current) return;
            void save(stoppingRsvp.startsAt, stoppingRsvp.endsAt).finally(() =>
              setStoppingRsvp(null),
            );
          }}
        >
          <p>
            {saved.usage.rsvps} jawaban RSVP untuk acara ini tetap tersimpan
            sebagai riwayat. Tamu tidak akan diminta menjawab lagi.
          </p>
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}
