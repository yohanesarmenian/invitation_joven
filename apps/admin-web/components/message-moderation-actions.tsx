"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  moderateGuestMessage,
  UNCERTAIN_MESSAGE_MODERATION,
  type ModerateMessageResult,
} from "../src/messages/moderation";
import { Button } from "./ui/button";

function messageForResult(result: ModerateMessageResult) {
  switch (result.kind) {
    case "csrf":
    case "rejected":
      return result.message;
    case "validation":
      return "Perubahan visibilitas ditolak. Muat ulang daftar sebelum mencoba lagi.";
    case "not-found":
      return "Pesan ini tidak ditemukan. Muat ulang daftar untuk melihat data terbaru.";
    case "session-ended":
      return "Sesi admin telah berakhir. Masuk kembali sebelum mengubah pesan.";
    case "uncertain":
      return UNCERTAIN_MESSAGE_MODERATION;
    case "updated":
      return result.data.isHidden
        ? "Pesan disembunyikan. Memperbarui daftar."
        : result.data.nameMode === null
          ? "Tanda sembunyi dihapus. Pesan lama ini tetap privat."
          : "Tanda sembunyi dihapus.";
  }
}

export function MessageModerationActions({
  csrfToken,
  isHidden,
  legacy,
  messageId,
  refreshHref,
}: {
  csrfToken: string;
  isHidden: boolean;
  legacy: boolean;
  messageId: string;
  refreshHref: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [token, setToken] = useState(csrfToken);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef(false);
  const targetHidden = !isHidden;
  const action = targetHidden ? "Sembunyikan pesan" : "Hapus tanda sembunyi";

  async function confirm() {
    if (pendingRef.current || message === UNCERTAIN_MESSAGE_MODERATION) return;
    pendingRef.current = true;
    setPending(true);
    const result = await moderateGuestMessage(
      messageId,
      { isHidden: targetHidden },
      token,
    );
    pendingRef.current = false;
    setPending(false);
    dialogRef.current?.close();
    setMessage(messageForResult(result));
    setTimeout(() => noticeRef.current?.focus(), 0);
    if (result.kind === "csrf") setToken(result.csrfToken);
    if (result.kind === "session-ended") router.push("/login?session=ended");
    if (result.kind === "updated") router.refresh();
  }

  return (
    <div className="message-moderation">
      <button
        type="button"
        className="message-action"
        onClick={() => dialogRef.current?.showModal()}
        disabled={
          !hydrated || pending || message === UNCERTAIN_MESSAGE_MODERATION
        }
      >
        {action}
      </button>
      <div
        ref={noticeRef}
        tabIndex={-1}
        role={message ? "alert" : undefined}
        className="message-action-notice"
      >
        {message}
      </div>
      {message === UNCERTAIN_MESSAGE_MODERATION && (
        <Button asChild variant="secondary">
          <a href={refreshHref}>Muat ulang daftar pesan</a>
        </Button>
      )}
      <dialog ref={dialogRef} aria-label={action}>
        <form method="dialog" className="confirm-dialog">
          <h3>{action}</h3>
          <p>
            {legacy
              ? "Pesan lama ini tetap privat, apa pun status moderasinya."
              : targetHidden
                ? "Pesan akan disembunyikan dari galeri dan tetap tersembunyi meski tamu mengeditnya."
                : "Setelah tanda sembunyi dihapus, pesan dapat muncul di galeri jika undangan asalnya aktif."}
          </p>
          <div className="invitation-actions">
            <button
              type="button"
              disabled={pending}
              onClick={() => void confirm()}
            >
              {pending ? "Menyimpan…" : action}
            </button>
            <Button variant="secondary" type="submit">
              Batal
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
