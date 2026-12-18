"use client";

import { useSyncExternalStore } from "react";

const LATER = "Coba lagi beberapa saat lagi.";
const OFFLINE = "Koneksi terputus. Coba lagi saat kembali online.";

/** The retry sentence for a failed load or save: blame the connection only when the browser knows it is offline. */
export function retryHint() {
  return typeof navigator !== "undefined" && navigator.onLine === false
    ? OFFLINE
    : LATER;
}

function subscribe(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

/** `retryHint()` that follows the browser going on- and offline; renders the online text on the server. */
export function RetryHint() {
  return useSyncExternalStore(subscribe, retryHint, () => LATER);
}
