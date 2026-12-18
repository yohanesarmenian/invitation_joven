"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FORBIDDEN, SAVE_AGAIN } from "../src/auth/auth-state";
import { recoverCsrf, sessionEnded } from "../src/auth/session-expiry";
import { assignSender } from "../src/distribution/client";
import type { DistributionRow } from "../src/distribution/contract";
import { ActionFeedback } from "./action-feedback";
import { useSelection } from "./bulk-actions";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { Field, FieldLabel } from "./ui/field";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";

export type SenderOption = { id: string; email: string };
const CLEAR = "clear";

/**
 * Assigns, moves or clears the sender of the selected invitations, all or nothing.
 * An action of <BulkActions>: it takes the page's rows and reads the selection.
 */
export function DistributionAssign({
  rows: pageRows,
  senders,
  selfId,
  csrfToken,
}: {
  rows: DistributionRow[];
  senders: SenderOption[];
  selfId: string;
  csrfToken: string;
}) {
  const { selected, setSelected, disabled } = useSelection();
  const rows = pageRows.filter((row) => selected.includes(row.id));
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  // Accounts the server refused as senders since the dialog opened.
  const [refused, setRefused] = useState<string[]>([]);

  const assignee = chosen === CLEAR ? null : chosen || undefined;
  const moved = rows.filter(
    (row) =>
      row.assignee && assignee !== undefined && row.assignee.id !== assignee,
  ).length;
  const name = (sender: SenderOption) =>
    sender.id === selfId ? `Saya (${sender.email})` : sender.email;

  async function apply() {
    if (assignee === undefined || pending) return;
    setPending(true);
    setProblem("");
    try {
      const result = await assignSender(
        {
          invitations: rows.map(({ id, version }) => ({
            id,
            expectedVersion: version,
          })),
          assigneeAdminUserId: assignee,
        },
        csrfToken,
      );
      switch (result.kind) {
        case "ok":
          toast.success(
            assignee
              ? `Pengirim ditetapkan untuk ${rows.length} undangan.`
              : `Pengirim dikosongkan untuk ${rows.length} undangan.`,
          );
          setOpen(false);
          setSelected([]);
          router.refresh();
          return;
        case "session-ended":
          sessionEnded();
          return;
        case "csrf":
          recoverCsrf();
          setProblem(SAVE_AGAIN);
          return;
        case "forbidden":
          recoverCsrf();
          setProblem(FORBIDDEN);
          return;
        case "invalid": {
          const lost =
            result.field === "assigneeAdminUserId"
              ? senders.find((sender) => sender.id === assignee)
              : undefined;
          if (lost) {
            setRefused((ids) => [...ids, lost.id]);
            setChosen("");
          }
          setProblem(
            result.field === "assigneeAdminUserId"
              ? `${lost?.email ?? "Akun ini"} tidak lagi bisa menerima tugas pengiriman. Pilih pengirim lain.`
              : "Pilihan ini ditolak. Pilih paling banyak 100 undangan lalu coba lagi.",
          );
          router.refresh();
          return;
        }
        case "changed": {
          const changed = rows
            .filter((row) => result.details.invitationIds?.includes(row.id))
            .map((row) => row.name);
          setProblem(
            `${changed.length ? changed.join(", ") : "Sebagian undangan"} berubah sejak daftar dimuat, jadi belum ada yang diubah. Periksa pilihan lalu coba lagi.`,
          );
          router.refresh();
          return;
        }
        case "conflict":
          setProblem(
            "Sebagian undangan sedang diperbarui. Tunggu sebentar lalu coba lagi.",
          );
          return;
        default:
          setProblem(
            "Hasilnya belum terkonfirmasi. Daftar sudah dimuat ulang; periksa kolom Pengirim sebelum mencoba lagi.",
          );
          router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        disabled={disabled}
        onClick={() => {
          setChosen("");
          setProblem("");
          setRefused([]);
          setOpen(true);
        }}
      >
        Tetapkan pengirim…
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => !next && !pending && setOpen(false)}
      >
        <DialogContent aria-describedby="assign-sender-description">
          <DialogTitle>Tetapkan pengirim</DialogTitle>
          <p
            id="assign-sender-description"
            className="mb-4 text-sm text-muted-foreground"
          >
            Untuk {rows.length} undangan terpilih. Pengirim membuka pesan di
            WhatsApp miliknya sendiri, lalu menandai hasilnya di halaman
            Pengiriman.
          </p>
          <div className="flex flex-col gap-4">
            {senders.length === 0 && (
              <ActionFeedback tone="warning">
                Belum ada akun Pengirim undangan. Tambahkan peran itu di Staf,
                atau tetapkan ke diri Anda.
              </ActionFeedback>
            )}
            <RadioGroup
              aria-label="Pengirim"
              disabled={pending}
              value={chosen}
              onValueChange={(value) => {
                setChosen(value);
                setProblem("");
              }}
              className="gap-0"
            >
              {[
                ...senders.map((s) => [s.id, name(s)] as const),
                [CLEAR, "Kosongkan pengirim"] as const,
              ].map(([value, label]) => (
                <Field
                  key={value}
                  orientation="horizontal"
                  className="min-h-11 items-center"
                >
                  <RadioGroupItem
                    id={`assign-${value}`}
                    value={value}
                    disabled={refused.includes(value)}
                  />
                  <FieldLabel
                    htmlFor={`assign-${value}`}
                    className="min-h-11 flex-1 items-center wrap-anywhere"
                  >
                    {label}
                  </FieldLabel>
                </Field>
              ))}
            </RadioGroup>
            <div aria-live="polite" data-testid="assign-sender-plan">
              {moved > 0 && (
                <p className="text-sm">
                  {moved} undangan sudah punya pengirim lain dan akan{" "}
                  {assignee ? "dialihkan" : "dikosongkan"}. Status kirimnya
                  tidak berubah.
                </p>
              )}
            </div>
            {problem && <ActionFeedback tone="error">{problem}</ActionFeedback>}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={pending || assignee === undefined}
              onClick={() => void apply()}
            >
              {pending
                ? "Menyimpan…"
                : assignee === null
                  ? `Kosongkan ${rows.length} undangan`
                  : `Tetapkan ke ${rows.length} undangan`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
