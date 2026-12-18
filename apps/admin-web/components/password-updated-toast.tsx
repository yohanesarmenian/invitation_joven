"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { PASSWORD_UPDATED_KEY } from "./password-change-form";

/** Confirms a password change after the full-page move to the account home, once. */
export function PasswordUpdatedToast() {
  useEffect(() => {
    if (!sessionStorage.getItem(PASSWORD_UPDATED_KEY)) return;
    sessionStorage.removeItem(PASSWORD_UPDATED_KEY);
    toast.success("Kata sandi diperbarui.", { id: PASSWORD_UPDATED_KEY });
  }, []);
  return null;
}
