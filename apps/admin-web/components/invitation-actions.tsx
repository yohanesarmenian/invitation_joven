"use client";
import { keepListReturn } from "../lib/list-return";
import { DeleteAdminRecord } from "./delete-admin-record";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending } from "../src/auth/signout-state";
import {
  archiveInvitation,
  loadPublicUrl,
  regenerateInvitationToken,
  restoreInvitation,
  UNCERTAIN_REGENERATION,
  type ArchiveInvitationResult,
} from "../src/invitations/lifecycle";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Alert } from "./ui/alert";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { FormActions } from "./ui/form-actions";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";

/** The archive failures both the detail page and the list row menu report. */
export function archiveFailure(
  result: Exclude<
    ArchiveInvitationResult,
    { kind: "archived" | "session-ended" | "csrf" }
  >,
) {
  return result.kind === "not-found"
    ? "Undangan tidak ditemukan."
    : result.kind === "conflict"
      ? "Undangan belum dapat diarsipkan. Muat ulang detail terbaru sebelum mencoba lagi."
      : result.kind === "rejected"
        ? result.message
        : "Undangan mungkin sudah diarsipkan. Muat ulang halaman untuk memeriksanya sebelum mencoba lagi.";
}

/** Pulihkan for the row menu, the detail menu and the archived detail cards. OWNER only, like the API. */
export function useRestoreInvitation(
  invitationId: string,
  csrf: string,
  setCsrf: (csrfToken: string) => void,
  /** Set on the detail page: replaces the URL so a stale `archived=1` toast flag goes away. */
  restoredHref?: string,
) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  async function restore() {
    if (pendingRef.current || isSignoutPending()) return;
    pendingRef.current = true;
    setPending(true);
    const result = await restoreInvitation(invitationId, csrf);
    pendingRef.current = false;
    setPending(false);
    if (result.kind === "restored") {
      toast.success("Undangan dipulihkan.");
      if (restoredHref) router.replace(keepListReturn(restoredHref));
      else router.refresh();
    } else if (result.kind === "session-ended") sessionEnded();
    else if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      toast.warning(result.message);
    } else
      toast.warning(
        result.kind === "not-found"
          ? "Undangan tidak ditemukan."
          : result.kind === "rejected"
            ? result.message
            : "Undangan mungkin sudah dipulihkan. Muat ulang halaman untuk memeriksanya sebelum mencoba lagi.",
      );
  }
  return [restore, pending] as const;
}

/** The archived Bagikan card's way back. */
export function RestoreInvitationButton({
  invitationId,
  csrfToken,
}: {
  invitationId: string;
  csrfToken: string;
}) {
  const [csrf, setCsrf] = useState(csrfToken);
  const [restore, pending] = useRestoreInvitation(
    invitationId,
    csrf,
    setCsrf,
    `/invitations/${invitationId}`,
  );
  return (
    <Button
      type="button"
      variant="secondary"
      aria-disabled={pending || undefined}
      onClick={() => void restore()}
    >
      {pending ? "Memulihkan…" : "Pulihkan"}
    </Button>
  );
}

export function ArchiveInvitationDialog({
  fade,
  onCancel,
  onConfirm,
  pending,
}: {
  fade?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
}) {
  return (
    <ConfirmationDialog
      confirmLabel="Arsipkan undangan"
      describedBy="archive-desc"
      fade={fade}
      heading="Arsipkan undangan?"
      id="archive-title"
      onCancel={onCancel}
      onConfirm={onConfirm}
      pending={pending}
      pendingLabel="Mengarsipkan…"
    >
      <p>
        Tamu tidak bisa membuka undangan, menjawab RSVP, atau mengirim ucapan.
        Riwayatnya tetap tersedia dan undangan bisa dipulihkan kapan saja.
      </p>
    </ConfirmationDialog>
  );
}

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
  const [pending, setPending] = useState<
    "public-url" | "archive" | "regenerate" | "recover" | null
  >(null);
  const [dialog, setDialog] = useState<"archive" | "regenerate" | null>(null);
  const notice = useRef<HTMLDivElement>(null);
  const active = status === "ACTIVE";
  const [restore, restoring] = useRestoreInvitation(
    invitationId,
    csrf,
    setCsrf,
    `/invitations/${invitationId}?tab=pengaturan`,
  );
  function notify(message: string) {
    setMessage(message);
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
      setMessage("");
      toast.success("Tautan undangan dimuat.");
      return;
    }
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "archived")
      notify(
        "Tidak dapat menampilkan tautan karena undangan sudah diarsipkan.",
      );
    else if (result.kind === "not-found") notify("Undangan tidak ditemukan.");
    else
      notify(
        result.kind === "rejected"
          ? result.message
          : "Belum dapat memuat tautan undangan. Coba lagi.",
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
      window.location.replace(
        keepListReturn(
          `/invitations/${invitationId}?tab=pengaturan&archived=1`,
        ),
      );
      return;
    }
    setDialog(null);
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      notify(result.message);
      return;
    }
    notify(archiveFailure(result));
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
      setMessage("");
      toast.success("Tautan undangan diganti.");
      return;
    }
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "csrf") {
      setCsrf(result.csrfToken);
      notify(result.message);
      return;
    }
    if (result.kind === "conflict") {
      notify(
        "Tautan undangan sudah berubah. Muat ulang tautan untuk melihat versi terbaru, lalu ulangi penggantian.",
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
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle asChild className="text-base">
          <h2>Tautan, arsip, dan penghapusan</h2>
        </CardTitle>
        <CardDescription>
          Tautan undangan bersifat pribadi. Tampilkan atau ganti hanya jika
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
          {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
        </div>
        <FormActions>
          {/* Destructive: the old link stops working for every guest who has it. */}
          <Button
            variant="destructive-outline"
            disabled={!active || pending !== null}
            onClick={() => setDialog("regenerate")}
            type="button"
          >
            Ganti tautan undangan
          </Button>
          <Button
            variant="secondary"
            disabled={!active || pending !== null}
            onClick={() => viewPublicUrl()}
            type="button"
          >
            {pending === "public-url" ? "Memuat…" : "Lihat tautan undangan"}
          </Button>
        </FormActions>
        {publicUrl && (
          <div className="flex flex-col items-start gap-2 max-sm:items-stretch">
            <Field>
              <FieldLabel htmlFor="publicUrl">
                Tautan undangan saat ini
              </FieldLabel>
              <Textarea
                id="publicUrl"
                readOnly
                rows={3}
                value={publicUrl}
                className="min-h-22 wrap-anywhere"
              />
              <FieldDescription>
                Versi tautan saat ini: {version}
              </FieldDescription>
            </Field>
            <Button
              variant="secondary"
              disabled={pending !== null}
              onClick={copyPublicUrl}
              type="button"
            >
              Salin tautan undangan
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
        {/* Archive and delete sit apart from the link actions. */}
        <div className="flex flex-wrap items-start gap-2 border-t pt-4 max-sm:flex-col max-sm:items-stretch">
          {active ? (
            <Button
              variant="secondary"
              disabled={pending !== null}
              onClick={() => setDialog("archive")}
              type="button"
            >
              Arsipkan undangan
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={pending !== null}
              aria-disabled={restoring || undefined}
              onClick={() => void restore()}
              type="button"
            >
              {restoring ? "Memulihkan…" : "Pulihkan undangan"}
            </Button>
          )}
          <DeleteAdminRecord
            kind="invitation"
            id={invitationId}
            name={invitationName}
            csrfToken={csrf}
            disabled={pending !== null}
          />
        </div>
        {dialog === "archive" && (
          <ArchiveInvitationDialog
            onCancel={() => setDialog(null)}
            onConfirm={confirmArchive}
            pending={pending === "archive"}
          />
        )}
        {dialog === "regenerate" && (
          <ConfirmationDialog
            confirmLabel="Ganti tautan undangan"
            destructive
            describedBy="regenerate-desc"
            heading="Ganti tautan undangan?"
            id="regenerate-title"
            onCancel={() => setDialog(null)}
            onConfirm={confirmRegenerate}
            pending={pending === "regenerate"}
            pendingLabel="Mengganti…"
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
