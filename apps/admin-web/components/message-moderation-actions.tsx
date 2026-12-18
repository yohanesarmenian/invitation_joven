"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  moderateGuestMessage,
  UNCERTAIN_MESSAGE_MODERATION,
  type ModerateMessageResult,
} from "../src/messages/moderation";
import { ConfirmationDialog } from "./confirmation-dialog";
import { DeleteAdminRecord } from "./delete-admin-record";
import { DropdownMenuItem } from "./ui/dropdown-menu";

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
      // "Tampil" only lifts the hide; it never promises gallery publication.
      return result.data.isHidden
        ? "Ucapan disembunyikan."
        : result.data.nameMode === null
          ? "Ucapan tidak lagi disembunyikan. Ucapan lama ini tetap tidak masuk galeri."
          : "Ucapan tidak lagi disembunyikan.";
  }
}

/** The row menu of an Ucapan row: Sembunyikan/Tampilkan, then Hapus. Outcomes are toasts. */
export function MessageModerationActions({
  csrfToken,
  isHidden,
  legacy,
  messageId,
  refreshHref,
  name,
  menuLabel,
  deletedHref,
}: {
  csrfToken: string;
  isHidden: boolean;
  legacy: boolean;
  messageId: string;
  refreshHref: string;
  name: string;
  menuLabel: string;
  deletedHref: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [token, setToken] = useState(csrfToken);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [open, setOpen] = useState(false);
  const dialogId = useId();
  const pendingRef = useRef(false);
  const targetHidden = !isHidden;
  const action = targetHidden ? "Sembunyikan" : "Tampilkan";

  async function confirm() {
    if (pendingRef.current || uncertain) return;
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
    report(result);
  }

  function report(result: ModerateMessageResult) {
    const text = messageForResult(result);
    if (result.kind === "updated") {
      toast.success(
        text,
        result.data.isHidden
          ? { action: { label: "Urungkan", onClick: () => void undoHide() } }
          : undefined,
      );
      router.refresh();
    } else if (result.kind === "uncertain") {
      // Never replay: the change may have committed, so only a reload re-enables the item.
      setUncertain(true);
      toast.warning(text, {
        duration: Infinity,
        action: {
          label: "Muat ulang daftar ucapan",
          onClick: () => window.location.assign(refreshHref),
        },
      });
    } else if (result.kind === "session-ended") {
      router.push("/login?session=ended");
    } else {
      if (result.kind === "csrf") setToken(result.csrfToken);
      toast.warning(text);
    }
  }

  async function undoHide() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    const result = await moderateGuestMessage(
      messageId,
      { isHidden: false },
      token,
    );
    pendingRef.current = false;
    report(result);
  }

  return (
    <>
      <DeleteAdminRecord
        kind="message"
        id={messageId}
        name={name}
        menuLabel={menuLabel}
        csrfToken={token}
        deletedHref={deletedHref}
        menuItems={
          <DropdownMenuItem
            disabled={!hydrated || pending || uncertain}
            onSelect={() => setOpen(true)}
          >
            {action}
          </DropdownMenuItem>
        }
      />
      {open && (
        <ConfirmationDialog
          id={`${dialogId}-title`}
          describedBy={`${dialogId}-description`}
          heading={`${action} ucapan?`}
          confirmLabel={`${action} ucapan`}
          pending={pending}
          pendingLabel={targetHidden ? "Menyembunyikan…" : "Menampilkan…"}
          onCancel={() => setOpen(false)}
          onConfirm={() => void confirm()}
        >
          <p>
            {legacy
              ? "Ucapan lama ini tidak masuk galeri sampai tamunya memilih cara menampilkan nama."
              : targetHidden
                ? "Ucapan akan disembunyikan dari galeri dan tetap tersembunyi meski tamu mengeditnya."
                : "Ucapan dapat muncul lagi di galeri jika undangan asalnya aktif."}
          </p>
        </ConfirmationDialog>
      )}
    </>
  );
}
