"use client";
import { useRef, useState, type FormEvent } from "react";
import type {
  AdminInvitationDetailResponse,
  UpdateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { sessionEnded } from "../src/auth/session-expiry";
import { useDraftProtection } from "../src/auth/draft-protection";
import type { FormErrors } from "../src/invitations/form-state";
import { updateInvitation } from "../src/invitations/lifecycle";
import {
  displayPhone,
  RECIPIENT_PHONE,
  RECIPIENT_PHONE_ERROR,
} from "../src/invitations/phone";
import {
  wibMinuteError,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { ActionFeedback } from "./action-feedback";
import { WibDateTimeField } from "./wib-date-time-field";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { FormActions } from "./ui/form-actions";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldSet,
} from "./ui/field";
import { FormSelect } from "./form-select";
import { sideLabels, type InvitationSide } from "../src/invitations/side";
import {
  formTemplateProblem,
  MANAGER_SIDE_LOCKED,
  type TemplateOption,
} from "../src/invitations/message-templates";
import { InvitationTemplateField } from "./invitation-template-field";

type Invitation = AdminInvitationDetailResponse["invitation"];
type EditFields = {
  displayName: string;
  greetingName: string;
  recipientPhone: string;
  allowPlusOne: boolean;
  children: string;
  notes: string;
  side: InvitationSide | "";
};

function prepare(
  fields: EditFields,
  initial: EditFields,
  expectedUpdatedAt: string,
  rsvpDeadlineAt: string | null,
): { body: UpdateAdminInvitationRequest; errors: FormErrors } {
  const errors: FormErrors = {};
  const nullable = (v: string) => v.trim() || null;
  if (!fields.displayName.trim()) errors.displayName = "Isi nama undangan.";
  const maxAdditionalChildren = Number(fields.children);
  if (
    !/^\d+$/.test(fields.children) ||
    !Number.isSafeInteger(maxAdditionalChildren)
  )
    errors.children = "Masukkan bilangan bulat nol atau lebih.";
  return {
    errors,
    body: {
      expectedUpdatedAt,
      displayName: fields.displayName.trim(),
      greetingName: nullable(fields.greetingName),
      allowPlusOne: fields.allowPlusOne,
      maxAdditionalChildren,
      rsvpDeadlineAt,
      notes: nullable(fields.notes),
      side: fields.side || null,
      // Sent only when edited, so an untouched form never re-validates a stored number.
      ...(fields.recipientPhone !== initial.recipientPhone && {
        recipientPhone: nullable(fields.recipientPhone),
      }),
    },
  };
}

export function EditInvitationForm({
  csrfToken,
  invitation,
  templates,
}: {
  csrfToken: string;
  invitation: Invitation;
  /** OWNER only; managers never see the template choice. */
  templates?: TemplateOption[];
}) {
  const savedTemplate = invitation.messageTemplate ?? null;
  const [template, setTemplate] = useState(savedTemplate?.id ?? "");
  const expectedUpdatedAt = useRef(invitation.updatedAt);
  const token = useRef(csrfToken);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const [initialFields] = useState<EditFields>(() => ({
    displayName: invitation.displayName,
    greetingName: invitation.greetingName ?? "",
    recipientPhone: displayPhone(invitation.recipientPhone),
    allowPlusOne: invitation.allowPlusOne,
    children: String(invitation.maxAdditionalChildren),
    notes: invitation.notes ?? "",
    side: invitation.side ?? "",
  }));
  const [fields, setFields] = useState(initialFields);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState(false);
  const [deadlineEdit, setDeadlineEdit] = useState<WibMinuteEdit>();
  const release = useDraftProtection(
    deadlineEdit !== undefined ||
      template !== (savedTemplate?.id ?? "") ||
      JSON.stringify(fields) !== JSON.stringify(initialFields),
  );

  function field<K extends keyof EditFields>(key: K, value: EditFields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
  }
  function feedback(text: string) {
    setMessage(text);
    requestAnimationFrame(() => notice.current?.focus());
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const prepared = prepare(
      fields,
      initialFields,
      expectedUpdatedAt.current,
      wibMinuteTimestamp(invitation.rsvpDeadlineAt, deadlineEdit, null),
    );
    if (deadlineEdit?.kind === "invalid")
      prepared.errors.deadline = wibMinuteError;
    if (templates) {
      const problem = formTemplateProblem(
        templates,
        fields.side || null,
        template,
        savedTemplate,
      );
      if (problem) prepared.errors.messageTemplateId = problem;
      // Sent only when changed, so an untouched form never re-asserts the assignment.
      if (template !== (savedTemplate?.id ?? ""))
        prepared.body.messageTemplateId = template || null;
    }
    setErrors(prepared.errors);
    setConflict(false);
    if (Object.keys(prepared.errors).length) {
      feedback("Periksa kolom yang ditandai.");
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
          ?.focus(),
      );
      return;
    }
    busy.current = true;
    setPending(true);
    const result = await updateInvitation(
      invitation.id,
      prepared.body,
      token.current,
    );
    // Success keeps the form locked until the detail page replaces it.
    if (result.kind === "updated") {
      release();
      window.location.replace(`/invitations/${invitation.id}?updated=1`);
      return;
    }
    setPending(false);
    busy.current = false;
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "csrf") {
      token.current = result.csrfToken;
      feedback(result.message);
      return;
    }
    if (result.kind === "conflict") {
      setConflict(true);
      feedback(
        "Undangan ini telah diubah oleh pengguna lain. Isian Anda masih tersedia. Muat ulang data terbaru jika siap mengganti isian ini.",
      );
      return;
    }
    if (result.kind === "validation" && result.field === RECIPIENT_PHONE) {
      setErrors({ recipientPhone: RECIPIENT_PHONE_ERROR });
      feedback("Periksa kolom yang ditandai.");
      return;
    }
    feedback(
      result.kind === "validation"
        ? "Perubahan ditolak. Periksa isian lalu kirim kembali."
        : result.kind === "not-found"
          ? "Undangan tidak ditemukan."
          : result.kind === "rejected"
            ? !templates && result.code === "MESSAGE_TEMPLATE_INCOMPATIBLE"
              ? MANAGER_SIDE_LOCKED
              : result.message
            : "Hasil perubahan belum dapat dipastikan. Muat ulang detail sebelum mencoba lagi.",
    );
  }
  const errorProps = (id: string) => ({
    "aria-invalid": Boolean(errors[id]),
    "aria-describedby": errors[id] ? `${id}-error` : undefined,
  });
  const error = (id: string) =>
    errors[id] ? (
      <FieldError id={`${id}-error`} role={undefined}>
        {errors[id]}
      </FieldError>
    ) : null;
  return (
    <form
      aria-label="Ubah undangan"
      className="grid min-w-0 gap-5 sm:gap-6"
      noValidate
      onSubmit={submit}
      ref={form}
    >
      <div ref={notice} tabIndex={-1} className="scroll-mt-4 empty:hidden">
        {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
        {conflict && (
          <Button asChild variant="secondary">
            <a href={`/invitations/${invitation.id}/edit`}>
              Muat ulang data terbaru
            </a>
          </Button>
        )}
      </div>
      <Card
        aria-labelledby="edit-invitation-title"
        className="flex flex-col gap-4"
      >
        <CardHeader>
          <CardTitle asChild className="text-base">
            <h2 id="edit-invitation-title">Data undangan yang dapat diubah</h2>
          </CardTitle>
          <CardDescription>
            Jika undangan diperbarui oleh pengguna lain, Anda akan diminta
            memeriksa perubahan sebelum menyimpan.
          </CardDescription>
        </CardHeader>
        <FieldSet disabled={pending} aria-labelledby="edit-invitation-title">
          <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 md:grid-cols-2">
            <Field data-invalid={Boolean(errors.displayName) || undefined}>
              <FieldLabel htmlFor="displayName">Nama undangan</FieldLabel>
              <Input
                id="displayName"
                required
                value={fields.displayName}
                onChange={(event) => field("displayName", event.target.value)}
                {...errorProps("displayName")}
              />
              {error("displayName")}
            </Field>
            <Field>
              <FieldLabel htmlFor="greetingName">Sapaan</FieldLabel>
              <Input
                id="greetingName"
                value={fields.greetingName}
                onChange={(event) => field("greetingName", event.target.value)}
              />
            </Field>
            <Field data-invalid={Boolean(errors.recipientPhone) || undefined}>
              <FieldLabel htmlFor="recipientPhone">Nomor WhatsApp</FieldLabel>
              <Input
                id="recipientPhone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={fields.recipientPhone}
                onChange={(event) =>
                  field("recipientPhone", event.target.value)
                }
                {...errorProps("recipientPhone")}
                aria-describedby={`recipientPhone-help${errors.recipientPhone ? " recipientPhone-error" : ""}`}
              />
              <FieldDescription id="recipientPhone-help">
                Opsional. Misalnya 0812… atau +65…. Kosongkan untuk menghapus.
              </FieldDescription>
              {error("recipientPhone")}
            </Field>
            <Field>
              <FieldLabel htmlFor="side">Pihak</FieldLabel>
              <FormSelect
                id="side"
                options={Object.entries(sideLabels)}
                emptyLabel="Belum ditentukan"
                value={fields.side}
                onValueChange={(side) =>
                  field("side", side as EditFields["side"])
                }
              />
            </Field>
            {templates && (
              <InvitationTemplateField
                templates={templates}
                side={fields.side || null}
                current={savedTemplate}
                value={template}
                onChange={setTemplate}
              />
            )}
            <Field data-invalid={Boolean(errors.children) || undefined}>
              <FieldLabel htmlFor="additionalChildren">
                Jumlah maksimal anak tambahan
              </FieldLabel>
              {/* Not id="children": a form control with that id shadows form.children, which Radix Select walks. */}
              <Input
                id="additionalChildren"
                min={0}
                required
                step={1}
                type="number"
                value={fields.children}
                onChange={(event) => field("children", event.target.value)}
                {...errorProps("children")}
              />
              {error("children")}
            </Field>
            <WibDateTimeField
              id="deadline"
              label="Batas waktu RSVP"
              clearLabel="Kosongkan batas waktu RSVP"
              original={invitation.rsvpDeadlineAt}
              edit={deadlineEdit}
              onEdit={setDeadlineEdit}
              error={errors.deadline}
              help="Waktu dalam WIB. Kosongkan untuk mengikuti batas waktu umum."
            />
          </div>
          <Field orientation="horizontal">
            <Checkbox
              checked={fields.allowPlusOne}
              id="allowPlusOne"
              onCheckedChange={(value) => field("allowPlusOne", value === true)}
            />
            <FieldLabel htmlFor="allowPlusOne">
              Izinkan satu pendamping
            </FieldLabel>
          </Field>
          <Field>
            <FieldLabel htmlFor="notes">Catatan internal</FieldLabel>
            <Textarea
              aria-describedby="notes-help"
              id="notes"
              rows={4}
              value={fields.notes}
              onChange={(event) => field("notes", event.target.value)}
            />
            <FieldDescription id="notes-help">
              Tidak ditampilkan kepada tamu.
            </FieldDescription>
          </Field>
        </FieldSet>
        <p role="status" aria-live="polite" className="sr-only">
          {pending ? "Menyimpan undangan…" : ""}
        </p>
        <FormActions>
          <Button asChild variant="secondary">
            <a href={`/invitations/${invitation.id}`}>Batal</a>
          </Button>
          <Button disabled={pending} type="submit">
            {pending ? "Menyimpan…" : "Simpan perubahan"}
          </Button>
        </FormActions>
      </Card>
    </form>
  );
}
