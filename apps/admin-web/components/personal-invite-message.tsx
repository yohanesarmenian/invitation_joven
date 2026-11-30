"use client";

import { useEffect, useRef, useState } from "react";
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

type Draft = {
  wording: string;
  context: MessageContext;
  language: MessageLanguage;
  version: number;
};

export function PersonalInviteMessage({
  invitationId,
  publicInvitationOrigin,
}: {
  invitationId: string;
  publicInvitationOrigin: string;
}) {
  const hydrated = useHydrated();
  const [language, setLanguage] = useState<MessageLanguage>("en");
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
      text: "Unable to read the current invitation link or details. Check the invitation and try again.",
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
          text: "Review the wording before sharing this message.",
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
            ? "The invitation link changed. Review the updated preview before sharing."
            : "The invitation details changed. Review the updated preview before sharing.",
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
            text: "Personal invitation message copied.",
          });
      } catch {
        if (controller.signal.aborted) return;
        setFeedback({
          tone: "warning",
          text: "Clipboard unavailable. Select the preview to copy manually.",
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
    <section className="detail-section">
      <h2>Personal invitation message</h2>
      <p>Choose a template and review the message before sharing.</p>
      <div className="invitation-actions">
        <label htmlFor="personal-message-language">Template language</label>
        <select
          id="personal-message-language"
          value={language}
          disabled={busy}
          onChange={(event) =>
            setLanguage(event.target.value === "id" ? "id" : "en")
          }
        >
          <option value="en">English</option>
          <option value="id">Bahasa Indonesia</option>
        </select>
        <button disabled={busy} onClick={() => void share("template")}>
          {draft
            ? "Replace with selected template"
            : "Prepare personal message"}
        </button>
      </div>
      {draft && (
        <>
          <label htmlFor="personal-message-wording">Message wording</label>
          <textarea
            id="personal-message-wording"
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
          <label htmlFor="personal-message">Message preview</label>
          <textarea
            ref={preview}
            id="personal-message"
            rows={10}
            value={personalMessage(
              draft.context,
              link ?? "[Current link added after verification]",
              draft.language,
              draft.wording,
            )}
            readOnly
          />
          <div className="invitation-actions">
            <button disabled={busy} onClick={() => void share("copy")}>
              Copy personal message
            </button>
            <button disabled={busy} onClick={() => void share("whatsapp")}>
              Open WhatsApp with message
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setDraft(undefined);
                setLink(undefined);
                setFeedback(undefined);
              }}
            >
              Dismiss message preview
            </button>
          </div>
        </>
      )}
      {pending && (
        <p role="status">Checking current invitation link and details…</p>
      )}
      {feedback && (
        <ActionFeedback tone={feedback.tone}>{feedback.text}</ActionFeedback>
      )}
    </section>
  );
}
