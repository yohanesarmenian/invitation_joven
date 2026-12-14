"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import { Button } from "./ui/button";

export function InvitationMessagesDownload() {
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/message-template/export.xlsx", {
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401) {
        sessionEnded();
        return;
      }
      if (
        !response.ok ||
        !response.headers
          .get("content-type")
          ?.startsWith(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          )
      )
        throw new Error("Export unavailable");
      // The file holds bearer links; it only ever lives in a short-lived object URL.
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "daftar-undangan.xlsx";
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
      {busy ? "Menyiapkan…" : "Download daftar (Excel)"}
    </Button>
  );
}
