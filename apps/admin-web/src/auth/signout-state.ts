"use client";

import { useSyncExternalStore } from "react";

let pending = false;

export function isSignoutPending() {
  return pending;
}

export function setSignoutPending(value: boolean) {
  pending = value;
  window.dispatchEvent(
    new Event(value ? "admin:signout" : "admin:signout-interrupted"),
  );
}

function subscribe(listener: () => void) {
  window.addEventListener("admin:signout", listener);
  window.addEventListener("admin:signout-interrupted", listener);
  return () => {
    window.removeEventListener("admin:signout", listener);
    window.removeEventListener("admin:signout-interrupted", listener);
  };
}

export function useSignoutPending() {
  return useSyncExternalStore(subscribe, isSignoutPending, () => false);
}
