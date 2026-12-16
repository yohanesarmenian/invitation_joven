"use client";
import { ActionFeedback } from "./action-feedback";
import { useState } from "react";
import { toast } from "sonner";
import { safeInvitationUrl } from "../src/invitations/create-workflow";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Field, FieldDescription, FieldLabel } from "./ui/field";

export function InvitationShareLink({
  publicUrl,
  primary = true,
}: {
  publicUrl: string;
  /** False when a recorded WhatsApp send is the main action on the page. */
  primary?: boolean;
}) {
  const [message, setMessage] = useState("");
  if (!safeInvitationUrl(publicUrl))
    return (
      <ActionFeedback tone="error">
        Tautan belum dapat diverifikasi. Buka detail undangan dan muat tautan
        terbaru sebelum membagikannya.
      </ActionFeedback>
    );
  async function copy() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setMessage("");
      toast.success("Tautan undangan disalin.");
    } catch {
      setMessage(
        "Papan klip tidak tersedia. Pilih dan salin tautan undangan di bawah.",
      );
    }
  }
  return (
    <div
      data-testid="invitation-share"
      className="my-6 grid min-w-0 gap-4 rounded-md bg-muted p-4 sm:p-5"
    >
      <Field>
        <FieldLabel htmlFor="created-public-url">Tautan undangan</FieldLabel>
        <Input
          id="created-public-url"
          readOnly
          value={publicUrl}
          onFocus={(event) => event.currentTarget.select()}
          autoComplete="off"
          spellCheck={false}
          className="max-w-full min-w-0"
        />
        <FieldDescription>
          Siapa pun yang memiliki tautan ini dapat membuka undangan ini. Bagikan
          hanya kepada tamu yang dituju.
        </FieldDescription>
      </Field>
      <div className="flex flex-wrap items-center gap-4 max-sm:flex-col max-sm:items-stretch">
        <Button
          type="button"
          variant={primary ? "default" : "secondary"}
          onClick={copy}
        >
          Salin tautan
        </Button>
        <Button asChild variant="secondary">
          <a
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            Buka undangan
          </a>
        </Button>
      </div>
      <ActionFeedback tone="warning">{message}</ActionFeedback>
    </div>
  );
}
