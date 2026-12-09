"use client";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import * as api from "../src/event-content/client";
import { eventHref, replaceEventSelection } from "../src/events/selection";
import { useEditorNavigation } from "../src/events/use-editor-navigation";
import { VenueInformation } from "../../invitation-web/components/invitation/venue-information";
import { venueFromApi } from "../../invitation-web/src/content/venue-api";
import {
  readWibMinuteAtSave,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { WibDateTimeField } from "./wib-date-time-field";
import { publishedMaterialVisibility } from "./event-overview";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";

type Rundown = NonNullable<api.Body["rundown"]>;
type EditableItem = Rundown["items"][number] & { timeEdit?: WibMinuteEdit };
type DraftItem = EditableItem & { editorKey: number };
type Draft = Omit<api.Body, "rundown"> & {
  rundown: (Omit<Rundown, "items"> & { items: DraftItem[] }) | null;
};
const empty: Draft = { parking: null, rundown: null };
type Confirm = "publish" | "hide" | { deleteId: string } | null;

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
  const [busy, setBusy] = useState(false),
    [blocked, setBlocked] = useState(false);
  const [message, setMessage] = useState("Memuat acara…"),
    [confirm, setConfirm] = useState<Confirm>(null);
  const [tone, setTone] = useState<FeedbackTone>("info");
  const [preview, setPreview] = useState<"draft" | "published" | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const nextActivityKey = useRef(0);
  const rundownFields = useRef<HTMLFieldSetElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null),
    lock = useRef(false),
    generation = useRef(0),
    stopped = useRef(false);
  const content = serializeDraft(body);
  const invalidTime = body.rundown?.items.find(
    (item) => item.timeEdit?.kind === "invalid",
  );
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
        "Perubahan Anda belum dapat dipastikan tersimpan. Muat ulang versi tersimpan sebelum mencoba lagi.",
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
        ? "Versi materi telah berubah, berkas masih digunakan, atau batas jumlah berkas sudah tercapai. Muat ulang materi untuk memeriksanya."
        : result.code === "CSRF_INVALID"
          ? "Sesi telah diperbarui. Tindakan tadi belum diulangi. Periksa materi sebelum mencoba lagi."
          : result.code === "403"
            ? "Anda tidak memiliki akses untuk melakukan tindakan ini."
            : result.code === "400" || result.code === "413"
              ? "Materi belum dapat disimpan. Periksa teks, urutan waktu, kolom wajib, serta jenis dan ukuran berkas."
              : "Materi acara gagal dimuat atau disimpan. Muat ulang materi lalu periksa kembali.",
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
                ? "Pilih acara untuk mulai mengatur materi."
                : "Belum ada acara. Buat sesi terlebih dahulu di halaman Acara.",
          );
        }
      } else {
        notice(result);
        if (result.kind !== "error" || result.code !== "UNAUTHENTICATED")
          setMessage("Daftar acara gagal dimuat. Muat ulang halaman ini.");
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
    setBusy(true);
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
    setBusy(false);
  }
  function activityTimeInput(editorKey: number) {
    return rundownFields.current?.querySelector<HTMLInputElement>(
      `#rundown-start-${editorKey}`,
    );
  }
  function readDraftTimes(): Draft {
    const { rundown } = body;
    if (!rundown) return body;
    const items = rundown.items.map((item) => {
      const timeEdit = readWibMinuteAtSave(
        activityTimeInput(item.editorKey),
        item.startsAt,
        item.timeEdit,
      );
      return timeEdit === item.timeEdit ? item : { ...item, timeEdit };
    });
    return items.every((item, index) => item === rundown.items[index])
      ? body
      : { ...body, rundown: { ...rundown, items } };
  }
  function hasDraft() {
    return (
      dirty || file !== null || (snapshot !== null && readDraftTimes() !== body)
    );
  }
  async function mutate(
    call: (currentContent: api.Body) => Promise<api.Result<api.State>>,
    mode: "save" | "upload" | "other" = "other",
  ) {
    if (lock.current || blocked || !snapshot || stopped.current) return;
    const currentDraft = readDraftTimes();
    if (currentDraft !== body) setBody(currentDraft);
    const invalid = currentDraft.rundown?.items.find(
      (item) => item.timeEdit?.kind === "invalid",
    );
    if (invalid) {
      setTone("error");
      setMessage("Periksa waktu kegiatan yang ditandai sebelum menyimpan.");
      setConfirm(null);
      activityTimeInput(invalid.editorKey)?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setTone("info");
    setMessage("Memperbarui materi acara…");
    setConfirm(null);
    setPreview(null);
    const current = generation.current;
    const result = await call(serializeDraft(currentDraft));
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
        setTone("success");
        setMessage(
          mode === "save"
            ? "Draf tersimpan. Materi yang sudah diterbitkan tetap seperti sebelumnya."
            : mode === "upload"
              ? "Berkas berhasil diunggah. Pilih berkas tersebut di formulir, lalu simpan draf."
              : "Data tersimpan telah diperbarui.",
        );
      } else notice(result.kind === "ok" ? { kind: "uncertain" } : result);
    }
    lock.current = false;
    setBusy(false);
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
      <p>
        Simpan draf terlebih dahulu, lalu terbitkan saat siap dilihat tamu.
        Semua waktu menggunakan WIB (Asia/Jakarta).
      </p>
      <div className="flex max-w-160 flex-col gap-1.5">
        <Label htmlFor="materials-event">Acara</Label>
        <NativeSelect
          id="materials-event"
          value={eventId}
          disabled={catalogLoading || busy || dirty || blocked || file !== null}
          onChange={(e) => {
            if (
              !hasDraft() &&
              !blocked &&
              e.target.value &&
              e.target.value !== eventId
            )
              void load(e.target.value);
          }}
        >
          <option value="">Pilih acara</option>
          {catalog.map((event) => (
            <option key={event.id} value={event.id}>
              {event.name}
              {(event.id === eventId ? eventIsActive : event.isActive) === false
                ? " (tidak aktif)"
                : ""}
            </option>
          ))}
        </NativeSelect>
      </div>
      {eventId || retryTarget ? (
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
      {eventId && !disabled ? (
        <p>
          {eventIsActive === false ? "Acara tidak aktif. " : null}
          <a
            href={eventHref("/events", eventId)}
            className="underline underline-offset-4"
          >
            Kembali ke pengaturan acara
          </a>
        </p>
      ) : null}
      <ActionFeedback tone={tone}>{message}</ActionFeedback>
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
          <FieldSet disabled={disabled} className="rounded-md border p-4">
            <FieldLegend>Parkir</FieldLegend>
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
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Judul panduan parkir
                  <Input
                    value={body.parking.title}
                    maxLength={120}
                    onChange={(e) =>
                      change({
                        ...body,
                        parking: { ...body.parking!, title: e.target.value },
                      })
                    }
                  />
                </Label>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Petunjuk parkir (satu per baris)
                  <Textarea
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
                </Label>
                <div className="flex max-w-160 flex-col gap-1.5">
                  <Label htmlFor="parking-map">Peta parkir</Label>
                  <NativeSelect
                    id="parking-map"
                    value={body.parking.mapAssetId ?? ""}
                    onChange={(e) =>
                      change({
                        ...body,
                        parking: {
                          ...body.parking!,
                          mapAssetId: e.target.value || null,
                        },
                      })
                    }
                  >
                    <option value="">Tanpa peta</option>
                    {snapshot.assets
                      .filter((a) => a.kind === "IMAGE")
                      .map((a, i) => (
                        <option key={a.id} value={a.id}>
                          Gambar {i + 1} ({Math.ceil(a.byteSize / 1024)} KB)
                        </option>
                      ))}
                  </NativeSelect>
                </div>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Deskripsi peta
                  <Input
                    value={body.parking.mapAlt}
                    maxLength={300}
                    onChange={(e) =>
                      change({
                        ...body,
                        parking: { ...body.parking!, mapAlt: e.target.value },
                      })
                    }
                  />
                </Label>
                <div className="flex max-w-160 flex-col gap-1.5">
                  <Label htmlFor="parking-pdf">PDF panduan parkir</Label>
                  <NativeSelect
                    id="parking-pdf"
                    value={body.parking.pdfAssetId ?? ""}
                    onChange={(e) =>
                      change({
                        ...body,
                        parking: {
                          ...body.parking!,
                          pdfAssetId: e.target.value || null,
                        },
                      })
                    }
                  >
                    <option value="">Tanpa PDF</option>
                    {snapshot.assets
                      .filter((a) => a.kind === "PDF")
                      .map((a, i) => (
                        <option key={a.id} value={a.id}>
                          PDF {i + 1} ({Math.ceil(a.byteSize / 1024)} KB)
                        </option>
                      ))}
                  </NativeSelect>
                </div>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Tautan Google Maps untuk parkir
                  <Input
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
                </Label>
              </>
            ) : null}
          </FieldSet>
          <FieldSet
            disabled={disabled}
            ref={rundownFields}
            className="rounded-md border p-4"
          >
            <FieldLegend>Susunan acara untuk tamu</FieldLegend>
            <Field orientation="horizontal">
              <Checkbox
                id="materials-rundown"
                checked={body.rundown !== null}
                onCheckedChange={(checked) =>
                  change({
                    ...body,
                    rundown: checked === true ? { title: "", items: [] } : null,
                  })
                }
              />
              <FieldLabel htmlFor="materials-rundown">
                Sertakan susunan acara
              </FieldLabel>
            </Field>
            {body.rundown ? (
              <>
                <Label className="flex max-w-160 flex-col gap-1.5">
                  Judul susunan acara
                  <Input
                    value={body.rundown.title}
                    maxLength={120}
                    onChange={(e) =>
                      change({
                        ...body,
                        rundown: { ...body.rundown!, title: e.target.value },
                      })
                    }
                  />
                </Label>
                {body.rundown.items.map((item, index) => (
                  <FieldSet
                    key={item.editorKey}
                    className="rounded-md border p-4"
                  >
                    <FieldLegend>Kegiatan {index + 1}</FieldLegend>
                    <WibDateTimeField
                      id={`rundown-start-${item.editorKey}`}
                      label={`Mulai (WIB) ${index + 1}`}
                      clearLabel={`Hapus waktu kegiatan ${index + 1}`}
                      original={item.startsAt}
                      edit={item.timeEdit}
                      onEdit={(timeEdit) => {
                        const items = [...body.rundown!.items];
                        items[index] = { ...item, timeEdit };
                        change({
                          ...body,
                          rundown: { ...body.rundown!, items },
                        });
                      }}
                    />
                    <Label className="flex max-w-160 flex-col gap-1.5">
                      Judul kegiatan {index + 1}
                      <Input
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
                    </Label>
                    <Label className="flex max-w-160 flex-col gap-1.5">
                      Deskripsi kegiatan {index + 1}
                      <Textarea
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
                    </Label>
                    <Button
                      variant="destructive-outline"
                      type="button"
                      className="self-start"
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
                      Hapus kegiatan {index + 1}
                    </Button>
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
          <div className="flex flex-wrap gap-2">
            <Button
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
              Simpan draf
            </Button>
            <Button
              variant="secondary"
              type="button"
              disabled={disabled || Boolean(invalidTime)}
              onClick={() => setPreview("draft")}
            >
              Pratinjau draf
            </Button>
            <Button
              variant="secondary"
              type="button"
              disabled={disabled || !snapshot.published}
              onClick={() => setPreview("published")}
            >
              Pratinjau versi terbit
            </Button>
            <Button
              type="button"
              disabled={disabled || dirty}
              onClick={() => setConfirm("publish")}
            >
              Terbitkan draf tersimpan
            </Button>
            <Button
              variant="destructive-outline"
              type="button"
              disabled={disabled || dirty || !snapshot.published}
              onClick={() => setConfirm("hide")}
            >
              Sembunyikan materi terbit
            </Button>
          </div>
          <FieldSet disabled={disabled} className="rounded-md border p-4">
            <FieldLegend>Berkas pendukung</FieldLegend>
            <p>
              Gunakan PNG, JPEG, WebP, atau PDF. Batasnya 5 MiB per berkas dan 8
              berkas per acara. Gambar akan diseragamkan. PDF diunduh terpisah.
            </p>
            <Label className="flex max-w-160 flex-col gap-1.5">
              Pilih berkas
              <input
                ref={uploadInput}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                onChange={(e) => {
                  if (!lock.current && !blocked && !stopped.current)
                    setFile(e.target.files?.[0] ?? null);
                }}
              />
            </Label>
            <Button
              type="button"
              className="self-start"
              disabled={!file || snapshot.assets.length >= 8}
              onClick={() => {
                if (!file) return;
                if (
                  file.size > 5 * 1024 * 1024 ||
                  !/\.(png|jpe?g|webp|pdf)$/i.test(file.name)
                ) {
                  setTone("error");
                  setMessage(
                    "Pilih berkas PNG, JPEG, WebP, atau PDF berukuran maksimal 5 MiB.",
                  );
                  return;
                }
                void mutate(
                  () =>
                    api.upload(snapshot.eventId, snapshot.version, file, csrf),
                  "upload",
                );
              }}
            >
              Unggah berkas pendukung
            </Button>
            <ul className="flex flex-col gap-2">
              {snapshot.assets.map((asset, index) => (
                <li
                  key={asset.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <a
                    className="underline underline-offset-4"
                    href={`/api/admin/event-content/${snapshot.eventId}/assets/${asset.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Buka {asset.kind === "PDF" ? "PDF" : "gambar"} {index + 1}
                  </a>{" "}
                  · {Math.ceil(asset.byteSize / 1024)} KB ·{" "}
                  {asset.usedByDraft
                    ? "Digunakan dalam draf tersimpan"
                    : "Tidak digunakan dalam draf tersimpan"}
                  {asset.usedByPublished
                    ? " · Digunakan dalam versi terbit"
                    : ""}
                  <Button
                    variant="destructive-outline"
                    type="button"
                    disabled={
                      dirty || asset.usedByDraft || asset.usedByPublished
                    }
                    onClick={() => setConfirm({ deleteId: asset.id })}
                  >
                    Hapus berkas {index + 1}
                  </Button>
                </li>
              ))}
            </ul>
          </FieldSet>
          {selectedPreview ? (
            <section
              aria-label="Pratinjau materi"
              className="flex flex-col gap-2"
            >
              <h2 className="text-xl font-bold">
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
        </>
      ) : null}
      {confirm ? (
        <ConfirmationDialog
          id="material-confirm-title"
          describedBy="material-confirm-description"
          heading={
            typeof confirm === "object"
              ? confirm.deleteId === "reload"
                ? "Muat ulang materi"
                : "Hapus berkas"
              : confirm === "publish"
                ? "Terbitkan draf tersimpan"
                : "Sembunyikan materi terbit"
          }
          confirmLabel="Konfirmasi tindakan"
          destructive={
            typeof confirm === "object" && confirm.deleteId !== "reload"
          }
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
          <p>
            {typeof confirm === "object" && confirm.deleteId === "reload"
              ? "Buang perubahan yang belum disimpan dan muat ulang materi tersimpan? Permintaan sebelumnya mungkin masih diproses."
              : confirm === "publish"
                ? "Terbitkan draf tersimpan untuk tamu yang diundang ke acara ini?"
                : confirm === "hide"
                  ? "Sembunyikan materi yang sudah diterbitkan? Draf dan berkas akan tetap tersimpan."
                  : "Hapus berkas yang tidak digunakan ini secara permanen?"}
          </p>
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}
