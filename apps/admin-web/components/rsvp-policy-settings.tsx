"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
  const initialInput = useRef<HTMLInputElement>(null);
  const finalInput = useRef<HTMLInputElement>(null);
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    void rsvpPolicy().then((result) => {
      if (!active) return;
      if (result.kind === "ok") {
        setPolicy(result.data);
        setLate(result.data.allowLateEdits);
        setInitialEdit(undefined);
        setFinalEdit(undefined);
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
      csrfToken,
    );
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
        "Penyimpanan belum dapat dipastikan. Muat ulang dan periksa pengaturan yang tersimpan sebelum mencoba lagi.",
      );
    }
  }

  return (
    <section className="import-panel" aria-labelledby="rsvp-policy-title">
      <h2 id="rsvp-policy-title">Pengaturan RSVP</h2>
      <p>
        Semua waktu menggunakan WIB. Undangan yang memiliki batas waktu khusus
        mengikuti batas tersebut. Undangan lainnya mengikuti batas waktu bawaan
        pernikahan.
      </p>
      {policy ? (
        <>
          <form onSubmit={(event) => void submit(event)} noValidate>
            <fieldset disabled={pending}>
              <legend>Batas waktu RSVP daring</legend>
              <label>
                Batas waktu RSVP awal (WIB)
                <input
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
              </label>{" "}
              <button
                type="button"
                onClick={() => setInitialEdit({ kind: "clear", input: "" })}
              >
                Hapus batas waktu awal
              </button>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={late}
                  onChange={(event) => setLate(event.currentTarget.checked)}
                />
                Izinkan tamu yang sudah menjawab untuk mengubah RSVP setelah
                batas waktu awal
              </label>
              {late && (
                <>
                  <label>
                    Batas akhir perubahan RSVP (WIB)
                    <input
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
                  </label>{" "}
                  <button
                    type="button"
                    onClick={() => setFinalEdit({ kind: "clear", input: "" })}
                  >
                    Hapus batas akhir perubahan
                  </button>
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
              <button type="submit">
                {pending ? "Menyimpan…" : "Simpan pengaturan RSVP"}
              </button>
            </fieldset>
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
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setPolicy(undefined);
          setFeedback("");
          setReload((value) => value + 1);
        }}
      >
        Muat ulang pengaturan
      </button>
    </section>
  );
}
