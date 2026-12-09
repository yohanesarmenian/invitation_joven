"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  buildWishRequest,
  editableWish,
  matchesSavedWish,
  validateWish,
  type WishRead,
  type WishWrite,
  type WishRequest,
  type WishDraft,
} from "../../src/messages/state";
import { WishNameFields } from "./wish-name-fields";
import { WishGallery } from "./wish-gallery";
import "./wish-gallery.css";

type Props = {
  initial: WishRead;
  invitationName: string;
  submitAction: (request: WishRequest) => Promise<WishWrite>;
  reloadAction: () => Promise<WishRead>;
};
type Recovery = "none" | "unchecked" | "retry" | "conflict";

export function GuestMessageForm({
  initial,
  invitationName,
  submitAction,
  reloadAction,
}: Props) {
  const [result, setResult] = useState(initial);
  const data = result.status === "success" ? result.data : null;
  const own = data?.own ?? null;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<WishDraft>(editableWish(null));
  const [revision, setRevision] = useState(0);
  const [consent, setConsent] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [recovery, setRecovery] = useState<Recovery>("none");
  const [notice, setNotice] = useState("");
  const attempt = useRef<{ body: WishRequest; conflict: boolean } | null>(null);
  const focusRecoveredDraft = useRef(false);
  const restoreFocus = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [invalid, setInvalid] = useState<"message" | "author" | null>(null);
  const author = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (open && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      title.current?.focus();
    }
  }, [open]);
  // Focus after render: cancelling an unchecked wish swaps the trigger for the reload button.
  useLayoutEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);
  useLayoutEffect(() => {
    if (recovery === "none" && focusRecoveredDraft.current) {
      focusRecoveredDraft.current = false;
      textarea.current?.focus();
    }
  }, [recovery]);
  function edit() {
    if (!data || data.multipleLegacy) return;
    setInvalid(null);
    setDraft(editableWish(own));
    setRevision(own?.revision ?? 0);
    setConsent(false);
    setLegacy(own !== null && own.nameMode === null);
    setNotice("");
    setRecovery("none");
    attempt.current = null;
    setOpen(true);
  }
  function close() {
    dialog.current?.close();
    setOpen(false);
    restoreFocus.current = true;
  }
  function cancel() {
    if (lock.current) return;
    if (recovery === "unchecked") setResult({ status: "unavailable" });
    setNotice("");
    setDraft(editableWish(null));
    attempt.current = null;
    setRecovery("none");
    close();
  }
  function saved(next: Extract<WishRead, { status: "success" }>) {
    setResult(next);
    attempt.current = null;
    setRecovery("none");
    setDraft(editableWish(null));
    setNotice("Ucapan Anda tersimpan.");
    close();
  }
  async function read(): Promise<WishRead> {
    try {
      return await reloadAction();
    } catch {
      return { status: "unavailable" };
    }
  }
  function showConflict(next: Extract<WishRead, { status: "success" }>) {
    setResult(next);
    setRecovery("conflict");
    setNotice(
      "Ucapan telah berubah. Bandingkan versi tersimpan dengan draf Anda sebelum menyimpan lagi.",
    );
  }
  async function recover(body: WishRequest, conflict: boolean) {
    const next = await read();
    if (next.status !== "success") {
      setRecovery("unchecked");
      setNotice(
        "Status ucapan belum dapat diperiksa. Draf Anda masih tersedia.",
      );
      return;
    }
    if (!conflict && matchesSavedWish(body, next.data.own)) {
      saved(next);
      return;
    }
    if (
      next.data.multipleLegacy ||
      conflict ||
      (next.data.own?.revision ?? 0) !== body.expectedRevision
    ) {
      showConflict(next);
    } else {
      setResult(next);
      setRecovery("retry");
      setNotice(
        "Perubahan Anda belum terlihat. Anda bisa mengirim ulang ucapan yang sama.",
      );
    }
  }
  async function withLock(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || recovery === "unchecked" || recovery === "conflict")
      return;
    const error = validateWish(draft);
    if (error) {
      const messageInvalid =
        !draft.message.trim() || [...draft.message.trim()].length > 1000;
      setInvalid(messageInvalid ? "message" : "author");
      setNotice(error);
      (messageInvalid ? textarea : author).current?.focus();
      return;
    }
    setInvalid(null);
    if (legacy && !consent) {
      setNotice("Pilih persetujuan untuk menampilkan ucapan lama Anda.");
      return;
    }
    await withLock(async () => {
      const body =
        attempt.current?.body ??
        buildWishRequest(draft, revision, crypto.randomUUID());
      attempt.current = { body, conflict: false };
      setNotice("");
      let next: WishWrite;
      try {
        next = await submitAction(body);
      } catch {
        next = { status: "uncertain" };
      }
      if (next.status === "success") {
        if (matchesSavedWish(body, next.data.own)) saved(next);
        else showConflict(next);
        return;
      }
      if (next.status === "conflict" && next.data) {
        showConflict({ status: "success", data: next.data });
        return;
      }
      if (next.status === "conflict" || next.status === "uncertain") {
        attempt.current.conflict = next.status === "conflict";
        await recover(body, attempt.current.conflict);
        return;
      }
      attempt.current = null;
      setRecovery("none");
      setNotice(
        next.status === "invalid"
          ? "Periksa isi ucapan dan nama, lalu coba lagi."
          : next.status === "throttled"
            ? "Ucapan belum terkirim karena terlalu banyak percobaan dari jaringan Anda. Draf Anda masih tersedia. Silakan coba lagi beberapa menit lagi."
            : "Ucapan belum tersimpan. Coba lagi nanti.",
      );
    });
  }
  async function checkAgain() {
    await withLock(async () => {
      if (attempt.current) {
        await recover(attempt.current.body, attempt.current.conflict);
        return;
      }
      const next = await read();
      setResult(next);
      setNotice(
        next.status === "unavailable"
          ? "Ucapan belum dapat dimuat. Coba lagi nanti."
          : "",
      );
    });
  }
  function useLatestRevision() {
    // Rebase the private draft only after the guest reviews the canonical copy.
    setRevision(own?.revision ?? 0);
    setLegacy(own !== null && own.nameMode === null);
    setConsent(false);
    attempt.current = null;
    setRecovery("none");
    setNotice("Draf Anda tetap tersedia. Periksa lalu simpan kembali.");
    focusRecoveredDraft.current = true;
  }
  const editTitle = own ? "Ubah ucapan" : "Tulis ucapan";
  const immutable = pending || recovery !== "none";
  return (
    <div className="wish-panel">
      <h2 id="message-title">Ucapan untuk Jo&nbsp;&amp;&nbsp;Venta</h2>
      {data ? (
        <>
          <WishGallery cards={data.cards} />
          {own && !own.published && (
            <p className="wish-private">
              {own.nameMode === null
                ? "Ucapan lama Anda masih pribadi."
                : "Ucapan Anda tersimpan dan tidak tampil di galeri."}
            </p>
          )}
          {data.multipleLegacy && (
            <p className="wish-private">
              Anda memiliki beberapa ucapan lama yang tetap pribadi. Hubungi
              pengelola undangan untuk memilih ucapan yang ingin ditampilkan.
            </p>
          )}
          {!data.multipleLegacy && (
            <button
              ref={trigger}
              type="button"
              className="wish-primary"
              aria-haspopup="dialog"
              onClick={edit}
            >
              {editTitle}
            </button>
          )}
        </>
      ) : (
        <>
          <p>Galeri ucapan belum dapat dimuat.</p>
          <button
            ref={trigger}
            type="button"
            className="wish-primary"
            disabled={pending}
            onClick={checkAgain}
          >
            Muat ulang ucapan
          </button>
        </>
      )}
      {/* Stays mounted (empty while editing) so a new notice is announced. */}
      <p className="wish-status" role="status">
        {open ? "" : notice}
      </p>
      {open && (
        <dialog
          ref={dialog}
          className="wish-dialog"
          aria-labelledby="wish-editor-title"
          aria-describedby="wish-notice"
          onCancel={(e) => {
            e.preventDefault();
            cancel();
          }}
        >
          <form onSubmit={submit} noValidate>
            <button
              type="button"
              className="wish-close"
              aria-label="Tutup"
              onClick={cancel}
              disabled={pending}
            >
              ×
            </button>
            <h3 ref={title} tabIndex={-1} id="wish-editor-title">
              {revision ? "Ubah ucapan" : "Tulis ucapan"}
            </h3>
            <p id="wish-notice">
              Ucapan dan nama yang Anda pilih dapat dilihat oleh tamu lain di
              galeri undangan.
            </p>
            <fieldset disabled={immutable} className="wish-fields">
              <label htmlFor="wish-message">Ucapan Anda</label>
              <textarea
                ref={textarea}
                id="wish-message"
                rows={4}
                value={draft.message}
                required
                onChange={(e) => {
                  setInvalid(null);
                  setDraft({ ...draft, message: e.target.value });
                }}
                aria-invalid={invalid === "message"}
                aria-describedby={
                  invalid === "message"
                    ? "wish-limit wish-feedback"
                    : "wish-limit"
                }
              />
              <small id="wish-limit">
                {Array.from(draft.message.trim()).length} / 1.000 karakter
              </small>
              <WishNameFields
                draft={draft}
                invitationName={invitationName}
                author={author}
                invalid={invalid === "author"}
                onChange={(next) => {
                  setInvalid(null);
                  setDraft(next);
                }}
              />
              {legacy && (
                <label className="wish-consent">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    required
                  />
                  Saya setuju ucapan lama ini ditampilkan di galeri.
                </label>
              )}
            </fieldset>
            <p className="wish-status" id="wish-feedback" role="status">
              {pending ? "Memeriksa ucapan…" : notice}
            </p>
            {recovery === "conflict" && (
              <div className="wish-conflict">
                <strong>Versi tersimpan</strong>
                <p>{own?.message ?? "Belum ada ucapan tersimpan."}</p>
                {own && <p>{own.authorName ?? "Tanpa nama"}</p>}
                {data?.multipleLegacy ? (
                  <p>
                    Beberapa ucapan lama masih pribadi. Hubungi pengelola
                    undangan.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={useLatestRevision}
                    disabled={pending}
                  >
                    Gunakan draf saya
                  </button>
                )}
              </div>
            )}
            <div className="wish-actions">
              <button type="button" onClick={cancel} disabled={pending}>
                Batal
              </button>
              {recovery === "unchecked" ? (
                <button
                  type="button"
                  className="wish-primary"
                  disabled={pending}
                  onClick={checkAgain}
                >
                  Periksa ucapan
                </button>
              ) : (
                recovery !== "conflict" && (
                  <button
                    type="submit"
                    className="wish-primary"
                    disabled={pending || (legacy && !consent)}
                  >
                    {recovery === "retry"
                      ? "Kirim ulang ucapan"
                      : revision
                        ? "Simpan perubahan"
                        : "Kirim ucapan"}
                  </button>
                )
              )}
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
