"use client";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { useRef, useState } from "react";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  archiveInvitation,
  loadPublicUrl,
  regenerateInvitationToken,
  UNCERTAIN_REGENERATION,
} from "../src/invitations/lifecycle";

export function InvitationActions({
  archivedAt,
  csrfToken,
  invitationId,
  invitationName,
  hasGuestHistory,
  publicTokenVersion,
  status,
}: {
  archivedAt: string | null;
  csrfToken: string;
  invitationId: string;
  invitationName: string;
  hasGuestHistory: boolean;
  publicTokenVersion: number;
  status: "ACTIVE" | "ARCHIVED";
}) {
  const [csrf, setCsrf] = useState(csrfToken);
  const [version, setVersion] = useState(publicTokenVersion);
  const [publicUrl, setPublicUrl] = useState("");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<"info" | "success" | "error" | "warning">(
    "info",
  );
  const [pending, setPending] = useState<
    "public-url" | "archive" | "regenerate" | "recover" | null
  >(null);
  const [dialog, setDialog] = useState<"archive" | "regenerate" | null>(null);
  const notice = useRef<HTMLDivElement>(null);
  const active = status === "ACTIVE";
  function notify(
    message: string,
    tone: "info" | "success" | "error" | "warning" = "error",
  ) {
    setMessage(message);
    setTone(tone);
    requestAnimationFrame(() => notice.current?.focus());
  }

  async function viewPublicUrl(kind: "public-url" | "recover" = "public-url") {
    if (pending) return;
    setPending(kind);
    const result = await loadPublicUrl(invitationId);
    setPending(null);
    if (result.kind === "loaded") {
      setPublicUrl(result.data.publicUrl);
      setVersion(result.data.publicTokenVersion);
      notify("Tautan publik terbaru sudah dimuat.", "success");
      return;
    }
    if (result.kind === "session-ended") {
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (result.kind === "archived")
      notify("Undangan yang diarsipkan tidak memiliki tautan publik aktif.");
    else if (result.kind === "not-found") notify("Undangan tidak ditemukan.");
    else
      notify(
        result.kind === "rejected"
          ? result.message
          : "Tautan publik terbaru belum dapat dimuat.",
      );
  }

  async function copyPublicUrl() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      notify("Tautan publik disalin.", "success");
    } catch {
      notify("Pilih dan salin tautan secara manual.");
    }
  }

  async function confirmArchive() {
    if (pending) return;
    setPending("archive");
    const result = await archiveInvitation(invitationId, csrf);
    setPending(null);
    if (result.kind === "archived") {
      window.location.replace(`/invitations/${invitationId}?archived=1`);
      return;
    }
    setDialog(null);
    if (result.kind === "session-ended") {
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      notify(result.message);
      return;
    }
    notify(
      result.kind === "not-found"
        ? "Undangan tidak ditemukan."
        : result.kind === "conflict"
          ? "Undangan belum dapat diarsipkan. Muat ulang detail terbaru sebelum mencoba lagi."
          : result.kind === "rejected"
            ? result.message
            : "Hasil pengarsipan belum terkonfirmasi. Muat ulang detail sebelum mencoba lagi.",
    );
  }

  async function confirmRegenerate() {
    if (pending) return;
    setPending("regenerate");
    const result = await regenerateInvitationToken(invitationId, version, csrf);
    setPending(null);
    setDialog(null);
    if (result.kind === "regenerated") {
      setPublicUrl(result.data.publicUrl);
      setVersion(result.data.publicTokenVersion);
      notify("Tautan publik baru berhasil dibuat.", "success");
      return;
    }
    if (result.kind === "session-ended") {
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      notify(result.message);
      return;
    }
    if (result.kind === "conflict") {
      notify(
        "Tautan publik telah berubah. Muat ulang tautan terbaru sebelum menggantinya lagi.",
      );
      return;
    }
    notify(
      result.kind === "not-found"
        ? "Undangan tidak ditemukan."
        : result.kind === "rejected"
          ? result.message
          : UNCERTAIN_REGENERATION,
    );
  }

  return (
    <section className="detail-section lifecycle-section">
      <div className="section-heading">
        <h2>Tautan, arsip, dan penghapusan</h2>
        <p>Tautan publik bersifat pribadi. Tampilkan atau ganti hanya jika diperlukan.</p>
      </div>
      {archivedAt && (
        <p className="notice" role="status">
          Undangan ini telah diarsipkan. Tamu tidak dapat membukanya.
        </p>
      )}
      <div ref={notice} tabIndex={-1}>
        {message && <ActionFeedback tone={tone}>{message}</ActionFeedback>}
      </div>
      <div className="lifecycle-actions">
        <button
          className="invitation-secondary"
          disabled={!active || pending !== null}
          onClick={() => viewPublicUrl()}
          type="button"
        >
          {pending === "public-url" ? "Memuat…" : "Lihat tautan publik"}
        </button>
        <button
          className="danger-secondary"
          disabled={!active || pending !== null}
          onClick={() => setDialog("regenerate")}
          type="button"
        >
          Ganti tautan publik
        </button>
        <button
          className="danger-secondary"
          disabled={!active || pending !== null}
          onClick={() => setDialog("archive")}
          type="button"
        >
          Arsipkan undangan
        </button>
      </div>
      <DeleteAdminRecord
        kind="invitation"
        id={invitationId}
        name={invitationName}
        csrfToken={csrf}
        disabled={pending !== null}
        blockedReason={hasGuestHistory
          ? active
            ? "Undangan ini memiliki riwayat. Arsipkan untuk menutup akses tamu."
            : "Riwayat undangan yang sudah diarsipkan tetap disimpan."
          : undefined}
      />
      {publicUrl && (
        <div className="public-url-control">
          <label htmlFor="publicUrl">Tautan publik saat ini</label>
          <textarea id="publicUrl" readOnly rows={3} value={publicUrl} />
          <p className="hint">Versi token saat ini: {version}</p>
          <button
            className="invitation-secondary"
            disabled={pending !== null}
            onClick={copyPublicUrl}
            type="button"
          >
            Salin tautan publik
          </button>
        </div>
      )}
      {message === UNCERTAIN_REGENERATION && (
        <button
          className="invitation-secondary"
          disabled={pending !== null}
          onClick={() => viewPublicUrl("recover")}
          type="button"
        >
          {pending === "recover" ? "Memuat ulang…" : "Muat ulang tautan"}
        </button>
      )}
      {dialog === "archive" && (
        <ConfirmationDialog
          confirmLabel="Arsipkan undangan"
          describedBy="archive-desc"
          heading="Arsipkan undangan"
          id="archive-title"
          onCancel={() => setDialog(null)}
          onConfirm={confirmArchive}
          pending={pending === "archive"}
        >
          <p>
            Tamu tidak akan bisa membuka undangan, menjawab RSVP, atau meninggalkan pesan. Riwayatnya tetap tersedia di Admin.
          </p>
        </ConfirmationDialog>
      )}
      {dialog === "regenerate" && (
        <ConfirmationDialog
          confirmLabel="Ganti tautan publik"
          describedBy="regenerate-desc"
          heading="Ganti tautan publik"
          id="regenerate-title"
          onCancel={() => setDialog(null)}
          onConfirm={confirmRegenerate}
          pending={pending === "regenerate"}
        >
          <p>
            Setelah tautan baru dibuat, tautan lama langsung berhenti berfungsi. Kirim tautan baru kepada semua tamu yang sudah menerima tautan lama.
          </p>
        </ConfirmationDialog>
      )}
    </section>
  );
}
