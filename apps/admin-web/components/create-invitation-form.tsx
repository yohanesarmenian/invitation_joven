"use client";
import { inviterLabel, inviterOptions } from "../src/invitations/inviter";
import { ActionFeedback } from "./action-feedback";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminEventsResponse } from "@wedding-invitation/api-client/src/index";
import {
  createInvitation,
  UNCERTAIN_CREATE,
} from "../src/invitations/create-invitation";
import {
  prepareInvitation,
  deadlineToIso,
  categoryOptions,
  type CreateFields,
  type FormErrors,
} from "../src/invitations/form-state";
import {
  CREATE_PENDING_KEY,
  activeWeddingSessions,
  initialCreateFields,
  weddingEventIssue,
  withGuestDisplayName,
} from "../src/invitations/create-workflow";
import { formatWib } from "../src/forms/wib-date-time";
import { useEditorNavigation } from "../src/forms/use-editor-navigation";
import { WibDateTimeField } from "./wib-date-time-field";
import { sessionEnded } from "../src/auth/session-expiry";
import { InvitationShareLink } from "./invitation-share-link";
import { MAX_ELIGIBLE_SESSIONS } from "../src/invitations/session-selection";
import {
  RECIPIENT_PHONE,
  RECIPIENT_PHONE_ERROR,
} from "../src/invitations/phone";
import {
  WeddingSessionDetails,
  WeddingSessionOption,
} from "./wedding-session-option";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { FormSelect } from "./form-select";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import { ChevronDownIcon } from "lucide-react";
import { sideLabel, sideLabels } from "../src/invitations/side";
import {
  GENERAL_TEMPLATE_LABEL,
  formTemplateRequest,
  type TemplateOptionsRead,
} from "../src/invitations/message-templates";
import { InvitationTemplateField } from "./invitation-template-field";
import {
  TemplateOptionsUnavailable,
  useTemplateOptions,
} from "./template-options-unavailable";
import { Card } from "./ui/card";
import { FormActions } from "./ui/form-actions";
import { PageError } from "./page-error";

const STORAGE_UNAVAILABLE =
  "Tidak dapat membuat undangan karena penyimpanan browser dimatikan. Aktifkan penyimpanan browser, lalu muat ulang halaman.";

const placeholder = (text: string) => (
  <span
    data-testid="create-summary-empty"
    className="text-muted-foreground italic"
  >
    {text}
  </span>
);
const disclosure = (label: string) => (
  <CollapsibleTrigger asChild>
    <Button
      type="button"
      variant="ghost"
      className="h-auto min-h-11 justify-start px-0 text-left whitespace-normal [&[data-state=open]>svg]:rotate-180"
    >
      {label}
      <ChevronDownIcon data-icon="inline-end" />
    </Button>
  </CollapsibleTrigger>
);
const step = (number: number, label: string) => (
  <p
    data-testid="create-step"
    className="text-sm font-medium text-muted-foreground"
  >{`${number}. ${label}`}</p>
);

export function CreateInvitationForm({
  events,
  csrfToken,
  templates: read,
}: {
  events: AdminEventsResponse["events"];
  csrfToken: string;
  /** OWNER only; managers never see the template choice. */
  templates?: TemplateOptionsRead;
}) {
  const { templates, retry } = useTemplateOptions(read, "messageTemplateId");
  const [template, setTemplate] = useState("");
  const [initialFields] = useState(() => initialCreateFields(events));
  const [fields, setFields] = useState<CreateFields>(initialFields);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState("");
  const [recovery, setRecovery] = useState<"list" | "reload" | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [created, setCreated] = useState<{
    invitationId: string;
    publicUrl: string;
  } | null>(null);
  const [keys, setKeys] = useState([0]);
  const nextKey = useRef(1);
  const busy = useRef(false);
  const token = useRef(csrfToken);
  // Pending is the create request in flight: leaving is held with a notice, as in the event editors.
  useEditorNavigation(
    () => ({
      pending,
      blocked: false,
      dirty:
        !locked &&
        (template !== "" ||
          JSON.stringify(fields) !== JSON.stringify(initialFields)),
    }),
    () => feedback("Tunggu sampai undangan selesai dibuat."),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const prerequisite = weddingEventIssue(events);
  const sessions = activeWeddingSessions(events);
  const event = sessions.length === 1 ? sessions[0] : undefined;
  // The session picker becomes step one only when there is a choice to make.
  const first = event ? 1 : 2;
  const selectedSessions = sessions.filter(({ id }) =>
    fields.eventIds.includes(id),
  );
  const deadlineIso = fields.deadline ? deadlineToIso(fields.deadline) : null;

  // A non-secret marker survives reload/navigation while a non-idempotent
  // request may have committed. It contains no guest data, token, or URL.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        if (sessionStorage.getItem(CREATE_PENDING_KEY)) {
          setLocked(true);
          setRecovery("list");
          setMessage(UNCERTAIN_CREATE);
        }
      } catch {
        setLocked(true);
        setMessage(STORAGE_UNAVAILABLE);
      }
      setChecking(false);
    });
    return () => {
      active = false;
    };
  }, []);

  function field<K extends keyof CreateFields>(key: K, value: CreateFields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    setErrors({});
    if (!recovery) setMessage("");
  }
  function feedback(text: string) {
    setMessage(text);
    requestAnimationFrame(() => {
      notice.current?.focus();
      notice.current?.scrollIntoView({ block: "nearest" });
    });
  }
  function clearPendingMarker() {
    try {
      sessionStorage.removeItem(CREATE_PENDING_KEY);
    } catch {
      /* memory guard remains */
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current || locked || checking || prerequisite) return;
    try {
      if (sessionStorage.getItem(CREATE_PENDING_KEY)) {
        setLocked(true);
        setRecovery("list");
        feedback(UNCERTAIN_CREATE);
        return;
      }
    } catch {
      setLocked(true);
      feedback(STORAGE_UNAVAILABLE);
      return;
    }
    const prepared = prepareInvitation(withGuestDisplayName(fields), events);
    // The primary guest field explains the derived backend display name.
    if (prepared.errors.displayName && !fields.displayName.trim())
      delete prepared.errors.displayName;
    const choice = formTemplateRequest(
      templates,
      fields.side ?? null,
      template,
      null,
    );
    if (choice.problem) prepared.errors.messageTemplateId = choice.problem;
    if (choice.messageTemplateId)
      prepared.body.messageTemplateId = choice.messageTemplateId;
    setErrors(prepared.errors);
    if (Object.keys(prepared.errors).length) {
      setMessage("Periksa data tamu yang ditandai.");
      requestAnimationFrame(() => {
        const invalid = formRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]:not(:disabled)',
        );
        // Collapsed content stays mounted but hidden; open it before focusing.
        const trigger = invalid
          ?.closest('[data-slot="collapsible"]')
          ?.querySelector<HTMLElement>(
            ':scope > [data-slot="collapsible-trigger"][data-state="closed"]',
          );
        trigger?.click();
        requestAnimationFrame(() => invalid?.focus());
      });
      return;
    }
    // Without the list the API would silently store pesan umum, so creating waits for a real choice.
    if (templates === null) {
      feedback(
        "Undangan belum dibuat. Muat daftar template dengan Coba lagi, lalu buat undangan.",
      );
      return;
    }
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      sessionStorage.setItem(CREATE_PENDING_KEY, "pending");
    } catch {
      busy.current = false;
      setPending(false);
      setLocked(true);
      feedback(STORAGE_UNAVAILABLE);
      return;
    }
    const result = await createInvitation(prepared.body, token.current);
    setPending(false);
    if (result.kind === "uncertain") {
      setLocked(true);
      setRecovery("list");
      feedback(UNCERTAIN_CREATE);
      return;
    }
    clearPendingMarker();
    if (result.kind === "created") {
      setLocked(true);
      setCreated({
        invitationId: result.invitationId,
        publicUrl: result.publicUrl,
      });
      feedback("Undangan berhasil dibuat.");
      return;
    }
    busy.current = false;
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "reload") {
      setLocked(true);
      setRecovery("reload");
      feedback(result.message);
    } else if (result.kind === "csrf") {
      token.current = result.csrfToken;
      feedback(
        "Halaman diperbarui. Undangan belum dibuat; pilih Buat undangan sekali lagi.",
      );
    } else {
      if (result.kind === "rejected" && result.field === RECIPIENT_PHONE) {
        setErrors({ recipientPhone: RECIPIENT_PHONE_ERROR });
        feedback("Periksa kolom yang ditandai.");
        return;
      }
      feedback(result.message);
    }
  }
  const errorProps = (id: string) => ({
    "aria-invalid": Boolean(errors[id]),
    "aria-describedby": errors[id] ? id + "-error" : undefined,
  });
  const error = (id: string) =>
    errors[id] ? (
      <FieldError id={id + "-error"} role={undefined}>
        {errors[id]}
      </FieldError>
    ) : null;

  if (created)
    return (
      <Card
        variant="paper"
        data-testid="invitation-created"
        className="max-w-[800px] p-[clamp(24px,4vw,40px)]"
        aria-labelledby="created-title"
      >
        <div
          ref={notice}
          tabIndex={-1}
          className="flex scroll-mt-4 flex-col items-start gap-2"
        >
          <span
            className="mb-4 grid size-12 place-items-center rounded-full bg-muted text-2xl text-primary"
            aria-hidden="true"
          >
            ✓
          </span>
          <p className="text-sm font-medium text-muted-foreground">
            Siap dibagikan
          </p>
          <h2
            id="created-title"
            className="text-3xl font-semibold tracking-tight"
          >
            Undangan berhasil dibuat
          </h2>
          <p role="status">
            Satu undangan sudah tersimpan. Salin tautannya untuk dikirim kepada
            tamu.
          </p>
        </div>
        <InvitationShareLink publicUrl={created.publicUrl} />
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <Button asChild variant="secondary">
            <Link
              href={"/invitations/" + created.invitationId}
              prefetch={false}
            >
              Kelola undangan ini
            </Link>
          </Button>
          <Button
            variant="secondary"
            type="button"
            onClick={() => window.location.reload()}
          >
            Buat undangan lain
          </Button>
          <Button asChild variant="ghost">
            <Link href="/invitations" prefetch={false}>
              Kembali ke undangan
            </Link>
          </Button>
        </div>
      </Card>
    );

  if (prerequisite)
    return (
      <PageError
        title="Acara pernikahan tidak tersedia"
        retry={() => window.location.reload()}
        link={{ href: "/events", label: "Kelola acara" }}
      >
        {prerequisite}
      </PageError>
    );

  return (
    <form
      className="grid min-w-0 gap-5 sm:gap-6"
      ref={formRef}
      onSubmit={submit}
      noValidate
      aria-label="Buat undangan"
      aria-busy={pending || checking}
    >
      <div ref={notice} tabIndex={-1} className="scroll-mt-4 empty:hidden">
        {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
        {recovery && (
          <div className="my-4 grid min-w-0 grid-cols-1 gap-4">
            <Button asChild variant="secondary">
              <a
                href={recovery === "list" ? "/invitations" : "/invitations/new"}
                target={recovery === "list" ? "_blank" : undefined}
                rel="noopener noreferrer"
              >
                {recovery === "list"
                  ? "Periksa daftar undangan"
                  : "Muat ulang acara"}
              </a>
            </Button>
            {recovery === "list" && (
              <>
                <p>
                  Jangan kirim ulang draf ini. Permintaan sebelumnya mungkin
                  masih diproses. Periksa daftar undangan dan data tamu terlebih
                  dahulu.
                </p>
                <Field orientation="horizontal">
                  <Checkbox
                    id="create-reviewed"
                    checked={reviewed}
                    onCheckedChange={(checked) => setReviewed(checked === true)}
                  />
                  <FieldLabel htmlFor="create-reviewed">
                    Saya sudah memeriksa daftar dan ingin membuat undangan
                    terpisah.
                  </FieldLabel>
                </Field>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!reviewed}
                  onClick={() => {
                    clearPendingMarker();
                    window.location.reload();
                  }}
                >
                  Mulai undangan terpisah
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {event ? (
        <Card
          className="flex flex-col gap-1 text-sm"
          aria-label="Acara pernikahan"
        >
          <h2 className="text-base font-semibold">Acara pernikahan Anda</h2>
          <p>
            <strong>{event.name}</strong> disertakan secara otomatis.
          </p>
          <WeddingSessionDetails session={event} />
          {!event.address && (
            <FieldDescription>Alamat belum diisi</FieldDescription>
          )}
        </Card>
      ) : (
        <Card asChild className="text-sm">
          <FieldSet
            disabled={pending || locked || checking}
            aria-describedby="create-session-limit"
          >
            <FieldLegend className="sr-only">Acara</FieldLegend>
            {step(1, "Acara")}
            <h2 className="text-base font-semibold">
              Tamu ini diundang ke acara mana?
            </h2>
            <FieldDescription id="create-session-limit">
              Pilih satu atau dua acara yang boleh dihadiri tamu. Untuk
              mengganti pilihan saat dua acara sudah dipilih, batalkan salah
              satunya terlebih dahulu.
            </FieldDescription>
            <p className="font-semibold" role="status">
              {selectedSessions.length} dari {MAX_ELIGIBLE_SESSIONS} dipilih
            </p>
            {error("eventIds")}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-2.5">
              {sessions.map((session) => {
                const checked = fields.eventIds.includes(session.id);
                return (
                  <WeddingSessionOption
                    key={session.id}
                    session={session}
                    checked={checked}
                    disabled={
                      !checked &&
                      selectedSessions.length >= MAX_ELIGIBLE_SESSIONS
                    }
                    describedBy={`create-session-limit${errors.eventIds ? " eventIds-error" : ""}`}
                    invalid={Boolean(errors.eventIds)}
                    onChange={(select) => {
                      if (
                        select &&
                        fields.eventIds.length >= MAX_ELIGIBLE_SESSIONS
                      )
                        return;
                      field(
                        "eventIds",
                        select
                          ? [...fields.eventIds, session.id]
                          : fields.eventIds.filter((id) => id !== session.id),
                      );
                    }}
                  />
                );
              })}
            </div>
          </FieldSet>
        </Card>
      )}

      <div className="grid grid-cols-1 items-start gap-6 min-[1101px]:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.85fr)] min-[1101px]:gap-7">
        <div className="grid min-w-0 grid-cols-1 gap-[18px]">
          <Card asChild>
            <FieldSet disabled={pending || locked || checking}>
              <FieldLegend className="sr-only">Data tamu</FieldLegend>
              {step(first, "Tamu")}
              <h2 className="text-base font-semibold">
                Siapa yang Anda undang?
              </h2>
              <FieldDescription>
                Tambahkan satu baris untuk setiap tamu yang menggunakan tautan
                ini. Nama tamu pertama menjadi nama undangan kecuali Anda
                mengisi nama undangan di bawah.
              </FieldDescription>
              {error("invitees")}
              {fields.invitees.map((row, index) => (
                <FieldSet
                  key={keys[index]}
                  className={index ? "min-w-0 border-t pt-4" : "min-w-0"}
                >
                  <FieldLegend className="sr-only">
                    Tamu {index + 1}
                  </FieldLegend>
                  <Field
                    data-invalid={
                      Boolean(errors["invitee-" + index]) || undefined
                    }
                  >
                    <FieldLabel htmlFor={"invitee-" + index}>
                      Nama lengkap
                    </FieldLabel>
                    <Input
                      id={"invitee-" + index}
                      required
                      autoComplete="off"
                      value={row.fullName}
                      onChange={(e) =>
                        field(
                          "invitees",
                          fields.invitees.map((item, i) =>
                            i === index
                              ? { ...item, fullName: e.target.value }
                              : item,
                          ),
                        )
                      }
                      {...errorProps("invitee-" + index)}
                    />
                    {error("invitee-" + index)}
                  </Field>
                  <Collapsible>
                    {disclosure("Pilihan tamu (bawaan: dewasa)")}
                    <CollapsibleContent
                      forceMount
                      className="grid grid-cols-1 gap-x-[18px] gap-y-2.5 data-[state=closed]:hidden md:grid-cols-2"
                    >
                      <Field
                        data-invalid={
                          Boolean(errors["category-" + index]) || undefined
                        }
                      >
                        <FieldLabel htmlFor={"category-" + index}>
                          Kategori
                        </FieldLabel>
                        <FormSelect
                          id={"category-" + index}
                          options={categoryOptions}
                          value={row.category}
                          onValueChange={(category) => {
                            if (category === "ADULT" || category === "CHILD")
                              field(
                                "invitees",
                                fields.invitees.map((item, i) =>
                                  i === index ? { ...item, category } : item,
                                ),
                              );
                          }}
                          {...errorProps("category-" + index)}
                        />
                        {error("category-" + index)}
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={"label-" + index}>
                          Label (opsional)
                        </FieldLabel>
                        <Input
                          id={"label-" + index}
                          value={row.label ?? ""}
                          onChange={(e) =>
                            field(
                              "invitees",
                              fields.invitees.map((item, i) =>
                                i === index
                                  ? { ...item, label: e.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                      </Field>
                    </CollapsibleContent>
                  </Collapsible>
                  {fields.invitees.length > 1 && (
                    <Button
                      variant="destructive-outline"
                      className="self-start"
                      type="button"
                      disabled={fields.invitees.length === 1}
                      onClick={() => {
                        setKeys((current) =>
                          current.filter((_, i) => i !== index),
                        );
                        field(
                          "invitees",
                          fields.invitees.filter((_, i) => i !== index),
                        );
                        requestAnimationFrame(() =>
                          document
                            .getElementById("invitee-" + Math.max(0, index - 1))
                            ?.focus(),
                        );
                      }}
                    >
                      Hapus tamu {index + 1}
                    </Button>
                  )}
                </FieldSet>
              ))}
              <Button
                variant="secondary"
                type="button"
                onClick={() => {
                  setKeys((current) => [...current, nextKey.current++]);
                  const index = fields.invitees.length;
                  field("invitees", [
                    ...fields.invitees,
                    { fullName: "", category: "ADULT", label: "" },
                  ]);
                  requestAnimationFrame(() =>
                    document.getElementById("invitee-" + index)?.focus(),
                  );
                }}
              >
                Tambah tamu
              </Button>
              <Collapsible className="create-household">
                {disclosure("Nama undangan (opsional)")}
                <CollapsibleContent
                  forceMount
                  className="data-[state=closed]:hidden"
                >
                  <Field
                    data-invalid={Boolean(errors.displayName) || undefined}
                  >
                    <FieldLabel htmlFor="displayName">Nama undangan</FieldLabel>
                    <Input
                      id="displayName"
                      value={fields.displayName}
                      onChange={(e) => field("displayName", e.target.value)}
                      {...errorProps("displayName")}
                      aria-describedby={`displayName-help${errors.displayName ? " displayName-error" : ""}`}
                    />
                    <FieldDescription id="displayName-help">
                      Kosongkan untuk memakai nama tamu pertama, atau isi nama
                      bersama seperti “Keluarga Bima”.
                    </FieldDescription>
                    {error("displayName")}
                  </Field>
                </CollapsibleContent>
              </Collapsible>
            </FieldSet>
          </Card>

          <Card asChild>
            <FieldSet disabled={pending || locked || checking}>
              <FieldLegend className="sr-only">
                Pengaturan undangan opsional
              </FieldLegend>
              {step(first + 1, "Undangan")}
              <h2 className="text-base font-semibold">Detail undangan</h2>
              <Field>
                <FieldLabel htmlFor="side">Pihak</FieldLabel>
                <FormSelect
                  id="side"
                  options={Object.entries(sideLabels)}
                  emptyLabel="Belum ditentukan"
                  value={fields.side ?? ""}
                  onValueChange={(side) =>
                    field("side", (side || null) as CreateFields["side"])
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="inviter">Pengundang</FieldLabel>
                <FormSelect
                  id="inviter"
                  options={inviterOptions}
                  emptyLabel="Belum ditentukan"
                  value={fields.inviter ?? ""}
                  onValueChange={(value) =>
                    field("inviter", (value || null) as CreateFields["inviter"])
                  }
                />
              </Field>
              <Field data-invalid={Boolean(errors.recipientPhone) || undefined}>
                <FieldLabel htmlFor="recipientPhone">Nomor WhatsApp</FieldLabel>
                <Input
                  id="recipientPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={fields.recipientPhone ?? ""}
                  onChange={(e) => field("recipientPhone", e.target.value)}
                  {...errorProps("recipientPhone")}
                  aria-describedby={`recipientPhone-help${errors.recipientPhone ? " recipientPhone-error" : ""}`}
                />
                <FieldDescription id="recipientPhone-help">
                  Opsional. Untuk Pengiriman lewat WhatsApp, misalnya 0812… atau
                  +65….
                </FieldDescription>
                {error("recipientPhone")}
              </Field>
              {templates === null && (
                <TemplateOptionsUnavailable onRetry={retry}>
                  Isian Anda tetap ada; undangan bisa dibuat setelah daftar
                  dimuat.
                </TemplateOptionsUnavailable>
              )}
              {templates && (
                <InvitationTemplateField
                  templates={templates}
                  side={fields.side ?? null}
                  value={template}
                  onChange={setTemplate}
                />
              )}
              <Collapsible>
                {disclosure("Sapaan, pendamping, anak, dan batas waktu RSVP")}
                <CollapsibleContent
                  forceMount
                  className="flex flex-col gap-4 data-[state=closed]:hidden"
                >
                  <Field>
                    <FieldLabel htmlFor="greetingName">Sapaan</FieldLabel>
                    <Input
                      id="greetingName"
                      value={fields.greetingName ?? ""}
                      onChange={(e) => field("greetingName", e.target.value)}
                    />
                    <FieldDescription>
                      Sapaan yang ditampilkan kepada tamu. Kosongkan untuk
                      memakai nama undangan.
                    </FieldDescription>
                  </Field>
                  <Field orientation="horizontal">
                    <Checkbox
                      id="allowPlusOne"
                      checked={fields.allowPlusOne}
                      onCheckedChange={(checked) =>
                        field("allowPlusOne", checked === true)
                      }
                    />
                    <FieldLabel htmlFor="allowPlusOne">
                      Izinkan satu pendamping
                    </FieldLabel>
                  </Field>
                  <div className="grid grid-cols-1 gap-x-[18px] gap-y-2.5 md:grid-cols-2">
                    <Field data-invalid={Boolean(errors.children) || undefined}>
                      <FieldLabel htmlFor="additionalChildren">
                        Jumlah maksimal anak tambahan
                      </FieldLabel>
                      {/* Not id="children": a form control with that id shadows form.children, which Radix Select walks. */}
                      <Input
                        id="additionalChildren"
                        type="number"
                        min={0}
                        step={1}
                        value={fields.children}
                        onChange={(e) => field("children", e.target.value)}
                        {...errorProps("children")}
                      />
                      {error("children")}
                      <FieldDescription>
                        Anak tambahan di luar tamu anak yang sudah dicantumkan
                        di atas.
                      </FieldDescription>
                    </Field>
                  </div>
                  <WibDateTimeField
                    id="deadline"
                    label="Batas waktu RSVP (WIB)"
                    clearLabel="Kosongkan batas waktu RSVP"
                    original={null}
                    onEdit={(edit) => field("deadline", edit.input)}
                    error={errors.deadline}
                    help="Kosongkan jika tidak ada batas waktu khusus. Jika diisi, RSVP ditutup pada tanggal dan menit yang dipilih dalam WIB."
                  />
                  <Field>
                    <FieldLabel htmlFor="notes">Catatan internal</FieldLabel>
                    <Textarea
                      id="notes"
                      rows={3}
                      value={fields.notes ?? ""}
                      onChange={(e) => field("notes", e.target.value)}
                    />
                    <FieldDescription>
                      Tidak ditampilkan kepada tamu.
                    </FieldDescription>
                  </Field>
                </CollapsibleContent>
              </Collapsible>
            </FieldSet>
          </Card>
        </div>
        <Card asChild className="flex flex-col gap-4">
          <aside aria-label="Pratinjau dan pemeriksaan undangan">
            {step(first + 2, "Periksa")}
            <figure
              className="relative isolate hidden grid-cols-[72px_minmax(0,1fr)] overflow-hidden bg-primary text-primary-foreground md:grid min-[1101px]:block min-[1101px]:aspect-[4/4.5] min-[1101px]:after:absolute min-[1101px]:after:inset-0 min-[1101px]:after:bg-linear-to-b min-[1101px]:after:from-transparent min-[1101px]:after:from-20% min-[1101px]:after:to-primary/85"
              aria-label="Contoh tampilan undangan tamu"
            >
              <Image
                src="/assets/wedding-cover.webp"
                alt="Jo dan Venta di taman"
                width={768}
                height={1024}
                sizes="(max-width: 1100px) 72px, 400px"
                className="h-full min-h-[120px] w-[72px] object-cover object-[50%_48%] min-[1101px]:absolute min-[1101px]:inset-0 min-[1101px]:size-full"
              />
              <div className="min-w-0 px-[18px] py-[15px] wrap-anywhere min-[1101px]:absolute min-[1101px]:inset-x-0 min-[1101px]:bottom-0 min-[1101px]:z-10 min-[1101px]:bg-primary/90 min-[1101px]:p-4 min-[1101px]:text-center">
                <p className="text-xs tracking-widest uppercase">Pernikahan</p>
                <h2 className="mb-1.5 text-2xl font-semibold min-[1101px]:mt-2 min-[1101px]:mb-5 min-[1101px]:text-3xl">
                  Jo &amp; Venta
                </h2>
                <p className="text-xs tracking-widest uppercase">
                  Undangan pribadi untuk
                </p>
                <strong className="mt-1 block text-sm font-medium min-[1101px]:mt-2 min-[1101px]:text-lg">
                  {fields.greetingName?.trim() ||
                    withGuestDisplayName(fields).displayName ||
                    "Tamu Anda"}
                </strong>
              </div>
            </figure>
            <section
              className="flex min-w-0 flex-col gap-2.5 md:pt-2"
              aria-label="Periksa undangan"
            >
              <h2 className="text-base font-semibold">
                Periksa dan buat undangan
              </h2>
              <dl className="text-sm *:flex *:justify-between *:gap-3 *:py-1 md:*:py-1.5 [&_dd]:min-w-0 [&_dd]:text-right [&_dd]:wrap-anywhere [&_dt]:text-muted-foreground">
                <div>
                  <dt>Tamu terdaftar</dt>
                  <dd>
                    {
                      fields.invitees.filter((guest) => guest.fullName.trim())
                        .length
                    }
                  </dd>
                </div>
                <div>
                  <dt>Sapaan</dt>
                  <dd>
                    {fields.greetingName?.trim() ||
                      withGuestDisplayName(fields).displayName ||
                      placeholder("Nama undangan")}
                  </dd>
                </div>
                <div>
                  <dt>Nama undangan</dt>
                  <dd>
                    {withGuestDisplayName(fields).displayName ||
                      placeholder("Masukkan nama tamu")}
                  </dd>
                </div>
                <div>
                  <dt>Pihak tamu</dt>
                  <dd>{sideLabel(fields.side ?? null)}</dd>
                </div>
                <div>
                  <dt>Pengundang</dt>
                  <dd>{inviterLabel(fields.inviter)}</dd>
                </div>
                {templates && (
                  <div>
                    <dt>Template pesan</dt>
                    <dd>
                      {templates.find((t) => t.id === template)?.name ??
                        GENERAL_TEMPLATE_LABEL}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Pendamping</dt>
                  <dd>
                    {fields.allowPlusOne
                      ? "Satu pendamping diizinkan"
                      : "Tidak disertakan"}
                  </dd>
                </div>
                <div>
                  <dt>Anak tambahan</dt>
                  <dd>{fields.children || "0"}</dd>
                </div>
                <div>
                  <dt>Acara</dt>
                  <dd>
                    {selectedSessions.length ? (
                      <ul className="flex flex-col gap-2.5">
                        {selectedSessions.map((session) => (
                          <li key={session.id}>
                            <strong>{session.name}</strong>
                            <WeddingSessionDetails session={session} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      placeholder("Pilih setidaknya satu acara")
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Batas waktu RSVP</dt>
                  <dd>
                    {!fields.deadline
                      ? "Ikuti batas waktu umum"
                      : deadlineIso
                        ? formatWib(deadlineIso)
                        : placeholder("Pilih tanggal dan jam yang valid")}
                  </dd>
                </div>
              </dl>
              <FieldDescription>
                Satu undangan akan dibuat untuk tamu terdaftar dan kuota
                tambahan di atas. Nama undangan atau sapaan tidak menambah
                kuota. Bagikan tautan setelah undangan berhasil disimpan.
              </FieldDescription>
            </section>
            <p
              role="status"
              aria-live="polite"
              className="text-sm text-muted-foreground"
            >
              {checking
                ? "Memeriksa pengiriman sebelumnya…"
                : pending
                  ? "Membuat undangan…"
                  : ""}
            </p>
            <FormActions>
              <Button asChild variant="secondary">
                <Link href="/invitations" prefetch={false}>
                  Batal
                </Link>
              </Button>
              <Button type="submit" disabled={pending || locked || checking}>
                {pending ? "Membuat…" : "Buat undangan"}
              </Button>
            </FormActions>
          </aside>
        </Card>
      </div>
    </form>
  );
}
