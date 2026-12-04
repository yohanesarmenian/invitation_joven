"use client";
import { ActionFeedback } from "./action-feedback";
import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  commitImport,
  downloadGuestWorkbook,
  validateImport,
} from "../src/imports/client";
import {
  commitPayload,
  frozen,
  importReducer,
  initialImportState,
} from "../src/imports/state";
import { fileProblem, importTemplate } from "../src/imports/template";
import { ImportPreview } from "./import-preview";

const sessionKey = (name: string) =>
  name.normalize("NFKC").trim().toLocaleLowerCase("id-ID");

export function GuestImport({
  csrfToken,
  eventSlugs,
  sessionNames,
  deadlineHint,
}: {
  csrfToken: string;
  eventSlugs: string[] | null;
  sessionNames: { name: string; slug: string }[];
  deadlineHint: string;
}) {
  const sessionOptions = sessionNames.map((event) => {
    const key = sessionKey(event.name);
    const ambiguous =
      key === "kedua sesi" ||
      sessionNames.some(
        (other) => other.slug !== event.slug && sessionKey(other.name) === key,
      );
    return ambiguous
      ? event.name.trim() + " (" + event.slug + ")"
      : event.name.trim();
  });
  const router = useRouter();
  const [state, dispatch] = useReducer(importReducer, initialImportState);
  const token = useRef(csrfToken);
  const busy = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [expired, setExpired] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  useEffect(() => {
    if (!state.preview) return;
    const deadline = Date.parse(state.preview.expiresAt);
    const check = () => setExpired(Date.now() >= deadline);
    const timer = setInterval(check, 1000);
    const immediate = setTimeout(check, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(immediate);
    };
  }, [state.preview]);
  useEffect(() => {
    if (
      ["PREVIEW_READY", "FAILURE", "SUCCESS", "COMMIT_UNCERTAIN"].includes(
        state.stage,
      )
    )
      outcome.current?.focus();
  }, [state.stage]);
  const locked = frozen(state);
  const canCommit =
    state.stage === "PREVIEW_READY" && !expired && state.selected.length > 0;
  async function validate() {
    if (busy.current || locked || !state.file || fileProblem(state.file))
      return;
    busy.current = true;
    setExpired(false);
    dispatch({ type: "validate" });
    try {
      const result = await validateImport(state.file, token.current);
      if (result.kind === "session-ended") {
        router.replace(SESSION_ENDED_PATH);
        router.refresh();
        return;
      }
      if (result.kind === "csrf") token.current = result.csrfToken;
      if (result.kind === "preview")
        dispatch({ type: "preview", preview: result.preview });
      else dispatch({ type: "failure", message: result.message });
    } finally {
      busy.current = false;
    }
  }
  function closeConfirmation() {
    if (busy.current) return;
    dialog.current?.close();
    setConfirming(false);
    // The trigger is re-enabled by React after the dialog state update.
    requestAnimationFrame(() => {
      if (!busy.current) review.current?.focus();
    });
  }
  async function commit(recovery: boolean) {
    if (busy.current) return;
    const body =
      recovery && state.stage === "COMMIT_UNCERTAIN"
        ? state.saved
        : !recovery && confirming
          ? commitPayload(state)
          : null;
    if (!body) {
      closeConfirmation();
      return;
    }
    busy.current = true;
    dispatch({ type: "commit", body });
    try {
      const result = await commitImport(body, token.current);
      if (result.kind === "csrf") token.current = result.csrfToken;
      dialog.current?.close();
      setConfirming(false);
      dispatch({ type: "result", result, recovery });
      if (result.kind === "session-ended") {
        router.replace(SESSION_ENDED_PATH);
        router.refresh();
      }
    } finally {
      busy.current = false;
    }
  }
  function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadExcel(simple: boolean) {
    setDownloading(true);
    setDownloadError(null);
    try {
      const result = await downloadGuestWorkbook(simple);
      if (result.kind === "workbook") {
        download(
          result.blob,
          simple ? "daftar-tamu.xlsx" : "guest-import-template.xlsx",
        );
      } else if (result.kind === "session-ended") {
        router.replace(SESSION_ENDED_PATH);
        router.refresh();
      } else {
        setDownloadError(result.message);
      }
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="guest-import" data-state={state.stage}>
      <section
        className="import-panel"
        aria-labelledby="template-title"
        hidden={
          state.preview?.templateVersion === 3 && state.stage !== "FAILURE"
        }
      >
        <h2 id="template-title">1. Siapkan berkas</h2>
        {eventSlugs?.length === 0 ? (
          <p>
            Aktifkan minimal satu sesi pernikahan di{" "}
            <Link href="/events">Acara</Link> untuk mengunduh templat Excel.
          </p>
        ) : (
          <button
            type="button"
            className="invitation-primary"
            onClick={() => downloadExcel(true)}
            disabled={downloading}
          >
            {downloading
              ? "Menyiapkan templat Excel…"
              : "Unduh Excel sederhana"}
          </button>
        )}
        <button
          type="button"
          className="invitation-secondary"
          disabled={!sessionNames.length}
          onClick={() =>
            download(
              new Blob(
                [
                  "\uFEFFNama di undangan,Nama tamu,Sesi,Sesi kedua,Kategori,Pendamping,Tambahan anak\r\n",
                ],
                { type: "text/csv;charset=utf-8" },
              ),
              "daftar-tamu.csv",
            )
          }
        >
          Unduh CSV sederhana
        </button>
        <div aria-live="polite">{downloadError}</div>
        <p>
          Isi satu baris per orang. Tulis nama di undangan untuk memulai
          keluarga baru. Untuk menambahkan orang ke keluarga di atasnya,
          kosongkan nama di undangan dan sesi.
        </p>
        <details>
          <summary>Lihat contoh dan pilihan sesi</summary>
          <table className="guest-list-example">
            <caption>Contoh undangan untuk keluarga dan perorangan</caption>
            <thead>
              <tr>
                <th>Nama di undangan</th>
                <th>Nama tamu</th>
                <th>Sesi</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Keluarga Bima</td>
                <td>Bima</td>
                <td>
                  {sessionNames.length === 2
                    ? "Kedua sesi"
                    : (sessionOptions[0] ?? "Nama sesi")}
                </td>
              </tr>
              <tr>
                <td aria-label="Kosong"></td>
                <td>Sari</td>
                <td aria-label="Mengikuti keluarga"></td>
              </tr>
              <tr>
                <td>Rina</td>
                <td>Rina</td>
                <td>{sessionOptions[0] ?? "Nama sesi"}</td>
              </tr>
            </tbody>
          </table>
          <p>
            Pilihan sesi: {sessionOptions.join(", ") || "Belum tersedia"}
            {sessionNames.length === 2 ? " atau Kedua sesi" : ""}. Jika hanya
            ada satu sesi, kolom Sesi boleh kosong. Untuk memilih dua sesi
            tertentu, gunakan Sesi dan Sesi kedua.
          </p>
          <p>
            Kategori kosong berarti dewasa. Tulis Anak untuk anak yang namanya
            tercantum. Pilihan pendamping (Ya/Tidak) dan jumlah anak tambahan
            cukup diisi di baris pertama keluarga.
          </p>
        </details>
        <p className="hint">
          <strong>RSVP mengikuti pengaturan pernikahan.</strong> Tanggal yang
          diminta dalam undangan Jo &amp; Venta adalah 25 Desember 2026.{" "}
          {deadlineHint}
        </p>
        <details>
          <summary>Format CSV dan XLSX lama</summary>
          <button
            type="button"
            className="invitation-secondary"
            disabled={downloading}
            onClick={() => downloadExcel(false)}
          >
            Unduh templat Excel lama
          </button>
          <button
            type="button"
            className="invitation-secondary"
            onClick={() =>
              download(
                new Blob([importTemplate(eventSlugs ?? [])], {
                  type: "text/csv;charset=utf-8",
                }),
                "invitation-import-template.csv",
              )
            }
          >
            Unduh templat CSV
          </button>

          <p>
            Pertahankan nama kolom templat. Isi allowPlusOne dengan true atau
            false, dan maxAdditionalChildren dengan bilangan bulat nol atau
            lebih. Batas waktu opsional menggunakan teks YYYY-MM-DD HH:mm dalam
            WIB.
          </p>
          <p>
            Kolom invitees berisi array JSON. Gunakan kategori ADULT atau CHILD
            dan label opsional. Contoh format:
          </p>
          <code className="import-example">
            {'[{"fullName":"Example Adult","category":"ADULT","label":null}]'}
          </code>
          <p>
            Gunakan nama kolom event:&lt;slug&gt; sesuai templat. Isi satu atau
            dua kolom acara aktif dengan true untuk setiap keluarga. Isi sisanya
            dengan false atau kosongkan.
          </p>
          {eventSlugs === null ? (
            <p>
              Daftar acara tidak tersedia. Templat hanya berisi kolom dasar.
              Tambahkan kolom event:&lt;slug&gt; jika Anda mengetahui slug acara
              yang berlaku.
            </p>
          ) : (
            <p>
              Kolom acara pada templat:{" "}
              {eventSlugs.length
                ? eventSlugs.map((s) => `event:${s}`).join(", ")
                : "tidak ada acara aktif"}
              .
            </p>
          )}
          <p>
            Templat hanya berisi nama kolom. Server akan membaca dan memvalidasi
            berkas.
          </p>
        </details>
      </section>
      <section className="import-panel" aria-labelledby="file-title">
        <h2 id="file-title">2. Pilih dan periksa berkas</h2>
        <label htmlFor="import-file">
          {state.file ? "Ganti berkas CSV/XLSX" : "Berkas CSV/XLSX"}
        </label>
        <input
          ref={input}
          id="import-file"
          type="file"
          accept=".csv,.xlsx"
          disabled={locked || confirming}
          aria-describedby={
            state.message ? "file-help import-message" : "file-help"
          }
          onChange={(e) => {
            if (busy.current || locked) return;
            const file = e.target.files?.[0] ?? null;
            setExpired(false);
            dispatch({
              type: "file",
              file,
              problem: file ? fileProblem(file) : null,
            });
          }}
        />
        <p id="file-help" className="hint">
          CSV atau XLSX, maksimal 5 MiB. Berkas baru diunggah saat Anda memulai
          pemeriksaan.
        </p>
        {state.file && (
          <p>
            Terpilih: <strong>{state.file.name}</strong> (
            {state.file.size.toLocaleString("id-ID")} bita)
          </p>
        )}
        <div className="invitation-actions">
          <button
            type="button"
            onClick={validate}
            disabled={
              !state.file ||
              locked ||
              confirming ||
              !!(state.file && fileProblem(state.file)) ||
              state.stage === "SUCCESS"
            }
          >
            {state.stage === "VALIDATING"
              ? "Memeriksa…"
              : state.preview || state.stage === "FAILURE"
                ? "Periksa ulang berkas"
                : "Periksa berkas"}
          </button>
          {state.file && (
            <button
              type="button"
              className="invitation-secondary"
              disabled={locked || confirming}
              onClick={() => {
                if (busy.current) return;
                dispatch({ type: "file", file: null });
                setExpired(false);
                if (input.current) input.current.value = "";
                input.current?.focus();
              }}
            >
              Mulai impor baru
            </button>
          )}
        </div>
      </section>
      <div ref={outcome} tabIndex={-1} className="import-outcome">
        <p role="status">
          {state.stage === "VALIDATING"
            ? "Memeriksa berkas. Belum ada undangan yang dibuat."
            : state.stage === "COMMITTING"
              ? "Mengonfirmasi impor. Mohon tunggu."
              : state.stage === "PREVIEW_READY"
                ? "Pratinjau siap diperiksa."
                : ""}
        </p>
        {state.message && (
          <ActionFeedback
            id="import-message"
            tone={state.stage === "COMMIT_UNCERTAIN" ? "warning" : "error"}
          >
            {state.message}
          </ActionFeedback>
        )}
        {expired && state.stage === "PREVIEW_READY" && (
          <p role="alert">
            Pratinjau sudah kedaluwarsa. Periksa kembali berkas.
          </p>
        )}
        {state.stage === "COMMIT_UNCERTAIN" && (
          <section className="import-panel" aria-labelledby="uncertain-title">
            <h2 id="uncertain-title">Hasil impor belum terkonfirmasi</h2>
            <p role="alert">
              Impor mungkin sudah selesai. Pilihan awal Anda tersimpan di
              halaman ini dan tidak dapat diubah. Periksa hasil sebelum memulai
              impor lain.
            </p>
            <p>
              Pemeriksaan mengirim ulang permintaan yang sama. Jika sudah
              selesai, server akan mengembalikan bukti impor. Jika belum,
              tindakan ini dapat menjalankan impor pertama. Permintaan tersimpan
              hilang jika Anda meninggalkan atau memuat ulang halaman.
            </p>
            <button type="button" onClick={() => commit(true)}>
              Periksa hasil impor
            </button>
          </section>
        )}
        {state.stage === "SUCCESS" && state.receipt && (
          <section className="import-panel" aria-labelledby="success-title">
            <h2 id="success-title">Impor selesai</h2>
            <ActionFeedback tone="success">
              Undangan berhasil diimpor dan sudah dikonfirmasi oleh server.
            </ActionFeedback>
            <dl className="import-settings">
              <div>
                <dt>ID kelompok impor</dt>
                <dd>{state.receipt.importBatch.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{state.receipt.importBatch.status}</dd>
              </div>
              <div>
                <dt>Undangan dibuat</dt>
                <dd>{state.receipt.importBatch.createdInvitationCount}</dd>
              </div>
              <div>
                <dt>Tamu ditambahkan</dt>
                <dd>{state.receipt.importBatch.createdInviteeCount}</dd>
              </div>
              <div>
                <dt>Peringatan</dt>
                <dd>{state.receipt.importBatch.warningCount}</dd>
              </div>
            </dl>
            <Link href="/invitations" prefetch={false}>
              Lihat undangan
            </Link>
          </section>
        )}
      </div>
      <ImportPreview state={state} dispatch={dispatch} />
      {state.preview && (
        <div className="import-commit">
          <p>
            {state.selected.length} undangan ·{" "}
            {state.preview.rows
              .filter((row) => state.selected.includes(row.rowNumber))
              .reduce(
                (n, row) => n + (row.parsed?.invitees.length ?? 0),
                0,
              )}{" "}
            tamu dipilih.
          </p>
          <button
            ref={review}
            type="button"
            disabled={!canCommit || confirming}
            onClick={() => {
              if (!commitPayload(state)) return;
              setConfirming(true);
              dialog.current?.showModal();
            }}
          >
            {state.preview.templateVersion === 3
              ? "Lanjut ke konfirmasi"
              : "Periksa impor"}
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        className="confirm-dialog"
        aria-labelledby="confirm-import-title"
        aria-describedby="confirm-import-description"
        onCancel={(e) => {
          e.preventDefault();
          closeConfirmation();
        }}
      >
        <h2 id="confirm-import-title">Konfirmasi impor keluarga</h2>
        <p>
          {state.selected.length} keluarga dipilih.{" "}
          {state.selected.filter((n) => state.acknowledged.includes(n)).length}{" "}
          baris dengan peringatan telah diperiksa.
        </p>
        <p id="confirm-import-description">
          Impor membuat undangan baru untuk seluruh keluarga terpilih. Data
          keluarga yang sudah ada tidak digabung atau diperbarui. Jika satu
          baris gagal, seluruh impor dibatalkan.
        </p>
        {state.stage === "COMMITTING" && (
          <p role="status">Mengonfirmasi impor. Mohon tunggu.</p>
        )}
        <div className="invitation-actions">
          <button
            type="button"
            className="invitation-secondary"
            disabled={state.stage === "COMMITTING"}
            onClick={closeConfirmation}
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!canCommit}
            onClick={() => commit(false)}
          >
            {state.preview?.templateVersion === 3
              ? `Buat ${state.selected.length} undangan`
              : "Konfirmasi impor"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
