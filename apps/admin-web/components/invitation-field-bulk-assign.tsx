"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { renewCsrf } from "../src/auth/csrf";
import { sessionEnded } from "../src/auth/session-expiry";
import { assignInvitationFields } from "../src/invitations/lifecycle";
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

// An omitted field stays untouched. Only "Belum ditentukan" sends null.
function assignmentFor(sideChoice: string, inviterChoice: string) {
  const side = sideChoice === "UNASSIGNED" ? null : sideChoice;
  const inviter = inviterChoice === "UNASSIGNED" ? null : inviterChoice;
  if (side !== null && side !== "" && !isSide(side)) return null;
  if (inviter !== null && inviter !== "" && !isInviter(inviter)) return null;
  if (side !== "" && inviter !== "")
    return { label: "Pihak dan pengundang", values: { side, inviter } };
  if (side !== "") return { label: "Pihak", values: { side } };
  if (inviter !== "") return { label: "Pengundang", values: { inviter } };
  return null;
}

export function InvitationFieldBulkAssign({
  rows,
  csrfToken,
}: {
  rows: Row[];
  csrfToken: string;
}) {
  const { selected, setSelected, disabled } = useSelection();
  const router = useRouter();
  const [isOpen, setOpen] = useState(false);
  const [sideChoice, setSideChoice] = useState("");
  const [inviterChoice, setInviterChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const targets = rows.filter((row) => selected.includes(row.id));
  const assignment = assignmentFor(sideChoice, inviterChoice);
  const { side, inviter } = assignment?.values ?? {};
  const changed = targets.filter(
    (row) =>
      (side !== undefined && row.side !== side) ||
      (inviter !== undefined && row.inviter !== inviter),
  ).length;
  const incompatible =
    side !== undefined
      ? targets.filter(
          (row) => row.side !== side && !compatible(row.templateSide, side),
        ).length
      : 0;
  const canSave =
    isOpen && !busy && !disabled && changed > 0 && incompatible === 0;
  function open() {
    setSideChoice("");
    setInviterChoice("");
    setError("");
    setOpen(true);
  }
  async function save() {
    if (!canSave || !assignment) return;
    setBusy(true);
    setError("");
    try {
      const invitations = targets.map(({ id, updatedAt }) => ({
        id,
        expectedUpdatedAt: updatedAt,
      }));
      const result = await assignInvitationFields(
        { ...assignment.values, invitations },
        csrfToken,
      );
      if (result.kind === "session-ended") return sessionEnded();
      if (result.kind === "saved") {
        toast.success(
          `${assignment.label} diperbarui untuk ${result.count} undangan.`,
        );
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
        onClick={open}
      >
        Ubah Pihak &amp; Pengundang
      </Button>
      <Dialog
        open={isOpen}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent aria-describedby="assignment-summary">
          <DialogTitle>Ubah Pihak &amp; Pengundang</DialogTitle>
          <p id="assignment-summary" className="text-sm text-muted-foreground">
            {targets.length} undangan dipilih. Pilih “Belum ditentukan” untuk
            mengosongkan kolom. Template pesan tetap sama.
          </p>
          <Field className="mt-4">
            <FieldLabel htmlFor="bulk-side">Pihak</FieldLabel>
            <FormSelect
              id="bulk-side"
              disabled={busy}
              emptyLabel="Tidak diubah"
              options={sideFilterOptions}
              value={sideChoice}
              onValueChange={(value) => {
                setSideChoice(value);
                setError("");
              }}
            />
          </Field>
          <Field className="mt-4">
            <FieldLabel htmlFor="bulk-inviter">Pengundang</FieldLabel>
            <FormSelect
              id="bulk-inviter"
              disabled={busy}
              emptyLabel="Tidak diubah"
              options={inviterFilterOptions}
              value={inviterChoice}
              onValueChange={(value) => {
                setInviterChoice(value);
                setError("");
              }}
            />
          </Field>
          <p role="status" className="mt-4 text-sm">
            {incompatible > 0
              ? `Template pada ${incompatible} undangan tidak cocok dengan pihak ini. Pilih pihak lain atau sesuaikan template terlebih dahulu.`
              : changed
                ? `${changed} undangan akan diperbarui.`
                : sideChoice || inviterChoice
                  ? "Semua undangan sudah sesuai."
                  : "Pilih pihak, pengundang, atau keduanya."}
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
              {busy ? "Menyimpan…" : "Simpan perubahan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
