"use client";

import { latestCsrf } from "../src/auth/csrf";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UploadIcon } from "lucide-react";
import {
  FORBIDDEN,
  SAVE_AFTER_SIGN_IN,
  SAVE_AGAIN,
} from "../src/auth/auth-state";
import { useDraftProtection } from "../src/auth/draft-protection";
import {
  authFailure,
  recoverCsrf,
  sessionEnded,
} from "../src/auth/session-expiry";
import { toast } from "sonner";
import { ActionFeedback } from "./action-feedback";
import { createSoundtrackPlayback } from "../../../packages/shared-types/src/soundtrack-playback";
import {
  musicSettings,
  type MusicSettings as Settings,
} from "../src/music/contract";
import { Button } from "./ui/button";
import { FormSelect } from "./form-select";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import { FormActions } from "./ui/form-actions";
import { LoadError } from "./page-error";
import { LoadingState } from "./skeletons";
import { Skeleton } from "./ui/skeleton";
import { Slider } from "./ui/slider";

type Draft = Pick<Settings, "enabled" | "volume" | "track">;
type Feedback = { type: "error" | "warning"; text: string };

const endpoint = "/api/admin/invitation-music";
const trackOptions = [
  ["default", "Piano & gesek bawaan"],
  ["uploaded", "MP3 sendiri"],
] as const;
const MAX_MUSIC_BYTES = 10 * 1024 * 1024;

async function fetchSettings(signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error("Settings unavailable");
  return musicSettings(await response.json());
}

export function InvitationMusicSettings({
  csrfToken,
  initial,
}: {
  csrfToken: string;
  /** Server-read settings; without them the page reads in the browser. */
  initial?: Settings;
}) {
  const [stored, setStored] = useState<Settings | null>(initial ?? null);
  const [draft, setDraft] = useState<Draft | null>(initial ?? null);
  const [upload, setUpload] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(!initial);
  const [requiresReload, setRequiresReload] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const saving = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  useDraftProtection(
    upload !== null ||
      (!!stored &&
        !!draft &&
        (draft.enabled !== stored.enabled ||
          draft.track !== stored.track ||
          draft.volume !== stored.volume)),
  );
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
        setFileError("");
        if (fileInput.current) fileInput.current.value = "";
      })
      .catch(() => {
        if (signal?.aborted) return;
        setFeedback(null);
        setLoadFailed(true);
      })
      .finally(() => {
        if (!signal?.aborted) setBusy(false);
      });
  }

  const serverRead = useRef(Boolean(initial));
  useEffect(() => {
    if (serverRead.current) return;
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

  function reload() {
    if (busy) return;
    setBusy(true);
    setLoadFailed(false);
    setPreviewFailed(false);
    audioRef.current?.pause();
    read();
  }

  function selectFile(file?: File) {
    audioRef.current?.pause();
    setUpload(null);
    setPreviewFailed(false);
    setFeedback(null);
    setFileError("");
    if (!file || !draft) return;
    const problem = !/\.mp3$/i.test(file.name)
      ? "Pilih file MP3."
      : file.size === 0
        ? "Pilih file MP3 yang berisi lagu."
        : file.size > MAX_MUSIC_BYTES
          ? "Ukuran file maksimal 10 MB."
          : "";
    if (problem) {
      setFileError(problem);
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
    setFileError("");
    const { enabled, track, volume } = draft;
    const payload = { enabled, track, volume, version: stored.version };
    const form = draft.track === "uploaded" && upload ? new FormData() : null;
    if (form && upload) {
      form.set("settings", JSON.stringify(payload));
      form.set("file", upload.file);
    }
    try {
      const headers = new Headers({ "X-CSRF-Token": latestCsrf(csrfToken) });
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
          type: "warning",
          text: "Data ini sudah berubah. Muat ulang untuk melihat versi terbaru, lalu ulangi perubahan Anda.",
        });
        return;
      }
      const denied = await authFailure(response);
      if (denied) {
        // Nothing was saved; the draft and chosen file stay on the page.
        if (denied === "session-ended") sessionEnded();
        if (denied === "csrf") recoverCsrf();
        setFeedback({
          type: "error",
          text:
            denied === "session-ended"
              ? SAVE_AFTER_SIGN_IN
              : denied === "csrf"
                ? SAVE_AGAIN
                : FORBIDDEN,
        });
        return;
      }
      if ((response.status === 400 || response.status === 413) && form) {
        // The refusal belongs to the chosen file, so it is shown under the upload field.
        setFileError("Pilih MP3 lain yang valid, maksimal 10 MB.");
        fileInput.current?.focus();
        return;
      }
      if (response.status === 400) {
        setFeedback({
          type: "error",
          text: "Periksa pilihan lagu dan volume awal.",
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
      toast.success("Pengaturan musik disimpan.");
    } catch {
      setRequiresReload(true);
      setFeedback({
        type: "warning",
        text: "Pengaturan musik mungkin sudah tersimpan. Muat ulang pengaturan untuk memeriksanya sebelum mencoba lagi.",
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
      className="flex max-w-xl flex-col gap-4 [&>button]:self-start"
      aria-label="Pengaturan musik"
    >
      {feedback && (
        <ActionFeedback
          tone={feedback.type}
          action={
            requiresReload &&
            !loadFailed && (
              <Button
                size="sm"
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={reload}
              >
                Muat ulang pengaturan
              </Button>
            )
          }
        >
          {feedback.text}
        </ActionFeedback>
      )}
      {busy && !draft && (
        <LoadingState label="Memuat pengaturan…">
          <Skeleton className="h-72 w-full max-w-md" />
        </LoadingState>
      )}
      {loadFailed && <LoadError subject="pengaturan musik" retry={reload} />}
      {draft && (
        <form onSubmit={save} aria-busy={busy}>
          {/* Until the reload settles an uncertain save, edits could not be saved anyway. */}
          <FieldSet disabled={busy || requiresReload} className="min-w-0 gap-3">
            {/* The page description already states the scope: all invitations. */}
            <FieldLegend className="sr-only">Pengaturan musik</FieldLegend>
            <Field orientation="horizontal">
              <Checkbox
                id="invitation-music-enabled"
                checked={draft.enabled}
                onCheckedChange={(checked) => {
                  if (checked !== true) audioRef.current?.pause();
                  setDraft({ ...draft, enabled: checked === true });
                }}
              />
              <FieldLabel htmlFor="invitation-music-enabled">
                Aktifkan musik undangan
              </FieldLabel>
            </Field>
            {/* With music off the track, file, volume and preview no longer apply. */}
            <FieldSet disabled={!draft.enabled} className="gap-3">
              <FieldLegend className="sr-only">Lagu dan volume</FieldLegend>
              <Field>
                <FieldLabel htmlFor="invitation-music-track">
                  Pilihan musik
                </FieldLabel>
                <FormSelect
                  id="invitation-music-track"
                  options={trackOptions}
                  value={draft.track}
                  onValueChange={(track) => {
                    audioRef.current?.pause();
                    setPreviewFailed(false);
                    setDraft({
                      ...draft,
                      track: track === "default" ? "default" : "uploaded",
                    });
                  }}
                />
              </Field>
              <Field data-invalid={fileError ? true : undefined}>
                <FieldLabel htmlFor="invitation-music-upload">
                  Unggah MP3 (opsional)
                </FieldLabel>
                <div
                  // Drops on the frame pick the file instead of opening it in the tab.
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (!busy && draft.enabled)
                      selectFile(event.dataTransfer.files[0]);
                  }}
                  className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center in-disabled:opacity-50"
                >
                  <UploadIcon
                    aria-hidden="true"
                    className="size-6 text-muted-foreground"
                  />
                  {/* The native input keeps the label and keyboard; the button below only mirrors it. */}
                  <input
                    id="invitation-music-upload"
                    type="file"
                    accept=".mp3,audio/mpeg"
                    ref={fileInput}
                    className="peer sr-only"
                    aria-invalid={fileError ? true : undefined}
                    aria-describedby={
                      fileError
                        ? "invitation-music-upload-error invitation-music-upload-hint"
                        : "invitation-music-upload-hint"
                    }
                    onChange={(event) =>
                      selectFile(event.currentTarget.files?.[0])
                    }
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    aria-hidden="true"
                    tabIndex={-1}
                    onClick={() => fileInput.current?.click()}
                    className="peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ring"
                  >
                    {upload ? "Ganti file" : "Pilih file"}
                  </Button>
                  <p className="max-w-full min-w-0 text-sm wrap-anywhere">
                    {upload ? (
                      <strong>{upload.file.name}</strong>
                    ) : stored?.uploadedId ? (
                      "Ada MP3 tersimpan"
                    ) : (
                      "Belum ada file dipilih"
                    )}
                  </p>
                </div>
                {fileError && (
                  <FieldError id="invitation-music-upload-error">
                    {fileError}
                  </FieldError>
                )}
                <FieldDescription id="invitation-music-upload-hint">
                  Maksimal 10 MB. MP3 lama akan diganti saat Anda memilih Simpan
                  pengaturan.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel id="invitation-music-volume-label">
                  Volume awal
                </FieldLabel>
                <div className="flex min-h-11 items-center gap-3">
                  <Slider
                    aria-labelledby="invitation-music-volume-label"
                    // Radix ignores the fieldset, so its locks are passed on.
                    disabled={busy || requiresReload || !draft.enabled}
                    aria-valuetext={`${draft.volume}%`}
                    className="min-w-0 flex-1"
                    min={0}
                    max={100}
                    value={[draft.volume]}
                    onValueChange={([volume = draft.volume]) => {
                      playback.current?.setVolume(volume);
                      setDraft({ ...draft, volume });
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="w-10 text-right text-sm tabular-nums"
                  >
                    {draft.volume}%
                  </span>
                </div>
              </Field>
              {/* Preview sits with the track and volume it plays, before Save. */}
              <Button
                variant="secondary"
                type="button"
                className="self-start"
                disabled={!previewSource}
                onClick={preview}
              >
                {playing ? "Jeda pratinjau" : "Putar pratinjau"}
              </Button>
            </FieldSet>
            {previewFailed && (
              <ActionFeedback tone="error">
                Belum dapat memutar pratinjau. Periksa file, lalu coba lagi.
              </ActionFeedback>
            )}
            <FormActions>
              <Button
                type="submit"
                disabled={
                  requiresReload ||
                  (draft.track === "uploaded" && !previewSource)
                }
              >
                {busy ? "Menyimpan…" : "Simpan pengaturan"}
              </Button>
            </FormActions>
            {draft.track === "uploaded" && !previewSource && (
              <p className="text-sm text-muted-foreground">
                Pilih file MP3 untuk memakai musik sendiri.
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
