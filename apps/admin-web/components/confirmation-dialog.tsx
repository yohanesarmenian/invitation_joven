"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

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
  confirmLabel,
  describedBy,
  heading,
  id,
  onCancel,
  onConfirm,
  pending,
  confirmDisabled = false,
  destructive = false,
}: {
  children: ReactNode;
  confirmLabel: string;
  describedBy: string;
  heading: string;
  id: string;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
  confirmDisabled?: boolean;
  destructive?: boolean;
}) {
  // Callers mount this only while open, so there is no Radix Trigger to refocus; return focus to the opener.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    opener.current = focusOrigin();
  }, []);
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <AlertDialogContent
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Callers may already have moved focus to an outcome notice; only restore it if it was lost.
          if (document.activeElement === document.body) opener.current?.focus();
        }}
      >
        <AlertDialogTitle id={id}>{heading}</AlertDialogTitle>
        <AlertDialogDescription asChild id={describedBy}>
          <div>{children}</div>
        </AlertDialogDescription>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <AlertDialogCancel asChild>
            <Button variant="secondary" disabled={pending} type="button">
              Batal
            </Button>
          </AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={pending || confirmDisabled}
            onClick={onConfirm}
            type="button"
          >
            {pending ? "Memproses…" : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
