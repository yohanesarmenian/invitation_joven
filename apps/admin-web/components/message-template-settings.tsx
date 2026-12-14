"use client";

import { latestCsrf } from "../src/auth/csrf";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
import {
  fillMessageTemplate,
  isMessageTemplate,
  MAX_MESSAGE_TEMPLATE_LENGTH,
} from "../src/invitations/message-template";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

const endpoint = "/api/admin/message-template";
const sample = {
  name: "Bapak Budi & Ibu Sari",
  link: "https://undangan.contoh/i/budi-sari",
};

async function fetchTemplate(signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const body: unknown = response.ok ? await response.json() : null;
  if (!isMessageTemplate(body)) throw new Error("Template unavailable");
  return body.template;
}

export function MessageTemplateSettings({ csrfToken }: { csrfToken: string }) {
  const [stored, setStored] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const saving = useRef(false);
  useDraftProtection(stored !== null && draft !== stored);

  function read(signal?: AbortSignal) {
    void fetchTemplate(signal)
      .then((template) => {
        if (signal?.aborted) return;
        setStored(template);
        setDraft(template);
        setError(null);
      })
      .catch(() => {
        if (!signal?.aborted)
          setError("Belum dapat memuat templat pesan. Coba lagi.");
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

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || stored === null) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": latestCsrf(csrfToken),
        },
        body: JSON.stringify({ template: draft }),
        cache: "no-store",
        redirect: "error",
      });
      const denied = await authFailure(response);
      if (denied) {
        // Nothing was saved; the draft stays on the page.
        if (denied === "session-ended") sessionEnded();
        if (denied === "csrf") recoverCsrf();
        setError(
          denied === "session-ended"
            ? SAVE_AFTER_SIGN_IN
            : denied === "csrf"
              ? SAVE_AGAIN
              : FORBIDDEN,
        );
        return;
      }
      if (response.status === 400) {
        setError(
          `Templat tidak boleh kosong dan maksimal ${MAX_MESSAGE_TEMPLATE_LENGTH} karakter.`,
        );
        return;
      }
      const body: unknown = response.ok ? await response.json() : null;
      if (!isMessageTemplate(body)) throw new Error("Save unconfirmed");
      setStored(body.template);
      setDraft(body.template);
      toast.success("Templat pesan disimpan.");
    } catch {
      setError(
        "Penyimpanan belum dapat dipastikan. Muat ulang untuk melihat templat terakhir.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const tooLong = draft.length > MAX_MESSAGE_TEMPLATE_LENGTH;
  const missingLink = !/\[link undangan\]/i.test(draft);
  const changed = stored !== null && draft !== stored;

  return (
    <div lang="id" className="flex min-w-0 flex-col gap-4">
      {error && <ActionFeedback tone="error">{error}</ActionFeedback>}
      {stored === null ? (
        busy ? (
          <p role="status">Memuat templat pesan…</p>
        ) : (
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              setBusy(true);
              read();
            }}
          >
            Muat ulang templat
          </Button>
        )
      ) : (
        <form
          onSubmit={save}
          aria-busy={busy}
          className="grid min-w-0 grid-cols-1 gap-4 min-[1100px]:grid-cols-2"
        >
          <Card
            aria-labelledby="message-template-heading"
            className="flex min-w-0 flex-col gap-3"
          >
            <div className="flex flex-col gap-1">
              <h2
                id="message-template-heading"
                className="text-base font-semibold"
              >
                Templat
              </h2>
              <p className="text-sm text-muted-foreground">
                Dipakai untuk Salin pesan, Kirim WhatsApp, dan daftar undangan
                yang diunduh.
              </p>
            </div>
            <Label htmlFor="message-template" className="sr-only">
              Templat pesan
            </Label>
            <Textarea
              id="message-template"
              rows={18}
              value={draft}
              readOnly={busy}
              aria-invalid={tooLong || undefined}
              aria-describedby="message-template-placeholders message-template-count"
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <p id="message-template-placeholders">
                Penanda yang diisi otomatis:{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  [Nama]
                </code>{" "}
                untuk nama tamu dan{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  [LINK UNDANGAN]
                </code>{" "}
                untuk tautan undangan masing-masing.
              </p>
              <p
                id="message-template-count"
                className={tooLong ? "font-medium text-destructive" : undefined}
              >
                {draft.length.toLocaleString("id-ID")}/
                {MAX_MESSAGE_TEMPLATE_LENGTH.toLocaleString("id-ID")}
              </p>
            </div>
            {missingLink && draft.trim() !== "" && (
              <ActionFeedback tone="warning">
                Templat belum memuat [LINK UNDANGAN], jadi tamu tidak menerima
                tautan undangan.
              </ActionFeedback>
            )}
            <div className="flex flex-wrap items-center gap-2 max-[600px]:flex-col max-[600px]:items-stretch">
              <Button
                type="submit"
                disabled={busy || !changed || tooLong || !draft.trim()}
              >
                {busy ? "Menyimpan…" : "Simpan templat"}
              </Button>
              {changed && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setDraft(stored)}
                >
                  Batalkan perubahan
                </Button>
              )}
            </div>
          </Card>
          <Card
            aria-labelledby="message-preview-heading"
            className="flex min-w-0 flex-col gap-3"
          >
            <div className="flex flex-col gap-1">
              <h2
                id="message-preview-heading"
                className="text-base font-semibold"
              >
                Pratinjau
              </h2>
              <p className="text-sm text-muted-foreground">
                Contoh untuk {sample.name}.
              </p>
            </div>
            <div className="min-h-40 rounded-lg border bg-muted/40 p-4 text-sm leading-relaxed whitespace-pre-wrap">
              {fillMessageTemplate(draft, sample)}
            </div>
          </Card>
        </form>
      )}
    </div>
  );
}
