"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  moderateGuestMessage,
  UNCERTAIN_MESSAGE_MODERATION,
  type ModerateMessageResult,
} from "../src/messages/moderation";
import { ConfirmationDialog } from "./confirmation-dialog";
import { Button } from "./ui/button";

function messageForResult(result: ModerateMessageResult) {
  switch (result.kind) {
    case "csrf":
    case "rejected":
      return result.message;
    case "validation":
      return "Perubahan visibilitas ditolak. Muat ulang daftar sebelum mencoba lagi.";
    case "not-found":
      return "Ucapan ini tidak ditemukan. Muat ulang daftar untuk melihat data terbaru.";
    case "session-ended":
      return "Anda perlu masuk lagi.";
    case "uncertain":
      return UNCERTAIN_MESSAGE_MODERATION;
    case "updated":
      return result.data.isHidden
        ? "Ucapan disembunyikan. Memperbarui daftar."
        : result.data.nameMode === null
          ? "Tanda sembunyi dihapus. Ucapan lama ini tetap privat."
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
  const [open, setOpen] = useState(false);
  const dialogId = useId();
  const noticeRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef(false);
  const targetHidden = !isHidden;
  const action = targetHidden ? "Sembunyikan ucapan" : "Hapus tanda sembunyi";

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
    setOpen(false);
    setMessage(messageForResult(result));
    setTimeout(() => noticeRef.current?.focus(), 0);
    if (result.kind === "csrf") setToken(result.csrfToken);
    if (result.kind === "session-ended") router.push("/login?session=ended");
    if (result.kind === "updated") router.refresh();
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        type="button"
        onClick={() => setOpen(true)}
        disabled={
          !hydrated || pending || message === UNCERTAIN_MESSAGE_MODERATION
        }
      >
        {action}
      </Button>
      <div
        ref={noticeRef}
        tabIndex={-1}
        role={message ? "alert" : undefined}
        data-testid="message-action-notice"
        className="text-sm text-muted-foreground outline-none empty:hidden"
      >
        {message}
      </div>
      {message === UNCERTAIN_MESSAGE_MODERATION && (
        <Button asChild variant="secondary">
          <a href={refreshHref}>Muat ulang daftar ucapan</a>
        </Button>
      )}
      {open && (
        <ConfirmationDialog
          id={`${dialogId}-title`}
          describedBy={`${dialogId}-description`}
          heading={action}
          confirmLabel={action}
          pending={pending}
          onCancel={() => setOpen(false)}
          onConfirm={() => void confirm()}
        >
          <p>
            {legacy
              ? "Ucapan lama ini tetap privat, apa pun status moderasinya."
              : targetHidden
                ? "Ucapan akan disembunyikan dari galeri dan tetap tersembunyi meski tamu mengeditnya."
                : "Setelah tanda sembunyi dihapus, ucapan dapat muncul di galeri jika undangan asalnya aktif."}
          </p>
        </ConfirmationDialog>
      )}
    </div>
  );
}
