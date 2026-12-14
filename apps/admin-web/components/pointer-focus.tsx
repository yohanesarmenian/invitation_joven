"use client";

import { useEffect } from "react";

/** Marks <html data-pointer> after a pointer press and clears it on any key, so focus rings follow real keyboard use. */
export function PointerFocus() {
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => root.setAttribute("data-pointer", "");
    const keyboard = () => root.removeAttribute("data-pointer");
    addEventListener("pointerdown", pointer, true);
    addEventListener("keydown", keyboard, true);
    return () => {
      removeEventListener("pointerdown", pointer, true);
      removeEventListener("keydown", keyboard, true);
    };
  }, []);
  return null;
}
