"use client";
import { inviterLabel, inviterOptions } from "../src/invitations/inviter";
import { ActionFeedback } from "./action-feedback";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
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
import { PersonalInviteMessage } from "./personal-invite-message";
import { usePrepared } from "./send-confirmation";
import { MAX_ELIGIBLE_SESSIONS } from "../src/invitations/session-selection";
import {
  RECIPIENT_PHONE,
  RECIPIENT_PHONE_ERROR,
  displayPhone,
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
import { ChevronDownIcon, PlusIcon, XIcon } from "lucide-react";
import { sideLabel, sideLabels } from "../src/invitations/side";
import {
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
import {
  focusFirstInvalid,
  InvitationFormSection,
} from "./invitation-form-section";
import {
  deadlineHelp,
  deadlineSummary,
  type GeneralDeadline,
} from "../src/invitations/deadline-help";

const STORAGE_UNAVAILABLE =
  "Tidak dapat membuat undangan karena penyimpanan browser dimatikan. Aktifkan penyimpanan browser, lalu muat ulang halaman.";

const disclosure = (label: string, className = "") => (
  <CollapsibleTrigger asChild>
    <Button
      type="button"
      variant="ghost"
      className={
        "h-auto min-h-11 justify-between px-0 text-left whitespace-normal hover:not-disabled:bg-transparent [&[data-state=open]>svg]:rotate-180 " +
        className
      }
    >
      {label}
      <ChevronDownIcon data-icon="inline-end" />
    </Button>
  </CollapsibleTrigger>
);

/** OWNER: the stored number is read back, so the handoff never reports a normalised number as changed. */
function CreatedWhatsApp({
  invitationId,
  publicUrl,
  csrfToken,
}: {
  invitationId: string;
  publicUrl: string;
  csrfToken: string;
}) {
  const delivery = usePrepared(invitationId, true);
  const [prepared, , failure] = delivery;
  return (
    <>
      <section
        aria-labelledby="created-whatsapp-title"
        className="mt-6 grid min-w-0 gap-3"
      >
        <h3 id="created-whatsapp-title" className="text-lg font-semibold">
          Kirim lewat WhatsApp
        </h3>
        {prepared?.recipientPhone ? (
          <>
            <p className="text-muted-foreground">
              Ke{" "}
              <span className="font-medium text-foreground tabular-nums">
                {displayPhone(prepared.recipientPhone)}
              </span>
              , dengan template pesan undangan ini.
            </p>
            <PersonalInviteMessage
              delivery={delivery}
              csrfToken={csrfToken}
              invitationId={invitationId}
              publicInvitationOrigin={new URL(publicUrl).origin}
              recipientPhone={prepared.recipientPhone}
              copyLink={null}
            />
          </>
        ) : prepared ? (
          <p className="text-muted-foreground">
            Nomor WhatsApp belum diisi. Salin tautan di bawah, atau tambahkan
            nomor lewat Kelola undangan ini.
          </p>
        ) : failure ? (
          <ActionFeedback tone="error">
            Nomor WhatsApp belum dapat dimuat. Salin tautan di bawah, atau kirim
            dari Kelola undangan ini.
          </ActionFeedback>
        ) : (
          <p role="status" className="text-muted-foreground">
            Memuat nomor WhatsApp…
          </p>
        )}
      </section>
      <InvitationShareLink
        publicUrl={publicUrl}
        primary={!prepared?.recipientPhone}
      />
    </>
  );
}

/** The success view: a recorded OWNER send when there is a number, otherwise the link and the way to manage it. */
export function InvitationCreated({
  invitationId,
  publicUrl,
  guestName,
  owner,
  csrfToken,
  noticeRef,
}: {
  invitationId: string;
  publicUrl: string;
  guestName: string;
  owner: boolean;
  csrfToken: string;
  noticeRef?: Ref<HTMLDivElement>;
}) {
  return (
    <Card
      variant="paper"
      data-testid="invitation-created"
      className="max-w-[800px] p-[clamp(24px,4vw,40px)]"
      aria-labelledby="created-title"
    >
      <div
        ref={noticeRef}
        tabIndex={-1}
        className="flex scroll-mt-4 flex-col items-start gap-2"
      >
        <span
          className="mb-4 grid size-12 place-items-center rounded-full bg-muted text-2xl text-primary"
          aria-hidden="true"
        >
          ✓
        </span>
        <p className="text-sm font-medium text-muted-foreground">{guestName}</p>
        <h2
          id="created-title"
          className="text-3xl font-semibold tracking-tight"
        >
          Undangan berhasil dibuat
        </h2>
        <p role="status">
          {owner
            ? "Satu undangan sudah tersimpan. Kirim lewat WhatsApp, atau salin tautannya."
            : "Satu undangan sudah tersimpan. Salin tautannya untuk dikirim kepada tamu."}
        </p>
      </div>
      {owner ? (
        <CreatedWhatsApp
          invitationId={invitationId}
          publicUrl={publicUrl}
          csrfToken={csrfToken}
        />
      ) : (
        <InvitationShareLink publicUrl={publicUrl} />
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
        <Button asChild variant="secondary">
          <Link href={"/invitations/" + invitationId} prefetch={false}>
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
}

export function CreateInvitationForm({
  events,
  csrfToken,
  owner = false,
  templates: read,
  generalDeadline,
}: {
  events: AdminEventsResponse["events"];
  csrfToken: string;
  /** OWNER sends through the recorded WhatsApp flow; other roles get the link only. */
  owner?: boolean;
  /** OWNER only; managers never see the template choice. */
  templates?: TemplateOptionsRead;
  /** OWNER only, like the policy endpoint; a display hint, never a submit gate. */
  generalDeadline?: GeneralDeadline;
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
    guestName: string;
    csrfToken: string;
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
  const selectedSessions = sessions.filter(({ id }) =>
    fields.eventIds.includes(id),
  );
  const deadlineIso = fields.deadline ? deadlineToIso(fields.deadline) : null;
  const off = pending || locked || checking;
  const shownName =
    fields.greetingName?.trim() || withGuestDisplayName(fields).displayName;
  const named = fields.invitees.filter((guest) => guest.fullName.trim()).length;
  const extraChildren = /^\d+$/.test(fields.children)
    ? Number(fields.children)
    : 0;
  const templateName =
    template && templates?.find(({ id }) => id === template)?.name;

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
    const failed = Object.keys(prepared.errors);
    if (failed.length) {
      // An untouched form gets one short line; the fields carry the specifics.
      setMessage(
        failed.length === 2 &&
          prepared.errors["invitee-0"] &&
          prepared.errors.eventIds
          ? "Isi nama dan pilih acara."
          : "Periksa data tamu yang ditandai.",
      );
      focusFirstInvalid(formRef.current);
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
        guestName: prepared.body.displayName,
        csrfToken: token.current,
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
  function addGuest() {
    setKeys((current) => [...current, nextKey.current++]);
    const index = fields.invitees.length;
    field("invitees", [
      ...fields.invitees,
      { fullName: "", category: "ADULT", label: "" },
    ]);
    requestAnimationFrame(() =>
      document.getElementById("invitee-" + index)?.focus(),
    );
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
    return <InvitationCreated {...created} owner={owner} noticeRef={notice} />;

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
      <div className="grid grid-cols-1 items-start gap-6 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(260px,320px)]">
        <Card className="flex min-w-0 flex-col gap-5">
          <FieldSet disabled={off} className="@container gap-3">
            <FieldLegend className="sr-only">Data tamu</FieldLegend>
            {error("invitees")}
            {fields.invitees.map((row, index) => (
              <FieldSet
                key={keys[index]}
                className={
                  "grid min-w-0 grid-cols-1 items-start gap-x-3 gap-y-2 @2xs:grid-cols-[minmax(0,1fr)_7rem]" +
                  (index ? " border-t pt-4" : "")
                }
              >
                <FieldLegend className="sr-only">Tamu {index + 1}</FieldLegend>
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
                <Collapsible className="col-span-full flex flex-wrap items-center justify-between gap-x-3">
                  {disclosure(
                    "Label tamu (opsional)",
                    "max-w-full text-muted-foreground",
                  )}
                  {fields.invitees.length > 1 && (
                    <Button
                      variant="ghost"
                      className="min-h-11 text-destructive"
                      type="button"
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
                      <XIcon aria-hidden="true" />
                      Hapus<span className="sr-only"> tamu {index + 1}</span>
                    </Button>
                  )}
                  <CollapsibleContent
                    forceMount
                    className="basis-full data-[state=closed]:hidden"
                  >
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
                  {/* Shares the last row's line so the primary action stays near the fold on phones. */}
                  {index === fields.invitees.length - 1 && (
                    <Button
                      variant="ghost"
                      className="ml-auto h-auto min-h-11 max-w-full"
                      type="button"
                      onClick={addGuest}
                    >
                      <PlusIcon aria-hidden="true" />
                      Tambah tamu
                    </Button>
                  )}
                </Collapsible>
              </FieldSet>
            ))}
          </FieldSet>

          {event ? (
            <section
              aria-label="Acara pernikahan"
              className="flex flex-col gap-1 rounded-md bg-muted p-3 text-sm"
            >
              <p>
                <strong>{event.name}</strong> disertakan secara otomatis.
              </p>
              <WeddingSessionDetails session={event} compact />
            </section>
          ) : (
            <FieldSet disabled={off} aria-describedby="create-session-limit">
              <FieldLegend>Acara</FieldLegend>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-muted-foreground">
                <FieldDescription id="create-session-limit">
                  Pilih 1 atau {MAX_ELIGIBLE_SESSIONS} acara.
                  {selectedSessions.length >= MAX_ELIGIBLE_SESSIONS &&
                    " Untuk mengganti, batalkan salah satu dulu."}
                </FieldDescription>
                <p role="status">
                  {selectedSessions.length > 0 &&
                    `${selectedSessions.length} dipilih`}
                </p>
              </div>
              {error("eventIds")}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-2.5">
                {sessions.map((session) => {
                  const checked = fields.eventIds.includes(session.id);
                  return (
                    <WeddingSessionOption
                      key={session.id}
                      session={session}
                      checked={checked}
                      compact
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
          )}

          <Field data-invalid={Boolean(errors.recipientPhone) || undefined}>
            <FieldLabel htmlFor="recipientPhone">
              Nomor WhatsApp (opsional)
            </FieldLabel>
            <Input
              id="recipientPhone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              disabled={off}
              value={fields.recipientPhone ?? ""}
              onChange={(e) => field("recipientPhone", e.target.value)}
              placeholder="0812… atau +65…"
              {...errorProps("recipientPhone")}
            />
            {error("recipientPhone")}
          </Field>

          <FieldSet disabled={off} className="gap-0 divide-y border-y">
            <FieldLegend className="sr-only">
              Pengaturan undangan opsional
            </FieldLegend>
            <InvitationFormSection id="companions" label="Pendamping dan anak">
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
              <Field data-invalid={Boolean(errors.children) || undefined}>
                <FieldLabel htmlFor="additionalChildren">
                  Jumlah anak
                </FieldLabel>
                {/* Not id="children": a form control with that id shadows form.children, which Radix Select walks. */}
                <Input
                  id="additionalChildren"
                  type="number"
                  min={0}
                  step={1}
                  className="max-w-32"
                  value={fields.children}
                  onChange={(e) => field("children", e.target.value)}
                  {...errorProps("children")}
                />
                {error("children")}
                <FieldDescription>
                  Anak yang namanya tidak tercantum. Menjadi isian awal saat
                  tamu mengisi RSVP bersama keluarga.
                </FieldDescription>
              </Field>
            </InvitationFormSection>
            {/* Open from the start when the template list failed, so its retry is visible. */}
            <InvitationFormSection
              id="names"
              label="Nama di undangan dan pesan"
              defaultOpen={templates === null}
            >
              <Field data-invalid={Boolean(errors.displayName) || undefined}>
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
              <Field>
                <FieldLabel htmlFor="greetingName">Sapaan</FieldLabel>
                <Input
                  id="greetingName"
                  value={fields.greetingName ?? ""}
                  onChange={(e) => field("greetingName", e.target.value)}
                />
                <FieldDescription>
                  Kosongkan untuk memakai nama undangan.
                </FieldDescription>
              </Field>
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
            </InvitationFormSection>
            <InvitationFormSection
              id="deadline-notes"
              label="Batas RSVP dan catatan"
              value={deadlineSummary(
                deadlineIso,
                Boolean(fields.deadline) && !deadlineIso,
                generalDeadline,
              )}
            >
              <WibDateTimeField
                id="deadline"
                label="Batas waktu RSVP (WIB)"
                clearLabel="Kosongkan batas waktu RSVP"
                original={null}
                onEdit={(edit) => field("deadline", edit.input)}
                error={errors.deadline}
                help={deadlineHelp(Boolean(fields.deadline), generalDeadline)}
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
                  id="notes"
                  rows={3}
                  value={fields.notes ?? ""}
                  onChange={(e) => field("notes", e.target.value)}
                />
                <FieldDescription>
                  Tidak ditampilkan kepada tamu.
                </FieldDescription>
              </Field>
            </InvitationFormSection>
          </FieldSet>

          <div className="flex flex-col gap-2">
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
              <Button type="submit" disabled={off}>
                {pending ? "Membuat…" : "Buat undangan"}
              </Button>
            </FormActions>
          </div>
        </Card>

        <Card
          asChild
          className="flex flex-col gap-3 min-[1101px]:sticky min-[1101px]:top-4"
        >
          <section aria-labelledby="create-summary-title">
            <h2 id="create-summary-title" className="text-base font-semibold">
              Ringkasan
            </h2>
            <div className="rounded-md bg-primary px-4 py-5 text-center text-primary-foreground wrap-anywhere">
              <p className="text-xs tracking-widest uppercase">
                Jo &amp; Venta
              </p>
              <p className="mt-3 text-xs">Kepada Yth.</p>
              <p className="text-lg font-semibold">
                {shownName || <span className="opacity-70">Nama tamu</span>}
              </p>
            </div>
            {/* Rows appear once they hold a value; defaults stay unsaid. */}
            <dl className="text-sm *:flex *:justify-between *:gap-3 *:py-1 [&_dd]:min-w-0 [&_dd]:text-right [&_dd]:wrap-anywhere [&_dt]:text-muted-foreground">
              {selectedSessions.length > 0 && (
                <div>
                  <dt>Acara</dt>
                  <dd>{selectedSessions.map(({ name }) => name).join(", ")}</dd>
                </div>
              )}
              {named > 0 && (
                <div>
                  <dt>Tamu</dt>
                  <dd>
                    {[
                      `${named} terdaftar`,
                      fields.allowPlusOne && "1 pendamping",
                      extraChildren > 0 && `${extraChildren} anak`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </dd>
                </div>
              )}
              {fields.side && (
                <div>
                  <dt>Pihak</dt>
                  <dd>{sideLabel(fields.side)}</dd>
                </div>
              )}
              {fields.inviter && (
                <div>
                  <dt>Pengundang</dt>
                  <dd>{inviterLabel(fields.inviter)}</dd>
                </div>
              )}
              {templateName && (
                <div>
                  <dt>Template pesan</dt>
                  <dd>{templateName}</dd>
                </div>
              )}
              {fields.deadline && (
                <div>
                  <dt>Batas RSVP</dt>
                  <dd>
                    {deadlineIso
                      ? formatWib(deadlineIso)
                      : "Tanggal dan jam belum lengkap"}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        </Card>
      </div>
    </form>
  );
}
