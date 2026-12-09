"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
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
import { FORBIDDEN, SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { currentSession } from "../src/auth/browser-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldLabel, FieldLegend, FieldSet } from "./ui/field";

const saveFailures: Record<string, string> = {
  CONFLICT:
    "Pengaturan RSVP telah diubah di tempat lain. Muat ulang pengaturan sebelum menyimpan lagi.",
  VALIDATION_ERROR:
    "Pengaturan RSVP ditolak. Periksa kembali batas waktu yang diisi.",
  FORBIDDEN,
};

const wib = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export function RsvpPolicySettings({ csrfToken }: { csrfToken: string }) {
  const [policy, setPolicy] = useState<RsvpPolicy>();
  const [late, setLate] = useState(false);
  const [initialEdit, setInitialEdit] = useState<WibMinuteEdit>();
  const [finalEdit, setFinalEdit] = useState<WibMinuteEdit>();
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const [csrf, setCsrf] = useState(csrfToken);
  const initialInput = useRef<HTMLInputElement>(null);
  const finalInput = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const lateId = useId();

  useEffect(() => {
    let active = true;
    void rsvpPolicy().then((result) => {
      if (!active) return;
      if (result.kind === "ok") {
        setPolicy(result.data);
        setLate(result.data.allowLateEdits);
        setInitialEdit(undefined);
        setFinalEdit(undefined);
      } else if (result.code === "UNAUTHENTICATED") {
        window.location.replace(SESSION_ENDED_PATH);
      } else {
        setFeedback(
          "Pengaturan RSVP gagal dimuat. Muat ulang pengaturan untuk mencoba lagi.",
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
        "Lengkapi tanggal dan waktu dalam WIB atau gunakan tombol Hapus untuk mengosongkan batas waktu.",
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
        "Atur batas waktu RSVP bawaan agar sama dengan atau lebih awal dari batas akhir perubahan.",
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
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (result.kind === "error" && result.code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated") {
        window.location.replace(SESSION_ENDED_PATH);
        return;
      }
      if (session.kind === "authenticated") {
        setCsrf(session.auth.csrfToken);
        locked.current = false;
        setPending(false);
        setFeedback("Sesi diperbarui. Simpan pengaturan RSVP sekali lagi.");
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
      setFeedback("Pengaturan RSVP tersimpan.");
    } else {
      setFeedback(
        saveFailures[result.code] ??
          "Penyimpanan belum dapat dipastikan. Muat ulang dan periksa pengaturan yang tersimpan sebelum mencoba lagi.",
      );
    }
  }

  return (
    <Card aria-labelledby="rsvp-policy-title">
      <h2 id="rsvp-policy-title">Pengaturan RSVP</h2>
      <p>
        Semua waktu menggunakan WIB. Undangan yang memiliki batas waktu khusus
        mengikuti batas tersebut. Undangan lainnya mengikuti batas waktu bawaan
        pernikahan.
      </p>
      {policy ? (
        <>
          <form onSubmit={(event) => void submit(event)} noValidate>
            <FieldSet disabled={pending}>
              <FieldLegend>Batas waktu RSVP daring</FieldLegend>
              <Label>
                Batas waktu RSVP awal (WIB)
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
                Hapus batas waktu awal
              </Button>
              <Field orientation="horizontal">
                <Checkbox
                  checked={late}
                  id={lateId}
                  onCheckedChange={(checked) => setLate(checked === true)}
                />
                <FieldLabel htmlFor={lateId}>
                  Izinkan tamu yang sudah menjawab untuk mengubah RSVP setelah
                  batas waktu awal
                </FieldLabel>
              </Field>
              {late && (
                <>
                  <Label>
                    Batas akhir perubahan RSVP (WIB)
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
                    Hapus batas akhir perubahan
                  </Button>
                  <p>
                    Kosongkan agar tamu yang sudah menjawab dapat mengubah RSVP
                    tanpa batas waktu. Jika batas awal suatu undangan lebih
                    lambat dari batas akhir perubahan ini, tamu tetap dapat
                    menjawab hingga batas awal undangannya.
                  </p>
                </>
              )}
              <p>
                Pada hari pernikahan, tamu mengisi buku tamu fisik. RSVP tetap
                terkunci untuk undangan yang sudah memiliki catatan kehadiran
                digital.
              </p>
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
            <p>Semua undangan aktif mengikuti batas waktu bawaan pernikahan.</p>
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
