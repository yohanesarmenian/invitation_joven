"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import { safeInvitationUrl } from "../src/invitations/create-workflow";
import { loadPrepared } from "../src/distribution/client";
import type { DistributionPrepared } from "../src/distribution/contract";
import { openWhatsApp } from "../src/distribution/handoff";
import {
  loadMessageContext,
  loadPublicUrl,
} from "../src/invitations/lifecycle";
import {
  fillMessageTemplate,
  hasInvitationLink,
} from "../src/invitations/message-template";
import {
  AS_ASSIGNED,
  resolveShare,
  shareChange,
  shareChangeMessage,
  type ShareContext,
} from "../src/invitations/message-templates";
import {
  NOT_PROOF_OF_DELIVERY,
  ShareTemplatePicker,
} from "./share-template-picker";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import {
  SendConfirmation,
  phoneChanged,
  sendFailure,
  useHandoffReturn,
} from "./send-confirmation";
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
  | {
      action: "whatsapp";
      link: string;
      version: number;
      /** The effective RSVP deadline the preview showed. */
      deadlineAt: string | null;
      context: ShareContext;
      /** One-time template override; never saved. */
      choice: string;
      /** The send state and number the handoff goes to. */
      send: DistributionPrepared;
    };

export function InvitationRowSharing({
  invitationId,
  publicInvitationOrigin,
  copyOnly = false,
  messages = true,
  menuLabel = "",
  children,
  after,
  csrfToken,
  resume = false,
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
  /** Needed with `messages`: "Kirim WhatsApp" records "WhatsApp dibuka". */
  csrfToken?: string;
  /** List rows: offer "Tandai terkirim" when the tab comes back from this row's handoff. */
  resume?: boolean;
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
  useHandoffReturn(invitationId, resume ? csrfToken : undefined);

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
      const [result, context, send] = await Promise.all([
        loadPublicUrl(invitationId, controller.signal),
        action === "copy"
          ? undefined
          : loadMessageContext(invitationId, controller.signal),
        action === "whatsapp" ? loadPrepared(invitationId) : undefined,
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
      const deadlineAt = result.data.effectiveRsvpDeadlineAt ?? null;
      const shared = context?.kind === "loaded" ? context.data : undefined;
      if (action === "whatsapp") {
        if (!shared || !send) return;
        if (send.kind !== "ok") {
          const text = sendFailure(send);
          if (text) report({ tone: "error", message: text });
          return;
        }
        setPrepared({
          link,
          version,
          deadlineAt,
          context: shared,
          choice: AS_ASSIGNED,
          send: send.data,
          action,
        });
        setFeedback({
          tone: "info",
          message:
            "WhatsApp akan terbuka di tab ini. Periksa penerima sebelum mengirim.",
        });
        return;
      }
      if (action === "handoff") {
        if (prepared?.action !== "whatsapp" || !shared) return;
        const change = shareChange(
          prepared,
          { context: shared, link, version },
          prepared.choice,
        );
        const resolved = resolveShare(shared, prepared.choice);
        const fill = (deadline: string | null) =>
          fillMessageTemplate(resolved?.body ?? "", {
            name: shared.name,
            link,
            deadlineAt: deadline,
          });
        const text = fill(deadlineAt);
        // A deadline moved since the preview: the sender reads the new date before sending.
        const deadlineMoved = !change && text !== fill(prepared.deadlineAt);
        if (change || !resolved || deadlineMoved) {
          setPrepared({
            link,
            version,
            deadlineAt,
            context: shared,
            choice:
              change === "choice" || change === "assignment"
                ? AS_ASSIGNED
                : prepared.choice,
            send: prepared.send,
            action: "whatsapp",
          });
          setFeedback({
            tone: "warning",
            message:
              deadlineMoved && resolved
                ? "Batas RSVP baru saja berubah. Periksa pratinjau, lalu tekan Buka WhatsApp sekali lagi."
                : shareChangeMessage[change ?? "choice"],
          });
          return;
        }
        const handoff = await openWhatsApp(
          invitationId,
          csrfToken ?? "",
          prepared.send.recipientPhone,
          () => text,
          controller.signal,
        );
        // The app opens over this tab: keep the dialog for "Tandai terkirim" and the fallback links.
        if (handoff.kind === "opened")
          setPrepared({ ...prepared, send: handoff.data });
        else if (handoff.kind === "phone-changed") {
          setPrepared({ ...prepared, send: handoff.data });
          setFeedback({
            tone: "warning",
            message: phoneChanged(handoff.data.recipientPhone),
          });
        } else if (handoff.kind !== "aborted") {
          const text = sendFailure(handoff);
          if (text) setFeedback({ tone: "error", message: text });
        }
        return;
      }
      // Row "Salin pesan" uses the invitation's own template; the override lives in the WhatsApp dialog.
      const assigned = shared && resolveShare(shared, AS_ASSIGNED);
      const text = assigned
        ? fillMessageTemplate(assigned.body, {
            name: shared.name,
            link,
            deadlineAt,
          })
        : "";
      if (action === "message" && !hasInvitationLink(text, link)) {
        report({
          tone: "error",
          message:
            "Pesan belum memuat tautan undangan ini, jadi tidak disalin. Template perlu memuat [LINK UNDANGAN].",
        });
        return;
      }
      try {
        await navigator.clipboard.writeText(action === "copy" ? link : text);
        if (!controller.signal.aborted)
          if (action === "copy") toast.success("Tautan undangan disalin.");
          else
            toast.success("Pesan disalin.", {
              description: `Template: ${assigned?.label}. ${NOT_PROOF_OF_DELIVERY}`,
            });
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
  const messageText =
    prepared?.action === "whatsapp"
      ? fillMessageTemplate(
          resolveShare(prepared.context, prepared.choice)?.body ?? "",
          {
            name: prepared.context.name,
            link: prepared.link,
            deadlineAt: prepared.deadlineAt,
          },
        )
      : prepared?.action === "message"
        ? prepared.text
        : "";
  const messageField = prepared && prepared.action !== "copy" && (
    <Field className="min-w-0">
      <FieldLabel htmlFor={`${fieldId}-message`}>Pratinjau pesan</FieldLabel>
      <Textarea
        id={`${fieldId}-message`}
        readOnly
        lang="id"
        rows={8}
        className="max-h-72"
        value={messageText}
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
            {prepared?.action === "whatsapp" && (
              <SendConfirmation
                phone
                ready={
                  hasInvitationLink(messageText, prepared.link)
                    ? "prepared"
                    : undefined
                }
                prepared={prepared.send}
                csrfToken={csrfToken ?? ""}
                onChange={(send) => setPrepared({ ...prepared, send })}
              />
            )}
            {prepared?.action === "whatsapp" && (
              <ShareTemplatePicker
                id={`share-template-${invitationId}`}
                context={prepared.context}
                choice={prepared.choice}
                onChoice={(choice) => setPrepared({ ...prepared, choice })}
                disabled={pending}
              />
            )}
            {messageField}
            {prepared?.action === "whatsapp" && (
              <p className="text-sm text-muted-foreground">
                {NOT_PROOF_OF_DELIVERY}
              </p>
            )}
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
