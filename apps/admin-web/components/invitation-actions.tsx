"use client";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  archiveInvitation,
  loadPublicUrl,
  regenerateInvitationToken,
  UNCERTAIN_REGENERATION,
} from "../src/invitations/lifecycle";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { Alert } from "./ui/alert";
import { FieldDescription } from "./ui/field";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";

export function InvitationActions({
  archivedAt,
  csrfToken,
  invitationId,
  invitationName,
  publicTokenVersion,
  status,
}: {
  archivedAt: string | null;
  csrfToken: string;
  invitationId: string;
  invitationName: string;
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
      setMessage("");
      toast.success("Tautan undangan disalin.");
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
    <Card className="flex flex-col gap-4 border-t-4 border-t-destructive">
      <CardHeader>
        <CardTitle asChild className="text-lg">
          <h2>Tautan, arsip, dan penghapusan</h2>
        </CardTitle>
        <CardDescription>
          Tautan publik bersifat pribadi. Tampilkan atau ganti hanya jika
          diperlukan.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {archivedAt && (
          <Alert role="status" className="my-0">
            Undangan ini telah diarsipkan. Tamu tidak dapat membukanya.
          </Alert>
        )}
        <div ref={notice} tabIndex={-1}>
          {message && <ActionFeedback tone={tone}>{message}</ActionFeedback>}
        </div>
        <div className="flex flex-wrap items-center gap-4 max-sm:flex-col max-sm:items-stretch">
          <Button
            variant="secondary"
            disabled={!active || pending !== null}
            onClick={() => viewPublicUrl()}
            type="button"
          >
            {pending === "public-url" ? "Memuat…" : "Lihat tautan publik"}
          </Button>
          <Button
            variant="destructive-outline"
            disabled={!active || pending !== null}
            onClick={() => setDialog("regenerate")}
            type="button"
          >
            Ganti tautan publik
          </Button>
          <Button
            variant="secondary"
            disabled={!active || pending !== null}
            onClick={() => setDialog("archive")}
            type="button"
          >
            Arsipkan undangan
          </Button>
        </div>
        <DeleteAdminRecord
          kind="invitation"
          id={invitationId}
          name={invitationName}
          csrfToken={csrf}
          disabled={pending !== null}
        />
        {publicUrl && (
          <div className="flex flex-col items-start gap-2 max-sm:items-stretch">
            <Label htmlFor="publicUrl">Tautan publik saat ini</Label>
            <Textarea
              id="publicUrl"
              readOnly
              rows={3}
              value={publicUrl}
              className="min-h-22 w-full wrap-anywhere"
            />
            <FieldDescription>Versi token saat ini: {version}</FieldDescription>
            <Button
              variant="secondary"
              disabled={pending !== null}
              onClick={copyPublicUrl}
              type="button"
            >
              Salin tautan publik
            </Button>
          </div>
        )}
        {message === UNCERTAIN_REGENERATION && (
          <Button
            className="self-start"
            variant="secondary"
            disabled={pending !== null}
            onClick={() => viewPublicUrl("recover")}
            type="button"
          >
            {pending === "recover" ? "Memuat ulang…" : "Muat ulang tautan"}
          </Button>
        )}
        {dialog === "archive" && (
          <ConfirmationDialog
            confirmLabel="Arsipkan undangan"
            destructive
            describedBy="archive-desc"
            heading="Arsipkan undangan"
            id="archive-title"
            onCancel={() => setDialog(null)}
            onConfirm={confirmArchive}
            pending={pending === "archive"}
          >
            <p>
              Tamu tidak akan bisa membuka undangan, menjawab RSVP, atau
              meninggalkan pesan. Riwayatnya tetap tersedia di Admin.
            </p>
          </ConfirmationDialog>
        )}
        {dialog === "regenerate" && (
          <ConfirmationDialog
            confirmLabel="Ganti tautan publik"
            destructive
            describedBy="regenerate-desc"
            heading="Ganti tautan publik"
            id="regenerate-title"
            onCancel={() => setDialog(null)}
            onConfirm={confirmRegenerate}
            pending={pending === "regenerate"}
          >
            <p>
              Setelah tautan baru dibuat, tautan lama langsung berhenti
              berfungsi. Kirim tautan baru kepada semua tamu yang sudah menerima
              tautan lama.
            </p>
          </ConfirmationDialog>
        )}
      </CardContent>
    </Card>
  );
}
