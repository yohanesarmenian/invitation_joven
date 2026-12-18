"use client";
import { toast } from "sonner";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import * as api from "../src/event-content/client";
import { eventHref, replaceEventSelection } from "../src/events/selection";
import { useEditorNavigation } from "../src/forms/use-editor-navigation";
import { VenueInformation } from "../../invitation-web/components/invitation/venue-information";
import { venueFromApi } from "../../invitation-web/src/content/venue-api";
import {
  wibMinuteError,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { WibDateTimeField } from "./wib-date-time-field";
import { publishedMaterialVisibility } from "./event-overview";
import { Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { FormSelect } from "./form-select";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import { Card } from "./ui/card";
import { Badge } from "./ui/badge";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import { FormActions } from "./ui/form-actions";
import { PageError } from "./page-error";

type Rundown = NonNullable<api.Body["rundown"]>;
type EditableItem = Rundown["items"][number] & { timeEdit?: WibMinuteEdit };
type DraftItem = EditableItem & { editorKey: number };
type Draft = Omit<api.Body, "rundown"> & {
  rundown: (Omit<Rundown, "items"> & { items: DraftItem[] }) | null;
};
const empty: Draft = { parking: null, rundown: null };
type Confirm = "publish" | "hide" | { deleteId: string } | null;
// Floated so the legend sits inside the card border instead of straddling it.
const legendClass = "float-left w-full text-base font-semibold";
const confirmCopy = {
  publish: {
    heading: "Terbitkan materi?",
    confirmLabel: "Terbitkan materi",
    pendingLabel: "Menerbitkan…",
    destructive: false,
    body: "Draf tersimpan akan tampil untuk tamu yang diundang ke acara ini.",
  },
  hide: {
    heading: "Sembunyikan materi?",
    confirmLabel: "Sembunyikan materi",
    pendingLabel: "Menyembunyikan…",
    destructive: false,
    body: "Tamu tidak lagi melihat materi ini, tetapi draf dan file tetap tersimpan.",
  },
  delete: {
    heading: "Hapus file?",
    confirmLabel: "Hapus file",
    pendingLabel: "Menghapus…",
    destructive: true,
    body: "File yang tidak digunakan ini akan dihapus permanen.",
  },
  reload: {
    heading: "Muat ulang materi?",
    confirmLabel: "Muat ulang materi",
    pendingLabel: "Memuat…",
    destructive: false,
    body: "Perubahan yang belum disimpan akan hilang. Permintaan sebelumnya mungkin masih diproses.",
  },
};

function serializeDraft({
  parking,
  rundown,
}: {
  parking: api.Body["parking"];
  rundown: { title: string; items: EditableItem[] } | null;
}): api.Body {
  return {
    parking,
    rundown: rundown && {
      title: rundown.title,
      items: rundown.items.map(
        ({ startsAt, title, description, timeEdit }) => ({
          startsAt: wibMinuteTimestamp(startsAt, timeEdit, ""),
          title,
          description,
        }),
      ),
    },
  };
}

export function EventContentWorkspace({
  csrfToken,
  initialSelection,
}: {
  csrfToken: string;
  initialSelection: string | null;
}) {
  const router = useRouter();
  const [catalog, setCatalog] = useState<AdminEventsResponse["events"]>([]);
  const [eventId, setEventId] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [retryTarget, setRetryTarget] = useState("");
  const [snapshot, setSnapshot] = useState<api.State | null>(null);
  const [activationVerified, setActivationVerified] = useState(false);
  const [body, setBody] = useState<Draft>(empty);
  const [csrf, setCsrf] = useState(csrfToken);
  const [running, setRunning] = useState<
      "load" | "save" | "upload" | "other" | null
    >(null),
    [blocked, setBlocked] = useState(false);
  const busy = running !== null;
  const [timesChecked, setTimesChecked] = useState(false);
  const [message, setMessage] = useState("Memuat acara…"),
    [confirm, setConfirm] = useState<Confirm>(null);
  const [tone, setTone] = useState<FeedbackTone>("info");
  const [preview, setPreview] = useState<"draft" | "published" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [parkingChecked, setParkingChecked] = useState(false);
  const nextActivityKey = useRef(0);
  const rundownFields = useRef<HTMLFieldSetElement>(null);
  const previewSection = useRef<HTMLElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null),
    lock = useRef(false),
    generation = useRef(0),
    stopped = useRef(false);
  const content = serializeDraft(body);
  const invalidTime = body.rundown?.items.find(
    (item) => item.timeEdit?.kind === "invalid",
  );
  const parkingTitleError =
    parkingChecked && body.parking && !body.parking.title.trim()
      ? "Isi judul panduan parkir."
      : "";
  const dirty =
    snapshot !== null &&
    (Boolean(invalidTime) ||
      JSON.stringify(content) !==
        JSON.stringify(serializeDraft(snapshot.draft)));

  function acceptSnapshot(saved: api.State) {
    setSnapshot(saved);
    setActivationVerified(true);
    setCatalog((entries) =>
      entries.map((entry) =>
        entry.id === saved.eventId
          ? { ...entry, name: saved.eventName, isActive: saved.eventIsActive }
          : entry,
      ),
    );
  }

  function loadDraft(saved: api.Body) {
    const draft = structuredClone(saved);
    setBody({
      ...draft,
      rundown: draft.rundown && {
        ...draft.rundown,
        items: draft.rundown.items.map((item) => ({
          ...item,
          editorKey: nextActivityKey.current++,
        })),
      },
    });
  }

  function notice(result: api.Result<unknown>) {
    if (result.kind === "uncertain") {
      setActivationVerified(false);
      setTone("warning");
      setBlocked(true);
      setMessage(
        "Materi mungkin sudah tersimpan. Muat ulang materi untuk memeriksanya sebelum mencoba lagi.",
      );
      return;
    }
    if (result.kind === "ok") return;
    setTone("error");
    if (result.csrfToken) setCsrf(result.csrfToken);
    if (result.code === "UNAUTHENTICATED") {
      stopped.current = true;
      setSnapshot(null);
      setBody(empty);
      setCatalog([]);
      setEventId("");
      router.replace("/login?session=ended");
      return;
    }
    if (result.code === "409") {
      setActivationVerified(false);
      setBlocked(true);
    }
    setMessage(
      result.code === "409"
        ? "Versi materi telah berubah, file masih digunakan, atau batas jumlah file sudah tercapai. Muat ulang materi untuk memeriksanya."
        : result.code === "CSRF_INVALID"
          ? "Halaman diperbarui. Periksa materi, lalu ulangi tindakan Anda."
          : result.code === "403"
            ? "Anda tidak memiliki akses untuk melakukan tindakan ini."
            : result.code === "400" || result.code === "413"
              ? "Materi belum dapat disimpan. Periksa teks, urutan waktu, kolom wajib, serta jenis dan ukuran file."
              : "Belum dapat memuat atau menyimpan materi acara. Muat ulang materi, lalu coba lagi.",
    );
  }
  useEffect(() => {
    let active = true;
    const invalidate = () => {
      generation.current++;
    };
    void api.events().then((result) => {
      if (!active || stopped.current) return;
      if (result.kind === "ok") {
        setCatalog(result.data.events);
        if (
          initialSelection &&
          result.data.events.some((event) => event.id === initialSelection)
        ) {
          void load(initialSelection);
        } else {
          setTone(initialSelection ? "error" : "info");
          setMessage(
            initialSelection
              ? "Acara yang diminta tidak valid atau sudah tidak tersedia. Pilih acara untuk melanjutkan."
              : result.data.events.length
                ? "" // The picker itself says what to do next.
                : "Belum ada acara. Buat acara terlebih dahulu di halaman Acara.",
          );
        }
      } else {
        notice(result);
        if (result.kind !== "error" || result.code !== "UNAUTHENTICATED")
          setMessage(
            "Belum dapat memuat daftar acara. Muat ulang halaman ini.",
          );
      }
      setCatalogLoading(false);
    });
    const clear = () => {
      stopped.current = true;
      generation.current++;
      setSnapshot(null);
      setCatalog([]);
      setEventId("");
      setRetryTarget("");
      setBody(empty);
      setFile(null);
      setFileError("");
      setPreview(null);
      setConfirm(null);
      setBlocked(true);
      if (uploadInput.current) uploadInput.current.value = "";
    };
    window.addEventListener("admin:session-ended", clear);
    return () => {
      active = false;
      invalidate();
      window.removeEventListener("admin:session-ended", clear);
    };
    // This document owns its initial selection and its session-bound catalog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEditorNavigation(
    () => ({
      pending: !stopped.current && (lock.current || busy),
      blocked: !stopped.current && blocked,
      dirty: !stopped.current && hasDraft(),
    }),
    () => {
      setTone("warning");
      setMessage(
        "Selesaikan tindakan ini atau muat ulang materi sebelum meninggalkan halaman.",
      );
    },
  );
  async function load(target: string) {
    if (lock.current || stopped.current) return;
    lock.current = true;
    setRunning("load");
    setTone("info");
    setMessage("Memuat materi tersimpan…");
    setActivationVerified(false);
    setPreview(null);
    setConfirm(null);
    const current = ++generation.current;
    const result = await api.read(target);
    if (current === generation.current && !stopped.current) {
      if (result.kind === "ok" && result.data.eventId === target) {
        setEventId(target);
        setRetryTarget("");
        replaceEventSelection("/event-content", target);
        acceptSnapshot(result.data);
        loadDraft(result.data.draft);
        setBlocked(false);
        setTone("info");
        setMessage("Data tersimpan telah dimuat.");
        setFile(null);
        setFileError("");
        setParkingChecked(false);
        if (uploadInput.current) uploadInput.current.value = "";
      } else {
        if (!snapshot) setRetryTarget(target);
        notice(
          result.kind === "ok"
            ? { kind: "error", code: "UNAVAILABLE" }
            : result,
        );
      }
    }
    lock.current = false;
    setRunning(null);
  }
  function hasDraft() {
    return dirty || file !== null;
  }
  async function mutate(
    call: (currentContent: api.Body) => Promise<api.Result<api.State>>,
    mode: "save" | "upload" | "other" = "other",
  ) {
    if (lock.current || blocked || !snapshot || stopped.current) return;
    if (invalidTime) {
      setTone("error");
      setTimesChecked(true);
      setMessage("Periksa waktu kegiatan yang ditandai sebelum menyimpan.");
      setConfirm(null);
      // After render: a missing date marks the date, a dated bad time only the time.
      requestAnimationFrame(() =>
        rundownFields.current
          ?.querySelector<HTMLElement>(
            `[aria-labelledby="rundown-start-${invalidTime.editorKey}-label"] [aria-invalid="true"]:not(:disabled)`,
          )
          ?.focus(),
      );
      return;
    }
    if (mode === "save" && body.parking && !body.parking.title.trim()) {
      setTone("error");
      setParkingChecked(true);
      setMessage("Periksa kolom yang ditandai sebelum menyimpan.");
      requestAnimationFrame(() =>
        document.getElementById("parking-title")?.focus(),
      );
      return;
    }
    lock.current = true;
    setRunning(mode);
    setTone("info");
    setMessage("Memperbarui materi acara…");
    setPreview(null);
    const current = generation.current;
    const result = await call(content);
    // The confirm dialog stays open with its pending label until the request settles.
    setConfirm(null);
    if (current === generation.current && !stopped.current) {
      if (
        result.kind === "ok" &&
        result.data.eventId === snapshot.eventId &&
        result.data.version === snapshot.version + 1
      ) {
        acceptSnapshot(result.data);
        if (mode === "save") loadDraft(result.data.draft);
        if (mode === "upload") {
          setFile(null);
          if (uploadInput.current) uploadInput.current.value = "";
        }
        setMessage("");
        toast.success(
          mode === "save"
            ? "Draf disimpan. Materi yang sudah terbit tetap seperti sebelumnya."
            : mode === "upload"
              ? "File diunggah. Pilih file itu di formulir, lalu simpan draf."
              : "Materi acara diperbarui.",
        );
      } else notice(result.kind === "ok" ? { kind: "uncertain" } : result);
    }
    lock.current = false;
    setRunning(null);
  }
  function showPreview(kind: "draft" | "published") {
    setPreview(kind);
    requestAnimationFrame(() =>
      previewSection.current?.scrollIntoView({ block: "start" }),
    );
  }
  function change(next: Draft) {
    if (lock.current || blocked || stopped.current) return;
    setBody(next);
    setTone("info");
    setMessage("Perubahan materi belum disimpan.");
    setPreview(null);
    setConfirm(null);
  }
  const disabled = busy || blocked;
  const eventIsActive = activationVerified
    ? snapshot?.eventIsActive
    : undefined;
  // A read that failed before any material loaded is a page-level error; later failures stay inline.
  const readFailed =
    tone === "error" &&
    !snapshot &&
    !busy &&
    (retryTarget !== "" || (!catalogLoading && !catalog.length));
  const confirmText = !confirm
    ? null
    : typeof confirm === "object"
      ? confirmCopy[confirm.deleteId === "reload" ? "reload" : "delete"]
      : confirmCopy[confirm];
  const selectedPreview =
    preview === "published"
      ? snapshot?.published
      : preview === "draft"
        ? content
        : null;
  return (
    <section
      className="flex max-w-5xl min-w-0 flex-col gap-4 wrap-anywhere"
      aria-label="Penyunting materi acara"
    >
      <Field className="max-w-160">
        <FieldLabel htmlFor="materials-event">Acara</FieldLabel>
        <FormSelect
          id="materials-event"
          value={eventId}
          disabled={catalogLoading || busy || dirty || blocked || file !== null}
          placeholder="Pilih acara"
          options={catalog.map((event) => [
            event.id,
            (event.id === eventId ? eventIsActive : event.isActive) === false
              ? `${event.name} · Nonaktif`
              : event.name,
          ])}
          onValueChange={(id) => {
            if (!hasDraft() && !blocked && id && id !== eventId) void load(id);
          }}
        />
        {eventId && !disabled ? (
          <FieldDescription>
            {eventIsActive === false ? "Acara nonaktif. " : null}
            <a href={eventHref("/events", eventId)}>
              Ubah jadwal dan lokasi acara
            </a>
          </FieldDescription>
        ) : null}
      </Field>
      {/* Choosing an event already loads it; reload only appears to recover or discard. */}
      {(eventId || retryTarget) &&
      !readFailed &&
      (blocked ||
        hasDraft() ||
        tone === "error" ||
        eventIsActive === undefined) ? (
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          className="self-start"
          onClick={() => {
            if (!hasDraft() && !blocked) void load(retryTarget || eventId);
            else setConfirm({ deleteId: "reload" });
          }}
        >
          Muat ulang materi
        </Button>
      ) : null}
      {readFailed ? (
        <PageError
          title={
            retryTarget
              ? "Materi acara tidak dapat dimuat"
              : "Daftar acara tidak dapat dimuat"
          }
          retry={
            retryTarget
              ? () => void load(retryTarget)
              : () => window.location.reload()
          }
        >
          {message}
        </PageError>
      ) : (
        <ActionFeedback
          tone={tone}
          // Routine progress stays a live region only; the editor itself shows the result.
          className={tone === "info" && catalog.length ? "sr-only" : undefined}
        >
          {message}
        </ActionFeedback>
      )}
      {dirty ? (
        <p>
          Ada perubahan yang belum disimpan. Simpan draf atau muat ulang materi
          sebelum beralih acara atau menerbitkan draf.
        </p>
      ) : null}
      {snapshot ? (
        <>
          <p>
            Versi {snapshot.version} ·{" "}
            {snapshot.published
              ? "Versi terbit tersimpan"
              : "Belum diterbitkan"}
          </p>
          {eventIsActive === undefined ? (
            !busy && (
              <p>
                Akses tamu ke materi belum dapat dipastikan. Muat ulang materi
                untuk memeriksanya.
              </p>
            )
          ) : snapshot.published ? (
            <p>{publishedMaterialVisibility(eventIsActive)}</p>
          ) : null}
          {/* Actions on what guests see now stay apart from the draft's save row. */}
          {snapshot.published ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={disabled}
                onClick={() => showPreview("published")}
              >
                Pratinjau versi terbit
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={disabled || dirty}
                onClick={() => setConfirm("hide")}
              >
                Sembunyikan materi terbit
              </Button>
            </div>
          ) : null}
          <Card asChild>
            <FieldSet disabled={disabled}>
              <FieldLegend className={legendClass}>Parkir</FieldLegend>
              <Field orientation="horizontal">
                <Checkbox
                  id="materials-parking"
                  checked={body.parking !== null}
                  onCheckedChange={(checked) =>
                    change({
                      ...body,
                      parking:
                        checked === true
                          ? {
                              title: "",
                              instructions: [],
                              mapAssetId: null,
                              mapAlt: "",
                              pdfAssetId: null,
                              googleMapsUrl: null,
                            }
                          : null,
                    })
                  }
                />
                <FieldLabel htmlFor="materials-parking">
                  Sertakan panduan parkir
                </FieldLabel>
              </Field>
              {body.parking ? (
                <>
                  <Field
                    className="max-w-160"
                    data-invalid={!!parkingTitleError || undefined}
                  >
                    <FieldLabel htmlFor="parking-title">
                      Judul panduan parkir
                    </FieldLabel>
                    <Input
                      id="parking-title"
                      value={body.parking.title}
                      maxLength={120}
                      aria-invalid={!!parkingTitleError}
                      aria-describedby={
                        parkingTitleError ? "parking-title-error" : undefined
                      }
                      onChange={(e) =>
                        change({
                          ...body,
                          parking: { ...body.parking!, title: e.target.value },
                        })
                      }
                    />
                    {parkingTitleError ? (
                      <FieldError id="parking-title-error" role={undefined}>
                        {parkingTitleError}
                      </FieldError>
                    ) : null}
                  </Field>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="parking-instructions">
                      Petunjuk parkir (satu per baris)
                    </FieldLabel>
                    <Textarea
                      id="parking-instructions"
                      value={body.parking.instructions.join("\n")}
                      onChange={(e) =>
                        change({
                          ...body,
                          parking: {
                            ...body.parking!,
                            instructions: e.target.value.split("\n"),
                          },
                        })
                      }
                    />
                  </Field>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="parking-map">Peta parkir</FieldLabel>
                    <FormSelect
                      id="parking-map"
                      value={body.parking.mapAssetId ?? ""}
                      emptyLabel="Tanpa peta"
                      options={snapshot.assets
                        .filter((a) => a.kind === "IMAGE")
                        .map((a, i) => [
                          a.id,
                          `Gambar ${i + 1} (${Math.ceil(a.byteSize / 1024)} KB)`,
                        ])}
                      onValueChange={(id) =>
                        change({
                          ...body,
                          parking: { ...body.parking!, mapAssetId: id || null },
                        })
                      }
                    />
                  </Field>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="parking-mapAlt">
                      Deskripsi peta
                    </FieldLabel>
                    <Input
                      id="parking-mapAlt"
                      value={body.parking.mapAlt}
                      maxLength={300}
                      onChange={(e) =>
                        change({
                          ...body,
                          parking: { ...body.parking!, mapAlt: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="parking-pdf">
                      PDF panduan parkir
                    </FieldLabel>
                    <FormSelect
                      id="parking-pdf"
                      value={body.parking.pdfAssetId ?? ""}
                      emptyLabel="Tanpa PDF"
                      options={snapshot.assets
                        .filter((a) => a.kind === "PDF")
                        .map((a, i) => [
                          a.id,
                          `PDF ${i + 1} (${Math.ceil(a.byteSize / 1024)} KB)`,
                        ])}
                      onValueChange={(id) =>
                        change({
                          ...body,
                          parking: { ...body.parking!, pdfAssetId: id || null },
                        })
                      }
                    />
                  </Field>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="parking-googleMapsUrl">
                      Tautan Google Maps untuk parkir
                    </FieldLabel>
                    <Input
                      id="parking-googleMapsUrl"
                      type="url"
                      value={body.parking.googleMapsUrl ?? ""}
                      maxLength={2048}
                      onChange={(e) =>
                        change({
                          ...body,
                          parking: {
                            ...body.parking!,
                            googleMapsUrl: e.target.value || null,
                          },
                        })
                      }
                    />
                  </Field>
                </>
              ) : null}
            </FieldSet>
          </Card>
          <Card asChild>
            <FieldSet disabled={disabled} ref={rundownFields}>
              <FieldLegend className={legendClass}>
                Susunan acara untuk tamu
              </FieldLegend>
              <Field orientation="horizontal">
                <Checkbox
                  id="materials-rundown"
                  checked={body.rundown !== null}
                  onCheckedChange={(checked) =>
                    change({
                      ...body,
                      rundown:
                        checked === true ? { title: "", items: [] } : null,
                    })
                  }
                />
                <FieldLabel htmlFor="materials-rundown">
                  Sertakan susunan acara
                </FieldLabel>
              </Field>
              {body.rundown ? (
                <>
                  <Field className="max-w-160">
                    <FieldLabel htmlFor="rundown-title">
                      Judul susunan acara
                    </FieldLabel>
                    <Input
                      id="rundown-title"
                      value={body.rundown.title}
                      maxLength={120}
                      onChange={(e) =>
                        change({
                          ...body,
                          rundown: { ...body.rundown!, title: e.target.value },
                        })
                      }
                    />
                  </Field>
                  {body.rundown.items.map((item, index) => (
                    <FieldSet
                      key={item.editorKey}
                      className="relative border-t pt-4"
                    >
                      <FieldLegend className="float-left w-full pr-10">
                        Kegiatan {index + 1}
                      </FieldLegend>
                      {/* Removal only edits the unsaved draft, so a quiet icon is enough. */}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        type="button"
                        aria-label={`Hapus kegiatan ${index + 1}`}
                        title={`Hapus kegiatan ${index + 1}`}
                        className="absolute top-3 right-0 text-muted-foreground hover:not-disabled:text-destructive"
                        onClick={() =>
                          change({
                            ...body,
                            rundown: {
                              ...body.rundown!,
                              items: body.rundown!.items.filter(
                                (_, i) => i !== index,
                              ),
                            },
                          })
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                      <WibDateTimeField
                        id={`rundown-start-${item.editorKey}`}
                        label={`Mulai (WIB) ${index + 1}`}
                        clearLabel={`Kosongkan waktu kegiatan ${index + 1}`}
                        original={item.startsAt}
                        edit={item.timeEdit}
                        // Text appears once a save was attempted, then stays live.
                        error={
                          timesChecked && item.timeEdit?.kind === "invalid"
                            ? wibMinuteError
                            : undefined
                        }
                        onEdit={(timeEdit) => {
                          const items = [...body.rundown!.items];
                          items[index] = { ...item, timeEdit };
                          change({
                            ...body,
                            rundown: { ...body.rundown!, items },
                          });
                        }}
                      />
                      <Field className="max-w-160">
                        <FieldLabel htmlFor={`rundown-title-${item.editorKey}`}>
                          Judul kegiatan {index + 1}
                        </FieldLabel>
                        <Input
                          id={`rundown-title-${item.editorKey}`}
                          value={item.title}
                          maxLength={120}
                          onChange={(e) => {
                            const items = [...body.rundown!.items];
                            items[index] = { ...item, title: e.target.value };
                            change({
                              ...body,
                              rundown: { ...body.rundown!, items },
                            });
                          }}
                        />
                      </Field>
                      <Field className="max-w-160">
                        <FieldLabel
                          htmlFor={`rundown-description-${item.editorKey}`}
                        >
                          Deskripsi kegiatan {index + 1}
                        </FieldLabel>
                        <Textarea
                          id={`rundown-description-${item.editorKey}`}
                          value={item.description}
                          maxLength={500}
                          onChange={(e) => {
                            const items = [...body.rundown!.items];
                            items[index] = {
                              ...item,
                              description: e.target.value,
                            };
                            change({
                              ...body,
                              rundown: { ...body.rundown!, items },
                            });
                          }}
                        />
                      </Field>
                    </FieldSet>
                  ))}
                  <Button
                    variant="secondary"
                    type="button"
                    className="self-start"
                    disabled={body.rundown.items.length >= 30}
                    onClick={() =>
                      change({
                        ...body,
                        rundown: {
                          ...body.rundown!,
                          items: [
                            ...body.rundown!.items,
                            {
                              startsAt: "",
                              title: "",
                              description: "",
                              editorKey: nextActivityKey.current++,
                            },
                          ],
                        },
                      })
                    }
                  >
                    Tambah kegiatan
                  </Button>
                </>
              ) : null}
            </FieldSet>
          </Card>
          <Card asChild>
            <FieldSet disabled={disabled}>
              <FieldLegend className={legendClass}>File pendukung</FieldLegend>
              <p id="materials-file-help">
                Gunakan PNG, JPEG, WebP, atau PDF. Batasnya 5 MB per file dan 8
                file per acara. Gambar akan diseragamkan. PDF diunduh terpisah.
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {/* The native input keeps the name and keyboard; the button only mirrors it. */}
                <input
                  ref={uploadInput}
                  type="file"
                  aria-label="Pilih file"
                  accept=".png,.jpg,.jpeg,.webp,.pdf"
                  className="peer sr-only"
                  aria-invalid={!!fileError}
                  aria-describedby={
                    fileError
                      ? "materials-file-error materials-file-help"
                      : "materials-file-help"
                  }
                  onChange={(e) => {
                    if (lock.current || blocked || stopped.current) return;
                    const chosen = e.target.files?.[0] ?? null;
                    // Checked on choose so a wrong file never reaches the upload button.
                    const error = !chosen
                      ? ""
                      : !/\.(png|jpe?g|webp|pdf)$/i.test(chosen.name)
                        ? "Pilih file PNG, JPEG, WebP, atau PDF."
                        : chosen.size > 5 * 1024 * 1024
                          ? "Ukuran file maksimal 5 MB."
                          : "";
                    setFileError(error);
                    setFile(error ? null : chosen);
                    if (error) e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  aria-hidden="true"
                  tabIndex={-1}
                  onClick={() => uploadInput.current?.click()}
                  className="peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ring"
                >
                  {file ? "Ganti file" : "Pilih file"}
                </Button>
                <p className="min-w-0 text-sm break-all">
                  {file ? (
                    <>
                      <strong>{file.name}</strong> (
                      {Math.ceil(file.size / 1024).toLocaleString("id-ID")} KB)
                    </>
                  ) : (
                    "Belum ada file dipilih"
                  )}
                </p>
              </div>
              {fileError ? (
                <FieldError id="materials-file-error">{fileError}</FieldError>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                className="self-start"
                disabled={!file || snapshot.assets.length >= 8}
                onClick={() => {
                  if (!file) return;
                  void mutate(
                    () =>
                      api.upload(
                        snapshot.eventId,
                        snapshot.version,
                        file,
                        csrf,
                      ),
                    "upload",
                  );
                }}
              >
                {running === "upload" ? "Mengunggah…" : "Unggah file pendukung"}
              </Button>
              <ul className="flex flex-col gap-2">
                {snapshot.assets.map((asset, index) => (
                  <li
                    key={asset.id}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <a
                      className="underline underline-offset-4"
                      href={`/api/admin/event-content/${snapshot.eventId}/assets/${asset.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Buka {asset.kind === "PDF" ? "PDF" : "gambar"} {index + 1}
                    </a>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {Math.ceil(asset.byteSize / 1024)} KB
                    </span>
                    {asset.usedByDraft ? (
                      <Badge
                        variant="secondary"
                        title="Digunakan dalam draf tersimpan"
                      >
                        Draf
                      </Badge>
                    ) : null}
                    {asset.usedByPublished ? (
                      <Badge title="Digunakan dalam versi terbit">Terbit</Badge>
                    ) : null}
                    {/* Only unused files can be deleted, and the dialog confirms first. */}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      aria-label={`Hapus ${asset.kind === "PDF" ? "PDF" : "gambar"} ${index + 1}`}
                      title={`Hapus ${asset.kind === "PDF" ? "PDF" : "gambar"} ${index + 1}`}
                      className="text-muted-foreground hover:not-disabled:text-destructive"
                      disabled={
                        dirty || asset.usedByDraft || asset.usedByPublished
                      }
                      onClick={() => setConfirm({ deleteId: asset.id })}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            </FieldSet>
          </Card>
          {selectedPreview ? (
            <section
              ref={previewSection}
              aria-label="Pratinjau materi"
              className="flex flex-col gap-2"
            >
              <h2 className="text-base font-semibold">
                {preview === "draft"
                  ? "Pratinjau draf (belum diterbitkan)"
                  : "Pratinjau versi terbit saat ini"}
              </h2>
              <p>
                Kegiatan dengan waktu yang belum valid tidak muncul dalam
                pratinjau. Semua kolom akan diperiksa saat materi diterbitkan.
              </p>
              <div className="public-invitation-surface max-w-120 bg-muted text-foreground wrap-anywhere [&_.invitation-section]:px-5 [&_.invitation-section]:py-8 [&_.parking-map]:relative [&_.parking-map]:block [&_.parking-map]:aspect-[3/2] [&_.parking-map_img]:object-contain [&_.rundown-list>li]:grid [&_.rundown-list>li]:grid-cols-[minmax(0,7rem)_minmax(0,1fr)] [&_.rundown-list>li]:gap-4 [&_.rundown-list>li]:border-t [&_.rundown-list>li]:py-4 [&_.rundown-list_time>*]:block">
                <VenueInformation
                  content={venueFromApi(
                    [
                      {
                        eventId: snapshot.eventId,
                        eventName: snapshot.eventName,
                        content: selectedPreview,
                      },
                    ],
                    (id, asset) =>
                      `/api/admin/event-content/${id}/assets/${asset}`,
                  )}
                />
              </div>
            </section>
          ) : null}
          {/* Sticky so the draft actions stay reachable while editing the long form.
              One primary at a time: save while there are edits, otherwise publish. */}
          <FormActions className="sticky bottom-0 z-10 flex-row flex-wrap border-t bg-background py-3">
            <Button
              variant={dirty ? "default" : "secondary"}
              type="button"
              disabled={disabled || !dirty}
              onClick={() =>
                void mutate(
                  (currentContent) =>
                    api.save(
                      snapshot.eventId,
                      snapshot.version,
                      currentContent,
                      csrf,
                    ),
                  "save",
                )
              }
            >
              {running === "save" ? "Menyimpan…" : "Simpan draf"}
            </Button>
            <Button
              variant="secondary"
              type="button"
              disabled={disabled || Boolean(invalidTime)}
              onClick={() => showPreview("draft")}
            >
              Pratinjau draf
            </Button>
            <Button
              variant={dirty ? "secondary" : "default"}
              type="button"
              disabled={disabled || dirty}
              onClick={() => setConfirm("publish")}
            >
              Terbitkan draf tersimpan
            </Button>
          </FormActions>
        </>
      ) : null}
      {confirm && confirmText ? (
        <ConfirmationDialog
          id="material-confirm-title"
          describedBy="material-confirm-description"
          heading={confirmText.heading}
          confirmLabel={confirmText.confirmLabel}
          pendingLabel={confirmText.pendingLabel}
          destructive={confirmText.destructive}
          pending={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            if (typeof confirm === "object" && confirm.deleteId === "reload") {
              void load(retryTarget || eventId);
              return;
            }
            if (!snapshot) return;
            void mutate(() =>
              confirm === "publish"
                ? api.publish(snapshot.eventId, snapshot.version, csrf)
                : confirm === "hide"
                  ? api.hide(snapshot.eventId, snapshot.version, csrf)
                  : api.remove(
                      snapshot.eventId,
                      (confirm as { deleteId: string }).deleteId,
                      snapshot.version,
                      csrf,
                    ),
            );
          }}
        >
          <p>{confirmText.body}</p>
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}
