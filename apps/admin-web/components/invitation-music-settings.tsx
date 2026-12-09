"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ActionFeedback } from "./action-feedback";
import { createSoundtrackPlayback } from "../../../packages/shared-types/src/soundtrack-playback";
import type { ApiComponents } from "@wedding-invitation/api-client/src/index";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";

type Settings = ApiComponents["schemas"]["AdminInvitationMusicDto"];
type Draft = Pick<Settings, "enabled" | "volume" | "track">;
type Feedback = { type: "success" | "error"; text: string };

const endpoint = "/api/admin/invitation-music";
const MAX_MUSIC_BYTES = 5 * 1024 * 1024;

function musicSettings(value: unknown): Settings {
  if (!value || typeof value !== "object") throw new Error("Invalid settings");
  const state = value as Partial<Settings>;
  if (
    typeof state.enabled !== "boolean" ||
    typeof state.volume !== "number" ||
    !Number.isInteger(state.volume) ||
    state.volume < 0 ||
    state.volume > 100 ||
    (state.track !== "default" && state.track !== "uploaded") ||
    typeof state.version !== "number" ||
    !Number.isInteger(state.version) ||
    state.version < 1 ||
    (state.uploadedId !== null &&
      (typeof state.uploadedId !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(
          state.uploadedId,
        ))) ||
    (state.track === "uploaded" && !state.uploadedId)
  )
    throw new Error("Invalid settings");
  return state as Settings;
}

async function fetchSettings(signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error("Settings unavailable");
  return musicSettings(await response.json());
}

export function InvitationMusicSettings({ csrfToken }: { csrfToken: string }) {
  const [stored, setStored] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [upload, setUpload] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(true);
  const [requiresReload, setRequiresReload] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const saving = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const playback = useRef<ReturnType<typeof createSoundtrackPlayback> | null>(
    null,
  );

  function read(signal?: AbortSignal) {
    void fetchSettings(signal)
      .then((settings) => {
        if (signal?.aborted) return;
        setStored(settings);
        setDraft(settings);
        setUpload(null);
        setRequiresReload(false);
        setFeedback(null);
        if (fileInput.current) fileInput.current.value = "";
      })
      .catch(() => {
        if (!signal?.aborted)
          setFeedback({
            type: "error",
            text: "Pengaturan musik belum dapat dimuat. Coba muat ulang.",
          });
      })
      .finally(() => {
        if (!signal?.aborted) setBusy(false);
      });
  }

  useEffect(() => {
    const request = new AbortController();
    read(request.signal);
    return () => request.abort();
  }, []);

  useEffect(
    () => () => {
      playback.current?.close();
      playback.current = null;
    },
    [],
  );

  useEffect(
    () => () => {
      if (upload) URL.revokeObjectURL(upload.previewUrl);
    },
    [upload],
  );

  function selectFile(file?: File) {
    audioRef.current?.pause();
    setUpload(null);
    setPreviewFailed(false);
    setFeedback(null);
    if (!file || !draft) return;
    if (
      !/\.mp3$/i.test(file.name) ||
      file.size === 0 ||
      file.size > MAX_MUSIC_BYTES
    ) {
      setFeedback({
        type: "error",
        text: "Pilih file MP3 yang ukurannya maksimal 5 MB.",
      });
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    setUpload({ file, previewUrl: URL.createObjectURL(file) });
    setDraft({ ...draft, track: "uploaded" });
  }

  function preview() {
    const audio = audioRef.current;
    if (!audio || !draft) return;
    if (playing) {
      audio.pause();
      return;
    }
    setPreviewFailed(false);
    const player = (playback.current ??= createSoundtrackPlayback(audio));
    player.setVolume(draft.volume);
    void player.play().then(
      () => setPlaying(!audio.paused),
      () => {
        setPlaying(false);
        setPreviewFailed(true);
      },
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || !stored || !draft || requiresReload) return;
    saving.current = true;
    setBusy(true);
    setFeedback(null);
    const { enabled, track, volume } = draft;
    const payload = { enabled, track, volume, version: stored.version };
    const form = draft.track === "uploaded" && upload ? new FormData() : null;
    if (form && upload) {
      form.set("settings", JSON.stringify(payload));
      form.set("file", upload.file);
    }
    try {
      const headers = new Headers({ "X-CSRF-Token": csrfToken });
      if (!form) headers.set("Content-Type", "application/json");
      const response = await fetch(form ? `${endpoint}/upload` : endpoint, {
        method: form ? "POST" : "PUT",
        headers,
        body: form ?? JSON.stringify(payload),
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 409) {
        setRequiresReload(true);
        setFeedback({
          type: "error",
          text: "Pengaturan sudah berubah di sesi lain. Muat ulang sebelum menyimpan.",
        });
        return;
      }
      if (response.status === 401 || response.status === 403) {
        setFeedback({
          type: "error",
          text: "Sesi OWNER perlu diperbarui. Muat ulang halaman dan masuk kembali jika diminta.",
        });
        return;
      }
      if (response.status === 400 || response.status === 413) {
        setFeedback({
          type: "error",
          text: form
            ? "File tidak dapat diterima. Gunakan MP3 yang valid dengan ukuran maksimal 5 MB."
            : "Periksa pilihan track dan volume awal.",
        });
        return;
      }
      if (!response.ok) throw new Error("Save unconfirmed");
      const settings = musicSettings(await response.json());
      setStored(settings);
      setDraft(settings);
      setUpload(null);
      setPreviewFailed(false);
      if (fileInput.current) fileInput.current.value = "";
      setFeedback({ type: "success", text: "Pengaturan musik tersimpan." });
    } catch {
      setRequiresReload(true);
      setFeedback({
        type: "error",
        text: "Hasil penyimpanan belum diketahui. Muat ulang untuk melihat pengaturan terakhir.",
      });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const previewSource =
    draft?.track === "default"
      ? `${endpoint}/audio/default`
      : (upload?.previewUrl ??
        (stored?.uploadedId
          ? `${endpoint}/audio/${stored.uploadedId}`
          : undefined));

  return (
    <Card
      lang="id"
      className="flex max-w-2xl flex-col gap-4 [&>button]:self-start"
      aria-label="Pengaturan musik"
    >
      <p>
        Atur musik untuk semua undangan. Tamu dapat mematikannya setelah membuka
        amplop.
      </p>
      {feedback && (
        <ActionFeedback tone={feedback.type}>{feedback.text}</ActionFeedback>
      )}
      {busy && !draft && <p role="status">Memuat pengaturan…</p>}
      {(requiresReload || (!draft && !busy)) && (
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setPreviewFailed(false);
            audioRef.current?.pause();
            read();
          }}
        >
          Muat ulang pengaturan
        </Button>
      )}
      {draft && (
        <form onSubmit={save} aria-busy={busy}>
          <FieldSet disabled={busy} className="min-w-0 gap-3">
            <FieldLegend>Pengaturan untuk semua undangan</FieldLegend>
            <Field orientation="horizontal">
              <Checkbox
                id="invitation-music-enabled"
                checked={draft.enabled}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, enabled: checked === true })
                }
              />
              <FieldLabel htmlFor="invitation-music-enabled">
                Aktifkan musik undangan
              </FieldLabel>
            </Field>
            <Label className="grid grid-cols-1 gap-1.5">
              Pilihan musik
              <NativeSelect
                value={draft.track}
                onChange={(event) => {
                  audioRef.current?.pause();
                  setPreviewFailed(false);
                  setDraft({
                    ...draft,
                    track:
                      event.currentTarget.value === "default"
                        ? "default"
                        : "uploaded",
                  });
                }}
              >
                <option value="default">Piano & strings bawaan</option>
                <option value="uploaded">MP3 sendiri</option>
              </NativeSelect>
            </Label>
            <Label className="grid grid-cols-1 gap-1.5">
              Unggah MP3
              <input
                type="file"
                accept=".mp3,audio/mpeg"
                ref={fileInput}
                aria-describedby="invitation-music-upload-hint"
                onChange={(event) => selectFile(event.currentTarget.files?.[0])}
              />
            </Label>
            <p id="invitation-music-upload-hint">
              Maksimal 5 MB. File baru menggantikan MP3 yang tersimpan saat
              pengaturan disimpan.
            </p>
            <Label htmlFor="invitation-music-volume">Volume awal</Label>
            <div className="flex items-center gap-3">
              <input
                id="invitation-music-volume"
                type="range"
                className="min-h-11 min-w-0 flex-1 accent-primary"
                min={0}
                max={100}
                value={draft.volume}
                aria-valuetext={`${draft.volume}%`}
                onChange={(event) => {
                  const volume = event.currentTarget.valueAsNumber;
                  playback.current?.setVolume(volume);
                  setDraft({ ...draft, volume });
                }}
              />
              <span aria-hidden="true">{draft.volume}%</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                type="button"
                disabled={!previewSource}
                onClick={preview}
              >
                {playing ? "Jeda pratinjau" : "Putar pratinjau"}
              </Button>
              <Button
                type="submit"
                disabled={
                  requiresReload ||
                  (draft.track === "uploaded" && !previewSource)
                }
              >
                {busy ? "Menyimpan…" : "Simpan pengaturan"}
              </Button>
            </div>
            {draft.track === "uploaded" && !previewSource && (
              <p>Pilih file MP3 untuk memakai musik sendiri.</p>
            )}
            {previewFailed && (
              <p role="alert">
                Pratinjau gagal diputar. Periksa file atau coba putar lagi.
              </p>
            )}
            {/* Preview starts only through the explicit preview control. */}
            <audio
              ref={audioRef}
              src={previewSource}
              preload="none"
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onError={() => {
                setPlaying(false);
                setPreviewFailed(true);
              }}
            />
          </FieldSet>
        </form>
      )}
    </Card>
  );
}
