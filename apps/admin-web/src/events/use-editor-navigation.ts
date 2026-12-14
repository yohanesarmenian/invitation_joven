"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useUnsavedChanges } from "../../components/unsaved-changes";

type EditorState = { pending: boolean; blocked: boolean; dirty: boolean };

export function useEditorNavigation(
  getState: () => EditorState,
  onBlocked: () => void,
) {
  const router = useRouter();
  const { register, guard } = useUnsavedChanges();
  // Editors pass fresh closures each render; the listeners and their leaving flag must outlive renders.
  const latest = useRef({ getState, onBlocked });
  useEffect(() => {
    latest.current = { getState, onBlocked };
  });
  useEffect(() => {
    const getState = () => latest.current.getState();
    const onBlocked = () => latest.current.onBlocked();
    // Set once an exit is confirmed (or nothing needs saving) so the way out is not guarded again.
    let leaving = false;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving) return;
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
          leaving = true;
          router.push(href);
        });
      }
    };
    // Back lands on a same-URL sentinel entry first, so a draft can be kept by re-adding it.
    const sentinel = () => history.pushState({ adminEditorSentinel: true }, "");
    if (!history.state?.adminEditorSentinel) sentinel();
    const protectBack = (event: PopStateEvent) => {
      if (leaving || event.state?.adminEditorSentinel) return;
      const { pending, blocked, dirty } = getState();
      const leave = () => {
        leaving = true;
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
      leaving = true;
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
}
