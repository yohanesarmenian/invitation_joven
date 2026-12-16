"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

// Muted destructive actions use a light red tint and a thin keyboard-only focus ring.
const thinFocus = "focus-visible:outline-2 focus-visible:outline-offset-2";
const quietConfirm = `${thinFocus} border-destructive/25 bg-destructive/10 text-red-800 hover:not-disabled:bg-destructive/15`;

// Browsers keep keyboard mode after typing even when a menu then opens by click (Radix triggers never take
// pointer focus), so Batal would show its ring on a pointer open. Track the last input ourselves.
let lastInput: "pointer" | "keyboard" = "keyboard";
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (lastInput = "pointer"), true);
  window.addEventListener("keydown", () => (lastInput = "keyboard"), true);
}

/** The element to refocus when a dialog closes: a row-menu item unmounts with its menu, so use the menu's trigger. */
export function focusOrigin() {
  const active = document.activeElement as HTMLElement | null;
  const menu = active?.closest("[role=menu]");
  return menu
    ? document.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`)
    : active;
}

export function ConfirmationDialog({
  children,
  cancelLabel = "Batal",
  confirmLabel,
  describedBy,
  fade = false,
  heading,
  id,
  onCancel,
  onConfirm,
  pending,
  pendingLabel = "Memproses…",
  confirmDisabled = false,
  destructive = false,
  permanentDelete = false,
  mutedDestructive = permanentDelete,
}: {
  children: ReactNode;
  cancelLabel?: string;
  confirmLabel: string;
  describedBy: string;
  fade?: boolean;
  heading: string;
  id: string;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
  /** Confirm button text while `pending`, e.g. "Menghapus…". */
  pendingLabel?: string;
  confirmDisabled?: boolean;
  destructive?: boolean;
  permanentDelete?: boolean;
  /** Reuse the permanent-delete presentation for other destructive actions. */
  mutedDestructive?: boolean;
}) {
  // Callers mount this only while open, so there is no Radix Trigger to refocus; return focus to the opener.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    opener.current = focusOrigin();
  }, []);
  // Until the first key press, a pointer-opened dialog shows no ring on Batal.
  const [pointerOpen, setPointerOpen] = useState(
    () => mutedDestructive && lastInput === "pointer",
  );
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <AlertDialogContent
        fade={fade}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Callers may already have moved focus to an outcome notice; only restore it if it was lost.
          if (document.activeElement === document.body) opener.current?.focus();
        }}
        onKeyDown={() => setPointerOpen(false)}
      >
        <AlertDialogTitle id={id}>{heading}</AlertDialogTitle>
        <AlertDialogDescription asChild id={describedBy}>
          <div className="space-y-2">{children}</div>
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button
              variant="secondary"
              className={
                pointerOpen
                  ? "focus-visible:outline-none"
                  : mutedDestructive
                    ? thinFocus
                    : undefined
              }
              disabled={pending}
              type="button"
            >
              {cancelLabel}
            </Button>
          </AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            className={mutedDestructive ? quietConfirm : undefined}
            disabled={pending || confirmDisabled}
            onClick={onConfirm}
            type="button"
          >
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
