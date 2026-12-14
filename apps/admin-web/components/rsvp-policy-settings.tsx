"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  readWibMinuteAtSave,
  readWibMinuteEdit,
  toWibMinute,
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
import { Input } from "./ui/input";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";

const saveFailures: Record<string, string> = {
  CONFLICT:
    "Data ini baru diubah di tempat lain. Muat ulang pengaturan, lalu ulangi perubahan Anda.",
  VALIDATION_ERROR:
    "Tidak dapat menyimpan karena batas waktunya tidak valid. Periksa lagi isiannya.",
  FORBIDDEN,
};

const wib = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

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
  const initialInput = useRef<HTMLInputElement>(null);
  const finalInput = useRef<HTMLInputElement>(null);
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || locked.current) return;
    const initial = readWibMinuteAtSave(
      initialInput.current,
      policy.initialDeadlineAt,
      initialEdit,
    );
    const final = late
      ? readWibMinuteAtSave(
          finalInput.current,
          policy.finalEditDeadlineAt,
          finalEdit,
        )
      : undefined;
    if (initial?.kind === "invalid" || final?.kind === "invalid") {
      setFeedback(
        "Isi tanggal dan waktu lengkap dalam WIB, atau kosongkan batas waktunya.",
      );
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
          "Penyimpanan belum dapat dipastikan. Muat ulang pengaturan untuk melihat data terbaru.",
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
          Semua waktu dalam WIB. Undangan dengan batas waktu khusus mengikuti
          batasnya sendiri; undangan lain mengikuti batas waktu umum.
        </CardDescription>
      </CardHeader>
      {policy ? (
        <>
          <form onSubmit={(event) => void submit(event)} noValidate>
            <FieldSet disabled={pending}>
              <FieldLegend className="sr-only">Batas waktu RSVP</FieldLegend>
              <Label>
                Batas waktu umum (WIB)
                <Input
                  type="datetime-local"
                  step={60}
                  ref={initialInput}
                  value={
                    initialEdit?.input ?? toWibMinute(policy.initialDeadlineAt)
                  }
                  onChange={(event) =>
                    setInitialEdit(readWibMinuteEdit(event.currentTarget))
                  }
                />
              </Label>{" "}
              <Button
                variant="ghost"
                type="button"
                onClick={() => setInitialEdit({ kind: "clear", input: "" })}
              >
                Kosongkan batas waktu umum
              </Button>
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
                  <Label>
                    Batas waktu perubahan RSVP (WIB)
                    <Input
                      type="datetime-local"
                      step={60}
                      ref={finalInput}
                      value={
                        finalEdit?.input ??
                        toWibMinute(policy.finalEditDeadlineAt)
                      }
                      onChange={(event) =>
                        setFinalEdit(readWibMinuteEdit(event.currentTarget))
                      }
                    />
                  </Label>{" "}
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => setFinalEdit({ kind: "clear", input: "" })}
                  >
                    Kosongkan batas waktu perubahan
                  </Button>
                  <p>
                    Kosongkan agar tamu yang sudah menjawab dapat mengubah RSVP
                    tanpa batas waktu. Jika batas waktu khusus suatu undangan
                    lebih lambat, tamu tetap dapat menjawab hingga batas waktu
                    undangannya.
                  </p>
                </>
              )}
              <Button type="submit">
                {pending ? "Menyimpan…" : "Simpan pengaturan RSVP"}
              </Button>
            </FieldSet>
          </form>
          <h3>
            Undangan aktif dengan batas waktu khusus (
            {policy.activeExceptionCount})
          </h3>
          {policy.activeExceptions.length ? (
            <ul>
              {policy.activeExceptions.map((invitation) => (
                <li key={invitation.id}>
                  <Link href={`/invitations/${invitation.id}/edit`}>
                    {invitation.displayName}
                  </Link>
                  {" · "}
                  {wib.format(new Date(invitation.rsvpDeadlineAt))} WIB
                </li>
              ))}
            </ul>
          ) : (
            <p>Semua undangan aktif mengikuti batas waktu umum.</p>
          )}
          {policy.activeExceptionCount > policy.activeExceptions.length && (
            <p>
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
