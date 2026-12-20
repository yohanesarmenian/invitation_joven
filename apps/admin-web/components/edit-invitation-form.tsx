"use client";

import Link from "next/link";
import { withListReturn } from "../lib/list-return";
import {
  inviterLabel,
  inviterOptions,
  type Inviter,
} from "../src/invitations/inviter";
import { useRef, useState, type FormEvent } from "react";
import type {
  AdminInvitationDetailResponse,
  UpdateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { sessionEnded } from "../src/auth/session-expiry";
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
import { useEditorNavigation } from "../src/forms/use-editor-navigation";
import { ActionFeedback } from "./action-feedback";
import { WibDateTimeField } from "./wib-date-time-field";
import { Button } from "./ui/button";
import { Card, CardHeader, CardTitle } from "./ui/card";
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
import {
  sideLabel,
  sideLabels,
  type InvitationSide,
} from "../src/invitations/side";
import {
  formTemplateRequest,
  MANAGER_SIDE_LOCKED,
  type TemplateOptionsRead,
} from "../src/invitations/message-templates";
import { InvitationTemplateField } from "./invitation-template-field";
import {
  TemplateOptionsUnavailable,
  useTemplateOptions,
} from "./template-options-unavailable";
import {
  focusFirstInvalid,
  InvitationFormSection,
} from "./invitation-form-section";
import {
  deadlineHelp,
  deadlineSummary,
  type GeneralDeadline,
} from "../src/invitations/deadline-help";

type Invitation = AdminInvitationDetailResponse["invitation"];
type EditFields = {
  displayName: string;
  greetingName: string;
  recipientPhone: string;
  allowPlusOne: boolean;
  children: string;
  notes: string;
  inviter: Inviter | "";
  side: InvitationSide | "";
};

const CHECK_FIELDS = "Periksa kolom yang ditandai.";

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
      ...(fields.inviter !== initial.inviter && {
        inviter: fields.inviter || null,
      }),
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
  back,
  templates: read,
  generalDeadline,
}: {
  csrfToken: string;
  invitation: Invitation;
  /** The list the detail was opened from; cancel and save return to that detail with it. */
  back?: string;
  /** OWNER only; managers never see the template choice. */
  templates?: TemplateOptionsRead;
  /** OWNER only, like the policy endpoint; a display hint, never a submit gate. */
  generalDeadline?: GeneralDeadline;
}) {
  const { templates, retry } = useTemplateOptions(read, "messageTemplateId");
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
    inviter: invitation.inviter ?? "",
    side: invitation.side ?? "",
  }));
  const [fields, setFields] = useState(initialFields);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [conflict, setConflict] = useState(false);
  const [deadlineEdit, setDeadlineEdit] = useState<WibMinuteEdit>();
  const dirty =
    deadlineEdit !== undefined ||
    template !== (savedTemplate?.id ?? "") ||
    JSON.stringify(fields) !== JSON.stringify(initialFields);
  // Pending is the save request in flight: leaving is held with a notice, as in the event editors.
  const release = useEditorNavigation(
    () => ({ pending, blocked: false, dirty }),
    () => feedback("Tunggu sampai perubahan selesai disimpan."),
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
    const choice = formTemplateRequest(
      templates,
      fields.side || null,
      template,
      savedTemplate,
    );
    if (choice.problem) prepared.errors.messageTemplateId = choice.problem;
    if (choice.messageTemplateId !== undefined)
      prepared.body.messageTemplateId = choice.messageTemplateId;
    setErrors(prepared.errors);
    setConflict(false);
    if (Object.keys(prepared.errors).length) {
      setMessage(CHECK_FIELDS);
      focusFirstInvalid(form.current);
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
      window.location.replace(
        withListReturn(`/invitations/${invitation.id}?updated=1`, back),
      );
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
      feedback(CHECK_FIELDS);
      return;
    }
    feedback(
      result.kind === "validation"
        ? "Perubahan ditolak. Periksa isian lalu kirim kembali."
        : result.kind === "not-found"
          ? "Undangan tidak ditemukan."
          : result.kind === "rejected"
            ? !read && result.code === "MESSAGE_TEMPLATE_INCOMPATIBLE"
              ? MANAGER_SIDE_LOCKED
              : result.message
            : "Perubahan mungkin sudah tersimpan. Muat ulang detail untuk memeriksanya sebelum mencoba lagi.",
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
  // Closed groups keep the current values readable without opening them.
  const deadlineAt = wibMinuteTimestamp(
    invitation.rsvpDeadlineAt,
    deadlineEdit,
    null,
  );
  const templateValue =
    templates === undefined
      ? null
      : template
        ? (templates?.find(({ id }) => id === template)?.name ??
          savedTemplate?.name)
        : "Pesan umum";
  return (
    <form
      aria-label="Ubah undangan"
      className="grid min-w-0 gap-5 sm:gap-6"
      noValidate
      onSubmit={submit}
      ref={form}
    >
      <div ref={notice} tabIndex={-1} className="scroll-mt-4 empty:hidden">
        {message &&
          (message !== CHECK_FIELDS || Object.keys(errors).length > 0) && (
            <ActionFeedback tone="error">{message}</ActionFeedback>
          )}
        {conflict && (
          <Button asChild variant="secondary">
            {/* A full reload replaces the stale form; the browser's leave prompt still guards the draft. */}
            <a
              href={withListReturn(`/invitations/${invitation.id}/edit`, back)}
              target="_self"
            >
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
            <h2 id="edit-invitation-title">Data undangan</h2>
          </CardTitle>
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
          </div>
          <div className="divide-y border-y">
            <InvitationFormSection
              id="companions"
              label="Pendamping dan anak"
              value={[
                fields.allowPlusOne ? "1 pendamping" : "Tanpa pendamping",
                `perkiraan ${fields.children.trim() || "0"} anak`,
              ].join(" · ")}
            >
              <Field orientation="horizontal">
                <Checkbox
                  checked={fields.allowPlusOne}
                  id="allowPlusOne"
                  onCheckedChange={(value) =>
                    field("allowPlusOne", value === true)
                  }
                />
                <FieldLabel htmlFor="allowPlusOne">
                  Izinkan satu pendamping
                </FieldLabel>
              </Field>
              <Field data-invalid={Boolean(errors.children) || undefined}>
                <FieldLabel htmlFor="additionalChildren">
                  Perkiraan jumlah anak
                </FieldLabel>
                {/* Not id="children": a form control with that id shadows form.children, which Radix Select walks. */}
                <Input
                  id="additionalChildren"
                  min={0}
                  required
                  step={1}
                  type="number"
                  className="max-w-32"
                  value={fields.children}
                  onChange={(event) => field("children", event.target.value)}
                  {...errorProps("children")}
                />
                {error("children")}
                <FieldDescription>
                  Angka ini akan terisi otomatis di RSVP dan bisa diubah oleh
                  tamu.
                </FieldDescription>
              </Field>
            </InvitationFormSection>
            {/* Open from the start when the template list failed, so its notice is visible. */}
            <InvitationFormSection
              id="names"
              label="Nama di undangan dan pesan"
              defaultOpen={templates === null}
              value={[
                fields.greetingName.trim() &&
                  `Sapaan “${fields.greetingName.trim()}”`,
                fields.side ? sideLabel(fields.side) : "Pihak belum ditentukan",
                fields.inviter && `Pengundang ${inviterLabel(fields.inviter)}`,
                templateValue,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Field>
                <FieldLabel htmlFor="greetingName">Sapaan</FieldLabel>
                <Input
                  id="greetingName"
                  value={fields.greetingName}
                  onChange={(event) =>
                    field("greetingName", event.target.value)
                  }
                />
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
              <Field>
                <FieldLabel htmlFor="inviter">Pengundang</FieldLabel>
                <FormSelect
                  id="inviter"
                  options={inviterOptions}
                  emptyLabel="Belum ditentukan"
                  value={fields.inviter}
                  onValueChange={(value) =>
                    field("inviter", value as EditFields["inviter"])
                  }
                />
              </Field>
              {templates === null && (
                <TemplateOptionsUnavailable onRetry={retry}>
                  {`Template tersimpan (${savedTemplate?.name ?? "pesan umum"}) tidak berubah saat Anda menyimpan.`}
                </TemplateOptionsUnavailable>
              )}
              {templates && (
                <InvitationTemplateField
                  templates={templates}
                  side={fields.side || null}
                  current={savedTemplate}
                  value={template}
                  onChange={setTemplate}
                />
              )}
            </InvitationFormSection>
            <InvitationFormSection
              id="deadline-notes"
              label="Batas RSVP dan catatan"
              value={[
                deadlineSummary(
                  deadlineAt,
                  deadlineEdit?.kind === "invalid",
                  generalDeadline,
                ),
                fields.notes.trim() && "Ada catatan",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <WibDateTimeField
                id="deadline"
                label="Batas waktu RSVP"
                clearLabel="Kosongkan batas waktu RSVP"
                original={invitation.rsvpDeadlineAt}
                edit={deadlineEdit}
                onEdit={(edit) => {
                  setDeadlineEdit(edit);
                  // A valid or cleared time drops the stale save error, and with it the banner.
                  if (edit.kind !== "invalid")
                    setErrors(({ deadline, ...rest }) => (void deadline, rest));
                }}
                error={errors.deadline}
                help={
                  "Waktu dalam WIB. " +
                  deadlineHelp(
                    deadlineEdit
                      ? deadlineEdit.kind !== "clear"
                      : invitation.rsvpDeadlineAt !== null,
                    generalDeadline,
                  )
                }
              />
              {generalDeadline && (
                // Owner-only: generalDeadline is undefined for roles that cannot read the policy.
                <Link
                  href="/settings/rsvp"
                  prefetch={false}
                  className="self-start text-sm font-medium underline underline-offset-4"
                >
                  Ubah batas umum
                </Link>
              )}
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
            </InvitationFormSection>
          </div>
        </FieldSet>
        <p role="status" aria-live="polite" className="sr-only">
          {pending ? "Menyimpan undangan…" : ""}
        </p>
        <FormActions>
          <Button asChild variant="secondary">
            <a href={withListReturn(`/invitations/${invitation.id}`, back)}>
              Batal
            </a>
          </Button>
          <Button disabled={pending} type="submit">
            {pending ? "Menyimpan…" : "Simpan perubahan"}
          </Button>
        </FormActions>
      </Card>
    </form>
  );
}
