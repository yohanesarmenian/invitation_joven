"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** Announces a success that arrived through a redirect (e.g. `?updated=1`). */
export function SuccessToast({ message }: { message: string }) {
  // The id stops a remount or Strict Mode rerun from stacking the same toast.
  useEffect(() => void toast.success(message, { id: message }), [message]);
  return null;
}
