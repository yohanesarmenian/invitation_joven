"use client";

import { useRef, useState } from "react";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { errorCode, SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { currentSession } from "../src/auth/browser-client";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ActionFeedback } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";

const blockedMessages: Record<string, string> = {
  INVITATION_HAS_HISTORY:
    "Undangan ini memiliki riwayat. Gunakan Arsipkan undangan untuk mempertahankan datanya.",
  EVENT_HAS_HISTORY:
    "Acara ini masih terkait dengan undangan, RSVP, atau riwayat kehadiran. Gunakan opsi nonaktif untuk mempertahankan datanya.",
  EVENT_HAS_MATERIALS:
    "Acara ini masih memiliki materi atau berkas tersimpan. Gunakan opsi nonaktif untuk mempertahankan datanya.",
  EVENT_HAS_CATERING_SNAPSHOT:
    "Acara ini tercatat dalam snapshot katering. Gunakan opsi nonaktif untuk mempertahankan datanya.",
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
  blockedReason,
  onDeleted,
}: {
  kind: "invitation" | "event";
  id: string;
  name: string;
  csrfToken: string;
  disabled?: boolean;
  blockedReason?: string;
  onDeleted?: () => void;
}) {
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const [recoveredCsrf, setRecoveredCsrf] = useState<string>();
  const request = useRef(false);
  const label = kind === "invitation" ? "Hapus undangan" : "Hapus acara";
  const headingId = "delete-title-" + id;
  const descriptionId = "delete-description-" + id;

  async function remove() {
    if (request.current || disabled || blockedReason || isSignoutPending())
      return;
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
        headers: { "X-CSRF-Token": recoveredCsrf ?? csrfToken },
        signal: AbortSignal.timeout(20_000),
      };
      const { response, error } =
        kind === "invitation"
          ? await client.DELETE("/api/admin/invitations/{invitationId}", {
              ...options,
              params: { path: { invitationId: id } },
            })
          : await client.DELETE("/api/admin/event-management/{eventId}", {
              ...options,
              params: { path: { eventId: id } },
            });
      if (response.status === 204) {
        if (onDeleted) onDeleted();
        else window.location.replace("/invitations?deleted=1");
        return;
      }
      const code = errorCode(error);
      if (response.status === 401) {
        window.location.replace(SESSION_ENDED_PATH);
        return;
      }
      if (code === "CSRF_INVALID") {
        const session = await currentSession();
        if (session.kind === "unauthenticated") {
          window.location.replace(SESSION_ENDED_PATH);
          return;
        }
        if (session.kind === "authenticated") {
          setRecoveredCsrf(session.auth.csrfToken);
          setMessage(
            "Sesi diperbarui. Periksa data lalu konfirmasi penghapusan sekali lagi.",
          );
          return;
        }
      }
      if (code && blockedMessages[code]) {
        setMessage(blockedMessages[code]);
        setReload(true);
        return;
      }
    } catch {
      // A transport failure does not establish whether the delete committed.
    } finally {
      request.current = false;
      setPending(false);
      setConfirming(false);
    }
    setReload(true);
    setMessage(
      "Hasil penghapusan belum terkonfirmasi. Muat ulang halaman sebelum mencoba lagi.",
    );
  }

  return (
    <div className="record-delete">
      {blockedReason ? (
        <p className="hint">{blockedReason}</p>
      ) : (
        <button
          className="danger-secondary"
          type="button"
          aria-label={kind === "event" ? label + " " + name : label}
          disabled={!hydrated || signingOut || disabled || pending || reload}
          onClick={() => {
            setMessage("");
            setConfirming(true);
          }}
        >
          {label}
        </button>
      )}
      {message && <ActionFeedback tone="warning">{message}</ActionFeedback>}
      {reload && (
        <button
          className="invitation-secondary"
          type="button"
          onClick={() => window.location.reload()}
        >
          Muat ulang halaman
        </button>
      )}
      {confirming && (
        <ConfirmationDialog
          confirmLabel={label + " permanen"}
          describedBy={descriptionId}
          heading={label}
          id={headingId}
          pending={pending}
          confirmDisabled={signingOut || disabled || Boolean(blockedReason)}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void remove()}
        >
          <p>
            <strong>{name}</strong> akan dihapus permanen.
          </p>
          <p>
            {kind === "invitation"
              ? "Tautan berhenti berfungsi. Daftar tamu dan pilihan sesi undangan ini ikut terhapus."
              : "Acara ini hilang dari daftar acara dan pilihan sesi."}
          </p>
          <p>
            {pending
              ? "Sedang memeriksa data terkait dan menghapus…"
              : "Sistem memeriksa ulang data terkait sebelum menghapus."}
          </p>
        </ConfirmationDialog>
      )}
    </div>
  );
}
