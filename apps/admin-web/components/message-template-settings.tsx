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
  hasInvitationLink,
  isMessageTemplate,
  MAX_MESSAGE_TEMPLATE_LENGTH,
  NO_RSVP_DEADLINE,
} from "../src/invitations/message-template";
import {
  fillTemplateSample,
  templateSample,
  useGeneralRsvpDeadline,
} from "../src/invitations/template-sample";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { FormActions } from "./ui/form-actions";
import { Label } from "./ui/label";
import { LoadError } from "./page-error";
import { CardsSkeleton } from "./skeletons";
import { cn } from "cn";
import { Textarea } from "./ui/textarea";

const endpoint = "/api/admin/message-template";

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
      // A failed read leaves `stored` null, which renders the read error.
      .catch(() => {})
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
          `Template tidak boleh kosong dan maksimal ${MAX_MESSAGE_TEMPLATE_LENGTH} karakter.`,
        );
        return;
      }
      const body: unknown = response.ok ? await response.json() : null;
      if (!isMessageTemplate(body)) throw new Error("Save unconfirmed");
      setStored(body.template);
      setDraft(body.template);
      toast.success("Pesan umum disimpan.");
    } catch {
      setError(
        "Pesan umum mungkin sudah tersimpan. Muat ulang untuk memeriksanya sebelum mencoba lagi.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const tooLong = draft.length > MAX_MESSAGE_TEMPLATE_LENGTH;
  const deadlineAt = useGeneralRsvpDeadline();
  const preview = fillTemplateSample(draft, deadlineAt);
  const missingLink = !hasInvitationLink(preview, templateSample.link);
  const changed = stored !== null && draft !== stored;

  return (
    <div lang="id" className="flex min-w-0 flex-col gap-4">
      {error && <ActionFeedback tone="error">{error}</ActionFeedback>}
      {stored === null ? (
        busy ? (
          <CardsSkeleton label="Memuat template pesan…" cards={[100]} />
        ) : (
          <LoadError
            subject="template pesan"
            retry={() => {
              setBusy(true);
              read();
            }}
          />
        )
      ) : (
        <form
          onSubmit={save}
          aria-busy={busy}
          className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start"
        >
          <Card
            aria-labelledby="message-template-heading"
            className="flex min-w-0 flex-col gap-3"
          >
            <CardHeader>
              <CardTitle asChild>
                <h2 id="message-template-heading" className="text-base">
                  Pesan umum
                </h2>
              </CardTitle>
              <CardDescription>
                Dipakai untuk undangan yang belum punya template: Salin pesan,
                Kirim WhatsApp, dan daftar undangan yang diunduh.
              </CardDescription>
            </CardHeader>
            <Label htmlFor="message-template" className="sr-only">
              Pesan umum
            </Label>
            <Textarea
              id="message-template"
              rows={6}
              // Grows with the text where field-sizing is supported; elsewhere 6 rows that scroll.
              className="min-h-36 field-sizing-content"
              value={draft}
              readOnly={busy}
              aria-invalid={tooLong || undefined}
              aria-describedby="message-template-placeholders message-template-count"
              onChange={(event) => setDraft(event.target.value)}
            />
            {/* The counter reads first, right under the textarea it counts. */}
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">
              <p id="message-template-placeholders">
                Tulis
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  [Nama]
                </code>{" "}
                untuk nama tamu,{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  [LINK UNDANGAN]
                </code>{" "}
                untuk tautan undangan, dan{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">
                  [BATAS RSVP]
                </code>{" "}
                untuk batas waktu RSVP. Semuanya terisi otomatis. [BATAS RSVP]
                memakai batas RSVP umum dari Aturan RSVP, kecuali undangan punya
                batas sendiri. Tanpa batas, [BATAS RSVP] menjadi “
                {NO_RSVP_DEADLINE}”.
              </p>
              <p
                id="message-template-count"
                className={cn(
                  "order-first self-end tabular-nums",
                  tooLong && "font-medium text-destructive",
                )}
              >
                {draft.length.toLocaleString("id-ID")}/
                {MAX_MESSAGE_TEMPLATE_LENGTH.toLocaleString("id-ID")}
              </p>
            </div>
            {missingLink && draft.trim() !== "" && (
              <ActionFeedback tone="warning">
                Template belum memuat [LINK UNDANGAN]. Tamu tidak akan menerima
                tautan undangan, jadi tidak bisa membuka undangan atau menjawab
                RSVP. Template tetap bisa disimpan.
              </ActionFeedback>
            )}
          </Card>
          {/* Phones read the example before Simpan; from lg it stays in view beside a long message. */}
          <Card
            aria-labelledby="message-preview-heading"
            className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-16 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          >
            <CardHeader>
              <CardTitle asChild>
                <h2 id="message-preview-heading" className="text-base">
                  Pratinjau
                </h2>
              </CardTitle>
              <CardDescription>
                Contoh untuk {templateSample.name}.
              </CardDescription>
            </CardHeader>
            <div className="min-h-40 rounded-lg border bg-muted/40 p-4 text-sm leading-relaxed whitespace-pre-wrap">
              {preview}
            </div>
          </Card>
          <FormActions className="lg:col-start-1">
            {changed && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setDraft(stored)}
              >
                Batal
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy || !changed || tooLong || !draft.trim()}
            >
              {busy ? "Menyimpan…" : "Simpan pesan umum"}
            </Button>
          </FormActions>
        </form>
      )}
    </div>
  );
}
