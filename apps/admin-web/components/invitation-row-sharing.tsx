"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  safeInvitationUrl,
  whatsappInvitationUrl,
} from "../src/invitations/create-workflow";
import { loadPublicUrl } from "../src/invitations/lifecycle";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { RowActions } from "./row-actions";

// The clipboard is shared across rows. Keep copy operations in user-visible order.
let copyInFlight: AbortController | null = null;
let handoffInFlight: AbortController | null = null;

type PreparedLink =
  | { action: "copy"; link: string }
  | { action: "whatsapp"; link: string; version: number };

export function InvitationRowSharing({
  invitationId,
  publicInvitationOrigin,
  copyOnly = false,
  menuLabel = "",
  children,
}: {
  invitationId: string;
  /** Unset when the invitation cannot be shared: list rows keep the menu with sharing disabled. */
  publicInvitationOrigin?: string;
  copyOnly?: boolean;
  /** List rows: "Aksi untuk {nama}"; `children` are the menu items placed before the sharing ones. */
  menuLabel?: string;
  children?: ReactNode;
}) {
  const request = useRef<AbortController | null>(null);
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [pending, setPending] = useState(false);
  const [prepared, setPrepared] = useState<PreparedLink>();
  const [feedback, setFeedback] = useState<{
    tone: FeedbackTone;
    message: string;
  }>();

  useEffect(() => {
    function clear() {
      request.current?.abort();
      request.current = null;
      setPrepared(undefined);
      setFeedback(undefined);
      setPending(false);
    }
    function hide() {
      if (document.visibilityState === "hidden") clear();
    }
    window.addEventListener("pagehide", clear);
    window.addEventListener("admin:signout", clear);
    document.addEventListener("visibilitychange", hide);
    return () => {
      clear();
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("admin:signout", clear);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  // List rows never grow: results without an open dialog become toasts there.
  function report(next: { tone: FeedbackTone; message: string }) {
    if (copyOnly) setFeedback(next);
    else toast[next.tone](next.message);
  }

  async function share(action: "copy" | "whatsapp" | "handoff") {
    if (request.current || isSignoutPending()) return;
    if (action === "handoff" && prepared?.action !== "whatsapp") return;
    if (action === "handoff" && handoffInFlight) {
      setFeedback({
        tone: "info",
        message:
          "Tautan WhatsApp lain sedang diperiksa. Coba lagi setelah selesai.",
      });
      return;
    }
    if (action === "copy" && copyInFlight) {
      report({
        tone: "info",
        message: "Tautan lain sedang disalin. Coba lagi setelah selesai.",
      });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    if (action === "copy") copyInFlight = controller;
    if (action === "handoff") handoffInFlight = controller;
    setPending(true);
    if (action !== "handoff") setPrepared(undefined);
    setFeedback(undefined);
    const loading = `share-${invitationId}`;
    if (!copyOnly && action !== "handoff")
      toast.loading("Memuat tautan undangan…", { id: loading });
    try {
      const timeout = window.setTimeout(
        () => controller.abort("timeout"),
        20_000,
      );
      const result = await loadPublicUrl(
        invitationId,
        controller.signal,
      ).finally(() => window.clearTimeout(timeout));
      if (controller.signal.aborted) {
        if (
          request.current === controller &&
          controller.signal.reason === "timeout"
        ) {
          setPrepared(undefined);
          report({
            tone: "error",
            message: "Waktu pemeriksaan tautan habis. Coba lagi.",
          });
        }
        return;
      }
      if (result.kind === "session-ended") {
        setPrepared(undefined);
        window.location.replace(SESSION_ENDED_PATH);
        return;
      }
      if (
        result.kind !== "loaded" ||
        !safeInvitationUrl(result.data.publicUrl) ||
        new URL(result.data.publicUrl).origin !== publicInvitationOrigin
      ) {
        setPrepared(undefined);
        const message =
          result.kind === "archived"
            ? "Undangan ini sudah diarsipkan. Muat ulang daftar."
            : result.kind === "not-found"
              ? "Undangan ini tidak ditemukan."
              : result.kind === "rejected"
                ? result.message
                : "Tautan undangan terbaru belum dapat diverifikasi.";
        report({ tone: "error", message });
        return;
      }
      const link = result.data.publicUrl;
      const version = result.data.publicTokenVersion;
      if (action === "whatsapp") {
        setPrepared({ link, version, action });
        setFeedback({
          tone: "info",
          message:
            "WhatsApp akan terbuka di tab ini. Periksa penerima sebelum mengirim.",
        });
        return;
      }
      if (action === "handoff") {
        if (prepared?.action !== "whatsapp") return;
        if (prepared.link !== link || prepared.version !== version) {
          setPrepared({ link, version, action: "whatsapp" });
          setFeedback({
            tone: "warning",
            message:
              "Tautan undangan berubah. Konfirmasikan lagi untuk membuka WhatsApp.",
          });
          return;
        }
        const href = whatsappInvitationUrl(link);
        if (!href) return;

        // Same-tab navigation works after the authorized read without a popup.
        const handoff = document.createElement("a");
        handoff.href = href;
        handoff.target = "_self";
        handoff.rel = "noopener noreferrer";
        setPrepared(undefined);
        handoff.click();
        return;
      }
      try {
        await navigator.clipboard.writeText(link);
        if (!controller.signal.aborted)
          toast.success("Tautan undangan disalin.");
      } catch {
        if (controller.signal.aborted) return;
        setPrepared({ link, action });
        setFeedback({
          tone: "warning",
          message:
            "Papan klip tidak tersedia. Pilih dan salin tautan secara manual.",
        });
      }
    } finally {
      toast.dismiss(loading);
      if (copyInFlight === controller) copyInFlight = null;
      if (handoffInFlight === controller) handoffInFlight = null;
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }

  const shareable = Boolean(publicInvitationOrigin);
  const status = pending && <p role="status">Memuat tautan undangan…</p>;
  const linkField = prepared?.action === "copy" && (
    <Label className="flex w-full max-w-lg min-w-0 flex-col items-start gap-1">
      Tautan undangan
      <Input
        readOnly
        value={prepared.link}
        onFocus={(event) => event.currentTarget.select()}
        autoComplete="off"
        spellCheck={false}
      />
    </Label>
  );
  const close = () => {
    // Escape or the overlay can close the dialog mid-check; the handoff must not run after that.
    request.current?.abort();
    setPrepared(undefined);
    setFeedback(undefined);
  };
  const closeButton = (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={close}
    >
      Tutup tautan
    </Button>
  );
  const message = feedback && (
    <ActionFeedback tone={feedback.tone}>{feedback.message}</ActionFeedback>
  );

  if (copyOnly)
    return (
      // Joins the parent sharing grid; extra rows span it.
      <div className="contents *:not-first:col-span-full *:not-first:justify-self-start">
        <Button
          type="button"
          variant="secondary"
          disabled={!hydrated || signingOut}
          aria-disabled={pending}
          onClick={() => void share("copy")}
        >
          Salin tautan
        </Button>
        {status}
        {linkField}
        {prepared && closeButton}
        {message}
      </div>
    );

  const sharingDisabled = !shareable || !hydrated || signingOut;
  return (
    <>
      <RowActions label={menuLabel}>
        {children}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={sharingDisabled}
          aria-disabled={sharingDisabled || pending || undefined}
          onSelect={() => void share("copy")}
        >
          Salin tautan
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={sharingDisabled}
          aria-disabled={sharingDisabled || pending || undefined}
          onSelect={() => void share("whatsapp")}
        >
          Siapkan WhatsApp
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!shareable} asChild>
          <Link href={`/invitations/${invitationId}#sharing`} prefetch={false}>
            Pesan WhatsApp
          </Link>
        </DropdownMenuItem>
      </RowActions>
      {/* Closing returns focus to the row menu trigger, which held it when the dialog opened. */}
      <Dialog
        open={Boolean(prepared)}
        onOpenChange={(open) => !open && close()}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>
            {prepared?.action === "whatsapp"
              ? "Buka WhatsApp?"
              : "Salin tautan undangan"}
          </DialogTitle>
          <div className="flex flex-col gap-3">
            {message}
            {linkField}
            {status}
            <div className="flex flex-wrap justify-end gap-2">
              {closeButton}
              {prepared?.action === "whatsapp" && (
                <Button
                  type="button"
                  disabled={!hydrated || signingOut}
                  aria-disabled={pending}
                  onClick={() => void share("handoff")}
                >
                  Buka WhatsApp
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
