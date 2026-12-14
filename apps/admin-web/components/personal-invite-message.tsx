"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import {
  safeInvitationUrl,
  whatsappInvitationUrl,
} from "../src/invitations/create-workflow";
import {
  loadMessageContext,
  loadPublicUrl,
  type MessageContext,
} from "../src/invitations/lifecycle";
import { fillMessageTemplate } from "../src/invitations/message-template";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { FormActions } from "./ui/form-actions";

type Draft = { context: MessageContext; version: number };

export function PersonalInviteMessage({
  copyLink,
  invitationId,
  publicInvitationOrigin,
}: {
  copyLink: ReactNode;
  invitationId: string;
  publicInvitationOrigin: string;
}) {
  const hydrated = useHydrated();
  const [draft, setDraft] = useState<Draft>();
  const [link, setLink] = useState<string>();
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
      const context = details.data;
      setLink(publicUrl);
      if (action === "template" || !draft) {
        setDraft({ context, version: publicTokenVersion });
        setFeedback({
          tone: "info",
          text: "Periksa isi pesan sebelum membagikannya.",
        });
        return;
      }

      const linkChanged =
        draft.version !== publicTokenVersion || (link && link !== publicUrl);
      if (
        linkChanged ||
        draft.context.name !== context.name ||
        draft.context.template !== context.template
      ) {
        setDraft({ context, version: publicTokenVersion });
        setFeedback({
          tone: "warning",
          text: linkChanged
            ? "Tautan undangan berubah. Periksa pratinjau terbaru sebelum membagikannya."
            : "Nama undangan atau templat pesan berubah. Periksa pratinjau terbaru sebelum membagikannya.",
        });
        return;
      }

      const text = fillMessageTemplate(context.template, {
        name: context.name,
        link: publicUrl,
      });
      if (action === "whatsapp") {
        const href = whatsappInvitationUrl(publicUrl, text);
        if (!href) return;
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.rel = "noopener noreferrer";
        anchor.click();
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        if (!controller.signal.aborted) {
          setFeedback(undefined);
          toast.success("Pesan WhatsApp disalin.");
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
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
        <Button
          ref={prepare}
          variant={draft ? "secondary" : "default"}
          disabled={busy}
          onClick={() => void share("template")}
        >
          {draft ? "Muat ulang pesan" : "Siapkan pesan WhatsApp"}
        </Button>
        {copyLink}
      </div>
      {draft && (
        <div className="mt-1 grid min-w-0 grid-cols-1 gap-3 border-t pt-4">
          <Field className="min-w-0">
            <FieldLabel htmlFor="personal-message">Pratinjau pesan</FieldLabel>
            <Textarea
              ref={preview}
              id="personal-message"
              lang="id"
              rows={12}
              className="max-h-96"
              value={fillMessageTemplate(draft.context.template, {
                name: draft.context.name,
                link: link ?? "[Tautan terbaru ditambahkan setelah verifikasi]",
              })}
              readOnly
            />
            <FieldDescription>
              Isi pesan mengikuti{" "}
              <Link
                href="/settings/message-template"
                prefetch={false}
                className="font-medium text-foreground underline underline-offset-4"
              >
                templat pesan
              </Link>
              .
            </FieldDescription>
          </Field>
          <div className="col-span-full flex flex-col gap-2">
            <p className="text-muted-foreground">
              Periksa penerima di WhatsApp sebelum mengirim.
            </p>
            <FormActions>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setLink(undefined);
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
                Salin pesan WhatsApp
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
      {pending && <p role="status">Memeriksa tautan dan detail undangan…</p>}
      {feedback && (
        <ActionFeedback tone={feedback.tone}>{feedback.text}</ActionFeedback>
      )}
    </div>
  );
}
