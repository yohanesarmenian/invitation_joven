"use client";

import * as React from "react";
import { AlertDialog as AlertDialogPrimitive } from "radix-ui";

import { cn } from "../../lib/utils";
import { actionRow } from "./form-actions";

// Trimmed shadcn AlertDialog: sized and coloured like the former native confirm <dialog>. No animations
// unless a caller opts into `fade`: a short opacity entrance; closing stays immediate.
function AlertDialog(
  props: React.ComponentProps<typeof AlertDialogPrimitive.Root>,
) {
  return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

const fadeIn =
  "motion-safe:transition-opacity motion-safe:duration-150 starting:opacity-0";

function AlertDialogContent({
  className,
  fade = false,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content> & {
  fade?: boolean;
}) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay
        data-slot="alert-dialog-overlay"
        className={cn("fixed inset-0 z-50 bg-black/30", fade && fadeIn)}
      />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        className={cn(
          "fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[min(100%,32rem)] max-w-[calc(100%-2rem)] overflow-auto overscroll-contain rounded-lg border bg-background p-6 text-foreground shadow-lg",
          fade && fadeIn,
          className,
        )}
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn("m-0 mb-3 text-lg font-semibold", className)}
      {...props}
    />
  );
}

function AlertDialogFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(actionRow, "-mx-6 mt-6 border-t px-6 pt-4", className)}
      {...props}
    />
  );
}

const AlertDialogDescription = AlertDialogPrimitive.Description;
const AlertDialogCancel = AlertDialogPrimitive.Cancel;

export {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
};
