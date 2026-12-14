"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  safeInvitationUrl,
  whatsappInvitationUrl,
} from "../src/invitations/create-workflow";
import {
  loadMessageContext,
  loadPublicUrl,
} from "../src/invitations/lifecycle";
import { fillMessageTemplate } from "../src/invitations/message-template";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Field, FieldLabel } from "./ui/field";
import { Textarea } from "./ui/textarea";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { RowActions } from "./row-actions";

// The clipboard is shared across rows. Keep copy operations in user-visible order.
let copyInFlight: AbortController | null = null;
let handoffInFlight: AbortController | null = null;

type PreparedLink =
  | { action: "copy"; link: string }
  | { action: "message"; link: string; text: string }
  | { action: "whatsapp"; link: string; version: number; text: string };

export function InvitationRowSharing({
  invitationId,
  publicInvitationOrigin,
  copyOnly = false,
  messages = true,
  menuLabel = "",
  children,
  after,
}: {
  invitationId: string;
  /** Unset when the invitation cannot be shared: list rows keep the menu with sharing disabled. */
  publicInvitationOrigin?: string;
  copyOnly?: boolean;
  /** False for admin undangan: the message template is OWNER-only. */
  messages?: boolean;
  /** List rows: "Aksi untuk {nama}"; `children` are the menu items placed before the sharing ones. */
  menuLabel?: string;
  children?: ReactNode;
  /** List rows: menu items placed after the sharing ones. */
  after?: ReactNode;
}) {
  const request = useRef<AbortController | null>(null);
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const fieldId = useId();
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

  async function share(action: "copy" | "message" | "whatsapp" | "handoff") {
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
    const copying = action === "copy" || action === "message";
    if (copying && copyInFlight) {
      report({
        tone: "info",
        message: `${action === "copy" ? "Tautan" : "Pesan"} lain sedang disalin. Coba lagi setelah selesai.`,
      });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    if (copying) copyInFlight = controller;
    if (action === "handoff") handoffInFlight = controller;
    setPending(true);
    if (action !== "handoff") setPrepared(undefined);
    setFeedback(undefined);
    const loading = `share-${invitationId}`;
    if (!copyOnly && action !== "handoff")
      toast.loading(
        action === "copy" ? "Memuat tautan undangan…" : "Menyiapkan pesan…",
        { id: loading },
      );
    try {
      const timeout = window.setTimeout(
        () => controller.abort("timeout"),
        20_000,
      );
      // Messages use the saved template and current name, read alongside the link.
      const [result, context] = await Promise.all([
        loadPublicUrl(invitationId, controller.signal),
        action === "copy"
          ? undefined
          : loadMessageContext(invitationId, controller.signal),
      ]).finally(() => window.clearTimeout(timeout));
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
      if (
        result.kind === "session-ended" ||
        context?.kind === "session-ended"
      ) {
        setPrepared(undefined);
        sessionEnded();
        return;
      }
      if (
        result.kind !== "loaded" ||
        !safeInvitationUrl(result.data.publicUrl) ||
        new URL(result.data.publicUrl).origin !== publicInvitationOrigin ||
        (context && context.kind !== "loaded")
      ) {
        setPrepared(undefined);
        const message =
          result.kind === "archived" || context?.kind === "archived"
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
      const text =
        context?.kind === "loaded"
          ? fillMessageTemplate(context.data.template, {
              name: context.data.name,
              link,
            })
          : "";
      if (action === "whatsapp") {
        setPrepared({ link, version, text, action });
        setFeedback({
          tone: "info",
          message:
            "WhatsApp akan terbuka di tab ini. Periksa penerima sebelum mengirim.",
        });
        return;
      }
      if (action === "handoff") {
        if (prepared?.action !== "whatsapp") return;
        const linkChanged =
          prepared.link !== link || prepared.version !== version;
        if (linkChanged || prepared.text !== text) {
          setPrepared({ link, version, text, action: "whatsapp" });
          setFeedback({
            tone: "warning",
            message: linkChanged
              ? "Tautan undangan berubah. Konfirmasikan lagi untuk membuka WhatsApp."
              : "Nama undangan atau templat pesan berubah. Periksa pesan lalu konfirmasikan lagi.",
          });
          return;
        }
        const href = whatsappInvitationUrl(link, text);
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
        await navigator.clipboard.writeText(action === "copy" ? link : text);
        if (!controller.signal.aborted)
          toast.success(
            action === "copy"
              ? "Tautan undangan disalin."
              : "Pesan WhatsApp disalin.",
          );
      } catch {
        if (controller.signal.aborted) return;
        setPrepared(
          action === "copy" ? { link, action } : { link, text, action },
        );
        setFeedback({
          tone: "warning",
          message: `Papan klip tidak tersedia. Pilih dan salin ${action === "copy" ? "tautan" : "pesan"} secara manual.`,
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
    <Field className="max-w-lg min-w-0">
      <FieldLabel htmlFor={`${fieldId}-link`}>Tautan undangan</FieldLabel>
      <Input
        id={`${fieldId}-link`}
        readOnly
        value={prepared.link}
        onFocus={(event) => event.currentTarget.select()}
        autoComplete="off"
        spellCheck={false}
      />
    </Field>
  );
  const messageField = prepared && prepared.action !== "copy" && (
    <Field className="min-w-0">
      <FieldLabel htmlFor={`${fieldId}-message`}>Pratinjau pesan</FieldLabel>
      <Textarea
        id={`${fieldId}-message`}
        readOnly
        lang="id"
        rows={8}
        className="max-h-72"
        value={prepared.text}
        // Pre-select only for manual copy; the WhatsApp preview is for reading.
        onFocus={(event) =>
          prepared.action === "message" && event.currentTarget.select()
        }
      />
    </Field>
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
      Tutup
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
        {messages && (
          <>
            <DropdownMenuItem
              disabled={sharingDisabled}
              aria-disabled={sharingDisabled || pending || undefined}
              onSelect={() => void share("message")}
            >
              Salin pesan
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={sharingDisabled}
              aria-disabled={sharingDisabled || pending || undefined}
              onSelect={() => void share("whatsapp")}
            >
              Kirim WhatsApp
            </DropdownMenuItem>
          </>
        )}
        {after}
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
              : prepared?.action === "message"
                ? "Salin pesan"
                : "Salin tautan undangan"}
          </DialogTitle>
          <div className="flex flex-col gap-3">
            {message}
            {linkField}
            {messageField}
            {status}
          </div>
          <DialogFooter>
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
