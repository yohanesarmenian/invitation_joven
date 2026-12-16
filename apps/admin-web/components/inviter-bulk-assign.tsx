"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { renewCsrf } from "../src/auth/csrf";
import { sessionEnded } from "../src/auth/session-expiry";
import { assignInviter } from "../src/invitations/lifecycle";
import {
  inviterFilterOptions,
  isInviter,
  type Inviter,
} from "../src/invitations/inviter";
import { useSelection } from "./bulk-actions";
import { FormSelect } from "./form-select";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { Field, FieldLabel } from "./ui/field";

type Row = { id: string; updatedAt: string; inviter: Inviter | null };

export function InviterBulkAssign({
  rows,
  csrfToken,
}: {
  rows: Row[];
  csrfToken: string;
}) {
  const { selected, setSelected, disabled } = useSelection();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const targets = rows.filter((row) => selected.includes(row.id));
  const inviter = isInviter(choice) ? choice : null;
  const changed = targets.filter((row) => row.inviter !== inviter).length;
  async function save() {
    if (busy || disabled || !changed || (!inviter && choice !== "UNASSIGNED"))
      return;
    setBusy(true);
    setError("");
    try {
      const result = await assignInviter(
        {
          inviter,
          invitations: targets.map(({ id, updatedAt }) => ({
            id,
            expectedUpdatedAt: updatedAt,
          })),
        },
        csrfToken,
      );
      if (result.kind === "session-ended") return sessionEnded();
      if (result.kind === "saved") {
        toast.success(`Pengundang diperbarui untuk ${result.count} undangan.`);
        setOpen(false);
        setSelected([]);
        router.refresh();
        return;
      }
      if (result.kind === "csrf") renewCsrf(csrfToken, result.csrfToken);
      if (result.kind === "csrf" || result.kind === "rejected") {
        setError(result.message);
        return;
      }
      setOpen(false);
      setSelected([]);
      toast.error(
        result.kind === "conflict"
          ? "Data undangan berubah. Periksa daftar dan pilih kembali undangan."
          : "Perubahan belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.",
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          setChoice("");
          setError("");
          setOpen(true);
        }}
      >
        Pengundang…
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent aria-describedby="inviter-summary">
          <DialogTitle>Ubah pengundang</DialogTitle>
          <p id="inviter-summary" className="text-sm text-muted-foreground">
            {targets.length} undangan dipilih. Pihak dan template pesan tetap
            sama.
          </p>
          <Field>
            <FieldLabel htmlFor="bulk-inviter">Pengundang</FieldLabel>
            <FormSelect
              id="bulk-inviter"
              disabled={busy}
              placeholder="Pilih pengundang"
              options={inviterFilterOptions}
              value={choice}
              onValueChange={(value) => {
                setChoice(value);
                setError("");
              }}
            />
          </Field>
          <p role="status" className="text-sm">
            {choice &&
              (changed
                ? inviter
                  ? `Pengundang pada ${changed} undangan akan diganti.`
                  : `Pengundang pada ${changed} undangan akan dikosongkan.`
                : "Semua undangan sudah sesuai.")}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={busy || disabled || !choice || !changed}
              onClick={() => void save()}
            >
              {busy ? "Menyimpan…" : "Simpan pengundang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
