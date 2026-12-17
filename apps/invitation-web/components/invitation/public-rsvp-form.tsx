"use client";

import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  PublicRsvpMutationResponse,
  PublicRsvpReadResponse,
  SubmitPublicRsvpRequest,
} from "../../../../packages/api-client/src/index";
import type { RsvpFailure, RsvpResult } from "../../src/rsvp/result";
import type { EditRsvpDietary } from "../../src/server/public-rsvp";
import {
  rsvpFailureNotice,
  rsvpLoadFailureNotice,
  rsvpSuccessNotice,
  type RsvpNotice,
} from "../../src/rsvp/notice";
import { rsvpContactLinks } from "../../src/rsvp/contact";
import { RsvpResultNotice } from "./rsvp-result-notice";
import {
  RsvpHeroActionUpdate,
  RsvpRequestUpdate,
  RSVP_RESPONSE_HEADING_ID,
  type RsvpHeroAction,
} from "./invitation-opening-context";
import {
  attendeeOptions,
  awaitsRsvp,
  changePartyMode,
  createRsvpDraft,
  partyIssue,
  restoreSavedDraft,
  sameAttendance,
  selectedSession,
  sessionOptions,
  toRsvpRequest,
  validateRsvpDraft,
  type PartyMode,
  type RsvpDraft,
  type RsvpInvitation,
} from "./public-rsvp-state";

export type PublicRsvpFormProps = {
  invitation: RsvpInvitation;
  initialResult: RsvpResult<PublicRsvpReadResponse>;
  submitAction: (
    request: SubmitPublicRsvpRequest | EditRsvpDietary,
  ) => Promise<RsvpResult<PublicRsvpMutationResponse>>;
  reloadAction: () => Promise<RsvpResult<PublicRsvpReadResponse>>;
  /** Couple WhatsApp number, shown only when the guest cannot finish RSVP alone. */
  contactPhone?: string | null;
};

function isDeadlineRejection(error: RsvpFailure) {
  return (
    error.kind === "api" &&
    error.httpStatus === 422 &&
    error.code === "RSVP_DEADLINE_PASSED"
  );
}

function isInvitationUnavailable(error: RsvpFailure) {
  return (
    error.kind === "api" &&
    error.httpStatus === 404 &&
    error.code === "INVITATION_NOT_AVAILABLE"
  );
}

export function PublicRsvpForm({
  invitation,
  initialResult,
  submitAction,
  reloadAction,
  contactPhone = null,
}: PublicRsvpFormProps) {
  const id = useId();
  const [canonicalResponse, setCanonical] = useState(
    initialResult.status === "success" ? initialResult.data : null,
  );
  const canonical = canonicalResponse?.rsvp ?? null;
  const responded =
    canonical?.status === "ACCEPTED" || canonical?.status === "DECLINED";
  const [editing, setEditing] = useState(false);
  const [preserveAttendance, setPreserveAttendance] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [draft, setDraft] = useState(() => createRsvpDraft(canonical));
  const [loaded, setLoaded] = useState(initialResult.status === "success");
  const [operation, setOperation] = useState<"submit" | "reload" | null>(null);
  const [feedback, setFeedback] = useState<"saved" | "reloaded" | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const [failure, setFailure] = useState<{
    error: RsvpFailure;
    source: "submit" | "reload";
  } | null>(
    initialResult.status === "error"
      ? { error: initialResult.error, source: "reload" }
      : null,
  );
  // A failed reload must not remove a conflict's submission lock.
  const [lock, setLock] = useState<
    "conflict" | "closed" | "unavailable" | "uncertain" | null
  >(null);
  const inFlight = useRef(false);
  // A failed "Ubah konfirmasi" reload must re-enter editing when retried.
  const reloadForEditing = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const responseHeadingRef = useRef<HTMLHeadingElement>(null);
  const attendanceRef = useRef<HTMLFieldSetElement>(null);
  const attendeesRef = useRef<HTMLFieldSetElement>(null);
  const eventsRef = useRef<HTMLFieldSetElement>(null);
  const sessions = sessionOptions(invitation.events);
  const session = selectedSession(draft, invitation);
  const accepted = draft.status === "ACCEPTED";
  const sessionReady = accepted && session !== undefined;
  const partyReady = sessionReady && !partyIssue(draft, invitation);
  const savedDraft = canonical && restoreSavedDraft(invitation, canonical);
  const pending = operation !== null;
  const terminal =
    lock === "closed" ||
    lock === "unavailable" ||
    canonicalResponse?.canEdit === false;
  const viewingSavedResponse = loaded && !editing && !pending;
  const confirmedView = viewingSavedResponse && !failure && !lock;
  const updateHeroAction = useContext(RsvpHeroActionUpdate);
  let heroAction: RsvpHeroAction = "rsvp";
  if (confirmedView && responded) heroAction = "response";
  else if (confirmedView && !responded && !terminal) heroAction = "confirm";
  useLayoutEffect(() => {
    updateHeroAction?.(heroAction);
  }, [heroAction, updateHeroAction]);
  const updateRequest = useContext(RsvpRequestUpdate);
  const requestOpen = !terminal && awaitsRsvp(canonicalResponse);
  useLayoutEffect(() => {
    updateRequest?.(requestOpen);
  }, [requestOpen, updateRequest]);
  const notice: RsvpNotice | null = validation
    ? {
        tone: "error",
        title: "Periksa jawaban Anda",
        message: validation,
        recovery: "none",
      }
    : failure
      ? failure.source === "reload"
        ? rsvpLoadFailureNotice(failure.error, loaded)
        : rsvpFailureNotice(failure.error)
      : null;
  const submitBlocked =
    pending ||
    terminal ||
    !loaded ||
    lock !== null ||
    notice?.recovery === "correct";
  const savedNotice =
    canonical?.status === "ACCEPTED" || canonical?.status === "DECLINED"
      ? rsvpSuccessNotice(canonical.status)
      : null;

  useEffect(() => {
    if (failure || validation) errorRef.current?.focus();
    else if (feedback === "saved") responseHeadingRef.current?.focus();
    else if (feedback === "reloaded") statusRef.current?.focus();
  }, [failure, validation, feedback]);

  function edit(next: RsvpDraft) {
    if (inFlight.current || terminal) return;
    setDraft(next);
    setValidation(null);
    if (lock === null) setFailure(null);
    setFeedback(null);
  }

  function recordFailure(error: RsvpFailure, source: "submit" | "reload") {
    setFailure({ error, source });
    if (source === "submit" && rsvpFailureNotice(error).recovery === "reload") {
      setLock("uncertain");
    }
    if (error.kind !== "api") return;
    if (error.httpStatus === 409 && error.code === "RSVP_VERSION_CONFLICT")
      setLock("conflict");
    if (
      isDeadlineRejection(error) ||
      (error.httpStatus === 409 && error.code === "RSVP_LOCKED_AFTER_CHECKIN")
    )
      setLock("closed");
    if (isInvitationUnavailable(error)) setLock("unavailable");
  }

  async function reload(forEditing = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    reloadForEditing.current = forEditing;
    setOperation("reload");
    setFeedback(null);
    setValidation(null);
    try {
      const result = await reloadAction();
      if (result.status === "error") recordFailure(result.error, "reload");
      else {
        setCanonical(result.data);
        setEditing(forEditing && result.data.canEdit);
        const saved = result.data.rsvp;
        const restored = saved && restoreSavedDraft(invitation, saved);
        setPreserveAttendance(
          Boolean(forEditing && saved?.status === "ACCEPTED" && !restored),
        );
        setReplacing(false);
        setDraft(restored ?? createRsvpDraft(saved));
        setLoaded(true);
        setLock(null);
        setFailure(null);
        setFeedback("reloaded");
      }
    } catch {
      recordFailure(
        { kind: "network", httpStatus: null, code: null },
        "reload",
      );
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  }

  function review() {
    const section = notice?.section;
    const target =
      section === "events"
        ? eventsRef
        : section === "attendees"
          ? attendeesRef
          : attendanceRef;
    (target.current ?? attendanceRef.current)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || submitBlocked) return;
    const dietaryOnly =
      canonical?.status === "ACCEPTED" &&
      (preserveAttendance || sameAttendance(draft, savedDraft));
    const invalid = dietaryOnly
      ? draft.dietaryNotes.trim().length > 500
        ? "Catatan makanan tidak boleh lebih dari 500 karakter."
        : null
      : validateRsvpDraft(draft, invitation);
    if (invalid) {
      setValidation(invalid);
      // Same message twice is no state change, so refocus to re-announce it.
      errorRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setOperation("submit");
    setFeedback(null);
    setValidation(null);
    setFailure(null);
    try {
      const result = await submitAction(
        dietaryOnly
          ? {
              expectedVersion: canonical.version,
              dietaryNotes: draft.dietaryNotes.trim() || null,
            }
          : toRsvpRequest(draft, canonical?.version ?? null),
      );
      if (result.status === "error") {
        recordFailure(result.error, "submit");
      } else {
        setCanonical((current) =>
          current ? { ...current, ...result.data } : null,
        );
        setEditing(false);
        setPreserveAttendance(false);
        setReplacing(false);
        setDraft(createRsvpDraft(result.data.rsvp));
        setFeedback("saved");
      }
    } catch {
      recordFailure(
        { kind: "network", httpStatus: null, code: null },
        "submit",
      );
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  }

  const errorNotice = notice ? (
    <RsvpResultNotice
      notice={notice}
      id={`${id}-error`}
      noticeRef={errorRef}
      pending={pending}
      onReload={() =>
        void reload(failure?.source === "reload" && reloadForEditing.current)
      }
      onReview={review}
    />
  ) : null;
  const statusNotice = (
    <div
      role="status"
      aria-atomic="true"
      ref={statusRef}
      tabIndex={-1}
      className={
        feedback === "reloaded" ? "rsvp-notice rsvp-notice-success" : undefined
      }
    >
      {pending
        ? operation === "reload"
          ? "Memuat jawaban RSVP terbaru…"
          : "Menyimpan jawaban Anda…"
        : feedback === "reloaded"
          ? editing || (!responded && !terminal)
            ? "Jawaban RSVP terbaru sudah dimuat. Silakan periksa sebelum mengirim jawaban."
            : "Jawaban RSVP terbaru sudah dimuat."
          : null}
    </div>
  );

  if (!loaded) {
    return (
      <div className="public-rsvp-form" aria-busy={pending}>
        {errorNotice}
        {statusNotice}
      </div>
    );
  }

  const restriction =
    canonicalResponse?.editBlockedReason === "CHECKED_IN"
      ? "Jawaban RSVP tidak dapat diubah. Hubungi kedua mempelai jika Anda memerlukan bantuan."
      : canonicalResponse?.editBlockedReason === "DEADLINE_PASSED"
        ? responded
          ? "Waktu untuk mengubah RSVP sudah berakhir. Anda masih bisa melihat jawaban yang tersimpan."
          : "Batas waktu RSVP telah lewat. Hubungi kedua mempelai jika Anda memerlukan bantuan."
        : null;
  const blockedSessions = accepted && sessions.length === 0;
  const contactNeeded =
    restriction !== null ||
    lock === "closed" ||
    (failure?.error.kind === "api" &&
      failure.error.code === "RSVP_SESSION_CONFIGURATION_UNSUPPORTED");
  const contact = <RsvpContact phone={contactPhone} />;

  if (responded && !editing && savedNotice) {
    const attending = canonical.status === "ACCEPTED";
    return (
      <section
        className="public-rsvp-form rsvp-confirmation"
        aria-label="Konfirmasi RSVP Anda"
        aria-busy={pending}
      >
        {errorNotice}
        {pending || feedback === "reloaded" ? statusNotice : null}
        <div className="rsvp-confirmation-heading">
          <span className="rsvp-confirmation-icon" aria-hidden="true">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {attending ? (
                <path d="m5 12 4 4L19 6" />
              ) : (
                <path d="M20.8 8.5c0 4-8.8 9-8.8 9s-8.8-5-8.8-9a4.4 4.4 0 0 1 8.8 0 4.4 4.4 0 0 1 8.8 0Z" />
              )}
            </svg>
          </span>
          <h3
            id={RSVP_RESPONSE_HEADING_ID}
            ref={responseHeadingRef}
            tabIndex={-1}
            className="invitation-rsvp-jump-target"
          >
            {savedNotice.title}
          </h3>
          <p
            role={feedback === "saved" ? "status" : undefined}
            data-rsvp-mutation-success={feedback === "saved" ? "" : undefined}
          >
            {savedNotice.message}
          </p>
        </div>
        {attending ? (
          <>
            <SavedAttendance invitation={invitation} rsvp={canonical} />
            <div className="rsvp-arrival-note">
              <p>
                Silakan tunjukkan undangan ini kepada penerima tamu saat tiba di
                lokasi acara.
              </p>
              <p>Jangan lupa mengisi buku tamu fisik kami.</p>
            </div>
          </>
        ) : null}
        {restriction ? <p role="status">{restriction}</p> : null}
        {contactNeeded ? contact : null}
        {canonicalResponse?.canEdit && lock === null ? (
          <button
            type="button"
            className="rsvp-submit rsvp-cancel"
            disabled={pending}
            onClick={() => void reload(true)}
          >
            Ubah konfirmasi
          </button>
        ) : null}
      </section>
    );
  }

  const namedOptions = attendeeOptions(invitation, draft.partyMode);
  const namedChildren = invitation.invitees.filter(
    ({ category }) => category === "CHILD",
  );
  const childrenAllowed =
    namedChildren.length > 0 || invitation.rules.maxAdditionalChildren > 0;
  const hasAdult = invitation.invitees.some(
    ({ category }) => category === "ADULT",
  );
  const partyChoices: [PartyMode, string][] = [["ALONE", "Saya hadir sendiri"]];
  if (hasAdult) partyChoices.push(["FAMILY", "Saya hadir bersama keluarga"]);
  if (hasAdult && invitation.rules.allowPlusOne)
    partyChoices.push(["PLUS_ONE", "Saya hadir bersama pendamping"]);

  const dietaryField = (
    <div className="rsvp-dietary">
      <label htmlFor={`${id}-dietary`}>
        Ada alergi atau kebutuhan makanan khusus? <span>(opsional)</span>
      </label>
      <p className="rsvp-dietary-help" id={`${id}-dietary-help`}>
        Seluruh makanan yang disajikan pada resepsi kami 100% halal.
      </p>
      <textarea
        id={`${id}-dietary`}
        rows={4}
        maxLength={500}
        value={draft.dietaryNotes}
        aria-describedby={`${id}-dietary-help ${id}-dietary-limit`}
        onChange={(event) =>
          edit({ ...draft, dietaryNotes: event.target.value })
        }
      />
      <p id={`${id}-dietary-limit`}>
        {draft.dietaryNotes.length} / 500 karakter
      </p>
    </div>
  );
  const submitButton = (
    <button className="rsvp-submit" type="submit" disabled={submitBlocked}>
      {operation === "submit"
        ? "Menyimpan…"
        : notice?.recovery === "retry"
          ? "Coba lagi"
          : editing
            ? "Simpan perubahan"
            : "Kirim RSVP"}
    </button>
  );

  return (
    <form
      className="public-rsvp-form"
      aria-label="RSVP Anda"
      aria-describedby={notice ? `${id}-error` : undefined}
      aria-busy={pending}
      onSubmit={submit}
      noValidate
    >
      {errorNotice}
      {statusNotice}
      {restriction ? <p role="status">{restriction}</p> : null}
      {contactNeeded ? contact : null}
      {preserveAttendance && canonical ? (
        <>
          <SavedAttendance invitation={invitation} rsvp={canonical} />
          <p>
            Data kehadiran yang tersimpan berbeda dari pilihan pada formulir
            ini. Anda dapat memperbarui catatan makanan tanpa mengubah data
            kehadiran.
          </p>
          <fieldset disabled={pending || terminal} className="rsvp-fields">
            <legend className="visually-hidden">Ubah catatan makanan</legend>
            {dietaryField}
            <button
              type="button"
              className="rsvp-submit rsvp-cancel"
              onClick={() => {
                edit(createRsvpDraft(canonical));
                setPreserveAttendance(false);
                setReplacing(true);
                requestAnimationFrame(() => attendanceRef.current?.focus());
              }}
            >
              Ubah Rincian Kehadiran
            </button>
            {submitButton}
          </fieldset>
        </>
      ) : (
        <fieldset disabled={pending || terminal} className="rsvp-fields">
          <legend className="visually-hidden">RSVP Anda</legend>
          {replacing && (
            <p role="note">
              Periksa perubahan sebelum menyimpan. Semua sesi yang dipilih akan
              dihadiri oleh rombongan yang sama.
            </p>
          )}
          <fieldset
            className="rsvp-group"
            ref={attendanceRef}
            tabIndex={-1}
            aria-label="Apakah Anda akan hadir?"
          >
            <legend className="visually-hidden">Konfirmasi Kehadiran</legend>
            <div className="rsvp-attendance-options">
              {(
                [
                  ["ACCEPTED", "Dengan senang hati hadir"],
                  ["DECLINED", "Mohon maaf, tidak dapat hadir"],
                ] as const
              ).map(([status, label]) => (
                <label className="rsvp-choice" key={status}>
                  <input
                    type="radio"
                    name={`${id}-attendance`}
                    checked={draft.status === status}
                    onChange={() =>
                      edit(
                        status === "DECLINED"
                          ? { ...createRsvpDraft(null), status }
                          : {
                              ...draft,
                              status,
                              sessionIds:
                                sessions.length === 1
                                  ? sessions[0]!.ids
                                  : draft.sessionIds,
                            },
                      )
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {accepted && (
            <fieldset
              className="rsvp-group"
              ref={eventsRef}
              tabIndex={-1}
              aria-describedby={
                notice?.section === "events" ? `${id}-error` : undefined
              }
            >
              <legend>Sesi mana yang akan Anda hadiri?</legend>
              {blockedSessions ? (
                <>
                  <p role="status">
                    Sesi pernikahan untuk undangan ini perlu diperiksa. Silakan
                    hubungi kedua mempelai.
                  </p>
                  {contactNeeded ? null : contact}
                </>
              ) : sessions.length === 1 ? (
                <p>
                  Sesi untuk undangan ini: <strong>{sessions[0]!.label}</strong>
                  .
                </p>
              ) : (
                sessions.map((option) => (
                  <label key={option.ids.join(",")} className="rsvp-choice">
                    <input
                      type="radio"
                      name={`${id}-sessions`}
                      checked={session?.ids.join(",") === option.ids.join(",")}
                      onChange={() =>
                        edit({ ...draft, sessionIds: option.ids })
                      }
                    />
                    <span>
                      {option.ids.length === 2 ? "Kedua sesi" : option.label}
                    </span>
                  </label>
                ))
              )}
            </fieldset>
          )}
          {sessionReady && (
            <fieldset
              className="rsvp-group"
              ref={attendeesRef}
              tabIndex={-1}
              aria-describedby={
                notice?.section === "attendees" ? `${id}-error` : undefined
              }
            >
              <legend>Siapa yang akan hadir?</legend>
              {hasAdult && invitation.rules.maxAdditionalChildren > 0 && (
                <p>
                  {namedChildren.length
                    ? "Selain anak yang tertera di undangan, Anda boleh mengajak hingga"
                    : "Jika hadir bersama keluarga, Anda boleh mengajak hingga"}{" "}
                  {invitation.rules.maxAdditionalChildren} anak
                  {namedChildren.length ? " lainnya" : ""}.
                </p>
              )}
              {partyChoices.map(([mode, label]) => (
                <label className="rsvp-choice" key={mode}>
                  <input
                    type="radio"
                    name={`${id}-party`}
                    checked={draft.partyMode === mode}
                    onChange={() =>
                      edit(changePartyMode(draft, invitation, mode))
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
              {draft.partyMode && namedOptions.length > 1 && (
                <fieldset className="rsvp-group">
                  <legend>
                    {draft.partyMode === "FAMILY"
                      ? "Tamu dewasa yang akan hadir"
                      : "Pilih nama tamu yang diundang"}
                  </legend>
                  {namedOptions.map(({ id: inviteeId, fullName }) => (
                    <label className="rsvp-choice" key={inviteeId}>
                      <input
                        type={
                          draft.partyMode === "FAMILY" ? "checkbox" : "radio"
                        }
                        name={`${id}-named`}
                        checked={draft.namedInviteeIds.includes(inviteeId)}
                        onChange={(event) =>
                          edit({
                            ...draft,
                            namedInviteeIds:
                              draft.partyMode === "FAMILY"
                                ? toggleId(
                                    draft.namedInviteeIds,
                                    inviteeId,
                                    event.target.checked,
                                  )
                                : [inviteeId],
                          })
                        }
                      />
                      <span>{fullName}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              {draft.partyMode === "PLUS_ONE" && (
                <p>Undangan ini mencakup satu pendamping tambahan.</p>
              )}
              {draft.partyMode === "FAMILY" && (
                <>
                  {invitation.rules.allowPlusOne && (
                    <label className="rsvp-choice">
                      <input
                        type="checkbox"
                        checked={draft.plusOne}
                        onChange={(event) =>
                          edit({ ...draft, plusOne: event.target.checked })
                        }
                      />
                      <span>Sertakan satu pendamping tambahan</span>
                    </label>
                  )}
                  {childrenAllowed && (
                    <div className="rsvp-companion">
                      {namedChildren.length > 0 && (
                        <label className="rsvp-choice">
                          <input
                            type="checkbox"
                            checked={draft.includeChildren}
                            onChange={(event) =>
                              edit(
                                event.target.checked
                                  ? { ...draft, includeChildren: true }
                                  : {
                                      ...draft,
                                      includeChildren: false,
                                      additionalChildren: 0,
                                      namedInviteeIds:
                                        draft.namedInviteeIds.filter(
                                          (selected) =>
                                            !namedChildren.some(
                                              ({ id }) => id === selected,
                                            ),
                                        ),
                                    },
                              )
                            }
                          />
                          <span>Saya datang bersama anak</span>
                        </label>
                      )}
                      {(namedChildren.length === 0 ||
                        draft.includeChildren) && (
                        <>
                          {namedChildren.length > 0 && (
                            <p>Pilih anak yang akan hadir.</p>
                          )}
                          {namedChildren.map(({ id: inviteeId, fullName }) => (
                            <label key={inviteeId} className="rsvp-choice">
                              <input
                                type="checkbox"
                                checked={draft.namedInviteeIds.includes(
                                  inviteeId,
                                )}
                                onChange={(event) =>
                                  edit({
                                    ...draft,
                                    namedInviteeIds: toggleId(
                                      draft.namedInviteeIds,
                                      inviteeId,
                                      event.target.checked,
                                    ),
                                  })
                                }
                              />
                              <span>{fullName}</span>
                            </label>
                          ))}
                          {invitation.rules.maxAdditionalChildren > 0 && (
                            <>
                              <label className="rsvp-count">
                                <span>
                                  {namedChildren.length
                                    ? "Berapa anak lain yang ikut?"
                                    : "Berapa anak yang ikut?"}
                                </span>
                                <input
                                  type="number"
                                  aria-describedby={`${id}-child-hint`}
                                  min={0}
                                  max={invitation.rules.maxAdditionalChildren}
                                  step={1}
                                  value={
                                    Number.isNaN(draft.additionalChildren)
                                      ? ""
                                      : draft.additionalChildren
                                  }
                                  onChange={(event) =>
                                    edit({
                                      ...draft,
                                      includeChildren: namedChildren.length
                                        ? draft.includeChildren
                                        : event.target.valueAsNumber > 0,
                                      additionalChildren:
                                        event.target.valueAsNumber,
                                    })
                                  }
                                />
                              </label>
                              <p id={`${id}-child-hint`}>
                                {namedChildren.length
                                  ? "Anak yang namanya sudah dipilih tidak perlu dihitung lagi."
                                  : "Jika tidak membawa anak, isi 0."}
                              </p>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </fieldset>
          )}
          {partyReady && (
            <>
              {dietaryField}
              <section
                className="rsvp-attendance-summary"
                aria-labelledby={`${id}-attendance-summary`}
              >
                <header className="rsvp-summary-heading">
                  <h3 id={`${id}-attendance-summary`}>Acara pilihan Anda</h3>
                </header>
                <div className="rsvp-summary-details">
                  <ul role="list" aria-labelledby={`${id}-attendance-summary`}>
                    {sessions
                      .filter(
                        ({ ids }) =>
                          ids.length === 1 &&
                          ids.some((eventId) => session.ids.includes(eventId)),
                      )
                      .map(({ ids, label }) => (
                        <li key={ids[0]}>{label}</li>
                      ))}
                  </ul>
                </div>
              </section>
            </>
          )}
          {submitButton}
        </fieldset>
      )}
      {editing ? (
        <button
          type="button"
          className="rsvp-submit rsvp-cancel"
          disabled={pending}
          onClick={() => {
            setDraft(createRsvpDraft(canonical));
            setPreserveAttendance(false);
            setReplacing(false);
            setEditing(false);
            setValidation(null);
            setFeedback(null);
          }}
        >
          Batal
        </button>
      ) : null}
    </form>
  );
}

function RsvpContact({ phone }: { phone: string | null }) {
  const links = rsvpContactLinks(phone);
  if (!links) return null;
  return (
    <div className="rsvp-contact">
      <a className="rsvp-submit" href={links.app}>
        Hubungi pengantin
      </a>
      <p>
        WhatsApp tidak terbuka?{" "}
        <a
          href={links.web}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          Buka WhatsApp Web
        </a>
      </p>
    </div>
  );
}

function toggleId(ids: string[], id: string, checked: boolean) {
  return checked ? [...ids, id] : ids.filter((item) => item !== id);
}

function SavedAttendance({
  invitation,
  rsvp,
}: {
  invitation: RsvpInvitation;
  rsvp: NonNullable<PublicRsvpReadResponse["rsvp"]>;
}) {
  return (
    <>
      <ul className="rsvp-saved-sessions" role="list">
        {rsvp.eventSelections
          .filter(({ attending }) => attending)
          .map(({ eventId }) => {
            const event = invitation.events.find(({ id }) => id === eventId);
            return (
              <li key={eventId}>
                <strong>{event?.name ?? "Sesi pernikahan"}</strong>
                {event?.schedule ? <span>{event.schedule}</span> : null}
              </li>
            );
          })}
      </ul>
      {rsvp.dietaryNotes && (
        <p className="rsvp-saved-dietary">
          Catatan makanan: {rsvp.dietaryNotes}
        </p>
      )}
    </>
  );
}
