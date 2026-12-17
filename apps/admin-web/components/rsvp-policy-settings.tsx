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
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "./ui/field";
import { FormActions } from "./ui/form-actions";
import { WibDateTimeField } from "./wib-date-time-field";

const saveFailures: Record<string, string> = {
  CONFLICT:
    "Data ini sudah berubah. Muat ulang pengaturan untuk melihat versi terbaru, lalu ulangi perubahan Anda.",
  VALIDATION_ERROR:
    "Tidak dapat menyimpan karena batas waktunya tidak valid. Periksa lagi isiannya.",
  FORBIDDEN,
};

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
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const [csrf, setCsrf] = useState(csrfToken);
  useDraftProtection(
    initialEdit !== undefined ||
      finalEdit !== undefined ||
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
      } else if (result.code === "UNAUTHENTICATED") {
        sessionEnded();
      } else {
        setFeedback(
          "Belum dapat memuat pengaturan RSVP. Muat ulang pengaturan.",
        );
      }
    });
    return () => {
      active = false;
    };
  }, [reload]);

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
    locked.current = true;
    setPending(true);
    const result = await saveRsvpPolicy(
      {
        initialDeadlineAt,
        finalEditDeadlineAt,
        allowLateEdits: late,
        expectedVersion: policy.version,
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
        setFeedback("Halaman diperbarui. Simpan sekali lagi.");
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
      setFeedback("");
      toast.success("Pengaturan RSVP disimpan.");
    } else {
      setFeedback(
        saveFailures[result.code] ??
          "Pengaturan mungkin sudah tersimpan. Muat ulang pengaturan untuk memeriksanya sebelum mencoba lagi.",
      );
    }
  }

  return (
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
                <FieldLegend variant="label">Izin ubah jawaban</FieldLegend>
                <Field orientation="horizontal">
                  <Checkbox
                    checked={late}
                    id={lateId}
                    onCheckedChange={(checked) => setLate(checked === true)}
                  />
                  <FieldLabel htmlFor={lateId}>
                    Izinkan tamu yang sudah menjawab mengubah RSVP setelah batas
                    waktu umum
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
                      Kosongkan agar tamu dapat mengubah jawaban kapan saja.
                      Batas khusus yang lebih lambat tetap berlaku.
                    </p>
                  </>
                )}
              </FieldSet>
              <FormActions>
                <Button type="submit">
                  {pending ? "Menyimpan…" : "Simpan pengaturan RSVP"}
                </Button>
              </FormActions>
            </FieldSet>
          </form>
          <h3 className="text-sm font-semibold">
            Undangan aktif dengan batas waktu khusus (
            {policy.activeExceptionCount})
          </h3>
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
        </>
      ) : feedback ? null : (
        <p role="status">Memuat pengaturan RSVP…</p>
      )}
      {feedback && <p role="status">{feedback}</p>}
      <Button
        variant="secondary"
        type="button"
        className="self-start"
        disabled={pending}
        onClick={() => {
          setPolicy(undefined);
          setFeedback("");
          setReload((value) => value + 1);
        }}
      >
        Muat ulang pengaturan
      </Button>
    </Card>
  );
}
