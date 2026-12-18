"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SAVE_AGAIN } from "../src/auth/auth-state";
import { useDraftProtection } from "../src/auth/draft-protection";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  hasInvitationLink,
  MAX_MESSAGE_TEMPLATE_LENGTH,
  NO_RSVP_DEADLINE,
} from "../src/invitations/message-template";
import {
  fillTemplateSample,
  templateSample,
  useGeneralRsvpDeadline,
} from "../src/invitations/template-sample";
import {
  createMessageTemplate,
  loadMessageTemplates,
  MAX_MESSAGE_TEMPLATE_NAME_LENGTH,
  MAX_MESSAGE_TEMPLATES,
  templateSideLabels,
  updateMessageTemplate,
  type MessageTemplate,
  type TemplateConflict,
  type TemplateDraft,
} from "../src/invitations/message-templates";
import { isSide } from "../src/invitations/side";
import { ActionFeedback } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { FormSelect } from "./form-select";
import { cn } from "cn";
import { Button } from "./ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";
import { FormActions } from "./ui/form-actions";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

const sideOptions = Object.entries(templateSideLabels);

type Problem =
  | { field: "name" | "side" | "body"; text: string }
  | { field: "form"; text: string; reload?: boolean };

// Only a permanent delete answers NOT_ARCHIVED or IN_USE; a save falls back to CONFLICT.
const conflictProblem: Record<
  Exclude<
    TemplateConflict,
    "MESSAGE_TEMPLATE_NOT_ARCHIVED" | "MESSAGE_TEMPLATE_IN_USE"
  >,
  Problem
> &
  Partial<Record<TemplateConflict, Problem>> = {
  MESSAGE_TEMPLATE_NAME_TAKEN: {
    field: "name",
    text: "Nama ini sudah dipakai template lain, termasuk template yang diarsipkan. Pilih nama lain.",
  },
  MESSAGE_TEMPLATE_SIDE_IN_USE: {
    field: "side",
    text: "Pihak belum dapat diganti: template ini masih dipakai undangan atau menjadi template default pihak lain.",
  },
  MESSAGE_TEMPLATE_CHANGED: {
    field: "form",
    text: "Data ini sudah berubah. Salin perubahan Anda bila perlu, lalu muat versi terbaru.",
    reload: true,
  },
  MESSAGE_TEMPLATE_ARCHIVED: {
    field: "form",
    text: "Template ini sudah diarsipkan. Pulihkan dari daftar template sebelum mengubahnya.",
  },
  MESSAGE_TEMPLATE_LIMIT: {
    field: "form",
    text: `Sudah ada ${MAX_MESSAGE_TEMPLATES} template, termasuk yang diarsipkan. Ubah template yang ada sebagai gantinya.`,
  },
  MESSAGE_TEMPLATE_INCOMPATIBLE: {
    field: "side",
    text: "Pihak ini tidak cocok dengan undangan yang memakai template ini.",
  },
  MESSAGE_TEMPLATE_LOCK_BUSY: {
    field: "form",
    text: "Template sedang diperbarui oleh proses lain. Tunggu sebentar, lalu simpan lagi.",
  },
  CONFLICT: {
    field: "form",
    text: "Data ini sudah berubah. Salin perubahan Anda bila perlu, lalu muat versi terbaru.",
    reload: true,
  },
};

/**
 * Create or edit one named template. Page-agnostic: the caller decides what happens after a save,
 * so the settings pages and the import dialog share it.
 */
export function MessageTemplateForm({
  csrfToken,
  template,
  initial,
  onSaved,
  onCancel,
  onEditedChange,
}: {
  csrfToken: string;
  /** Edit this template; omit to create. */
  template?: Pick<MessageTemplate, "id" | "version" | "name" | "side" | "body">;
  /** Create pre-fill (duplicate, import name). */
  initial?: Partial<TemplateDraft>;
  onSaved: (template: MessageTemplate) => void;
  onCancel?: () => void;
  /** Tells the page whether unsaved changes exist, e.g. to warn before archiving. */
  onEditedChange?: (edited: boolean) => void;
}) {
  const start = template ?? initial;
  const [base, setBase] = useState(template);
  const [name, setName] = useState(start?.name ?? "");
  const [side, setSide] = useState<string>(start?.side ?? "");
  const [body, setBody] = useState(
    start?.body ?? "Kepada Yth. [Nama],\n\n[LINK UNDANGAN]",
  );
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const saving = useRef(false);

  const trimmed = name.trim();
  const tooLong = body.length > MAX_MESSAGE_TEMPLATE_LENGTH;
  const deadlineAt = useGeneralRsvpDeadline();
  const preview = fillTemplateSample(body, deadlineAt);
  // The rendered text must carry the link itself, so "[LINK UNDANGAN]x" still warns.
  const missingLink =
    body.trim() !== "" && !hasInvitationLink(preview, templateSample.link);
  const [pristine] = useState(() => ({
    name: start?.name ?? "",
    side: start?.side ?? null,
    body,
  }));
  const saved = base ?? pristine;
  const edited =
    trimmed !== saved.name.trim() ||
    (side || null) !== saved.side ||
    body !== saved.body;
  const changed = !base || edited;
  const release = useDraftProtection(edited && !discarded);
  useEffect(() => onEditedChange?.(edited), [edited, onEditedChange]);

  /** Shows the problem and moves focus to the control it names. */
  function report(next: Problem) {
    setProblem(next);
    if (next.field !== "form")
      document.getElementById(`message-template-${next.field}`)?.focus();
  }
  /** Editing a field clears its own error; form-level notices stay until the next save. */
  function clear(field: Problem["field"]) {
    if (problem?.field === field) setProblem(undefined);
  }

  async function reloadLatest() {
    if (!base) return;
    setBusy(true);
    const read = await loadMessageTemplates();
    setBusy(false);
    const latest =
      read.kind === "loaded"
        ? read.data.templates.find(({ id }) => id === base.id)
        : undefined;
    if (!latest) {
      setProblem({
        field: "form",
        text: "Versi terbaru belum dapat dimuat. Coba lagi.",
        reload: true,
      });
      return;
    }
    setBase(latest);
    setName(latest.name);
    setSide(latest.side ?? "");
    setBody(latest.body);
    setProblem(
      latest.archivedAt ? conflictProblem.MESSAGE_TEMPLATE_ARCHIVED : undefined,
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    if (!trimmed) return report({ field: "name", text: "Isi nama template." });
    if ([...trimmed].length > MAX_MESSAGE_TEMPLATE_NAME_LENGTH)
      return report({
        field: "name",
        text: `Nama template maksimal ${MAX_MESSAGE_TEMPLATE_NAME_LENGTH} karakter.`,
      });
    if (!body.trim())
      return report({ field: "body", text: "Tulis isi pesan." });
    if (tooLong)
      return report({
        field: "body",
        text: `Isi pesan maksimal ${MAX_MESSAGE_TEMPLATE_LENGTH.toLocaleString("id-ID")} karakter.`,
      });
    saving.current = true;
    setBusy(true);
    setProblem(undefined);
    const draft = { name: trimmed, side: isSide(side) ? side : null, body };
    const result = base
      ? await updateMessageTemplate(
          base.id,
          { expectedVersion: base.version, ...draft },
          csrfToken,
        )
      : await createMessageTemplate(draft, csrfToken);
    saving.current = false;
    setBusy(false);
    if (result.kind === "saved") {
      release(); // saved: the caller may navigate away at once
      setBase(result.data);
      onSaved(result.data);
      return;
    }
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    report(
      result.kind === "conflict"
        ? (conflictProblem[result.code] ?? conflictProblem.CONFLICT)
        : {
            field: "form",
            text:
              result.kind === "csrf"
                ? SAVE_AGAIN
                : result.kind === "validation"
                  ? "Periksa nama dan isi pesan, lalu simpan lagi."
                  : result.kind === "not-found"
                    ? "Template ini tidak ditemukan. Kembali ke daftar template."
                    : result.kind === "forbidden"
                      ? "Masuk lagi sebagai pemilik untuk melanjutkan."
                      : "Template mungkin sudah tersimpan. Muat ulang daftar template untuk memeriksanya sebelum mencoba lagi.",
          },
    );
  }

  const fieldProblem = (field: Problem["field"]) =>
    problem?.field === field ? problem.text : undefined;

  return (
    <form
      lang="id"
      noValidate
      onSubmit={submit}
      aria-busy={busy}
      className="grid min-w-0 grid-cols-1 gap-6 min-[1100px]:grid-cols-2 min-[1100px]:grid-rows-[auto_1fr]"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {problem?.field === "form" && (
          <ActionFeedback tone="warning">
            <p>{problem.text}</p>
            {problem.reload && base && (
              <Button
                type="button"
                variant="secondary"
                className="mt-2"
                disabled={busy}
                onClick={() => void reloadLatest()}
              >
                Muat versi terbaru
              </Button>
            )}
          </ActionFeedback>
        )}
        <Field data-invalid={Boolean(fieldProblem("name")) || undefined}>
          <FieldLabel htmlFor="message-template-name">Nama template</FieldLabel>
          <Input
            id="message-template-name"
            value={name}
            maxLength={MAX_MESSAGE_TEMPLATE_NAME_LENGTH}
            autoComplete="off"
            readOnly={busy}
            aria-invalid={Boolean(fieldProblem("name")) || undefined}
            aria-describedby="message-template-name-hint"
            onChange={(event) => {
              setName(event.target.value);
              clear("name");
            }}
          />
          {fieldProblem("name") ? (
            <FieldError id="message-template-name-hint">
              {fieldProblem("name")}
            </FieldError>
          ) : (
            <FieldDescription id="message-template-name-hint">
              Contoh: Orang Tua Mempelai Pria, Kerabat Mama. Nama tidak tampil
              di pesan.
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={Boolean(fieldProblem("side")) || undefined}>
          <FieldLabel htmlFor="message-template-side">Pihak</FieldLabel>
          <FormSelect
            id="message-template-side"
            value={side}
            disabled={busy}
            emptyLabel="Semua pihak"
            options={sideOptions}
            onValueChange={(value) => {
              setSide(value);
              clear("side");
            }}
            aria-invalid={Boolean(fieldProblem("side")) || undefined}
            aria-describedby="message-template-side-hint"
          />
          {fieldProblem("side") ? (
            <FieldError id="message-template-side-hint">
              {fieldProblem("side")}
              {base && (
                <>
                  {" "}
                  <Link
                    href={`/invitations?messageTemplate=${base.id}`}
                    prefetch={false}
                    className="underline underline-offset-4"
                  >
                    Lihat undangan
                  </Link>
                </>
              )}
            </FieldError>
          ) : (
            <FieldDescription id="message-template-side-hint">
              Template hanya dapat dipakai undangan dari pihak yang sama. Semua
              pihak cocok untuk siapa saja.
            </FieldDescription>
          )}
        </Field>
        <Field
          data-invalid={Boolean(fieldProblem("body")) || tooLong || undefined}
        >
          <FieldLabel htmlFor="message-template-body">Isi pesan</FieldLabel>
          <Textarea
            id="message-template-body"
            rows={6}
            value={body}
            readOnly={busy}
            aria-invalid={Boolean(fieldProblem("body")) || tooLong || undefined}
            aria-describedby={`message-template-body-hint message-template-body-count${fieldProblem("body") ? " message-template-body-error" : ""}`}
            onChange={(event) => {
              setBody(event.target.value);
              clear("body");
            }}
          />
          {/* The counter reads first, right under the textarea it counts. */}
          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            <p id="message-template-body-hint">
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
              id="message-template-body-count"
              className={cn(
                "order-first self-end tabular-nums",
                tooLong && "font-medium text-destructive",
              )}
            >
              {body.length.toLocaleString("id-ID")}/
              {MAX_MESSAGE_TEMPLATE_LENGTH.toLocaleString("id-ID")}
            </p>
          </div>
          {fieldProblem("body") && (
            <FieldError id="message-template-body-error">
              {fieldProblem("body")}
            </FieldError>
          )}
        </Field>
        {missingLink && (
          <ActionFeedback tone="warning">
            Isi pesan belum memuat [LINK UNDANGAN]. Tamu tidak akan menerima
            tautan undangan, jadi tidak bisa membuka undangan atau menjawab
            RSVP. Isi pesan tetap bisa disimpan.
          </ActionFeedback>
        )}
      </div>
      {/* Below 1100px the example sits between the editor and Simpan, folded so Simpan stays near. */}
      <section
        aria-labelledby="message-template-preview-heading"
        className="flex min-w-0 flex-col gap-2 min-[1100px]:col-start-2 min-[1100px]:row-span-2 min-[1100px]:row-start-1"
      >
        <h2
          id="message-template-preview-heading"
          className="text-base font-semibold max-[1099px]:sr-only"
        >
          Pratinjau
        </h2>
        <Button
          type="button"
          variant="secondary"
          className="self-start min-[1100px]:hidden"
          aria-expanded={previewOpen}
          aria-controls="message-template-preview-panel"
          onClick={() => setPreviewOpen((open) => !open)}
        >
          {previewOpen ? "Sembunyikan contoh pesan" : "Lihat contoh pesan"}
        </Button>
        <div
          id="message-template-preview-panel"
          className={cn(
            "flex flex-col gap-2",
            !previewOpen && "max-[1099px]:hidden",
          )}
        >
          <p className="text-sm text-muted-foreground">
            Contoh untuk {templateSample.name}.
          </p>
          <div
            data-testid="message-template-preview"
            className="min-h-40 rounded-lg border bg-muted/40 p-4 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere max-[1099px]:min-h-24"
          >
            {preview}
          </div>
        </div>
      </section>
      <div className="flex min-w-0 flex-col gap-4 min-[1100px]:col-start-1">
        <FormActions>
          {onCancel && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => (edited ? setConfirmingCancel(true) : onCancel())}
            >
              Batal
            </Button>
          )}
          <Button type="submit" disabled={busy || !changed}>
            {busy
              ? "Menyimpan…"
              : base
                ? "Simpan perubahan"
                : "Simpan template"}
          </Button>
        </FormActions>
        {confirmingCancel && onCancel && (
          <ConfirmationDialog
            id="discard-template-title"
            describedBy="discard-template-description"
            heading="Buang perubahan?"
            cancelLabel="Lanjut mengedit"
            confirmLabel="Buang perubahan"
            destructive
            mutedDestructive
            pending={false}
            onCancel={() => setConfirmingCancel(false)}
            onConfirm={() => {
              setDiscarded(true);
              setConfirmingCancel(false);
              onCancel();
            }}
          >
            <p>Perubahan yang belum disimpan akan hilang.</p>
          </ConfirmationDialog>
        )}
      </div>
    </form>
  );
}
