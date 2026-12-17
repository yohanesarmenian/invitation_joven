"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { renewCsrf } from "../src/auth/csrf";
import { sessionEnded } from "../src/auth/session-expiry";
import { assignInvitationField } from "../src/invitations/lifecycle";
import { compatible } from "../src/invitations/message-templates";
import {
  isSide,
  sideFilterOptions,
  type InvitationSide,
} from "../src/invitations/side";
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

type Row = {
  id: string;
  updatedAt: string;
  inviter: Inviter | null;
  side: InvitationSide | null;
  templateSide: InvitationSide | null;
};

export function InvitationFieldBulkAssign({
  rows,
  csrfToken,
}: {
  rows: Row[];
  csrfToken: string;
}) {
  const { selected, setSelected, disabled } = useSelection();
  const router = useRouter();
  const [field, setField] = useState<"side" | "inviter">("side");
  const [isOpen, setOpen] = useState(false);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const targets = rows.filter((row) => selected.includes(row.id));
  const editingSide = field === "side";
  const label = editingSide ? "Pihak" : "Pengundang";
  const side = isSide(choice) ? choice : null;
  const inviter = isInviter(choice) ? choice : null;
  const changed = targets.filter((row) =>
    editingSide ? row.side !== side : row.inviter !== inviter,
  ).length;
  const incompatible = editingSide
    ? targets.filter((row) => !compatible(row.templateSide, side)).length
    : 0;
  const canSave =
    isOpen &&
    !busy &&
    !disabled &&
    changed > 0 &&
    incompatible === 0 &&
    (choice === "UNASSIGNED" ||
      (editingSide ? side !== null : inviter !== null));
  function open(next: "side" | "inviter") {
    setChoice("");
    setError("");
    setField(next);
    setOpen(true);
  }
  async function save() {
    if (!canSave) return;
    setBusy(true);
    setError("");
    try {
      const invitations = targets.map(({ id, updatedAt }) => ({
        id,
        expectedUpdatedAt: updatedAt,
      }));
      const result = await assignInvitationField(
        editingSide ? { side, invitations } : { inviter, invitations },
        csrfToken,
      );
      if (result.kind === "session-ended") return sessionEnded();
      if (result.kind === "saved") {
        toast.success(`${label} diperbarui untuk ${result.count} undangan.`);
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
        onClick={() => open("side")}
      >
        Pihak…
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => open("inviter")}
      >
        Pengundang…
      </Button>
      <Dialog
        open={isOpen}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent aria-describedby="assignment-summary">
          <DialogTitle>Ubah {label.toLowerCase()}</DialogTitle>
          <p id="assignment-summary" className="text-sm text-muted-foreground">
            {targets.length} undangan dipilih.{" "}
            {editingSide ? "Pengundang" : "Pihak"} dan template pesan tetap
            sama.
          </p>
          <Field>
            <FieldLabel htmlFor={`bulk-${field}`}>{label}</FieldLabel>
            <FormSelect
              id={`bulk-${field}`}
              disabled={busy}
              placeholder={`Pilih ${label.toLowerCase()}`}
              options={editingSide ? sideFilterOptions : inviterFilterOptions}
              value={choice}
              onValueChange={(value) => {
                setChoice(value);
                setError("");
              }}
            />
          </Field>
          <p role="status" className="text-sm">
            {incompatible > 0
              ? `Template pada ${incompatible} undangan tidak cocok dengan pihak ini. Pilih pihak lain atau sesuaikan template terlebih dahulu.`
              : choice &&
                (changed
                  ? `${label} pada ${changed} undangan akan ${choice === "UNASSIGNED" ? "dikosongkan" : "diganti"}.`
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
              disabled={!canSave}
              onClick={() => void save()}
            >
              {busy ? "Menyimpan…" : `Simpan ${label.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
