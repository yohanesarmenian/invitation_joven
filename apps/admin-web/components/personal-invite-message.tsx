"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import {
  safeInvitationUrl,
  whatsappInvitationUrl,
} from "../src/invitations/create-workflow";
import {
  loadMessageContext,
  loadPublicUrl,
} from "../src/invitations/lifecycle";
import {
  personalMessage,
  personalWording,
  withoutInvitationLinks,
  type MessageContext,
  type MessageLanguage,
} from "../src/invitations/personal-message";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";

type Draft = {
  wording: string;
  context: MessageContext;
  language: MessageLanguage;
  version: number;
};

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
  const [language, setLanguage] = useState<MessageLanguage>("id");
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
  const wordingInput = useRef<HTMLTextAreaElement>(null);
  const hasDraft = Boolean(draft);

  useEffect(() => {
    const active = document.activeElement;
    if (hasDraft && (active === prepare.current || active === document.body)) {
      wordingInput.current?.focus();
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
    function sessionEnded() {
      clearLink();
      setDraft(undefined);
    }
    window.addEventListener("pagehide", clearLink);
    window.addEventListener("admin:signout", clearLink);
    window.addEventListener("admin:session-ended", sessionEnded);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current?.abort();
      window.removeEventListener("pagehide", clearLink);
      window.removeEventListener("admin:signout", clearLink);
      window.removeEventListener("admin:session-ended", sessionEnded);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  function readFailed(kind: string) {
    setLink(undefined);
    if (kind === "session-ended") {
      setDraft(undefined);
      window.location.replace(SESSION_ENDED_PATH);
      return;
    }
    if (kind === "archived" || kind === "not-found") setDraft(undefined);
    setFeedback({
      tone: "error",
      text: "Tautan atau detail undangan belum dapat dimuat. Periksa undangan lalu coba lagi.",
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
        setDraft({
          language,
          context,
          wording: personalWording(context.greeting, language),
          version: publicTokenVersion,
        });
        setFeedback({
          tone: "info",
          text: "Periksa isi pesan sebelum membagikannya.",
        });
        return;
      }

      const linkChanged =
        draft.version !== publicTokenVersion || (link && link !== publicUrl);
      const before = personalMessage(draft.context, "", draft.language);
      const after = personalMessage(context, "", draft.language);
      if (linkChanged || before !== after) {
        const previousWording = personalWording(
          draft.context.greeting,
          draft.language,
        );
        const wording =
          draft.wording === previousWording
            ? personalWording(context.greeting, draft.language)
            : draft.wording;
        setDraft({ ...draft, context, wording, version: publicTokenVersion });
        setFeedback({
          tone: "warning",
          text: linkChanged
            ? "Tautan undangan berubah. Periksa pratinjau terbaru sebelum membagikannya."
            : "Detail undangan berubah. Periksa pratinjau terbaru sebelum membagikannya.",
        });
        return;
      }

      const text = personalMessage(
        context,
        publicUrl,
        draft.language,
        draft.wording,
      );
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
        if (!controller.signal.aborted)
          setFeedback({
            tone: "success",
            text: "Pesan undangan pribadi disalin.",
          });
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
      <div className="grid grid-cols-1 items-end justify-start gap-x-3 gap-y-2 min-[701px]:grid-cols-[repeat(3,auto)]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="personal-message-language">Bahasa pesan</Label>
          <NativeSelect
            id="personal-message-language"
            value={language}
            disabled={busy}
            onChange={(event) =>
              setLanguage(event.target.value === "id" ? "id" : "en")
            }
          >
            <option value="id" lang="id">
              Bahasa Indonesia
            </option>
            <option value="en" lang="en">
              English
            </option>
          </NativeSelect>
        </div>
        <Button
          ref={prepare}
          variant={draft ? "secondary" : "default"}
          disabled={busy}
          onClick={() => void share("template")}
        >
          {draft ? "Gunakan templat ini" : "Siapkan pesan WhatsApp"}
        </Button>
        {copyLink}
      </div>
      {draft && (
        <div className="mt-1 grid min-w-0 grid-cols-1 gap-3 border-t pt-4 min-[851px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="personal-message-wording">Isi pesan</Label>
            <Textarea
              ref={wordingInput}
              id="personal-message-wording"
              lang={draft.language}
              rows={5}
              value={draft.wording}
              readOnly={busy}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  wording: withoutInvitationLinks(
                    event.target.value,
                    publicInvitationOrigin,
                  ),
                })
              }
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="personal-message">Pratinjau pesan</Label>
            <Textarea
              ref={preview}
              id="personal-message"
              lang={draft.language}
              rows={10}
              value={personalMessage(
                draft.context,
                link ?? "[Tautan terbaru ditambahkan setelah verifikasi]",
                draft.language,
                draft.wording,
              )}
              readOnly
            />
          </div>
          <div className="col-span-full flex flex-col gap-2">
            <p className="text-muted-foreground">
              Periksa penerima di WhatsApp sebelum mengirim.
            </p>
            <div className="flex flex-wrap items-center gap-2 max-[600px]:flex-col max-[600px]:items-stretch">
              <Button disabled={busy} onClick={() => void share("whatsapp")}>
                Buka WhatsApp
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void share("copy")}
              >
                Salin pesan pribadi
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setDraft(undefined);
                  setLink(undefined);
                  setFeedback(undefined);
                  prepare.current?.focus();
                }}
              >
                Tutup pratinjau
              </Button>
            </div>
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
