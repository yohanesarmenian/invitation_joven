"use client";

import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";

// Redirect during render (including SSR) so a late 401 can complete the
// streamed Server Component without rejecting its Flight chunk.
export function SessionEndedRedirect() {
  return redirect(SESSION_ENDED_PATH);
}
