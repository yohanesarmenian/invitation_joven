"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  formatWib,
  wibMinuteError,
  wibMinuteTimestamp,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import {
  rsvpPolicy,
  saveRsvpPolicy,
  type RsvpPolicy,
} from "../src/reports/client";
import { FORBIDDEN, SAVE_AFTER_SIGN_IN } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import { useDraftProtection } from "../src/auth/draft-protection";
import { currentSession } from "../src/auth/browser-client";
import { displayPhone, plausiblePhone } from "../src/invitations/phone";
import { ActionFeedback } from "./action-feedback";
import { LoadError } from "./page-error";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "./ui/field";
import { FormActions } from "./ui/form-actions";
import { Input } from "./ui/input";
import { WibDateTimeField } from "./wib-date-time-field";

const saveFailures: Record<string, string> = {
  CONFLICT:
    "Data ini sudah berubah. Muat ulang pengaturan untuk melihat versi terbaru, lalu ulangi perubahan Anda.",
  VALIDATION_ERROR:
    "Tidak dapat menyimpan karena batas waktunya tidak valid. Periksa lagi isiannya.",
  FORBIDDEN,
};
const UNCERTAIN =
  "Pengaturan mungkin sudah tersimpan. Muat ulang pengaturan untuk memeriksanya sebelum mencoba lagi.";
const SAVE_AGAIN = "Halaman diperbarui. Simpan sekali lagi.";
const PHONE_ERROR = "Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.";

export function RsvpPolicySettings({
  csrfToken,
  initial,
}: {
  csrfToken: string;
  /** Server-read policy; when set, the first browser read is skipped. */
  initial?: RsvpPolicy;
}) {
  const [policy, setPolicy] = useState(initial);
  const [late, setLate] = useState(initial?.allowLateEdits ?? false);
  const [initialEdit, setInitialEdit] = useState<WibMinuteEdit>();
  const [finalEdit, setFinalEdit] = useState<WibMinuteEdit>();
  const [feedback, setFeedback] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const [csrf, setCsrf] = useState(csrfToken);
  // undefined = untouched, so a save never resends the stored contact.
  const [phone, setPhone] = useState<string>();
  const [phoneConsent, setPhoneConsent] = useState(false);
  const [phoneIssue, setPhoneIssue] = useState<"" | "invalid" | "consent">("");
  const savedPhone = displayPhone(policy?.rsvpContactPhone);
  const phoneDraft = phone?.trim();
  const phoneChanged = phoneDraft !== undefined && phoneDraft !== savedPhone;
  const newPublicPhone = phoneChanged && phoneDraft !== "";
  const phoneLooksWrong = newPublicPhone && !plausiblePhone(phoneDraft);
  useDraftProtection(
    initialEdit !== undefined ||
      finalEdit !== undefined ||
      phoneChanged ||
      (!!policy && late !== policy.allowLateEdits),
  );
  const locked = useRef(false);
  const lateId = useId();
  // A ref, not a flag: StrictMode re-runs the effect and must skip it again.
  const skip = useRef(initial ? 0 : -1);

  useEffect(() => {
    if (reload === skip.current) return;
    skip.current = -1;
    let active = true;
    void rsvpPolicy().then((result) => {
      if (!active) return;
      if (result.kind === "ok") {
        setPolicy(result.data);
        setLate(result.data.allowLateEdits);
        setInitialEdit(undefined);
        setFinalEdit(undefined);
        setPhone(undefined);
        setPhoneConsent(false);
        setPhoneIssue("");
      } else if (result.code === "UNAUTHENTICATED") {
        sessionEnded();
      } else {
        setLoadFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [reload]);

  function reloadPolicy() {
    setPolicy(undefined);
    setFeedback("");
    setLoadFailed(false);
    setReload((value) => value + 1);
  }

  // Only a lost or conflicting save needs a fresh read before trying again.
  const reloadable =
    feedback === UNCERTAIN || feedback === saveFailures.CONFLICT;
  const feedbackTone =
    reloadable || feedback === SAVE_AGAIN || feedback === SAVE_AFTER_SIGN_IN
      ? "warning"
      : "error";

  // Field text appears only after a save attempt, like the shared notice.
  const timeError = (edit?: WibMinuteEdit) =>
    feedback === wibMinuteError && edit?.kind === "invalid"
      ? wibMinuteError
      : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || locked.current) return;
    const initial = initialEdit;
    const final = late ? finalEdit : undefined;
    if (initial?.kind === "invalid" || final?.kind === "invalid") {
      setFeedback(wibMinuteError);
      return;
    }
    const initialDeadlineAt = wibMinuteTimestamp(
      policy.initialDeadlineAt,
      initial,
      null,
    );
    const finalEditDeadlineAt = late
      ? wibMinuteTimestamp(policy.finalEditDeadlineAt, final, null)
      : null;
    if (
      finalEditDeadlineAt &&
      (!initialDeadlineAt || finalEditDeadlineAt < initialDeadlineAt)
    ) {
      setFeedback(
        "Isi batas waktu umum yang sama dengan atau lebih awal dari batas waktu perubahan.",
      );
      return;
    }
    // A mistyped number is flagged first: consent to show it would be moot.
    if (phoneLooksWrong || (newPublicPhone && !phoneConsent)) {
      setPhoneIssue(phoneLooksWrong ? "invalid" : "consent");
      setFeedback("Periksa kolom yang ditandai.");
      document
        .getElementById(
          phoneLooksWrong ? "rsvpContactPhone" : "rsvpContactConsent",
        )
        ?.focus();
      return;
    }
    setPhoneIssue("");
    locked.current = true;
    setPending(true);
    const result = await saveRsvpPolicy(
      {
        initialDeadlineAt,
        finalEditDeadlineAt,
        allowLateEdits: late,
        expectedVersion: policy.version,
        // Omitted keeps the saved contact; null removes it.
        ...(phoneChanged && { rsvpContactPhone: phoneDraft || null }),
      },
      csrf,
    );
    if (result.kind === "error" && result.code === "UNAUTHENTICATED") {
      locked.current = false;
      setPending(false);
      setFeedback(SAVE_AFTER_SIGN_IN);
      sessionEnded();
      return;
    }
    if (result.kind === "error" && result.code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated") {
        locked.current = false;
        setPending(false);
        setFeedback(SAVE_AFTER_SIGN_IN);
        sessionEnded();
        return;
      }
      if (session.kind === "authenticated") {
        setCsrf(session.auth.csrfToken);
        locked.current = false;
        setPending(false);
        setFeedback(SAVE_AGAIN);
        return;
      }
    }
    locked.current = false;
    setPending(false);
    if (result.kind === "ok") {
      setPolicy(result.data);
      setLate(result.data.allowLateEdits);
      setInitialEdit(undefined);
      setFinalEdit(undefined);
      setPhone(undefined);
      setPhoneConsent(false);
      setFeedback("");
      toast.success("Pengaturan RSVP disimpan.");
    } else if (
      result.code === "VALIDATION_ERROR" &&
      result.field === "rsvpContactPhone"
    ) {
      setPhoneIssue("invalid");
      setFeedback("Periksa kolom yang ditandai.");
    } else {
      setFeedback(saveFailures[result.code] ?? UNCERTAIN);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card aria-labelledby="rsvp-policy-title" className="flex flex-col gap-4">
        <CardHeader>
          <CardTitle asChild className="text-base">
            <h2 id="rsvp-policy-title">Batas waktu RSVP</h2>
          </CardTitle>
          <CardDescription>
            Waktu dalam WIB. Batas khusus per undangan tetap berlaku.
          </CardDescription>
        </CardHeader>
        {policy ? (
          <>
            <form onSubmit={(event) => void submit(event)} noValidate>
              <FieldSet disabled={pending}>
                <FieldLegend className="sr-only">Batas waktu RSVP</FieldLegend>
                <WibDateTimeField
                  key={`initial-${policy.version}`}
                  label="Batas waktu umum (WIB)"
                  clearLabel="Kosongkan batas waktu umum"
                  original={policy.initialDeadlineAt}
                  edit={initialEdit}
                  onEdit={setInitialEdit}
                  error={timeError(initialEdit)}
                />
                {/* Late edits are a separate permission, not part of the deadline itself. */}
                <FieldSeparator />
                <FieldSet>
                  <FieldLegend variant="label">Izin ubah RSVP</FieldLegend>
                  <Field orientation="horizontal">
                    <Checkbox
                      checked={late}
                      id={lateId}
                      onCheckedChange={(checked) => setLate(checked === true)}
                    />
                    <FieldLabel htmlFor={lateId}>
                      Izinkan tamu yang sudah menjawab mengubah RSVP setelah
                      batas waktu umum
                    </FieldLabel>
                  </Field>
                  {late && (
                    <>
                      <WibDateTimeField
                        key={`final-${policy.version}`}
                        label="Batas waktu perubahan RSVP (WIB)"
                        clearLabel="Kosongkan batas waktu perubahan"
                        original={policy.finalEditDeadlineAt}
                        edit={finalEdit}
                        onEdit={setFinalEdit}
                        error={timeError(finalEdit)}
                      />
                      <p className="text-sm text-muted-foreground">
                        Kosongkan agar tamu dapat mengubah RSVP kapan saja.
                        Batas khusus yang lebih lambat tetap berlaku.
                      </p>
                    </>
                  )}
                </FieldSet>
                <FieldSeparator />
                <FieldSet>
                  <FieldLegend variant="label">
                    Kontak saat RSVP ditutup
                  </FieldLegend>
                  <Field data-invalid={phoneIssue === "invalid" || undefined}>
                    <FieldLabel htmlFor="rsvpContactPhone">
                      Nomor WhatsApp kontak (opsional)
                    </FieldLabel>
                    <FieldDescription id="rsvpContactPhone-help">
                      Nomor ini terlihat oleh setiap tamu yang memiliki tautan
                      undangan. Gunakan nomor yang boleh dibagikan. Kosongkan
                      untuk menonaktifkan kontak.
                    </FieldDescription>
                    <Input
                      id="rsvpContactPhone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      placeholder="0812… atau +65…"
                      value={phone ?? savedPhone}
                      onChange={(event) => {
                        setPhone(event.target.value);
                        setPhoneConsent(false);
                        if (phoneIssue === "invalid") setPhoneIssue("");
                      }}
                      onBlur={(event) => {
                        // Leaving for Simpan: submit flags it; an error here would shift the button mid-click.
                        const next = event.relatedTarget as HTMLElement | null;
                        if (
                          phoneLooksWrong &&
                          next?.getAttribute("type") !== "submit"
                        )
                          setPhoneIssue("invalid");
                      }}
                      aria-invalid={phoneIssue === "invalid"}
                      aria-describedby={
                        phoneIssue === "invalid"
                          ? "rsvpContactPhone-help rsvpContactPhone-error"
                          : "rsvpContactPhone-help"
                      }
                    />
                    {phoneIssue === "invalid" && (
                      <FieldError id="rsvpContactPhone-error" role={undefined}>
                        {PHONE_ERROR}
                      </FieldError>
                    )}
                  </Field>
                  {newPublicPhone && (
                    <Field
                      orientation="horizontal"
                      data-invalid={phoneIssue === "consent" || undefined}
                    >
                      <Checkbox
                        id="rsvpContactConsent"
                        checked={phoneConsent}
                        aria-invalid={phoneIssue === "consent"}
                        aria-describedby={
                          phoneIssue === "consent"
                            ? "rsvpContactConsent-error"
                            : undefined
                        }
                        onCheckedChange={(checked) => {
                          setPhoneConsent(checked === true);
                          if (checked === true) setPhoneIssue("");
                        }}
                      />
                      <FieldContent>
                        <FieldLabel htmlFor="rsvpContactConsent">
                          Tampilkan nomor ini kepada tamu
                        </FieldLabel>
                        {phoneIssue === "consent" && (
                          <FieldError
                            id="rsvpContactConsent-error"
                            role={undefined}
                          >
                            Centang untuk menyetujui nomor ini ditampilkan, atau
                            kosongkan nomornya.
                          </FieldError>
                        )}
                      </FieldContent>
                    </Field>
                  )}
                </FieldSet>
                <ActionFeedback
                  tone={feedbackTone}
                  className="my-0"
                  action={
                    reloadable && (
                      <Button
                        size="sm"
                        variant="secondary"
                        type="button"
                        disabled={pending}
                        onClick={reloadPolicy}
                      >
                        Muat ulang pengaturan
                      </Button>
                    )
                  }
                >
                  {feedback}
                </ActionFeedback>
                <FormActions>
                  <Button type="submit">
                    {pending ? "Menyimpan…" : "Simpan pengaturan RSVP"}
                  </Button>
                </FormActions>
              </FieldSet>
            </form>
          </>
        ) : loadFailed ? (
          <LoadError subject="pengaturan RSVP" retry={reloadPolicy} />
        ) : (
          <p role="status">Memuat pengaturan RSVP…</p>
        )}
      </Card>
      {/* Read-only, so it sits apart from the form and its save button. */}
      {policy && (
        <Card
          aria-labelledby="rsvp-exceptions-title"
          className="flex flex-col gap-4"
        >
          <CardHeader>
            <CardTitle asChild className="text-base">
              <h2 id="rsvp-exceptions-title">
                Undangan aktif dengan batas waktu khusus (
                {policy.activeExceptionCount})
              </h2>
            </CardTitle>
          </CardHeader>
          {policy.activeExceptions.length ? (
            <ul className="text-sm">
              {policy.activeExceptions.map((invitation) => (
                <li key={invitation.id}>
                  <Link href={`/invitations/${invitation.id}/edit`}>
                    {invitation.displayName}
                  </Link>
                  {" · "}
                  {formatWib(invitation.rsvpDeadlineAt)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Semua undangan aktif mengikuti batas waktu umum.
            </p>
          )}
          {policy.activeExceptionCount > policy.activeExceptions.length && (
            <p className="text-sm text-muted-foreground">
              Menampilkan {policy.activeExceptions.length} undangan pertama.{" "}
              <Link href="/invitations">Lihat undangan</Link>
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
