"use client";

import { useCallback, useEffect, useRef } from "react";
import { useUnsavedChanges } from "../../components/unsaved-changes";

// "admin:session-ended" is the confirmed sign-out signal: editors clear their drafts on it.
const SIGNED_OUT_EVENT = "admin:session-ended";
let discarding = false;

/**
 * Guards an editor's unsaved work against refresh, tab close and in-app
 * navigation, and lets the session guard say the work is still on the page.
 * Drafts stay in memory only. Returns `release`, to call right before a
 * deliberate full-page navigation after a confirmed save.
 */
export function useDraftProtection(dirty: boolean) {
  const { register } = useUnsavedChanges();
  const latest = useRef(dirty);
  useEffect(() => {
    latest.current = dirty;
  });
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!latest.current || discarding) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const signedOut = () => {
      discarding = true;
    };
    const unregister = register(() => latest.current && !discarding);
    window.addEventListener("beforeunload", warn);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    return () => {
      unregister();
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
    };
  }, [register]);
  return useCallback(() => {
    latest.current = false;
  }, []);
}

/**
 * Leaves the page without a "leave site?" prompt after clearing editor drafts,
 * for an account or role change: the previous account's work must never be
 * offered again, not even by cancelling the prompt.
 */
export function leaveDiscardingDrafts(url: string) {
  discarding = true;
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  window.location.replace(url);
}
