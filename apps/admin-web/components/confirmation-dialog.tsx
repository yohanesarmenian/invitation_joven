"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "./ui/button";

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
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-describedby={describedBy}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <h2 id={id}>{heading}</h2>
      <div id={describedBy}>{children}</div>
      <div className="dialog-actions">
        <Button
          variant="secondary"
          disabled={pending}
          onClick={onCancel}
          type="button"
        >
          Batal
        </Button>
        <Button
          variant={destructive ? "destructive" : "default"}
          disabled={pending || confirmDisabled}
          onClick={onConfirm}
          type="button"
        >
          {pending ? "Memproses…" : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
