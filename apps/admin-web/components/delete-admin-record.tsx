"use client";

import { latestCsrf } from "../src/auth/csrf";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { errorCode } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import { currentSession } from "../src/auth/browser-client";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ActionFeedback } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { Button } from "./ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import { RowActions } from "./row-actions";

const failureMessages: Record<string, string> = {
  CONFLICT:
    "Data sedang diperbarui. Coba hapus lagi setelah perubahan selesai.",
  NOT_FOUND:
    "Data sudah tidak tersedia. Muat ulang halaman untuk memperbarui daftar.",
  FORBIDDEN: "Hanya pemilik yang dapat menghapus data ini.",
};

export function DeleteAdminRecord({
  kind,
  id,
  name,
  csrfToken,
  disabled,
  onDeleted,
  deletedHref = "/invitations?deleted=1",
  menuLabel,
  menuItems,
  open,
  onClose,
  quote,
}: {
  kind: "invitation" | "event" | "message";
  id: string;
  name: string;
  csrfToken: string;
  disabled?: boolean;
  onDeleted?: () => void;
  deletedHref?: string;
  /** In list rows the delete lives in a row menu with this trigger label. */
  menuLabel?: string;
  /** Row menu items placed before Hapus. */
  menuItems?: ReactNode;
  /** Opened by an outside trigger, such as a row menu item: only the dialog renders. */
  open?: boolean;
  onClose?: () => void;
  /** The record itself, shown in full before the warning (an Ucapan's whole wish). */
  quote?: ReactNode;
}) {
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [confirmingHere, setConfirming] = useState(false);
  const confirming = onClose ? open : confirmingHere;
  const close = onClose ?? (() => setConfirming(false));
  // Outside the page body (row menus) outcomes are toasts, so list rows never grow.
  const toastFeedback = Boolean(menuLabel || onClose);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const [recoveredCsrf, setRecoveredCsrf] = useState<string>();
  const request = useRef(false);
  const label = {
    invitation: "Hapus undangan",
    event: "Hapus acara",
    message: "Hapus ucapan",
  }[kind];
  const headingId = "delete-title-" + id;
  const descriptionId = "delete-description-" + id;

  function warn(text: string, reloadNeeded: boolean) {
    setReload(reloadNeeded);
    if (!toastFeedback) return setMessage(text);
    toast.warning(
      text,
      reloadNeeded
        ? {
            duration: Infinity,
            action: {
              label: "Muat ulang halaman",
              onClick: () => window.location.reload(),
            },
          }
        : undefined,
    );
  }

  async function remove() {
    if (request.current || disabled || isSignoutPending()) return;
    request.current = true;
    setPending(true);
    setMessage("");
    try {
      const client = createInvitationApiClient({
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
      });
      const options = {
        headers: { "X-CSRF-Token": latestCsrf(recoveredCsrf ?? csrfToken) },
        signal: AbortSignal.timeout(20_000),
      };
      const { response, error } =
        kind === "invitation"
          ? await client.DELETE("/api/admin/invitations/{invitationId}", {
              ...options,
              params: { path: { invitationId: id } },
            })
          : kind === "event"
            ? await client.DELETE("/api/admin/event-management/{eventId}", {
                ...options,
                params: { path: { eventId: id } },
              })
            : await client.DELETE("/api/admin/messages/{messageId}", {
                ...options,
                params: { path: { messageId: id } },
              });
      if (response.status === 204) {
        if (onDeleted) onDeleted();
        else window.location.replace(deletedHref);
        return;
      }
      const code = errorCode(error);
      if (response.status === 401) {
        sessionEnded();
        return;
      }
      if (code === "CSRF_INVALID") {
        const session = await currentSession();
        if (session.kind === "unauthenticated") {
          sessionEnded();
          return;
        }
        if (session.kind === "authenticated") {
          setRecoveredCsrf(session.auth.csrfToken);
          warn(
            "Halaman diperbarui. Periksa data, lalu konfirmasi penghapusan sekali lagi.",
            false,
          );
          return;
        }
      }
      if (code && failureMessages[code]) {
        warn(failureMessages[code], code === "NOT_FOUND");
        return;
      }
    } catch {
      // A transport failure does not establish whether the delete committed.
    } finally {
      request.current = false;
      setPending(false);
      close();
    }
    warn(
      "Hasil penghapusan belum terkonfirmasi. Muat ulang halaman sebelum mencoba lagi.",
      true,
    );
  }

  const dialog = confirming && (
    <ConfirmationDialog
      confirmLabel={label + " permanen"}
      destructive
      permanentDelete
      describedBy={descriptionId}
      heading={label + " permanen?"}
      id={headingId}
      pending={pending}
      pendingLabel="Menghapus…"
      confirmDisabled={signingOut || disabled}
      onCancel={close}
      onConfirm={() => void remove()}
    >
      {quote}
      <p>
        <strong>{name}</strong> akan dihapus permanen. Tindakan ini tidak dapat
        dibatalkan.
      </p>
      <p>
        {kind === "invitation"
          ? "Tautan undangan berhenti berfungsi. Daftar tamu, RSVP, ucapan, dan riwayat undangan ini ikut terhapus."
          : kind === "event"
            ? "Pilihan undangan, riwayat, dan materi acara ini ikut terhapus. Undangan dan acara lain tetap ada."
            : "Tamu tetap dapat menulis ucapan baru. Untuk menutupnya dari galeri saja, pilih Sembunyikan."}
      </p>
      {kind === "event" && (
        <p>
          Jika tamu hanya menjawab RSVP untuk acara ini, RSVP-nya kembali ke
          Belum menjawab.
        </p>
      )}
    </ConfirmationDialog>
  );
  if (onClose) return dialog;

  return (
    <div
      className={
        menuLabel
          ? undefined
          : "grid justify-items-start gap-2 max-sm:justify-items-stretch"
      }
    >
      {menuLabel ? (
        <RowActions label={menuLabel}>
          {menuItems}
          {menuItems && <DropdownMenuSeparator />}
          <DropdownMenuItem
            variant="destructive"
            disabled={!hydrated || signingOut || disabled || pending || reload}
            onSelect={() => {
              setMessage("");
              setConfirming(true);
            }}
          >
            Hapus
          </DropdownMenuItem>
        </RowActions>
      ) : (
        <Button
          variant="destructive-outline"
          type="button"
          aria-label={
            kind === "event"
              ? label + " " + name
              : kind === "message"
                ? `${label} (${name})`
                : label
          }
          disabled={!hydrated || signingOut || disabled || pending || reload}
          onClick={() => {
            setMessage("");
            setConfirming(true);
          }}
        >
          {label}
        </Button>
      )}
      {message && <ActionFeedback tone="warning">{message}</ActionFeedback>}
      {reload && !menuLabel && (
        <Button
          variant="secondary"
          type="button"
          onClick={() => window.location.reload()}
        >
          Muat ulang halaman
        </Button>
      )}
      {dialog}
    </div>
  );
}
