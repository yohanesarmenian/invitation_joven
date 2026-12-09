"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { safeInvitationUrl } from "../src/invitations/create-workflow";
import {
  invitationMessagesCsv,
  isMessageTemplate,
} from "../src/invitations/message-template";
import { isNullableSide, type InvitationSide } from "../src/invitations/side";
import { Button } from "./ui/button";

type Row = { name: string; side: InvitationSide | null; publicUrl: string };

const isRow = (v: unknown): v is Row =>
  typeof v === "object" &&
  v !== null &&
  "name" in v &&
  typeof v.name === "string" &&
  "side" in v &&
  isNullableSide(v.side) &&
  "publicUrl" in v &&
  safeInvitationUrl(v.publicUrl);

export function InvitationMessagesDownload() {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/message-template/export", {
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401) {
        window.location.replace(SESSION_ENDED_PATH);
        return;
      }
      const body: unknown = response.ok ? await response.json() : null;
      if (
        !isMessageTemplate(body) ||
        !("invitations" in body) ||
        !Array.isArray(body.invitations) ||
        !body.invitations.every(isRow)
      )
        throw new Error("Export unavailable");
      // The file holds bearer links; it only ever lives in a short-lived object URL.
      const url = URL.createObjectURL(
        new Blob([invitationMessagesCsv(body.template, body.invitations)], {
          type: "text/csv;charset=utf-8",
        }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "daftar-undangan.csv";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Daftar undangan belum dapat diunduh. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" disabled={busy} onClick={() => void download()}>
      <Download aria-hidden="true" />
      {busy ? "Menyiapkan…" : "Download daftar (CSV)"}
    </Button>
  );
}
