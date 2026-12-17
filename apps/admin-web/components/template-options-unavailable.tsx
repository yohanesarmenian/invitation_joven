"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  loadMessageTemplates,
  templateOption,
  type TemplateOption,
  type TemplateOptionsRead,
} from "../src/invitations/message-templates";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";

/**
 * Template choices for a form: undefined for managers, null while the list is unavailable.
 * Retry reloads only the library, so the draft on the page is never replaced.
 */
export function useTemplateOptions(
  initial: TemplateOptionsRead | undefined,
  /** The control that takes focus once the list loads, as the alert holding focus disappears. */
  focusId: string,
) {
  const [recovered, setRecovered] = useState<TemplateOption[] | null>(null);
  // The retry button is replaced by the select only when React commits the new options.
  useEffect(() => {
    if (recovered !== null) document.getElementById(focusId)?.focus();
  }, [focusId, recovered]);

  async function retry() {
    const read = await loadMessageTemplates();
    if (read.kind === "session-ended") sessionEnded();
    if (read.kind !== "loaded") return;
    setRecovered(read.data.templates.map(templateOption));
  }
  const templates =
    initial === undefined
      ? undefined
      : initial.kind === "loaded"
        ? initial.templates
        : recovered;
  return { templates, retry };
}

/** Says the list did not load (never "no templates"), what is kept, and offers a retry. */
export function TemplateOptionsUnavailable({
  children,
  onRetry,
}: {
  /** One sentence on what still works or is kept. */
  children: ReactNode;
  /** Defaults to refreshing the server-rendered page, for pages without a draft. */
  onRetry?: () => Promise<void>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Alert variant="warning" className="my-0 flex flex-col items-start gap-2">
      <p className="font-medium">Daftar template gagal dimuat.</p>
      <p>{children}</p>
      {/* Not disabled while loading, so focus stays on the button. */}
      <Button
        type="button"
        variant="secondary"
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending)
            startTransition(onRetry ?? (async () => router.refresh()));
        }}
      >
        {pending ? "Memuat ulang…" : "Coba lagi"}
      </Button>
    </Alert>
  );
}
