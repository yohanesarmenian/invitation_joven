"use client";
import { ActionFeedback } from "./action-feedback";
import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import { sessionEnded } from "../src/auth/session-expiry";
import { useDraftProtection } from "../src/auth/draft-protection";
import {
  commitImport,
  downloadGuestWorkbook,
  importOptionFields,
  noImportOptions,
  validateImport,
  type ImportOptions,
} from "../src/imports/client";
import {
  templateOption,
  type TemplateOption,
  type TemplateOptionsRead,
} from "../src/invitations/message-templates";
import {
  commitPayload,
  frozen,
  importReducer,
  initialImportState,
} from "../src/imports/state";
import { fileProblem, importTemplate } from "../src/imports/template";
import { ConfirmationDialog } from "./confirmation-dialog";
import { useTemplateOptions } from "./template-options-unavailable";
import { ImportPreview, settingsGrid } from "./import-preview";
import {
  ImportDefaults,
  UnresolvedTemplates,
  type UnresolvedGroup,
} from "./import-message-templates";
import { Button } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { DownloadIcon, UploadIcon } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./ui/accordion";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const accordionBody =
  "flex flex-col gap-3 text-base [&_p:not(:last-child)]:mb-0";

const sessionKey = (name: string) =>
  name.normalize("NFKC").trim().toLocaleLowerCase("id-ID");

export function GuestImport({
  csrfToken,
  eventSlugs,
  sessionNames,
  deadlineHint,
  owner = false,
  templates,
}: {
  csrfToken: string;
  eventSlugs: string[] | null;
  sessionNames: { name: string; slug: string }[];
  deadlineHint: string;
  owner?: boolean;
  templates?: TemplateOptionsRead;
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
  const [state, dispatch] = useReducer(importReducer, initialImportState);
  const token = useRef(csrfToken);
  const busy = useRef(false);
  const review = useRef<HTMLButtonElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [expired, setExpired] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [options, setOptions] = useState<ImportOptions>(noImportOptions);
  const { templates: loaded, retry } = useTemplateOptions(
    templates,
    "import-default-template",
  );
  // Templates created during this import join the loaded list.
  const [added, setAdded] = useState<TemplateOption[]>([]);
  const library = loaded === undefined ? [] : loaded && [...loaded, ...added];
  // Mapped names leave the API's unresolved list but stay listed so the choice can be changed.
  const [groups, setGroups] = useState<UnresolvedGroup[]>([]);
  // The chosen file lives in memory only; it is never written to browser storage.
  useDraftProtection(state.file !== null && state.stage !== "SUCCESS");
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
  async function validate(next = options, keep = false) {
    if (busy.current || locked || !state.file || fileProblem(state.file))
      return;
    busy.current = true;
    setExpired(false);
    dispatch({ type: "validate", keep });
    try {
      const result = await validateImport(
        state.file,
        token.current,
        importOptionFields(next, owner),
      );
      if (result.kind === "session-ended") {
        // The file stays chosen so the check can be repeated after signing in.
        dispatch({ type: "failure", message: "Anda perlu masuk lagi." });
        sessionEnded();
        return;
      }
      if (result.kind === "csrf") token.current = result.csrfToken;
      if (result.kind === "preview") {
        const open = result.preview.unresolvedMessageTemplates;
        setGroups((seen) => [
          ...open,
          ...seen.filter(
            (group) =>
              group.rawName in next.mappings &&
              !open.some((g) => g.rawName === group.rawName),
          ),
        ]);
        dispatch({ type: "preview", preview: result.preview });
      } else dispatch({ type: "failure", message: result.message });
    } finally {
      busy.current = false;
    }
  }
  /** Options apply on the next check; with a preview on screen, re-check the same file now. */
  function changeOptions(next: ImportOptions) {
    setOptions(next);
    if (state.preview) void validate(next, true);
  }
  function resetTemplates() {
    setGroups([]);
    setOptions((current) => ({ ...current, mappings: {} }));
  }
  function closeConfirmation() {
    if (busy.current) return;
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
      setConfirming(false);
      dispatch({ type: "result", result, recovery });
      if (result.kind === "session-ended") {
        sessionEnded();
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
        sessionEnded();
      } else {
        setDownloadError(result.message);
      }
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6" data-state={state.stage}>
      <Card aria-labelledby="file-title" className="flex flex-col gap-4">
        <CardTitle asChild className="text-base">
          <h2 id="file-title">Pilih dan periksa file</h2>
        </CardTitle>
        <Field>
          <FieldLabel htmlFor="import-file">File CSV/XLSX</FieldLabel>
          <div
            data-dropzone
            data-dragging={dragging || undefined}
            // Drops on the frame reach the same input instead of opening the file in the tab.
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(event) => {
              // Moving onto a child also fires dragleave on the zone.
              if (!event.currentTarget.contains(event.relatedTarget as Node))
                setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (!input.current || input.current.disabled) return;
              input.current.files = event.dataTransfer.files;
              input.current.dispatchEvent(
                new Event("change", { bubbles: true }),
              );
            }}
            className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center data-dragging:border-primary data-dragging:bg-muted/50"
          >
            <UploadIcon
              aria-hidden="true"
              className="size-6 text-muted-foreground"
            />
            {/* The native input keeps the label and keyboard; the button below only mirrors it. */}
            <input
              ref={input}
              id="import-file"
              type="file"
              accept=".csv,.xlsx"
              className="peer sr-only"
              disabled={locked || confirming}
              aria-describedby={
                state.message ? "file-help import-message" : "file-help"
              }
              onChange={(e) => {
                if (busy.current || locked) return;
                const file = e.target.files?.[0] ?? null;
                setExpired(false);
                resetTemplates();
                dispatch({
                  type: "file",
                  file,
                  problem: file ? fileProblem(file) : null,
                });
              }}
            />
            <Button
              type="button"
              variant={state.file ? "secondary" : "default"}
              aria-hidden="true"
              tabIndex={-1}
              disabled={locked || confirming}
              onClick={() => input.current?.click()}
              className="peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ring"
            >
              {state.file ? "Ganti file" : "Pilih file"}
            </Button>
            <p className="text-sm text-muted-foreground">
              atau tarik file ke kotak ini
            </p>
            <p className="max-w-full min-w-0 text-sm break-all">
              {state.file ? (
                <>
                  <strong>{state.file.name}</strong> (
                  {Math.ceil(state.file.size / 1024).toLocaleString("id-ID")}{" "}
                  KB)
                </>
              ) : (
                "Belum ada file dipilih"
              )}
            </p>
          </div>
          <FieldDescription id="file-help">
            CSV atau XLSX, maksimal 5 MB. File hanya diunggah saat Anda memulai
            pemeriksaan.
          </FieldDescription>
        </Field>
        {/* Phones: the picker and the sample both fit the first screen; format help sits below. */}
        {eventSlugs?.length === 0 && (
          <p>
            Aktifkan setidaknya satu acara di <Link href="/events">Acara</Link>{" "}
            untuk mengunduh contoh Excel.
          </p>
        )}
        {eventSlugs?.length !== 0 && (
          <Button
            variant="secondary"
            type="button"
            className="self-start"
            onClick={() => downloadExcel(true)}
            disabled={downloading}
          >
            <DownloadIcon data-icon="inline-start" />
            {downloading ? "Menyiapkan contoh Excel…" : "Unduh contoh Excel"}
          </Button>
        )}
        {downloadError && (
          <ActionFeedback tone="error">{downloadError}</ActionFeedback>
        )}
        <ImportDefaults
          owner={owner}
          templates={library}
          onRetry={retry}
          options={options}
          disabled={locked || confirming || state.stage === "SUCCESS"}
          onChange={changeOptions}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={state.file ? "default" : "secondary"}
            onClick={() => void validate()}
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
                ? "Periksa ulang file"
                : "Periksa file"}
          </Button>
          {state.file && (
            <Button
              variant="secondary"
              type="button"
              disabled={locked || confirming}
              onClick={() => {
                if (busy.current) return;
                dispatch({ type: "file", file: null });
                setExpired(false);
                resetTemplates();
                if (input.current) input.current.value = "";
                input.current?.focus();
              }}
            >
              Mulai impor baru
            </Button>
          )}
        </div>
      </Card>
      <div
        ref={outcome}
        tabIndex={-1}
        data-testid="import-outcome"
        className="flex flex-col gap-4"
      >
        <p role="status">
          {state.stage === "VALIDATING"
            ? "Memeriksa file. Belum ada undangan yang dibuat."
            : state.stage === "COMMITTING"
              ? "Mengonfirmasi impor…"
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
          <ActionFeedback tone="error">
            Pratinjau sudah kedaluwarsa. Periksa kembali file.
          </ActionFeedback>
        )}
        {state.stage === "COMMIT_UNCERTAIN" && (
          <Card
            aria-labelledby="uncertain-title"
            className="flex flex-col gap-4"
          >
            <CardTitle asChild className="text-base">
              <h2 id="uncertain-title">Hasil impor belum terkonfirmasi</h2>
            </CardTitle>
            <ActionFeedback tone="warning" role="alert">
              Impor mungkin sudah selesai. Pilihan awal Anda tersimpan di
              halaman ini dan tidak dapat diubah. Periksa hasil sebelum memulai
              impor lain.
            </ActionFeedback>
            <p>
              Pemeriksaan mengirim ulang permintaan yang sama. Jika sudah
              selesai, server akan mengembalikan bukti impor. Jika belum,
              tindakan ini dapat menjalankan impor pertama. Permintaan tersimpan
              hilang jika Anda meninggalkan atau memuat ulang halaman.
            </p>
            <Button
              type="button"
              className="w-fit"
              onClick={() => commit(true)}
            >
              Periksa hasil impor
            </Button>
          </Card>
        )}
        {state.stage === "SUCCESS" && state.receipt && (
          <Card aria-labelledby="success-title" className="flex flex-col gap-4">
            <CardTitle asChild className="text-base">
              <h2 id="success-title">Impor selesai</h2>
            </CardTitle>
            <ActionFeedback tone="success">
              Undangan berhasil diimpor dan sudah dikonfirmasi oleh server.
            </ActionFeedback>
            <dl className={settingsGrid}>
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
            <Button asChild variant="secondary" className="w-fit">
              <Link href="/invitations" prefetch={false}>
                Lihat undangan
              </Link>
            </Button>
          </Card>
        )}
      </div>
      {owner && library && state.preview && groups.length > 0 && (
        <UnresolvedTemplates
          groups={groups}
          open={state.preview.unresolvedMessageTemplates.map((g) => g.rawName)}
          mappings={options.mappings}
          templates={library}
          csrfToken={csrfToken}
          disabled={locked || confirming}
          onMap={(rawName, id) =>
            changeOptions({
              ...options,
              mappings: { ...options.mappings, [rawName]: id },
            })
          }
          onCreated={(rawName, template) => {
            setAdded((current) => [...current, templateOption(template)]);
            changeOptions({
              ...options,
              mappings: { ...options.mappings, [rawName]: template.id },
            });
          }}
        />
      )}
      <ImportPreview state={state} dispatch={dispatch} />
      {state.preview && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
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
          <Button
            ref={review}
            type="button"
            disabled={!canCommit || confirming}
            onClick={() => {
              if (!commitPayload(state)) return;
              setConfirming(true);
            }}
          >
            {state.preview.templateVersion === 3
              ? "Lanjut ke konfirmasi"
              : "Periksa impor"}
          </Button>
        </div>
      )}
      <Card
        aria-labelledby="template-title"
        className="flex flex-col gap-4"
        hidden={
          state.preview?.templateVersion === 3 && state.stage !== "FAILURE"
        }
      >
        <CardTitle asChild className="text-base">
          <h2 id="template-title">Panduan file tamu</h2>
        </CardTitle>
        <Accordion type="multiple" className="border-y">
          <AccordionItem value="contoh">
            <AccordionTrigger className="py-3 text-base">
              Lihat contoh dan pilihan acara
            </AccordionTrigger>
            <AccordionContent className={accordionBody}>
              <p>
                Isi satu baris per orang. Isi kolom “Nama di undangan” untuk
                memulai undangan baru. Untuk menambahkan orang ke undangan di
                atasnya, kosongkan kolom “Nama di undangan” dan “Sesi”.
              </p>
              <Table className="max-w-2xl table-fixed caption-top">
                <TableCaption className="mt-0 mb-2 text-left">
                  Contoh undangan bersama dan perorangan
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama di undangan</TableHead>
                    <TableHead>Nama tamu</TableHead>
                    <TableHead>Sesi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>Keluarga Bima</TableCell>
                    <TableCell>Bima</TableCell>
                    <TableCell>
                      {sessionNames.length === 2
                        ? "Kedua sesi"
                        : (sessionOptions[0] ?? "Nama acara")}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell aria-label="Kosong"></TableCell>
                    <TableCell>Sari</TableCell>
                    <TableCell aria-label="Mengikuti undangan di atasnya"></TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell>Rina</TableCell>
                    <TableCell>Rina</TableCell>
                    <TableCell>{sessionOptions[0] ?? "Nama acara"}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <p>
                Pilihan acara: {sessionOptions.join(", ") || "Belum tersedia"}
                {sessionNames.length === 2 ? " atau Kedua sesi" : ""}. Jika
                hanya ada satu acara, kolom “Sesi” boleh kosong. Untuk memilih
                dua acara tertentu, gunakan kolom “Sesi” dan “Sesi kedua”.
              </p>
              <p>
                Kategori kosong berarti dewasa. Tulis Anak untuk anak yang
                namanya tercantum. Pilihan pendamping (Ya/Tidak) dan jumlah anak
                cukup diisi di baris pertama setiap undangan. Jumlah anak
                menjadi isian awal saat tamu mengisi RSVP bersama keluarga.
              </p>
              <p>
                Pihak (opsional): tulis Mempelai Pria, Mempelai Wanita, atau
                Bersama di baris pertama setiap undangan. Kosongkan jika belum
                ditentukan.
              </p>
              <p>
                Di kolom Pengundang, pilih Ayah, Ibu, atau Mempelai pada baris
                pertama setiap undangan. Kosongkan jika belum ditentukan.
                Pilihan ini tidak mengubah template pesan.
              </p>
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="rsvp">
            <AccordionTrigger className="py-3 text-base">
              RSVP mengikuti pengaturan pernikahan
            </AccordionTrigger>
            <AccordionContent className={accordionBody}>
              <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-6 [&_dt]:text-muted-foreground">
                <dt>Batas umum</dt>
                <dd>{deadlineHint}</dd>
                <dt>Batas per baris</dt>
                <dd>Kosongkan kolom batas RSVP untuk mengikuti batas umum.</dd>
              </dl>
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="lama">
            <AccordionTrigger className="py-3 text-base">
              Format CSV dan XLSX lama
            </AccordionTrigger>
            <AccordionContent className={accordionBody}>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  type="button"
                  disabled={!sessionNames.length}
                  onClick={() =>
                    download(
                      new Blob(
                        [
                          "\uFEFFNama di undangan,Nama tamu,Sesi,Sesi kedua,Kategori,Pendamping,Jumlah anak,Pihak,Templat Pesan,Nomor WhatsApp,Pengundang\r\n",
                        ],
                        { type: "text/csv;charset=utf-8" },
                      ),
                      "daftar-tamu.csv",
                    )
                  }
                >
                  <DownloadIcon data-icon="inline-start" />
                  Unduh CSV sederhana
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={downloading}
                  onClick={() => downloadExcel(false)}
                >
                  Unduh contoh Excel lama
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() =>
                    download(
                      new Blob([importTemplate(eventSlugs ?? [])], {
                        type: "text/csv;charset=utf-8",
                      }),
                      "invitation-import-template.csv",
                    )
                  }
                >
                  Unduh contoh CSV
                </Button>
              </div>
              <p>
                Pertahankan nama kolom dari contoh. Isi allowPlusOne dengan true
                atau false, dan maxAdditionalChildren dengan bilangan bulat nol
                atau lebih. Batas waktu opsional menggunakan format YYYY-MM-DD
                HH:mm. Waktu dalam WIB.
              </p>
              <p>
                Kolom invitees berisi array JSON. Gunakan kategori ADULT atau
                CHILD dan label opsional. Contoh format:
              </p>
              <code className="block rounded-md bg-muted p-3 font-mono text-sm whitespace-pre-wrap wrap-anywhere">
                {
                  '[{"fullName":"Example Adult","category":"ADULT","label":null}]'
                }
              </code>
              <p>
                Gunakan nama kolom event:&lt;slug&gt; sesuai contoh. Isi satu
                atau dua kolom acara aktif dengan true untuk setiap undangan.
                Isi sisanya dengan false atau kosongkan.
              </p>
              {eventSlugs === null ? (
                <p>
                  Daftar acara tidak tersedia. Contoh hanya berisi kolom dasar.
                  Tambahkan kolom event:&lt;slug&gt; jika Anda mengetahui slug
                  acara yang berlaku.
                </p>
              ) : (
                <p>
                  Kolom acara pada contoh:{" "}
                  {eventSlugs.length
                    ? eventSlugs.map((s) => `event:${s}`).join(", ")
                    : "tidak ada acara aktif"}
                  .
                </p>
              )}
              <p>
                Contoh hanya berisi nama kolom. Server akan membaca dan
                memvalidasi file.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </Card>
      {confirming && (
        <ConfirmationDialog
          id="confirm-import-title"
          describedBy="confirm-import-description"
          heading="Impor undangan?"
          confirmLabel={
            state.preview?.templateVersion === 3
              ? `Buat ${state.selected.length} undangan`
              : "Impor undangan"
          }
          pending={state.stage === "COMMITTING"}
          pendingLabel="Mengimpor…"
          confirmDisabled={!canCommit}
          onCancel={closeConfirmation}
          onConfirm={() => void commit(false)}
        >
          <p>
            {state.selected.length} undangan dipilih.{" "}
            {
              state.selected.filter((n) => state.acknowledged.includes(n))
                .length
            }{" "}
            baris dengan peringatan telah diperiksa.
          </p>
          <p>
            Impor membuat undangan baru untuk setiap undangan terpilih. Undangan
            yang sudah ada tidak digabung atau diperbarui. Jika satu baris
            bermasalah, seluruh impor dibatalkan.
          </p>
        </ConfirmationDialog>
      )}
    </div>
  );
}
