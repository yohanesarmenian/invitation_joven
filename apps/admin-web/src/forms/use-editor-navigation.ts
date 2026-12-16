"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { useUnsavedChanges } from "../../components/unsaved-changes";

type EditorState = { pending: boolean; blocked: boolean; dirty: boolean };

/**
 * Asks before a dirty or busy editor is left by an in-app link, browser Back,
 * refresh or tab close. Returns `release`, to call right before a deliberate
 * full-page navigation after a confirmed save.
 */
export function useEditorNavigation(
  getState: () => EditorState,
  onBlocked: () => void,
) {
  const router = useRouter();
  const { register, guard } = useUnsavedChanges();
  // Editors pass fresh closures each render; the listeners must outlive renders.
  const latest = useRef({ getState, onBlocked });
  // Set once an exit is confirmed (or nothing needs saving) so the way out is not guarded again.
  const leaving = useRef(false);
  useEffect(() => {
    latest.current = { getState, onBlocked };
  });
  useEffect(() => {
    const getState = () => latest.current.getState();
    const onBlocked = () => latest.current.onBlocked();
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      const { pending, blocked, dirty } = getState();
      if (pending || blocked || dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const protectLink = (event: MouseEvent) => {
      const anchor =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target ||
        anchor.origin !== location.origin ||
        anchor.getAttribute("href")?.startsWith("#") ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const { pending, blocked, dirty } = getState();
      if (!pending && !blocked && !dirty) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (pending || blocked) onBlocked();
      else {
        const href = anchor.pathname + anchor.search + anchor.hash;
        guard(() => {
          leaving.current = true;
          router.push(href);
        });
      }
    };
    // Back lands on a same-URL sentinel entry first, so a draft can be kept by re-adding it.
    const sentinel = () => history.pushState({ adminEditorSentinel: true }, "");
    if (!history.state?.adminEditorSentinel) sentinel();
    const protectBack = (event: PopStateEvent) => {
      if (leaving.current || event.state?.adminEditorSentinel) return;
      const { pending, blocked, dirty } = getState();
      const leave = () => {
        leaving.current = true;
        if (!(pending || blocked || dirty)) return history.go(-1);
        // Skip the entry under the sentinel too; a tab opened on this page has none, so discard in place.
        if (history.length < 3) location.reload();
        else history.go(-2);
      };
      if (!pending && !blocked && !dirty) return leave();
      sentinel();
      if (pending || blocked) onBlocked();
      else guard(leave);
    };
    const unregister = register(() => getState().dirty);
    // A confirmed sign-out or account change has already cleared the drafts; never hold the old page open.
    const signedOut = () => {
      leaving.current = true;
    };
    window.addEventListener("admin:session-ended", signedOut);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("popstate", protectBack);
    document.addEventListener("click", protectLink, true);
    return () => {
      unregister();
      window.removeEventListener("admin:session-ended", signedOut);
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("popstate", protectBack);
      document.removeEventListener("click", protectLink, true);
    };
  }, [guard, register, router]);
  return useCallback(() => {
    leaving.current = true;
  }, []);
}
