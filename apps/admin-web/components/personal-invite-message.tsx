"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { safeInvitationUrl } from "../src/invitations/create-workflow";
import { openWhatsApp } from "../src/distribution/handoff";
import {
  loadMessageContext,
  loadPublicUrl,
  type MessageContext,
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
} from "../src/invitations/message-templates";
import {
  NOT_PROOF_OF_DELIVERY,
  ShareTemplatePicker,
} from "./share-template-picker";
import { useHydrated } from "../src/invitations/use-hydrated";
import {
  SendConfirmation,
  phoneChanged,
  sendFailure,
  usePrepared,
} from "./send-confirmation";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { FormActions } from "./ui/form-actions";

const PENDING_LINK = "[Tautan terbaru ditambahkan setelah verifikasi]";

/** deadlineAt: the effective RSVP deadline the preview shows; kept when the bearer link is cleared. */
type Draft = {
  context: MessageContext;
  version: number;
  deadlineAt: string | null;
};

export function PersonalInviteMessage({
  delivery,
  copyLink,
  csrfToken,
  invitationId,
  publicInvitationOrigin,
  recipientPhone,
}: {
  copyLink: ReactNode;
  delivery?: ReturnType<typeof usePrepared>;
  csrfToken: string;
  invitationId: string;
  publicInvitationOrigin: string;
  /** The number in Ringkasan, which the sender sees before pressing. */
  recipientPhone: string | null;
}) {
  const hydrated = useHydrated();
  const localDelivery = usePrepared(invitationId, !delivery);
  const [send, setSend] = delivery ?? localDelivery;
  // The number the sender has been shown; a background re-read never moves it.
  const [seenPhone, setSeenPhone] = useState(recipientPhone);
  const [draft, setDraft] = useState<Draft>();
  // One-time override; never saved and reset with every fresh preview.
  const [choice, setChoice] = useState(AS_ASSIGNED);
  const [link, setLink] = useState<string>();
  // The prompt to mark the send reads "Pesan disalin" until the message changes or WhatsApp opens.
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: FeedbackTone;
    text: string;
  }>();
  const [pending, setPending] = useState(false);
  const signingOut = useSignoutPending();
  const request = useRef<AbortController | null>(null);
  const preview = useRef<HTMLTextAreaElement>(null);

  const prepare = useRef<HTMLButtonElement>(null);
  const hasDraft = Boolean(draft);

  useEffect(() => {
    const active = document.activeElement;
    if (hasDraft && (active === prepare.current || active === document.body)) {
      preview.current?.focus();
    }
  }, [hasDraft]);

  useEffect(() => {
    function clearLink() {
      request.current?.abort();
      request.current = null;
      setLink(undefined);
      setFeedback(undefined);
      setPending(false);
    }
    function hide() {
      if (document.visibilityState === "hidden") clearLink();
    }
    function signedOut() {
      clearLink();
      setDraft(undefined);
    }
    window.addEventListener("pagehide", clearLink);
    window.addEventListener("admin:signout", clearLink);
    window.addEventListener("admin:session-ended", signedOut);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current?.abort();
      window.removeEventListener("pagehide", clearLink);
      window.removeEventListener("admin:signout", clearLink);
      window.removeEventListener("admin:session-ended", signedOut);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  function readFailed(kind: string) {
    setLink(undefined);
    if (kind === "session-ended") {
      // The draft stays for the same account; sign-out clears it via "admin:session-ended".
      sessionEnded();
      return;
    }
    if (kind === "archived" || kind === "not-found") setDraft(undefined);
    setFeedback({
      tone: "error",
      text: "Belum dapat memuat tautan atau detail undangan. Coba lagi.",
    });
  }

  async function share(action: "template" | "copy" | "whatsapp") {
    if (
      isSignoutPending() ||
      request.current ||
      (action !== "template" && !draft)
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFeedback(undefined);
    const timeout = window.setTimeout(
      () => controller.abort("timeout"),
      20_000,
    );
    function stopped() {
      if (!controller.signal.aborted) return false;
      if (
        controller.signal.reason === "timeout" &&
        request.current === controller
      )
        readFailed("unavailable");
      return true;
    }
    try {
      const details = await loadMessageContext(invitationId, controller.signal);
      if (stopped()) return;
      if (details.kind !== "loaded") {
        readFailed(details.kind);
        return;
      }
      const result = await loadPublicUrl(invitationId, controller.signal);
      if (stopped()) return;
      if (
        result.kind !== "loaded" ||
        !safeInvitationUrl(result.data.publicUrl) ||
        new URL(result.data.publicUrl).origin !== publicInvitationOrigin
      ) {
        readFailed(result.kind);
        return;
      }
      const { publicUrl, publicTokenVersion } = result.data;
      const deadlineAt = result.data.effectiveRsvpDeadlineAt ?? null;
      const context = details.data;
      setLink(publicUrl);
      if (action !== "copy") setCopied(false);
      if (action === "template" || !draft) {
        setDraft({ context, version: publicTokenVersion, deadlineAt });
        setChoice(AS_ASSIGNED);
        setFeedback({
          tone: "info",
          text: "Periksa isi pesan sebelum membagikannya.",
        });
        return;
      }

      const change = shareChange(
        { ...draft, link: link ?? publicUrl },
        { context, version: publicTokenVersion, link: publicUrl },
        choice,
      );
      const resolved = resolveShare(context, choice);
      const fill = (deadline: string | null) =>
        fillMessageTemplate(resolved?.body ?? "", {
          name: context.name,
          link: publicUrl,
          deadlineAt: deadline,
        });
      const text = fill(deadlineAt);
      // A deadline moved since the preview: the sender reads the new date before sharing.
      const deadlineMoved = !change && text !== fill(draft.deadlineAt);
      if (change || !resolved || deadlineMoved) {
        setDraft({ context, version: publicTokenVersion, deadlineAt });
        setCopied(false);
        if (change === "choice" || change === "assignment")
          setChoice(AS_ASSIGNED);
        setFeedback({
          tone: "warning",
          text:
            deadlineMoved && resolved
              ? "Batas RSVP baru saja berubah. Periksa pratinjau, lalu tekan lagi."
              : shareChangeMessage[change ?? "choice"],
        });
        return;
      }
      if (action === "copy" && !hasInvitationLink(text, publicUrl)) {
        setFeedback({
          tone: "error",
          text: "Pesan belum memuat tautan undangan ini, jadi tidak disalin. Template perlu memuat [LINK UNDANGAN].",
        });
        return;
      }
      if (action === "whatsapp") {
        const handoff = await openWhatsApp(
          invitationId,
          csrfToken,
          seenPhone,
          () => text,
          controller.signal,
        );
        // "opened": a fresh copy re-renders the confirmation and fallback links.
        if (handoff.kind === "opened") setSend({ ...handoff.data });
        else if (handoff.kind === "phone-changed") {
          setSend(handoff.data);
          setSeenPhone(handoff.data.recipientPhone);
          setFeedback({
            tone: "warning",
            text: phoneChanged(handoff.data.recipientPhone),
          });
        } else if (handoff.kind !== "aborted") {
          const failure = sendFailure(handoff);
          if (failure) setFeedback({ tone: "error", text: failure });
        }
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        if (!controller.signal.aborted) {
          setFeedback(undefined);
          setCopied(true);
          // Otherwise the confirmation below says it, next to "Tandai terkirim".
          if (!send || send.status === "SENT") toast.success("Pesan disalin.");
        }
      } catch {
        if (controller.signal.aborted) return;
        setFeedback({
          tone: "warning",
          text: "Papan klip tidak tersedia. Pilih teks pratinjau lalu salin secara manual.",
        });
        // The preview may have just reacquired its link after a hidden tab or failed read.
        window.requestAnimationFrame(() => {
          if (!controller.signal.aborted) {
            preview.current?.focus();
            preview.current?.select();
          }
        });
      }
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }

  const busy = !hydrated || pending || signingOut;
  const resolved = draft && resolveShare(draft.context, choice);
  const shownLink = link ?? PENDING_LINK;
  const message =
    draft &&
    fillMessageTemplate(resolved?.body ?? "", {
      name: draft.context.name,
      link: shownLink,
      deadlineAt: draft.deadlineAt,
    });
  // Only a message that carries the invitation link can be marked sent from here.
  const sendable = Boolean(
    resolved && message && hasInvitationLink(message, shownLink),
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
        <Button
          ref={prepare}
          variant={draft ? "secondary" : "default"}
          disabled={busy}
          onClick={() => void share("template")}
        >
          {draft ? "Muat ulang pesan" : "Siapkan Pesan"}
        </Button>
        {copyLink}
      </div>
      {draft && (
        <div className="mt-1 grid min-w-0 grid-cols-1 gap-3 border-t pt-4">
          <ShareTemplatePicker
            id="personal-message-template"
            context={draft.context}
            choice={choice}
            onChoice={setChoice}
            disabled={busy}
          />
          <Field className="min-w-0">
            <FieldLabel htmlFor="personal-message">Pratinjau pesan</FieldLabel>
            <Textarea
              ref={preview}
              id="personal-message"
              lang="id"
              rows={12}
              className="max-h-96"
              value={message}
              readOnly
            />
            <FieldDescription>
              Kelola isi pesan di{" "}
              <Link
                href="/settings/message-template"
                prefetch={false}
                className="font-medium text-foreground underline underline-offset-4"
              >
                Template Pesan
              </Link>
              .
            </FieldDescription>
          </Field>
          <div className="col-span-full flex flex-col gap-2">
            <p className="text-muted-foreground">
              Periksa penerima sebelum mengirim. {NOT_PROOF_OF_DELIVERY}
            </p>
            <FormActions>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setLink(undefined);
                  setCopied(false);
                  setFeedback(undefined);
                  prepare.current?.focus();
                }}
                type="button"
              >
                Tutup pratinjau
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void share("copy")}
                type="button"
              >
                Salin Pesan
              </Button>
              <Button
                disabled={busy}
                onClick={() => void share("whatsapp")}
                type="button"
              >
                Buka WhatsApp
              </Button>
            </FormActions>
          </div>
        </div>
      )}
      {send && (
        <SendConfirmation
          prepared={send}
          csrfToken={csrfToken}
          onChange={setSend}
          ready={sendable ? (copied ? "copied" : "prepared") : undefined}
        />
      )}
      {pending && <p role="status">Memeriksa tautan dan detail undangan…</p>}
      {feedback && (
        <ActionFeedback tone={feedback.tone}>{feedback.text}</ActionFeedback>
      )}
    </div>
  );
}
