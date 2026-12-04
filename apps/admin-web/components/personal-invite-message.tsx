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
    <section className="detail-section">
      <h2>Pesan undangan pribadi</h2>
      <p>Pilih templat dan periksa isi pesan sebelum membagikannya.</p>
      <div className="invitation-actions">
        <label htmlFor="personal-message-language">Bahasa templat</label>
        <select
          id="personal-message-language"
          value={language}
          disabled={busy}
          onChange={(event) =>
            setLanguage(event.target.value === "id" ? "id" : "en")
          }
        >
          <option value="id" lang="id">Bahasa Indonesia</option>
          <option value="en" lang="en">English</option>
        </select>
        <button disabled={busy} onClick={() => void share("template")}>
          {draft
            ? "Ganti dengan templat terpilih"
            : "Siapkan pesan pribadi"}
        </button>
      </div>
      {draft && (
        <>
          <label htmlFor="personal-message-wording">Isi pesan</label>
          <textarea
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
          <label htmlFor="personal-message">Pratinjau pesan</label>
          <textarea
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
          <div className="invitation-actions">
            <button disabled={busy} onClick={() => void share("copy")}>
              Salin pesan pribadi
            </button>
            <button disabled={busy} onClick={() => void share("whatsapp")}>
              Buka WhatsApp dengan pesan ini
            </button>
            <button
              disabled={busy}
              onClick={() => {
                setDraft(undefined);
                setLink(undefined);
                setFeedback(undefined);
              }}
            >
              Tutup pratinjau pesan
            </button>
          </div>
        </>
      )}
      {pending && (
        <p role="status">Memeriksa tautan dan detail undangan…</p>
      )}
      {feedback && (
        <ActionFeedback tone={feedback.tone}>{feedback.text}</ActionFeedback>
      )}
    </section>
  );
}
