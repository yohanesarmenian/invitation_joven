"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import * as api from "../src/events/client";
import { eventHref, replaceEventSelection } from "../src/events/selection";
import { useEditorNavigation } from "../src/events/use-editor-navigation";
import {
  readWibMinuteAtSave,
  wibMinuteError,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ActionFeedback } from "./action-feedback";
import { WibDateTimeField } from "./wib-date-time-field";
import { EventFacts, EventReadiness } from "./event-overview";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import {
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Field,
} from "./ui/field";

type ScheduleField = "startsAt" | "endsAt";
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
});
const messages: Record<string, string> = {
  EVENT_VERSION_CONFLICT:
    "Orang lain telah mengubah acara ini. Draf Anda masih tersimpan di formulir. Muat ulang data acara sebelum melanjutkan.",
  EVENT_IN_USE:
    "Kode acara (slug) sudah dipakai dan tidak dapat diubah. Sebelum menonaktifkan acara, periksa dan arsipkan undangan aktif yang masih terhubung.",
  EVENT_SCHEDULE_LOCKED:
    "Pencatatan kehadiran sudah dimulai. Jadwal acara tidak dapat diubah.",
  EVENT_UNIQUE_CONFLICT:
    "Kode acara atau urutan tampilan sudah digunakan. Gunakan nilai lain.",
  VALIDATION_ERROR:
    "Periksa waktu selesai dan tautan peta. Waktu selesai harus setelah waktu mulai. Gunakan tautan HTTPS Google Maps yang didukung.",
  CSRF_INVALID: "Sesi telah diperbarui. Periksa formulir, lalu simpan kembali.",
  FORBIDDEN: "Hanya pemilik yang dapat mengelola acara.",
};
export function EventManagement({
  csrfToken,
  initialSelection,
}: {
  csrfToken: string;
  initialSelection: string | null;
}) {
  const router = useRouter();
  const [csrf, setCsrf] = useState(csrfToken);
  const [items, setItems] = useState<api.ManagedEvent[]>([]);
  const [overviews, setOverviews] = useState<Map<string, api.EventOverview>>(
    new Map(),
  );
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [saved, setSaved] = useState<api.ManagedEvent | null>(null);
  const [creating, setCreating] = useState(false);
  const [reviewRundown, setReviewRundown] = useState(false);
  const [draft, setDraft] = useState<api.EventFields>(empty);
  const [busy, setBusy] = useState(true);
  const [blocked, setBlocked] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("Memuat data acara…");
  const [tone, setTone] = useState<"info" | "success" | "error" | "warning">(
    "info",
  );
  const submission = useRef(false);
  const stopped = useRef(false);
  const recoverySlug = useRef<string | null>(null);
  const requested = useRef(initialSelection);
  const form = useRef<HTMLFormElement>(null);
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [schedule, setSchedule] = useState<
    Partial<Record<ScheduleField, WibMinuteEdit>>
  >({});
  const [scheduleRevision, setScheduleRevision] = useState(0);
  const used = saved ? Object.values(saved.usage).some((n) => n > 0) : false;
  const scheduleLocked = !!saved && saved.usage.checkins > 0;
  function nativeTime(key: ScheduleField) {
    return readWibMinuteAtSave(
      form.current?.querySelector<HTMLInputElement>(`#managed-${key}`),
      draft[key],
      schedule[key],
    );
  }
  function hasDraft() {
    return (
      dirty ||
      Boolean(
        (saved || creating) &&
        !scheduleLocked &&
        (nativeTime("startsAt") !== schedule.startsAt ||
          nativeTime("endsAt") !== schedule.endsAt),
      )
    );
  }
  useEditorNavigation(
    () => ({
      pending:
        !stopped.current && (submission.current || (catalogLoaded && busy)),
      blocked: !stopped.current && catalogLoaded && blocked,
      dirty: !stopped.current && hasDraft(),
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
    setReviewRundown(false);
    setFieldErrors({});
    setSchedule({});
    setScheduleRevision((revision) => revision + 1);
    setSaved(row);
    if (row) {
      setDraft({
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
      });
    } else
      setDraft({
        ...empty(),
        displayOrder: rows.length
          ? Math.min(
              2147483647,
              Math.max(...rows.map((r) => r.displayOrder)) + 1,
            )
          : 0,
      });
    setDirty(false);
  }
  function fail(result: Exclude<api.Result<unknown>, { kind: "ok" }>) {
    setTone(result.kind === "uncertain" ? "warning" : "error");
    if (result.kind === "uncertain") {
      setBlocked(true);
      setMessage(
        "Penyimpanan belum dapat dipastikan. Jangan simpan ulang. Muat ulang data acara untuk memeriksa hasilnya. Draf Anda masih terlihat di formulir.",
      );
    } else {
      if (result.csrfToken) setCsrf(result.csrfToken);
      if (result.code === "UNAUTHENTICATED") {
        stopped.current = true;
        setItems([]);
        setOverviews(new Map());
        setSaved(null);
        setDraft(empty());
        setCreating(false);
        router.replace(SESSION_ENDED_PATH);
      }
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
      setMessage(
        messages[result.code] ??
          "Data acara gagal dimuat. Muat ulang data acara untuk melanjutkan.",
      );
    }
  }
  useEffect(() => {
    let active = true;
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
    void api.list().then((result) => {
      if (!active || stopped.current) return;
      if (result.kind === "ok") {
        installCatalog(result.data.items);
        setBlocked(false);
        const row = result.data.items.find(
          (item) => item.id === initialSelection,
        );
        loadRow(row ?? null, result.data.items);
        setMessage(
          initialSelection && !row
            ? "Acara yang diminta tidak valid atau sudah tidak tersedia. Pilih acara dari daftar."
            : "Data acara telah dimuat.",
        );
      } else fail(result);
      setBusy(false);
    });
    return () => {
      active = false;
      window.removeEventListener("admin:session-ended", signout);
    };
    // Initial session-bound load only; later reloads are explicit actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function reload() {
    if (submission.current || busy || stopped.current) return;
    if (
      hasDraft() &&
      !window.confirm(
        "Muat ulang data acara dan buang perubahan yang belum disimpan?",
      )
    )
      return;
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
        replaceEventSelection("/events", row?.id);
      }
      setBlocked(false);
      setTone("info");
      if (slug)
        setMessage(
          row
            ? "Kode acara ini sudah digunakan. Periksa data acara yang tersimpan sebelum melanjutkan."
            : "Tidak ditemukan acara dengan kode tersebut. Periksa daftar sebelum membuat acara baru.",
        );
      else
        setMessage(
          requested.current && !row
            ? "Acara yang diminta tidak valid atau sudah tidak tersedia. Pilih acara dari daftar."
            : "Data acara telah dimuat.",
        );
    } else {
      setOverviews(new Map());
      fail(result);
    }
    setBusy(false);
  }
  function select(row: api.ManagedEvent | null, focusEditor = false) {
    if (submission.current || busy || blocked || stopped.current) return;
    if (row && row.id === saved?.id) {
      if (focusEditor) editorHeading.current?.focus();
      return;
    }
    if (
      hasDraft() &&
      !window.confirm(
        "Buang perubahan yang belum disimpan dan beralih ke acara lain?",
      )
    )
      return;
    setCreating(!row);
    requested.current = row?.id ?? null;
    replaceEventSelection("/events", row?.id);
    loadRow(row);
    setTone("info");
    setMessage(row ? "Data tersimpan telah dimuat." : "Draf acara baru.");
    if (focusEditor)
      requestAnimationFrame(() => editorHeading.current?.focus());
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
  return (
    <section
      className="flex max-w-5xl min-w-0 flex-col gap-4 wrap-anywhere"
      aria-label="Pengaturan acara"
    >
      <p>Jadwal acara menggunakan WIB.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={busy || blocked}
          onClick={() => select(null, true)}
        >
          Acara baru
        </Button>
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={() => void reload()}
        >
          Muat ulang data acara
        </Button>
      </div>
      <section
        aria-labelledby="event-catalog-title"
        className="flex flex-col gap-2"
      >
        <h2
          id="event-catalog-title"
          tabIndex={-1}
          className="text-xl font-bold"
        >
          Daftar acara
        </h2>
        {catalogLoaded && !items.length ? (
          <p>Belum ada acara tersimpan. Pilih Acara baru untuk membuat sesi.</p>
        ) : null}
        {items.length ? (
          <p>Jumlah tamu per sesi mengikuti jawaban RSVP.</p>
        ) : null}
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
          {items.map((event) => (
            <Card asChild key={event.id}>
              <li className="flex min-w-0 flex-col gap-2 [&>button]:self-start">
                <h3 className="text-[1.0625rem] font-semibold">{event.name}</h3>
                <p>
                  {event.isActive ? "Aktif" : "Tidak aktif"}
                  {event.id === saved?.id ? " · Dipilih" : ""}
                </p>
                <EventFacts event={event} overview={overviews.get(event.id)} />
                {event.usage.checkins ? (
                  <p>
                    Kode dan jadwal acara tidak dapat diubah. Periksa undangan
                    keluarga yang masih aktif sebelum menonaktifkan acara.
                  </p>
                ) : Object.values(event.usage).some((count) => count > 0) ? (
                  <p>
                    Kode acara tidak dapat diubah. Periksa undangan keluarga
                    yang masih aktif sebelum menonaktifkan acara.
                  </p>
                ) : null}
                <Button
                  variant="secondary"
                  type="button"
                  disabled={busy || blocked}
                  onClick={() => select(event, true)}
                >
                  <span aria-hidden="true">Atur sesi</span>
                  <span className="sr-only">Atur {event.name}</span>
                </Button>
                <DeleteAdminRecord
                  kind="event"
                  id={event.id}
                  name={event.name}
                  csrfToken={csrf}
                  disabled={busy || blocked || dirty}
                  onDeleted={() => {
                    const remaining = items.filter(
                      (item) => item.id !== event.id,
                    );
                    setItems(remaining);
                    if (requested.current === event.id) {
                      requested.current = null;
                      replaceEventSelection("/events", undefined);
                      loadRow(null, remaining);
                    }
                    setTone("success");
                    setMessage("Acara sudah dihapus.");
                    requestAnimationFrame(() =>
                      document.getElementById("event-catalog-title")?.focus(),
                    );
                  }}
                />
              </li>
            </Card>
          ))}
        </ul>
      </section>
      <div className="flex max-w-160 flex-col gap-1.5">
        <Label htmlFor="managed-event-picker">Acara yang akan diubah</Label>
        <NativeSelect
          id="managed-event-picker"
          disabled={busy || blocked}
          value={saved?.id ?? ""}
          onChange={(e) => {
            if (e.target.value)
              select(items.find((r) => r.id === e.target.value) ?? null);
          }}
        >
          <option value="" disabled>
            {creating ? "Acara baru" : "Pilih acara"}
          </option>
          {items.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
              {r.isActive ? "" : " (tidak aktif)"}
            </option>
          ))}
        </NativeSelect>
      </div>
      {saved ? (
        <Card className="my-4 flex flex-col gap-2">
          <h2 className="text-xl font-bold">{saved.name}</h2>
          <p>{saved.isActive ? "Acara aktif" : "Acara tidak aktif"}</p>
          <p>
            Versi {saved.version} · {saved.usage.invitations} tautan undangan
            lama dan saat ini · {saved.usage.rsvps} pilihan sesi pada RSVP ·{" "}
            {saved.usage.checkins} catatan kehadiran
          </p>
          <EventReadiness event={saved} overview={overviews.get(saved.id)} />
          {reviewRundown ? (
            <p>
              Jadwal tersimpan. Periksa susunan acara terkait di Materi acara.
            </p>
          ) : null}
          <nav
            aria-label="Tindakan untuk acara terpilih"
            className="flex flex-wrap items-center gap-2 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>a]:underline [&>a]:underline-offset-4"
          >
            {busy || blocked ? (
              <span>
                Selesaikan tindakan ini atau muat ulang data untuk membuka
                halaman terkait.
              </span>
            ) : (
              <>
                <a
                  href={`/invitations?status=ACTIVE&eligibility=includes&eventId=${saved.id}`}
                >
                  Lihat keluarga dengan undangan aktif untuk sesi ini, termasuk
                  tamu yang mendaftar di lokasi
                </a>
                <a href={`/rsvps?eventId=${saved.id}`}>
                  Lihat jawaban RSVP untuk acara ini
                </a>
                <a href={eventHref("/event-content", saved.id)}>
                  Kelola materi acara
                </a>
              </>
            )}
          </nav>
        </Card>
      ) : null}
      <form
        ref={form}
        className="flex flex-col gap-4"
        aria-busy={busy}
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            busy ||
            blocked ||
            submission.current ||
            stopped.current ||
            (!saved && !creating)
          )
            return;
          const startEdit = scheduleLocked ? undefined : nativeTime("startsAt");
          const endEdit = scheduleLocked ? undefined : nativeTime("endsAt");
          const errors: Record<string, string> = {};
          const startsAt = wibMinuteTimestamp(draft.startsAt, startEdit, null);
          const endsAt = wibMinuteTimestamp(draft.endsAt, endEdit, null);
          if (startEdit?.kind === "invalid") errors.startsAt = wibMinuteError;
          if (endEdit?.kind === "invalid") errors.endsAt = wibMinuteError;
          if (!errors.startsAt && !errors.endsAt && endsAt) {
            if (!startsAt)
              errors.startsAt = "Isi waktu mulai atau kosongkan waktu selesai.";
            else if (Date.parse(endsAt) <= Date.parse(startsAt))
              errors.endsAt =
                "Waktu selesai harus setelah waktu mulai dalam WIB.";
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
                  (url.hostname === "maps.app.goo.gl" &&
                    url.pathname.length > 1)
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
            const form = e.currentTarget;
            requestAnimationFrame(() =>
              (
                form.querySelector<HTMLElement>(
                  '[aria-invalid="true"]:not(:disabled)',
                ) ?? feedback.current
              )?.focus(),
            );
            return;
          }
          if (
            saved?.isActive &&
            !draft.isActive &&
            !window.confirm(
              `Nonaktifkan ${saved.name}? Acara ini akan dihapus dari pilihan undangan baru, templat Excel, dan tampilan awal laporan perencanaan. Riwayatnya tetap tersedia.`,
            )
          )
            return;
          submission.current = true;
          setBusy(true);
          setTone("info");
          setMessage("Menyimpan acara…");
          const result = await api.save(
            { ...draft, startsAt, endsAt },
            csrf,
            saved,
          );
          if (stopped.current) return;
          if (
            result.kind === "ok" &&
            (saved
              ? result.data.id === saved.id &&
                result.data.version === saved.version + 1
              : result.data.slug === draft.slug && result.data.version === 1)
          ) {
            const rows = [
              ...items.filter((r) => r.id !== result.data.id),
              result.data,
            ].sort((a, b) => a.displayOrder - b.displayOrder);
            setItems(rows);
            loadRow(result.data, rows);
            setCreating(false);
            requested.current = result.data.id;
            replaceEventSelection("/events", result.data.id);
            setOverviews(new Map());
            const overview = await api.list();
            if (stopped.current) return;
            if (overview.kind === "ok") {
              installCatalog(overview.data.items);
              const latest = overview.data.items.find(
                (row) => row.id === result.data.id,
              );
              if (latest) loadRow(latest, overview.data.items);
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
            setTone("success");
            setMessage("Acara berhasil disimpan.");
            setReviewRundown(Boolean(scheduleChanged));
          } else {
            const failure =
              result.kind === "ok" ? { kind: "uncertain" as const } : result;
            if (!saved && failure.kind === "uncertain")
              recoverySlug.current = draft.slug;
            fail(failure);
          }
          setBusy(false);
          submission.current = false;
          requestAnimationFrame(() => {
            feedback.current?.focus();
            feedback.current?.scrollIntoView({ block: "nearest" });
          });
        }}
      >
        {saved || creating ? (
          <>
            <h2 ref={editorHeading} tabIndex={-1} className="text-xl font-bold">
              {saved ? "Ubah acara" : "Buat acara"}
            </h2>
            <FieldSet disabled={busy || blocked} aria-label="Pengaturan sesi">
              <FieldSet className="rounded-md border p-4">
                <FieldLegend>Identitas acara</FieldLegend>
                {used ? (
                  <p>
                    Kode acara tidak dapat diubah karena sudah digunakan pada
                    undangan, RSVP, atau catatan kehadiran.
                  </p>
                ) : null}
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Nama acara
                  <Input
                    required
                    maxLength={200}
                    value={draft.name}
                    onChange={(e) => change("name", e.target.value)}
                  />
                </Label>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Kode acara (slug)
                  <Input
                    required
                    maxLength={80}
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    disabled={used}
                    value={draft.slug}
                    onChange={(e) => change("slug", e.target.value)}
                  />
                </Label>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Deskripsi
                  <Textarea
                    maxLength={2000}
                    value={draft.description ?? ""}
                    onChange={(e) =>
                      change("description", e.target.value || null)
                    }
                  />
                </Label>
              </FieldSet>
              <FieldSet className="rounded-md border p-4">
                <FieldLegend>Jadwal · WIB (Asia/Jakarta)</FieldLegend>
                {scheduleLocked ? (
                  <p>
                    Waktu mulai dan selesai tidak dapat diubah karena sudah ada
                    catatan kehadiran.
                  </p>
                ) : null}
                <WibDateTimeField
                  id="managed-startsAt"
                  key={`start-${scheduleRevision}`}
                  label="Mulai (WIB)"
                  clearLabel="Hapus waktu mulai"
                  disabled={scheduleLocked}
                  original={draft.startsAt}
                  edit={schedule.startsAt}
                  onEdit={(edit) => changeTime("startsAt", edit)}
                  error={fieldErrors.startsAt}
                />
                <WibDateTimeField
                  id="managed-endsAt"
                  key={`end-${scheduleRevision}`}
                  label="Selesai (WIB)"
                  clearLabel="Hapus waktu selesai"
                  disabled={scheduleLocked}
                  original={draft.endsAt}
                  edit={schedule.endsAt}
                  onEdit={(edit) => changeTime("endsAt", edit)}
                  error={fieldErrors.endsAt}
                />
              </FieldSet>
              <FieldSet className="rounded-md border p-4">
                <FieldLegend>Lokasi acara</FieldLegend>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Nama tempat
                  <Input
                    maxLength={300}
                    value={draft.venueName ?? ""}
                    onChange={(e) =>
                      change("venueName", e.target.value || null)
                    }
                  />
                </Label>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Alamat
                  <Textarea
                    maxLength={2000}
                    value={draft.address ?? ""}
                    onChange={(e) => change("address", e.target.value || null)}
                  />
                </Label>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Tautan Google Maps
                  <Input
                    type="url"
                    maxLength={2048}
                    value={draft.googleMapsUrl ?? ""}
                    aria-invalid={!!fieldErrors.googleMapsUrl}
                    aria-describedby={
                      fieldErrors.googleMapsUrl ? "event-maps-error" : undefined
                    }
                    onChange={(e) =>
                      change("googleMapsUrl", e.target.value || null)
                    }
                  />
                </Label>
                {fieldErrors.googleMapsUrl ? (
                  <FieldError id="event-maps-error" role={undefined}>
                    {fieldErrors.googleMapsUrl}
                  </FieldError>
                ) : null}
              </FieldSet>
              <FieldSet className="rounded-md border p-4">
                <FieldLegend>Tampilan dan status</FieldLegend>
                <p>
                  Gunakan nomor urut yang belum dipakai. Tamu akan melihat
                  perubahan saat membuka kembali undangan. Acara tidak dapat
                  dihapus di sini.
                </p>
                {used && saved?.isActive ? (
                  <p>
                    Sebelum menonaktifkan acara, arsipkan undangan aktif yang
                    masih terhubung. Riwayat undangan yang diarsipkan tetap
                    tersedia.
                  </p>
                ) : null}
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Urutan tampilan
                  <Input
                    type="number"
                    required
                    min={0}
                    max={2147483647}
                    step={1}
                    value={draft.displayOrder}
                    onChange={(e) =>
                      change("displayOrder", Number(e.target.value))
                    }
                  />
                </Label>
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
              </FieldSet>
              <Button type="submit" disabled={!dirty} className="self-start">
                {busy ? "Menyimpan…" : "Simpan acara"}
              </Button>
            </FieldSet>
          </>
        ) : null}
        <div ref={feedback} tabIndex={-1} className="scroll-my-4">
          <ActionFeedback tone={tone}>{message}</ActionFeedback>
        </div>
      </form>
    </section>
  );
}
